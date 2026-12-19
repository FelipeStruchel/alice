"""Envelope: a unidade cifrada de ponta a ponta entre um aparelho e o nó.

O conteúdo vai num ``crypto_box`` (X25519 + XSalsa20-Poly1305, da libsodium) entre a chave de troca de quem
envia e a de quem recebe, com nonce aleatório de 24 bytes. Só os dois conseguem abrir ou forjar o envelope;
o relay vê apenas ``id``, ``de``, ``para`` e o tamanho.

Dentro do conteúdo vão de novo ``id``, ``de`` e ``para`` (para que o relay não troque o cabeçalho, nem
devolva a quem enviou um envelope dele mesmo) e ``ts``. Quem recebe recusa o que for velho demais ou repetido.

O mesmo formato serve para a push: o celular decifra o envelope antes de mostrar a notificação.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Any

from nacl.exceptions import CryptoError
from nacl.public import Box, PublicKey
from nacl.utils import random

from . import VERSAO_PROTOCOLO
from .base64url import Base64Invalido, b64d, b64e
from .identidade import Identidade

JANELA_SEGUNDOS = 900  # envelope mais velho que isso é recusado (a fila do relay segura 600 s por padrão)
TOLERANCIA_RELOGIO = 120  # relógio de quem enviou um pouco adiantado
TAMANHO_MAXIMO = 512 * 1024


class EnvelopeInvalido(ValueError):
    """Envelope que não abre, foi adulterado, é repetido ou velho demais. A mensagem nunca diz qual."""


@dataclass(frozen=True)
class Mensagem:
    id: str
    de: str
    para: str
    ts: int
    tipo: str
    corpo: dict[str, Any]


def selar(
    ident: Identidade,
    de: str,
    para: str,
    troca_pub_destino: str,
    tipo: str,
    corpo: dict[str, Any],
    *,
    agora: float | None = None,
) -> dict[str, Any]:
    mid = b64e(random(16))
    conteudo = {
        "v": VERSAO_PROTOCOLO,
        "id": mid,
        "de": de,
        "para": para,
        "ts": int(agora if agora is not None else time.time()),
        "tipo": tipo,
        "corpo": corpo,
    }
    texto = json.dumps(conteudo, ensure_ascii=False, separators=(",", ":")).encode()
    cifrado = Box(ident.troca, PublicKey(b64d(troca_pub_destino, 32))).encrypt(texto)  # nonce aleatório na frente
    return {"v": VERSAO_PROTOCOLO, "id": mid, "de": de, "para": para, "c": b64e(bytes(cifrado))}


def cabecalho(env: Any) -> tuple[str, str, str]:
    """Confere a forma do envelope sem abri-lo (é o que o relay faz) e devolve (id, de, para)."""
    if not isinstance(env, dict) or env.get("v") != VERSAO_PROTOCOLO:
        raise EnvelopeInvalido("envelope inválido")
    campos = (env.get("id"), env.get("de"), env.get("para"), env.get("c"))
    if not all(isinstance(c, str) and len(c) > 0 for c in campos) or any(len(c) > 64 for c in campos[:3]):
        raise EnvelopeInvalido("envelope inválido")
    if len(env["c"]) > TAMANHO_MAXIMO:
        raise EnvelopeInvalido("envelope grande demais")
    return env["id"], env["de"], env["para"]


class Abridor:
    """Abre envelopes destinados a uma identidade e lembra os ids vistos dentro da janela (contra replay)."""

    def __init__(self, ident: Identidade, eu: str, janela: int = JANELA_SEGUNDOS):
        self.ident = ident
        self.eu = eu
        self.janela = janela
        self._vistos: dict[str, float] = {}

    def abrir(self, env: Any, de_esperado: str, troca_pub_remetente: str, *, agora: float | None = None) -> Mensagem:
        mid, de, para = cabecalho(env)
        if de != de_esperado or para != self.eu:
            raise EnvelopeInvalido("envelope inválido")
        try:
            caixa = Box(self.ident.troca, PublicKey(b64d(troca_pub_remetente, 32)))
            c = json.loads(caixa.decrypt(b64d(env["c"])))
        except (CryptoError, Base64Invalido, ValueError, TypeError):
            raise EnvelopeInvalido("envelope inválido") from None
        if not isinstance(c, dict) or (c.get("id"), c.get("de"), c.get("para")) != (mid, de, para):
            raise EnvelopeInvalido("envelope inválido")
        ts, tipo, corpo = c.get("ts"), c.get("tipo"), c.get("corpo")
        if not isinstance(ts, int) or not isinstance(tipo, str) or not isinstance(corpo, dict):
            raise EnvelopeInvalido("envelope inválido")
        t = agora if agora is not None else time.time()
        if ts < t - self.janela or ts > t + TOLERANCIA_RELOGIO:
            raise EnvelopeInvalido("envelope fora da janela de tempo")
        self._podar(t)
        if mid in self._vistos:
            raise EnvelopeInvalido("envelope repetido")
        self._vistos[mid] = ts
        return Mensagem(mid, de, para, ts, tipo, corpo)

    def _podar(self, agora: float) -> None:
        limite = agora - self.janela - TOLERANCIA_RELOGIO
        self._vistos = {k: v for k, v in self._vistos.items() if v >= limite}
