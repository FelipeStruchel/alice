import pytest

from conftest import abrir_para_todos, deixar_privado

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
    vazio = {"ALICE_HOME": str(tmp_path)}  # sem segredos.env
    arq = tmp_path / "chave"
    arq.write_text("sk-teste\n")
    abrir_para_todos(arq)
    with pytest.raises(ErroProvedor, match="outras contas"):
        ler_chave(PROVEDORES["openai"], {**vazio, "ALICE_GRAFO_CHAVE_ARQUIVO": str(arq)})
    deixar_privado(arq)
    assert ler_chave(PROVEDORES["openai"], {**vazio, "ALICE_GRAFO_CHAVE_ARQUIVO": str(arq)}) == "sk-teste"
    assert ler_chave(PROVEDORES["deepseek"], {**vazio, "DEEPSEEK_API_KEY": "ds"}) == "ds"
    assert ler_chave(PROVEDORES["gemini"], {**vazio, "GOOGLE_API_KEY": "g1", "GEMINI_API_KEY": "g2"}) == "g1"
    assert ler_chave(PROVEDORES["gemini"], {**vazio, "GEMINI_API_KEY": "g2"}) == "g2"
    with pytest.raises(ErroProvedor, match="sem chave") as e:
        ler_chave(PROVEDORES["openai"], vazio)
    assert "sk-" not in str(e.value)


def test_chave_no_segredos_env(tmp_path):
    seg = tmp_path / "segredos.env"
    seg.write_text("# chaves da Alice\nexport GOOGLE_API_KEY='do-arquivo'\nOUTRA=x\n")
    deixar_privado(seg)
    env = {"ALICE_HOME": str(tmp_path)}
    assert ler_chave(PROVEDORES["gemini"], env) == "do-arquivo"
    assert ler_chave(PROVEDORES["gemini"], {**env, "GEMINI_API_KEY": "do-ambiente"}) == "do-ambiente"
    abrir_para_todos(seg)
    with pytest.raises(ErroProvedor, match="outras contas"):
        ler_chave(PROVEDORES["gemini"], env)


def test_cria_clientes_sem_chamar_a_rede():
    c, p, m = criar_cliente("openai", env={"OPENAI_API_KEY": "sk-falsa", "ALICE_SEGREDOS": "/nao/existe"})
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
        assert type(c).__name__ == "GeminiContandoPensamento" and m == "gemini-3.8-flash"
        assert c.thinking_config.thinking_level.value == "LOW"  # o 3.8-flash recusa MINIMAL
        c, _, _ = criar_cliente("gemini", "gemini-2.5-flash-lite", env={"GEMINI_API_KEY": "x"})
        assert c.thinking_config.thinking_budget == 0
        with pytest.raises(ErroProvedor, match="PENSAR"):
            criar_cliente("gemini", env={"GEMINI_API_KEY": "x", "ALICE_GRAFO_PENSAR": "muito"})


def test_gemini_cobra_o_pensamento_como_saida():
    """O Gemini cobra os tokens de pensamento como saída; o cliente do Graphiti não os conta, o da Alice conta."""
    import asyncio
    from types import SimpleNamespace

    pytest.importorskip("google.genai")
    from pydantic import BaseModel

    from alice.grafo.provedores import criar_gemini

    class Resposta(BaseModel):
        ok: bool

    class Modelos:
        def __init__(self):
            self.pedidos = []

        async def generate_content(self, **kw):
            self.pedidos.append(kw)
            uso = SimpleNamespace(prompt_token_count=100, candidates_token_count=20, thoughts_token_count=30)
            return SimpleNamespace(text='{"ok": true}', usage_metadata=uso, candidates=[], prompt_feedback=None)

    modelos = Modelos()
    falso = SimpleNamespace(aio=SimpleNamespace(models=modelos))
    c = criar_gemini("x", "gemini-3.8-flash", {}, cliente_genai=falso)

    class Msg:
        def __init__(self, role, content):
            self.role, self.content = role, content

    r = asyncio.run(
        c.generate_response([Msg("system", "s"), Msg("user", "u")], response_model=Resposta, model="gemini-3.8-flash")
    )
    assert r == {"ok": True}
    uso = c.token_tracker.get_total_usage()
    assert (uso.input_tokens, uso.output_tokens) == (100, 50)
    assert modelos.pedidos[0]["model"] == "gemini-3.8-flash"


def test_openai_compativel_pede_url_modelo_e_preco():
    from alice.grafo.custo import SemPreco, preco_do_modelo

    env = {"ALICE_GRAFO_API_KEY": "k"}
    with pytest.raises(ErroProvedor, match="modelo"):
        criar_cliente("openai-compativel", env=env)
    with pytest.raises(ErroProvedor, match="URL_BASE"):
        criar_cliente("openai-compativel", "algum/modelo", env=env)
    env["ALICE_GRAFO_URL_BASE"] = "https://openrouter.ai/api/v1"
    c, p, m = criar_cliente("openai-compativel", "algum/modelo", env=env)
    assert type(c).__name__ == "OpenAIGenericClient" and c.structured_output_mode == "json_object"
    with pytest.raises(SemPreco):  # modelo fora da tabela: sem ALICE_GRAFO_PRECO a trava não deixa rodar
        preco_do_modelo(m, env)
