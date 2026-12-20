"""O cofre do próprio sistema: Gerenciador de Credenciais (Windows), Chaveiro (Mac) e Secret Service (Linux).

Guarda poucos segredos pequenos que abrem os outros, como a chave do cofre da Alice. Num Linux sem sessão
gráfica (um servidor, um contêiner) não há Secret Service: aí ``disponivel()`` diz que não e quem chama usa um
arquivo só do seu usuário como reserva.

Cada pasta da Alice tem as suas entradas (o nome inclui o caminho da pasta), para que duas instalações no mesmo
usuário, ou os testes, não se misturem. ``ALICE_CHAVEIRO=desligado`` faz a Alice nunca usar o cofre do sistema.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path

log = logging.getLogger(__name__)

SERVICO = "Alice"


class ChaveiroIndisponivel(RuntimeError):
    pass


def _keyring():  # noqa: ANN202
    if os.environ.get("ALICE_CHAVEIRO", "").strip().lower() in ("desligado", "0", "nao", "não", "off"):
        raise ChaveiroIndisponivel("cofre do sistema desligado (ALICE_CHAVEIRO)")
    try:
        import keyring
        from keyring.backends import fail
    except ImportError as e:  # pragma: no cover - dependência do pacote
        raise ChaveiroIndisponivel("biblioteca keyring ausente") from e
    k = keyring.get_keyring()
    if isinstance(k, fail.Keyring) or getattr(k, "priority", 1) <= 0:
        raise ChaveiroIndisponivel(f"sem cofre do sistema aqui ({type(k).__name__})")
    return keyring


def _nome(base: Path, chave: str) -> str:
    return f"{chave}@{Path(base).expanduser().resolve()}"


def disponivel() -> bool:
    try:
        _keyring()
    except ChaveiroIndisponivel:
        return False
    return True


def ler(base: Path, chave: str) -> str | None:
    """O valor guardado, ou None se não há. Sobe ``ChaveiroIndisponivel`` se o cofre do sistema não responde."""
    kr = _keyring()
    try:
        return kr.get_password(SERVICO, _nome(base, chave))
    except Exception as e:  # noqa: BLE001 (cada sistema tem os próprios erros)
        raise ChaveiroIndisponivel(f"o cofre do sistema não respondeu: {type(e).__name__}") from None


def gravar(base: Path, chave: str, valor: str) -> None:
    """Guarda e lê de volta; sobe ``ChaveiroIndisponivel`` se não ficou guardado igual."""
    kr = _keyring()
    nome = _nome(base, chave)
    try:
        kr.set_password(SERVICO, nome, valor)
        lido = kr.get_password(SERVICO, nome)
    except Exception as e:  # noqa: BLE001
        raise ChaveiroIndisponivel(f"o cofre do sistema não guardou: {type(e).__name__}") from None
    if lido != valor:
        raise ChaveiroIndisponivel("o cofre do sistema guardou, mas devolveu outro valor")


def apagar(base: Path, chave: str) -> None:
    kr = _keyring()
    try:
        kr.delete_password(SERVICO, _nome(base, chave))
    except Exception as e:  # noqa: BLE001
        log.debug("chaveiro: nada para apagar (%s)", type(e).__name__)
