from datetime import UTC, datetime, timedelta

import pytest

from alice.grafo.custo import (
    PRECOS_PADRAO,
    CustoExcedido,
    Limites,
    Preco,
    SemPreco,
    TravaCusto,
    estimar,
    estimar_tokens,
    preco_do_modelo,
)
from alice.grafo.janelas import montar_janelas
from alice.sqlite_repo import RepositorioSQLite


def test_preco_da_tabela_do_ambiente_e_sem_preco():
    assert preco_do_modelo("gpt-6-luna", {}) == PRECOS_PADRAO["gpt-6-luna"]
    assert preco_do_modelo("qualquer", {"ALICE_GRAFO_PRECO": "0.2, 1"}) == Preco(0.2, 1.0)
    with pytest.raises(SemPreco):
        preco_do_modelo("modelo-novo", {})
    with pytest.raises(SemPreco):
        preco_do_modelo("x", {"ALICE_GRAFO_PRECO": "barato"})
    with pytest.raises(SemPreco):
        preco_do_modelo("x", {"ALICE_GRAFO_PRECO": "-1,1"})


def test_preco_anunciado_vale_a_partir_da_data():
    from datetime import datetime

    antes = preco_do_modelo("gemini-3.8-flash", {}, hoje=datetime(2026, 12, 31, 23, tzinfo=UTC))
    depois = preco_do_modelo("gemini-3.8-flash", {}, hoje=datetime(2027, 1, 1, 0, 1, tzinfo=UTC))
    assert (antes, depois) == (Preco(0.75, 3.75), Preco(1.50, 7.50))


def test_custo_e_tokens():
    assert Preco(1.0, 2.0).custo(1_000_000, 500_000) == pytest.approx(2.0)
    assert estimar_tokens("a" * 7) == 2
    assert estimar_tokens(0) == 0


def test_limites_do_ambiente():
    lim = Limites.do_ambiente(
        {"ALICE_GRAFO_LIMITE_USD": "0.1", "ALICE_GRAFO_LIMITE_DIA_USD": "0.3", "ALICE_GRAFO_MAX_CHAMADAS": "7"}
    )
    assert (lim.usd_execucao, lim.usd_dia, lim.chamadas_execucao) == (0.1, 0.3, 7)
    assert Limites.do_ambiente({}) == Limites()


def test_trava_barra_por_execucao_e_por_chamadas():
    t = TravaCusto(Preco(1.0, 1.0), "m", Limites(usd_execucao=0.01, usd_dia=1, chamadas_execucao=100))
    r = t.reservar(5000, 0)  # US$ 0,005
    t.concluir(r, tokens_saida=0, esquema_ok=True)
    t.reservar(4000, 0)  # 0,009 reservado no total: ainda cabe
    with pytest.raises(CustoExcedido, match="execução"):
        t.reservar(2000, 0)
    t2 = TravaCusto(Preco(0.0, 0.0), "m", Limites(chamadas_execucao=2))
    t2.reservar(1)
    t2.reservar(1)
    with pytest.raises(CustoExcedido, match="chamadas"):
        t2.reservar(1)


def test_trava_conta_o_dia_pelo_livro(tmp_path):
    repo = RepositorioSQLite(tmp_path / "m.db")
    repo.registrar_gasto(
        uso="grafo-extracao",
        modelo="m",
        chamadas=1,
        tokens_entrada=1,
        tokens_saida=1,
        usd=0.95,
        estimado=False,
        ref=None,
    )
    t = TravaCusto(Preco(1.0, 1.0), "m", Limites(usd_execucao=1, usd_dia=1.0), livro=repo)
    with pytest.raises(CustoExcedido, match="24 horas"):
        t.reservar(100_000, 0)  # US$ 0,10
    # gasto de mais de 24 horas atrás não conta
    amanha = datetime.now(UTC) + timedelta(hours=25)
    t2 = TravaCusto(Preco(1.0, 1.0), "m", Limites(usd_execucao=1, usd_dia=1.0), livro=repo, relogio=lambda: amanha)
    t2.reservar(100_000, 0)
    repo.fechar()


def test_limite_por_mes_conta_desde_o_dia_1():
    class Livro:
        gastos = [("2026-11-30T23:00:00+00:00", 4.0), ("2026-12-02T10:00:00+00:00", 4.95)]

        def gasto_desde(self, quando_iso: str, uso: str) -> float:
            return sum(u for q, u in self.gastos if q >= quando_iso)

    agora = datetime(2026, 12, 20, 15, 0, tzinfo=UTC)
    lim = Limites(usd_execucao=1, usd_dia=1.0, usd_mes=5.0)
    t = TravaCusto(Preco(1.0, 1.0), "m", lim, livro=Livro(), relogio=lambda: agora)  # type: ignore[arg-type]
    with pytest.raises(CustoExcedido, match="no mês"):
        t.reservar(100_000, 0)  # US$ 0,10 passa dos US$ 5 de dezembro (o gasto de novembro não conta)
    janeiro = datetime(2027, 1, 1, 0, 30, tzinfo=UTC)
    TravaCusto(Preco(1.0, 1.0), "m", lim, livro=Livro(), relogio=lambda: janeiro).reservar(100_000, 0)  # type: ignore[arg-type]
    assert Limites.do_ambiente({"ALICE_GRAFO_LIMITE_MES_USD": "12.5"}).usd_mes == 12.5


def test_fechar_janela_grava_real_ou_estimado(tmp_path):
    repo = RepositorioSQLite(tmp_path / "m.db")
    t = TravaCusto(Preco(1.0, 2.0), "m", livro=repo)
    r = t.reservar(1000, 100)
    t.concluir(r, tokens_saida=100, esquema_ok=True)
    assert t.fechar_janela("jn_1", real=(2000, 300)) == pytest.approx((2000 + 600) / 1e6)
    r = t.reservar(1000, 100)
    t.concluir(r, tokens_saida=50, esquema_ok=False)
    t.fechar_janela("jn_2", real=None)
    assert t.fechar_janela("jn_3") == 0.0  # sem chamadas, nada a gravar
    g = repo.gastos("grafo-extracao")
    assert [(x["ref"], x["estimado"], x["tokens_entrada"]) for x in g] == [("jn_2", 1, 1000), ("jn_1", 0, 2000)]
    assert t.taxa_esquema_valido() == 0.5
    assert repo.gasto_desde("2000-01-01", "grafo-extracao") == pytest.approx(t.gasto_execucao)
    repo.fechar()


def test_estimativa_usa_o_spike_ou_o_medido():
    eps = [
        {
            "id": f"e{i}",
            "origem": "c",
            "escopo": "p",
            "autor": "a",
            "ocorreu_em": f"2026-01-0{i + 1}T10:00:00+00:00",
            "texto": "x" * 350,
        }
        for i in range(3)
    ]
    js = montar_janelas(eps, fechar_abertas=True)
    e = estimar(js, Preco(1.0, 1.0))
    assert e.janelas == 3 and e.fonte_multiplicador == "spike da Ariadne"
    assert e.tokens_entrada > 50 * estimar_tokens(e.caracteres)
    medida = estimar(js, Preco(1.0, 1.0), usd_por_caractere_medido=1e-5, janelas_medidas=5)
    assert medida.usd == pytest.approx(e.caracteres * 1e-5)
    assert "livro" in medida.fonte_multiplicador
    assert "janelas" in e.resumo()
