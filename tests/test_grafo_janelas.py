from datetime import UTC, datetime, timedelta

from alice.grafo.janelas import janela_id, montar_janelas

T = datetime(2026, 12, 18, 10, 0, tzinfo=UTC)


def ep(i, minutos, texto="oi", origem="conversa", escopo="pessoal", autor="felipe"):
    return {
        "id": f"ep_{i}",
        "origem": origem,
        "escopo": escopo,
        "autor": autor,
        "ocorreu_em": (T + timedelta(minutes=minutos)).isoformat(),
        "texto": texto,
    }


def test_silencio_maior_que_a_lacuna_separa_janelas():
    eps = [ep(1, 0), ep(2, 10), ep(3, 25), ep(4, 120), ep(5, 130)]
    js = montar_janelas(eps, agora=T + timedelta(days=1))
    assert [j.episodio_ids for j in js] == [("ep_1", "ep_2", "ep_3"), ("ep_4", "ep_5")]
    assert js[0].texto.splitlines()[0] == "[2026-12-18 10:00 UTC] felipe: oi"


def test_janela_aberta_espera_a_conversa_acabar():
    eps = [ep(1, 0), ep(2, 10)]
    assert montar_janelas(eps, agora=T + timedelta(minutes=20)) == []
    assert len(montar_janelas(eps, agora=T + timedelta(minutes=20), fechar_abertas=True)) == 1
    assert len(montar_janelas(eps, agora=T + timedelta(minutes=41))) == 1


def test_conversas_diferentes_nao_se_misturam_e_saem_em_ordem_de_tempo():
    eps = [ep(1, 60, origem="whatsapp"), ep(2, 0), ep(3, 5, escopo="frente:negocio")]
    js = montar_janelas(eps, agora=T + timedelta(days=1))
    assert [j.conversa for j in js] == ["conversa/pessoal", "conversa/frente:negocio", "whatsapp/pessoal"]


def test_tamanho_maximo_corta_a_janela():
    eps = [ep(i, i, texto="x" * 100) for i in range(10)]
    js = montar_janelas(eps, agora=T + timedelta(days=1), max_caracteres=400)
    assert all(j.caracteres <= 400 for j in js)
    assert sum(len(j.episodio_ids) for j in js) == 10
    js = montar_janelas(eps, agora=T + timedelta(days=1), max_episodios=3)
    assert [len(j.episodio_ids) for j in js] == [3, 3, 3, 1]


def test_id_da_janela_depende_so_dos_episodios():
    assert janela_id(["b", "a"]) == janela_id(["a", "b"]) != janela_id(["a"])
    js1 = montar_janelas([ep(1, 0), ep(2, 1)], fechar_abertas=True)
    js2 = montar_janelas([ep(2, 1), ep(1, 0)], fechar_abertas=True)
    assert js1[0].id == js2[0].id


def test_quebras_de_linha_do_episodio_nao_quebram_o_formato():
    js = montar_janelas([ep(1, 0, texto="linha 1\nlinha 2")], fechar_abertas=True)
    assert js[0].texto == "[2026-12-18 10:00 UTC] felipe: linha 1 linha 2"
