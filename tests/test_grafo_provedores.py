import os

import pytest

pytest.importorskip("graphiti_core")

from alice.grafo.provedores import PROVEDORES, ErroProvedor, criar_cliente, escolher, ler_chave  # noqa: E402


def test_escolha_padrao_e_falso_e_nao_gasta():
    p, m = escolher({})
    assert (p.nome, m) == ("falso", "falso")
    assert escolher({"ALICE_GRAFO_PROVEDOR": "DeepSeek"})[1] == "deepseek-flash"
    assert escolher({}, "openai", "outro-modelo")[1] == "outro-modelo"
    with pytest.raises(ErroProvedor):
        escolher({"ALICE_GRAFO_PROVEDOR": "inventado"})


def test_chave_por_arquivo_modo_600_ou_variavel(tmp_path):
    arq = tmp_path / "chave"
    arq.write_text("sk-teste\n")
    os.chmod(arq, 0o644)
    with pytest.raises(ErroProvedor, match="600"):
        ler_chave(PROVEDORES["openai"], {"ALICE_GRAFO_CHAVE_ARQUIVO": str(arq)})
    os.chmod(arq, 0o600)
    assert ler_chave(PROVEDORES["openai"], {"ALICE_GRAFO_CHAVE_ARQUIVO": str(arq)}) == "sk-teste"
    assert ler_chave(PROVEDORES["deepseek"], {"DEEPSEEK_API_KEY": "ds"}) == "ds"
    with pytest.raises(ErroProvedor, match="sem chave") as e:
        ler_chave(PROVEDORES["openai"], {})
    assert "sk-" not in str(e.value)


def test_cria_clientes_sem_chamar_a_rede():
    c, p, m = criar_cliente("openai", env={"OPENAI_API_KEY": "sk-falsa"})
    assert type(c).__name__ == "OpenAIClient" and m == "gpt-6-luna"
    c, p, m = criar_cliente("deepseek", env={"DEEPSEEK_API_KEY": "falsa"})
    assert type(c).__name__ == "OpenAIGenericClient" and c.structured_output_mode == "json_object"
    c, p, m = criar_cliente(env={})
    assert type(c).__name__ == "ClienteFalsoGrafo"


def test_gemini_sem_o_extra_explica_o_que_instalar():
    try:
        import google.genai  # noqa: F401
    except ImportError:
        with pytest.raises(ErroProvedor, match="grafo-gemini"):
            criar_cliente("gemini", env={"GEMINI_API_KEY": "x"})
    else:
        c, _, m = criar_cliente("gemini", env={"GEMINI_API_KEY": "x"})
        assert type(c).__name__ == "GeminiClient" and m == "gemini-2.5-flash-lite"
