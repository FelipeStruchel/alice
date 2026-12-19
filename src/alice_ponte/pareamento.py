"""Pareamento de um aparelho com o nó, passando pelo relay sem que ele consiga se pôr no meio.

Os dois lados usam chaves X25519 efêmeras e, por dentro de um ``crypto_box`` entre elas, trocam as chaves
de longo prazo (assinatura e troca). O que impede o relay de trocar as efêmeras depende do modo:

**QR** (o normal). O QR mostrado no PC leva a efêmera pública do nó e um segredo de 32 bytes. Como o QR vai
do monitor para a câmera, o relay não vê nenhum dos dois. O aparelho cifra para a efêmera que leu no QR
(então só o nó abre) e põe o segredo dentro (então só quem leu o QR consegue se parear). Nada a confirmar.

**Código curto** (digitado à mão). O código só serve para o relay achar o pareamento, então a autenticação
vem de comparar um número de 6 dígitos mostrado nos dois lados, como no Bluetooth e no Signal. Para o relay
não conseguir escolher chaves até os números baterem, o aparelho primeiro se compromete com a sua efêmera
(manda só o SHA-256 dela com um sal) e o nó só revela a dele depois disso. Assim cada lado fixa a sua chave
sem conhecer a do outro e um intermediário acerta os 6 dígitos com chance de 1 em um milhão.

Mensagens (todas passam pelo relay, dentro de ``dados``):

- ``p1`` aparelho → nó, só no modo código: ``{"compromisso"}``
- ``p2`` nó → aparelho, só no modo código: ``{"efemera"}``
- ``p3`` aparelho → nó: ``{"efemera", "sal"?, "caixa"}`` com nome, chaves públicas e, no QR, o segredo
- ``p5`` nó → aparelho, depois do aceite: ``{"caixa"}`` com o id do nó, o id do aparelho e as chaves do nó
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
from dataclasses import dataclass
from typing import Any
from urllib.parse import parse_qs, urlencode, urlsplit

from nacl.exceptions import CryptoError
from nacl.public import Box, PrivateKey, PublicKey
from nacl.utils import random

from .base64url import Base64Invalido, b64d, b64e
from .identidade import Identidade

_CONTEXTO = b"alice-pareamento-v1"
_ALFABETO = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"  # Crockford base32: sem I, L, O, U
TAMANHO_CODIGO = 8  # 40 bits; o relay limita tentativas e o código vence em minutos


class PareamentoInvalido(ValueError):
    pass


def novo_codigo() -> str:
    return "".join(_ALFABETO[b % 32] for b in random(TAMANHO_CODIGO))


def normalizar_codigo(texto: str) -> str:
    t = texto.strip().upper().replace("-", "").replace(" ", "")
    t = t.translate(str.maketrans({"O": "0", "I": "1", "L": "1"}))
    if len(t) != TAMANHO_CODIGO or any(c not in _ALFABETO for c in t):
        raise PareamentoInvalido("código inválido")
    return t


def mostrar_codigo(codigo: str) -> str:
    return f"{codigo[:4]}-{codigo[4:]}"


@dataclass(frozen=True)
class Convite:
    """O que o aparelho sabe antes de começar: lido do QR ou digitado (só o código)."""

    relay: str
    codigo: str
    efemera_no: str | None = None  # só no QR
    segredo: str | None = None  # só no QR

    @property
    def modo(self) -> str:
        return "qr" if self.efemera_no else "codigo"

    def texto_qr(self) -> str:
        q = urlencode({"r": self.relay, "c": self.codigo, "k": self.efemera_no, "s": self.segredo})
        return f"alice://parear?{q}"

    @classmethod
    def de_qr(cls, texto: str) -> Convite:
        u = urlsplit(texto.strip())
        if u.scheme != "alice" or u.netloc != "parear":
            raise PareamentoInvalido("isso não é um QR de pareamento da Alice")
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            b64d(q["k"], 32)
            b64d(q["s"], 32)
            return cls(q["r"], normalizar_codigo(q["c"]), q["k"], q["s"])
        except (KeyError, Base64Invalido):
            raise PareamentoInvalido("QR de pareamento incompleto") from None


def _sas(transcricao: bytes) -> str:
    n = int.from_bytes(hashlib.sha256(b"sas\0" + transcricao).digest()[:4], "big") % 1_000_000
    return f"{n:06d}"


def _transcricao(codigo: str, modo: str, compromisso: bytes, efemera_no: bytes, efemera_ap: bytes) -> bytes:
    return hashlib.sha256(
        b"\0".join([_CONTEXTO, codigo.encode(), modo.encode(), compromisso, efemera_no, efemera_ap])
    ).digest()


def _compromisso(efemera: bytes, sal: bytes) -> bytes:
    return hashlib.sha256(b"alice-compromisso-v1\0" + efemera + sal).digest()


def _json(dados: dict) -> bytes:
    return json.dumps(dados, ensure_ascii=False, separators=(",", ":")).encode()


def _texto(campo: Any, limite: int = 200) -> str:
    if not isinstance(campo, str) or not (0 < len(campo) <= limite):
        raise PareamentoInvalido("pareamento inválido")
    return campo


@dataclass(frozen=True)
class AparelhoPareado:
    nome: str
    assinatura: str
    troca: str


@dataclass(frozen=True)
class NoPareado:
    no_id: str
    dispositivo_id: str
    assinatura: str
    troca: str


class PareamentoNo:
    """Lado do PC. Um objeto por código."""

    def __init__(self, codigo: str, modo: str):
        if modo not in ("qr", "codigo"):
            raise ValueError("modo deve ser qr ou codigo")
        self.codigo = codigo
        self.modo = modo
        self._efemera = PrivateKey.generate()
        self._segredo = random(32) if modo == "qr" else None
        self._compromisso: bytes | None = None
        self._efemera_ap: bytes | None = None
        self.transcricao: bytes | None = None
        self.aparelho: AparelhoPareado | None = None

    def convite(self, relay: str) -> Convite:
        if self.modo != "qr":
            return Convite(relay, self.codigo)
        return Convite(relay, self.codigo, b64e(bytes(self._efemera.public_key)), b64e(self._segredo))

    def receber(self, dados: Any) -> dict | None:
        """Processa uma mensagem do aparelho. Devolve a resposta a mandar (p2) ou None quando o aparelho já
        se apresentou (aí ``aparelho`` e ``sas`` ficam prontos e falta só ``aceitar``)."""
        if not isinstance(dados, dict):
            raise PareamentoInvalido("pareamento inválido")
        etapa = dados.get("t")
        if etapa == "p1" and self.modo == "codigo" and self._compromisso is None:
            self._compromisso = b64d(_texto(dados.get("compromisso"), 64), 32)
            return {"t": "p2", "efemera": b64e(bytes(self._efemera.public_key))}
        if etapa == "p3" and self.aparelho is None:
            self._receber_p3(dados)
            return None
        raise PareamentoInvalido("mensagem de pareamento fora de ordem")

    def _receber_p3(self, dados: dict) -> None:
        try:
            efemera_ap = b64d(_texto(dados.get("efemera"), 64), 32)
            if self.modo == "codigo":
                if self._compromisso is None:
                    raise PareamentoInvalido("mensagem de pareamento fora de ordem")
                sal = b64d(_texto(dados.get("sal"), 64), 32)
                if not hmac.compare_digest(_compromisso(efemera_ap, sal), self._compromisso):
                    raise PareamentoInvalido("o aparelho não cumpriu o compromisso")
            caixa = Box(self._efemera, PublicKey(efemera_ap))
            info = json.loads(caixa.decrypt(b64d(_texto(dados.get("caixa"), 8192))))
            if self.modo == "qr":
                segredo = b64d(_texto(info.get("segredo"), 64), 32)
                if not hmac.compare_digest(segredo, self._segredo):
                    raise PareamentoInvalido("segredo do QR não confere")
            ap = AparelhoPareado(
                nome=_texto(info.get("nome"), 80),
                assinatura=b64e(b64d(_texto(info.get("assinatura"), 64), 32)),
                troca=b64e(b64d(_texto(info.get("troca"), 64), 32)),
            )
        except (CryptoError, Base64Invalido, ValueError, AttributeError) as e:
            if isinstance(e, PareamentoInvalido):
                raise
            raise PareamentoInvalido("pareamento inválido") from None
        self._efemera_ap = efemera_ap
        self.transcricao = _transcricao(
            self.codigo, self.modo, self._compromisso or b"", bytes(self._efemera.public_key), efemera_ap
        )
        self.aparelho = ap

    @property
    def sas(self) -> str:
        if self.transcricao is None:
            raise PareamentoInvalido("o aparelho ainda não se apresentou")
        return _sas(self.transcricao)

    @property
    def precisa_confirmar(self) -> bool:
        """No modo código, alguém tem de conferir os 6 dígitos nos dois lados antes de aceitar."""
        return self.modo == "codigo"

    def aceitar(self, ident: Identidade, no_id: str, dispositivo_id: str) -> dict:
        if self.aparelho is None or self._efemera_ap is None:
            raise PareamentoInvalido("o aparelho ainda não se apresentou")
        info = {
            "no_id": no_id,
            "dispositivo_id": dispositivo_id,
            "assinatura": ident.assinatura_pub,
            "troca": ident.troca_pub,
        }
        caixa = Box(self._efemera, PublicKey(self._efemera_ap)).encrypt(_json(info))
        return {"t": "p5", "caixa": b64e(bytes(caixa))}


class PareamentoAparelho:
    """Lado do celular (e do cliente de teste)."""

    def __init__(self, convite: Convite, ident: Identidade, nome: str):
        self.convite = convite
        self.ident = ident
        self.nome = nome
        self._efemera = PrivateKey.generate()
        self._sal = random(32)
        self._efemera_no: bytes | None = b64d(convite.efemera_no, 32) if convite.efemera_no else None
        self.transcricao: bytes | None = None

    def inicio(self) -> dict:
        if self.convite.modo == "codigo":
            return {"t": "p1", "compromisso": b64e(_compromisso(bytes(self._efemera.public_key), self._sal))}
        return self._p3()

    def receber(self, dados: Any) -> dict | NoPareado:
        if not isinstance(dados, dict):
            raise PareamentoInvalido("pareamento inválido")
        if dados.get("t") == "p2" and self.convite.modo == "codigo" and self._efemera_no is None:
            self._efemera_no = b64d(_texto(dados.get("efemera"), 64), 32)
            return self._p3()
        if dados.get("t") == "p5" and self.transcricao is not None:
            return self._p5(dados)
        raise PareamentoInvalido("mensagem de pareamento fora de ordem")

    def _p3(self) -> dict:
        info = {"nome": self.nome, "assinatura": self.ident.assinatura_pub, "troca": self.ident.troca_pub}
        if self.convite.segredo:
            info["segredo"] = self.convite.segredo
        caixa = Box(self._efemera, PublicKey(self._efemera_no)).encrypt(_json(info))
        compromisso = b""
        if self.convite.modo == "codigo":
            compromisso = _compromisso(bytes(self._efemera.public_key), self._sal)
        self.transcricao = _transcricao(
            self.convite.codigo, self.convite.modo, compromisso, self._efemera_no, bytes(self._efemera.public_key)
        )
        p3 = {"t": "p3", "efemera": b64e(bytes(self._efemera.public_key)), "caixa": b64e(bytes(caixa))}
        if self.convite.modo == "codigo":
            p3["sal"] = b64e(self._sal)
        return p3

    @property
    def sas(self) -> str:
        if self.transcricao is None:
            raise PareamentoInvalido("o nó ainda não respondeu")
        return _sas(self.transcricao)

    def _p5(self, dados: dict) -> NoPareado:
        try:
            caixa = Box(self._efemera, PublicKey(self._efemera_no))
            info = json.loads(caixa.decrypt(b64d(_texto(dados.get("caixa"), 8192))))
            return NoPareado(
                no_id=_validar_id(info.get("no_id")),
                dispositivo_id=_validar_id(info.get("dispositivo_id")),
                assinatura=b64e(b64d(_texto(info.get("assinatura"), 64), 32)),
                troca=b64e(b64d(_texto(info.get("troca"), 64), 32)),
            )
        except (CryptoError, Base64Invalido, ValueError, AttributeError):
            raise PareamentoInvalido("resposta do nó inválida") from None


_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def _validar_id(v: Any) -> str:
    if not isinstance(v, str) or not _ID.match(v):
        raise PareamentoInvalido("id inválido")
    return v


def novo_id(prefixo: str) -> str:
    return f"{prefixo}_{b64e(random(12))}"


def id_valido(v: Any) -> bool:
    return isinstance(v, str) and bool(_ID.match(v))
