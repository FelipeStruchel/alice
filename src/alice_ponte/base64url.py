"""Base64 URL-safe sem preenchimento, o formato de todo campo binário do protocolo."""

from __future__ import annotations

import base64
import binascii


class Base64Invalido(ValueError):
    pass


def b64e(dados: bytes) -> str:
    return base64.urlsafe_b64encode(dados).rstrip(b"=").decode("ascii")


def b64d(texto: str, tamanho: int | None = None) -> bytes:
    if not isinstance(texto, str) or len(texto) > 1_000_000:
        raise Base64Invalido("campo binário inválido")
    try:
        dados = base64.urlsafe_b64decode(texto + "=" * (-len(texto) % 4))
    except (binascii.Error, ValueError):
        raise Base64Invalido("campo binário inválido") from None
    if tamanho is not None and len(dados) != tamanho:
        raise Base64Invalido("campo binário com tamanho errado")
    return dados
