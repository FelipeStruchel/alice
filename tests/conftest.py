import pytest

_VARIAVEIS_DO_SERVICO = (
    "ALICE_SERVICO_URL",
    "ALICE_SERVICO_TOKEN_ARQUIVO",
    "ALICE_EMBED_MODO",
    "ALICE_RERANK_MODO",
    "ALICE_INSTRUCAO_CONSULTA",
    "ALICE_EMBED_MODELO",
)


@pytest.fixture(autouse=True)
def _sem_servico_real(monkeypatch):
    """Os testes nunca chamam o serviço da GPU, mesmo que o shell do PC tenha a configuração."""
    for v in _VARIAVEIS_DO_SERVICO:
        monkeypatch.delenv(v, raising=False)
