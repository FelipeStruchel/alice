"""Par de chaves de quem fala no protocolo (nó ou aparelho).

Cada lado tem duas chaves independentes:

- ``assinatura`` (Ed25519): prova ao relay quem está entrando, respondendo a um desafio.
- ``troca`` (X25519): cifra e decifra envelopes de ponta a ponta com ``crypto_box``.

O relay só conhece a pública de assinatura. A pública de troca circula só entre nó e aparelho, dentro do
pareamento cifrado.
"""

from __future__ import annotations

import contextlib
import json
from dataclasses import dataclass
from pathlib import Path

from nacl.exceptions import BadSignatureError
from nacl.public import PrivateKey
from nacl.signing import SigningKey, VerifyKey

from alice_sistema import arquivos

from .base64url import b64d, b64e

_CONTEXTO_ENTRAR = b"alice-relay-entrar-v1"
_CONTEXTO_REGISTRO = b"alice-relay-registro-v1"


@dataclass
class Identidade:
    assinatura: SigningKey
    troca: PrivateKey

    @classmethod
    def nova(cls) -> Identidade:
        return cls(SigningKey.generate(), PrivateKey.generate())

    @property
    def assinatura_pub(self) -> str:
        return b64e(bytes(self.assinatura.verify_key))

    @property
    def troca_pub(self) -> str:
        return b64e(bytes(self.troca.public_key))

    def como_dict(self) -> dict[str, str]:
        return {"assinatura": b64e(bytes(self.assinatura)), "troca": b64e(bytes(self.troca))}

    @classmethod
    def de_dict(cls, d: dict) -> Identidade:
        return cls(SigningKey(b64d(d["assinatura"], 32)), PrivateKey(b64d(d["troca"], 32)))


def normalizar_relay(url: str) -> str:
    """Forma canônica do endereço do relay, usada dentro do que se assina (evita reaproveitar a assinatura
    feita para um relay em outro)."""
    u = url.strip().rstrip("/").lower()
    if u.startswith("wss://"):
        u = "https://" + u[6:]
    elif u.startswith("ws://"):
        u = "http://" + u[5:]
    return u


def _mensagem_entrar(relay: str, papel: str, ident: str, nonce: bytes) -> bytes:
    partes = [_CONTEXTO_ENTRAR, normalizar_relay(relay).encode(), papel.encode(), ident.encode(), nonce]
    return b"\0".join(partes)


def assinar_entrada(chave: SigningKey, relay: str, papel: str, ident: str, nonce: bytes) -> str:
    return b64e(chave.sign(_mensagem_entrar(relay, papel, ident, nonce)).signature)


def verificar_entrada(assinatura_pub: str, relay: str, papel: str, ident: str, nonce: bytes, assinatura: str) -> bool:
    try:
        VerifyKey(b64d(assinatura_pub, 32)).verify(_mensagem_entrar(relay, papel, ident, nonce), b64d(assinatura, 64))
    except (BadSignatureError, ValueError):
        return False
    return True


def _mensagem_registro(relay: str, assinatura_pub: str, nome: str) -> bytes:
    return b"\0".join([_CONTEXTO_REGISTRO, normalizar_relay(relay).encode(), assinatura_pub.encode(), nome.encode()])


def assinar_registro(chave: SigningKey, relay: str, nome: str) -> str:
    pub = b64e(bytes(chave.verify_key))
    return b64e(chave.sign(_mensagem_registro(relay, pub, nome)).signature)


def verificar_registro(assinatura_pub: str, relay: str, nome: str, prova: str) -> bool:
    try:
        VerifyKey(b64d(assinatura_pub, 32)).verify(_mensagem_registro(relay, assinatura_pub, nome), b64d(prova, 64))
    except (BadSignatureError, ValueError):
        return False
    return True


def gravar_privado(arquivo: Path, dados: dict) -> None:
    """Grava JSON só para o seu usuário, de forma atômica (escreve ao lado e renomeia)."""
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    with contextlib.suppress(OSError):
        arquivos.restringir(arquivo.parent)
    arquivos.gravar_privado(arquivo, json.dumps(dados, ensure_ascii=False, indent=2))


def ler_json(arquivo: Path) -> dict | None:
    if not arquivo.exists():
        return None
    return json.loads(arquivo.read_text(encoding="utf-8"))
