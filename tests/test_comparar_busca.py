import pytest

from alice.avaliacao import carregar_semente
from alice.comparar_busca import comparar, estimar, main, texto_relatorio, tokens_estimados
from alice.vetorial import ErroServico, ServicoFalso
from alice.voyage import GRATIS_POR_MODELO, Uso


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
    assert est["voyage-4-lite"]["pedidos"] == 2 + len(semente["perguntas"])  # 42 lembranças de 32 em 32
    assert all(e["tokens"] < GRATIS_POR_MODELO / 100 for e in est.values())  # trava da rodada: 1%
    assert est["rerank-3"]["pedidos"] == 3 * len(semente["perguntas"])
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
