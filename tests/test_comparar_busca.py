import pytest

from alice.avaliacao import carregar_semente
from alice.comparar_busca import CacheDisco, comparar, estimar, main, texto_relatorio, tokens_estimados
from alice.vetorial import ErroServico, ServicoFalso
from alice.voyage import GRATIS_POR_MODELO, Ritmo, ServicoVoyage, Uso


class _Contado(ServicoFalso):
    """Falso com o `uso` que o relatório lê da Voyage."""

    def __init__(self, **kw):
        super().__init__(**kw)
        self.uso = {"voyage-4-lite": Uso(pedidos=2, tokens=1234)}


class _RerankQuebra(ServicoFalso):
    def rerank(self, pergunta, passagens):
        raise ErroServico("/rerank: HTTP 503")


def test_estimativa_fica_muito_abaixo_do_gratis():
    semente = carregar_semente()
    est = estimar(semente, ["local", "voyage-4-lite", "voyage-context-4"], ["sem", "local", "rerank-3"])
    assert set(est) == {"voyage-4-lite", "voyage-context-4", "rerank-3"}
    assert est["voyage-4-lite"]["pedidos"] == 3  # lembranças, 1ª pergunta sozinha, as outras juntas
    assert all(e["tokens"] < GRATIS_POR_MODELO / 100 for e in est.values())  # trava da rodada: 1%
    assert est["rerank-3"]["pedidos"] == len(semente["perguntas"])  # um por pergunta, para todos os embeddings
    assert tokens_estimados("abc") == 11


def test_compara_cada_embedding_com_cada_rerank_e_cada_texto_vai_uma_vez():
    semente = carregar_semente()
    a, b = _Contado(modelo="falso-a"), ServicoFalso(modelo="falso-b", dim=128)
    rr = ServicoFalso(modelo="rr")
    r = comparar(semente, {"a": a, "b": b}, {"sem": None, "rr": rr})
    assert [(x.embed, x.rerank) for x in r["linhas"]] == [("a", "sem"), ("a", "rr"), ("b", "sem"), ("b", "rr")]
    assert all(x.erro is None for x in r["linhas"])
    sem, com = r["linhas"][0], r["linhas"][1]
    assert sem.resumo["modos"] == ["palavras+vetor"] and com.resumo["modos"] == ["palavras+vetor+rerank"]
    assert com.resumo["positivas"] == 18 and 0 < com.mrr_candidatos <= 1
    # as lembranças ganharam vetor uma vez só, mesmo rodando com e sem rerank
    n = len(semente["lembrancas"])
    assert sum(q for nome, q in a.chamadas if nome == "embed") == n + len(semente["perguntas"])
    assert r["tempos"]["embed"]["a"]["textos_indexados"] == n
    assert r["tempos"]["rerank_ms"]["rr"] is not None
    assert r["uso_voyage"] == {"voyage-4-lite": {"pedidos": 2, "tokens": 1234, "esperas": 0}}
    texto = texto_relatorio(r)
    assert "a + rr" in texto and "1234 tokens em 2 pedidos" in texto


def test_rerank_que_falha_marca_a_combinacao_em_vez_de_medir_so_palavras():
    r = comparar(carregar_semente(), {"a": ServicoFalso()}, {"sem": None, "quebra": _RerankQuebra()})
    sem, quebra = r["linhas"]
    assert sem.erro is None
    assert quebra.erro and "503" in quebra.erro and "FALHOU" in texto_relatorio(r)


def test_sem_rodar_so_estima_e_nao_le_chave(capsys, monkeypatch):
    monkeypatch.delenv("VOYAGE_API_KEY", raising=False)
    monkeypatch.setenv("ALICE_HOME", "/nao/existe")
    assert main(["--embeds", "voyage-4", "--reranks", "rerank-3-lite"]) == 0
    saida = capsys.readouterr().out
    assert "voyage-4" in saida and "nada foi chamado" in saida


def test_lista_invalida_e_recusada(capsys):
    with pytest.raises(SystemExit, match="voyage-9"):
        main(["--embeds", "voyage-9"])


