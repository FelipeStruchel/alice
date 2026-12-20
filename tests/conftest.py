import pytest
from keyring.backend import KeyringBackend

_VARIAVEIS_DO_SERVICO = (
    "ALICE_SERVICO_URL",
    "ALICE_SERVICO_TOKEN_ARQUIVO",
    "ALICE_EMBED_MODO",
    "ALICE_RERANK_MODO",
    "ALICE_INSTRUCAO_CONSULTA",
    "ALICE_EMBED_MODELO",
    # grafo (etapa 6): os testes nunca usam a chave nem o banco de verdade
    "ALICE_GRAFO",
    "ALICE_GRAFO_PROVEDOR",
    "ALICE_GRAFO_MODELO",
    "ALICE_GRAFO_CHAVE_ARQUIVO",
    "ALICE_GRAFO_PRECO",
    "ALICE_GRAFO_LIMITE_USD",
    "ALICE_GRAFO_LIMITE_DIA_USD",
    "ALICE_GRAFO_LIMITE_MES_USD",
    "ALICE_GRAFO_MAX_CHAMADAS",
    "ALICE_GRAFO_ORIGENS",
    "ALICE_GRAFO_API_KEY",
    "ALICE_GRAFO_URL_BASE",
    "ALICE_GRAFO_JSON",
    "ALICE_GRAFO_PENSAR",
    "ALICE_SEGREDOS",
    "GOOGLE_API_KEY",
    "OPENAI_API_KEY",
    "GEMINI_API_KEY",
    "DEEPSEEK_API_KEY",
)


@pytest.fixture(autouse=True)
def _sem_servico_real(monkeypatch):
    """Os testes nunca chamam o serviço da GPU, mesmo que o shell do PC tenha a configuração."""
    for v in _VARIAVEIS_DO_SERVICO:
        monkeypatch.delenv(v, raising=False)


class ChaveiroDeMemoria(KeyringBackend):
    """Cofre do sistema de mentira: os testes nunca tocam no Chaveiro, no Gerenciador de Credenciais nem no
    Secret Service de quem roda os testes."""

    priority = 1

    def __init__(self):
        super().__init__()
        self.guardado: dict[tuple[str, str], str] = {}

    def get_password(self, servico, usuario):
        return self.guardado.get((servico, usuario))

    def set_password(self, servico, usuario, senha):
        self.guardado[(servico, usuario)] = senha

    def delete_password(self, servico, usuario):
        self.guardado.pop((servico, usuario), None)


@pytest.fixture(autouse=True)
def chaveiro(monkeypatch):
    import keyring

    falso = ChaveiroDeMemoria()
    monkeypatch.setattr(keyring, "get_keyring", lambda: falso)
    monkeypatch.setattr(keyring, "get_password", falso.get_password)
    monkeypatch.setattr(keyring, "set_password", falso.set_password)
    monkeypatch.setattr(keyring, "delete_password", falso.delete_password)
    monkeypatch.delenv("ALICE_CHAVEIRO", raising=False)
    return falso


def deixar_privado(caminho) -> None:
    """Só o usuário lê (chmod 600 no Linux e no Mac; lista de acesso no Windows)."""
    from alice_sistema import arquivos

    arquivos.restringir(caminho)


def abrir_para_todos(caminho) -> None:
    """Outras contas do computador também leem (chmod 644; no Windows, o grupo Usuários ganha leitura)."""
    import os
    import subprocess
    import sys

    if sys.platform == "win32":
        subprocess.run(["icacls", str(caminho), "/grant", "*S-1-5-32-545:R"], check=True, capture_output=True)  # noqa: S603, S607
    else:
        os.chmod(caminho, 0o644)
