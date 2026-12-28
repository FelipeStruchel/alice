"""O convite da agenda na fila de aprovação do núcleo (tela Aprovações), pela alice-api."""

import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.conectores import Painel, de_manifesto
from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo
from alice_google_agenda import manifesto
from alice_google_agenda.agenda import NovoEvento
from alice_no.proxy import CABECALHO_APARELHO

from .conftest import conectar


@pytest.fixture
def api(tmp_path, monkeypatch, conexoes, google):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    conectar(conexoes, google)
    n = Nucleo.abrir(tmp_path / "nucleo", ProvedorFalso("ok"))
    painel = Painel(de_manifesto(manifesto()), conexoes)
    c = TestClient(criar_app(n, conectores=[painel], whatsapp_em_fundo=False), base_url="http://localhost:8766")
    yield c, painel, n
    painel.fechar()
    n.fechar()


def _pedir(painel, convidados=("Rogério <rogerio@oficina.example>",), choque=None):
    x = painel._extras
    ev = x.agenda().criar(NovoEvento("Revisão do Corsa", "2026-12-27T09:00", local="Oficina do Rogério"))
    return x.pendentes_db.pedir_convite(ev, list(convidados), choque=choque)


def _pendentes(c):
    return c.get("/api/aprovacoes").json()["itens"]


def test_convite_entra_na_fila_e_sai_com_o_sim(api, google):
    c, painel, _ = api
    conv = _pedir(painel, choque=[{"titulo": "Dentista", "inicio": "x", "fim": "y"}])
    [p] = _pendentes(c)
    assert p["tipo"] == "convite" and p["destino"] == "Rogério" and p["origem"] == "pedido"
    d = p["dados"]
    assert (
        d["titulo"] == "Revisão do Corsa"
        and d["local"] == "Oficina do Rogério"
        and d["choque"][0]["titulo"] == "Dentista"
    )
    assert d["pessoas"] == [{"nome": "Rogério", "email": "rogerio@oficina.example"}]
    assert len(_pendentes(c)) == 1  # sincronizar de novo não duplica
    r = c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={}).json()
    assert r["estado"] == "feita" and r["dados"]["enviados"] == ["rogerio@oficina.example"]
    assert any(q.method == "PATCH" for q in google.pedidos)
    assert painel._extras.pendentes_db.obter(conv["id"])["situacao"] == "aprovado"


def test_no_celular_pede_a_digital(api):
    c, painel, _ = api
    _pedir(painel)
    [p] = _pendentes(c)
    cel = {CABECALHO_APARELHO: "Pixel"}
    assert c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={}, headers=cel).status_code == 403
    r = c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={"confirmado_com": "digital"}, headers=cel).json()
    assert r["estado"] == "feita" and r["aprovado_onde"] == "celular" and r["confirmado_com"] == "digital"


def test_nao_saiu_volta_para_pendentes_com_o_motivo(api, google):
    c, painel, _ = api
    _pedir(painel)
    [p] = _pendentes(c)
    google.token_aceito = "nenhum"  # o Google recusa o acesso
    r = c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={}).json()
    assert r["estado"] == "pendente" and r["dados"]["erro"] == "precisa_conectar_de_novo" and r["falha"]
    assert r["aprovado_em"] is None
    google.token_aceito = None
    google.refresh_valido = "refresh-1"
    r = c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={}).json()
    assert r["estado"] == "feita" and "erro" not in r["dados"] and r["falha"] is None


def test_evento_apagado_sai_da_fila(api, google):
    c, painel, _ = api
    conv = _pedir(painel)
    [p] = _pendentes(c)
    google.eventos.clear()
    r = c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={}).json()
    assert r["estado"] == "pendente" and r["dados"]["erro"] == "evento_sumiu"
    r = c.post(f"/api/aprovacoes/{p['id']}/tirar").json()
    assert r["estado"] == "cancelada" and "apagado" in r["nota"]
    assert painel._extras.pendentes_db.obter(conv["id"])["situacao"] == "recusado"
    assert c.post("/api/aprovacoes/nao-existe/tirar").status_code == 404


def test_recusar_na_fila_recusa_no_conector(api):
    c, painel, _ = api
    conv = _pedir(painel)
    [p] = _pendentes(c)
    r = c.post(f"/api/aprovacoes/{p['id']}/recusar", json={"motivo": "vou ligar"}).json()
    assert r["estado"] == "recusada" and r["motivo"] == "vou ligar"
    c2 = painel._extras.pendentes_db.obter(conv["id"])
    assert c2["situacao"] == "recusado" and c2["motivo"] == "vou ligar"


def test_resolvido_fora_do_app_acompanha(api):
    c, painel, _ = api
    conv = _pedir(painel)
    [p] = _pendentes(c)
    painel.recusar(conv["id"], "pelo terminal")
    assert _pendentes(c) == []
    r = c.get(f"/api/aprovacoes/{p['id']}").json()["pedido"]
    assert r["estado"] == "recusada"


def test_convite_de_uma_resposta_fica_ligado_a_conversa(api):
    c, painel, n = api
    conv_id = n.conversas.criar()["id"]
    pediu = False
    for _ in n.responder(conv_id, "marca a revisão com o Rogério e manda o convite"):
        if not pediu:
            _pedir(painel)  # o conector guardou o convite durante a resposta
            pediu = True
    [p] = _pendentes(c)
    assert p["conversa_origem"] == conv_id
