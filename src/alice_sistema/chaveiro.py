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
import threading
from pathlib import Path

log = logging.getLogger(__name__)

SERVICO = "Alice"


class ChaveiroIndisponivel(RuntimeError):
    """Não há cofre do sistema aqui (ou ele foi desligado): é assim sempre, use o arquivo de reserva."""


class ChaveiroSemResposta(ChaveiroIndisponivel):
    """O cofre do sistema existe, mas não respondeu agora (travado, esperando senha, demorando). Pode voltar:
    quem chama não deve concluir que o segredo não existe."""


def _espera() -> float:
    try:
        return float(os.environ.get("ALICE_CHAVEIRO_ESPERA", "15"))
    except ValueError:
        return 15.0


def _com_limite(funcao, *args):  # noqa: ANN001, ANN202
    """Roda uma chamada ao cofre do sistema com limite de tempo: um Chaveiro trancado esperando a senha não pode
    segurar a Alice para sempre."""
    resultado: dict = {}

    def rodar() -> None:
        try:
            resultado["valor"] = funcao(*args)
        except BaseException as e:  # noqa: BLE001 (devolvido para quem chamou)
            resultado["erro"] = e

    fio = threading.Thread(target=rodar, name="chaveiro", daemon=True)
    fio.start()
    fio.join(_espera())
    if fio.is_alive():
        raise ChaveiroSemResposta(f"o cofre do sistema não respondeu em {_espera():.0f} s")
    if "erro" in resultado:
        raise ChaveiroSemResposta(f"o cofre do sistema deu erro: {type(resultado['erro']).__name__}")
    return resultado.get("valor")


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
    """O valor guardado, ou None se não há. Sobe ``ChaveiroIndisponivel`` se não há cofre do sistema e
    ``ChaveiroSemResposta`` se ele existe mas não respondeu."""
    kr = _keyring()
    return _com_limite(kr.get_password, SERVICO, _nome(base, chave))


def gravar(base: Path, chave: str, valor: str) -> None:
    """Guarda e lê de volta; sobe ``ChaveiroIndisponivel`` se não ficou guardado igual."""
    kr = _keyring()
    nome = _nome(base, chave)
    _com_limite(kr.set_password, SERVICO, nome, valor)
    lido = _com_limite(kr.get_password, SERVICO, nome)
    if lido != valor:
        raise ChaveiroIndisponivel("o cofre do sistema guardou, mas devolveu outro valor")


def apagar(base: Path, chave: str) -> None:
    kr = _keyring()
    try:
        _com_limite(kr.delete_password, SERVICO, _nome(base, chave))
    except ChaveiroSemResposta as e:
        log.debug("chaveiro: nada para apagar (%s)", e)