def test_rodar_sem_chave_da_voyage_para_com_codigo_2(capsys, monkeypatch, tmp_path):
    monkeypatch.delenv("VOYAGE_API_KEY", raising=False)
    monkeypatch.delenv("ALICE_VOYAGE_CHAVE_ARQUIVO", raising=False)
    monkeypatch.setenv("ALICE_HOME", str(tmp_path))
    assert main(["--rodar", "--embeds", "voyage-4-lite", "--reranks", "sem"]) == 2
    assert "sem chave da Voyage" in capsys.readouterr().err


def test_voyage_um_pedido_por_pergunta_no_rerank_e_o_cache_em_disco_retoma(tmp_path):
    import threading
    from http.server import HTTPServer

    from test_voyage import _Voyage

    _Voyage.pedidos, _Voyage.falhas = [], []
    srv = HTTPServer(("127.0.0.1", 0), _Voyage)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_port}"
    semente = carregar_semente()
    n_perguntas = len(semente["perguntas"])

    def rodar():
        ritmo = Ritmo()
        embeds = {
            "voyage-4-lite": ServicoVoyage("voyage-4-lite", chave="k", url=url, ritmo=ritmo),
            "voyage-context-4": ServicoVoyage("voyage-context-4", chave="k", url=url, ritmo=ritmo),
        }
        reranks = {"sem": None, "rerank-3": ServicoVoyage(None, modelo_rerank="rerank-3", chave="k", url=url)}
        return comparar(semente, embeds, reranks, cache=CacheDisco(tmp_path / "cache.json"))

    try:
        r = rodar()
        assert all(x.erro is None for x in r["linhas"]), [x.erro for x in r["linhas"]]
        caminhos = [p for p, _, _ in _Voyage.pedidos]
        # por embedding: lembranças num pedido, 1ª pergunta sozinha, as outras juntas
        assert caminhos.count("/v1/embeddings") == 3 and caminhos.count("/v1/contextualizedembeddings") == 3
        # rerank: um pedido por pergunta, servindo aos dois embeddings
        assert caminhos.count("/v1/rerank") == n_perguntas
        assert r["tempos"]["rerank_ms"]["rerank-3"] is not None
        assert r["tempos"]["embed"]["voyage-4-lite"]["textos_indexados"] == len(semente["lembrancas"])

        antes = len(_Voyage.pedidos)
        r2 = rodar()  # a mesma rodada de novo: tudo vem do disco
        assert len(_Voyage.pedidos) == antes
        assert [x.resumo for x in r2["linhas"]] == [x.resumo for x in r["linhas"]]
        assert r2["tempos"]["rerank_ms"] == r["tempos"]["rerank_ms"]  # os tempos medidos também ficam

        # outra semente no mesmo cache: os tempos não se misturam com os da primeira
        semente["perguntas"][0]["pergunta"] += " agora"
        r3 = rodar()
        assert r3["tempos"]["embed"]["voyage-4-lite"]["textos_indexados"] == 0  # todos já no cache
    finally:
        srv.shutdown()


def test_conjunto_dificil_carrega_e_mede_por_categoria():
    from alice.avaliacao import SEMENTE_PADRAO

    semente = carregar_semente(SEMENTE_PADRAO.with_name("semente-dificil.json"))
    cats = {p.get("categoria") for p in semente["perguntas"] if p["tipo"] == "positiva"}
    assert cats == {"contexto", "tempo", "distrator", "parafrase"}
    # as perguntas de contexto apontam para mensagens de conversas, que o contextualizado recebe juntas
    lemb = {e["id"]: e for e in semente["lembrancas"]}
    assert all(
        lemb[f].get("conversa") for p in semente["perguntas"] if p.get("categoria") == "contexto" for f in p["fontes"]
    )
    ctx = ServicoVoyage("voyage-context-4", chave="k", url="http://127.0.0.1:9", tentativas=1)  # porta fechada
    r = comparar(semente, {"falso": ServicoFalso(), "ctx-sem-rede": ctx}, {"sem": None})
    assert set(r["linhas"][0].por_categoria) == cats and r["linhas"][0].ouro_em_1 is not None
    assert ctx.conversa_de and len(set(ctx.conversa_de.values())) >= 10
    assert r["linhas"][1].erro  # sem rede: falha marcada, não medida como só palavras
    assert "MRR das positivas por categoria" in texto_relatorio(r)
