import pytest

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
