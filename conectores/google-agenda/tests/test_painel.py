"""A tela Conectores pela alice-api, com o painel genérico do núcleo e o Google falso."""

from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.conectores import Painel, de_manifesto
from alice.conexoes import Conexoes, GuardaMemoria
from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo
from alice_google_agenda import manifesto
from alice_no.proxy import PedidoInvalido, validar

from .conftest import conectar


@pytest.fixture
def api(tmp_path, monkeypatch, conexoes):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    painel = Painel(de_manifesto(manifesto()), conexoes)
    c = TestClient(criar_app(n, conectores=[painel]), base_url="http://localhost:8766")
    yield c, painel
    painel.fechar()
    n.fechar()


def test_sem_cliente_registrado(tmp_path, google):
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    painel = Painel(de_manifesto(manifesto()), Conexoes(tmp_path, guarda=GuardaMemoria(), http=google.cliente()))
    c = TestClient(criar_app(n, conectores=[painel]), base_url="http://localhost:8766")
    # Sem app de login (cópia montada do código), a Agenda some da lista; o detalhe ainda responde.
    assert c.get("/api/conectores").json() == []
    assert c.get("/api/conectores/google-agenda").json()["situacao"] == "sem_cliente"
    r = c.post("/api/conectores/google-agenda/conexao")
    assert r.status_code == 409 and r.json()["codigo"] == "nao_configurado"
    painel.fechar()
    n.fechar()


def test_app_oficial_vem_com_a_versao(tmp_path, google, monkeypatch):
    oficial = tmp_path / "oficial.json"
    oficial.write_text('{"google": {"client_id": "oficial.apps", "client_secret": "s", "verificado": false}}')
    monkeypatch.setenv("ALICE_CLIENTE_OFICIAL", str(oficial))
    conexoes = Conexoes(tmp_path, guarda=GuardaMemoria(), http=google.cliente())
    painel = Painel(de_manifesto(manifesto()), conexoes)
    e = painel.estado()
    assert e["situacao"] == "desconectado" and e["aviso_nao_verificado"] is True
    assert conexoes.cliente("google").client_id == "oficial.apps"
    oficial.write_text('{"google": {"client_id": "oficial.apps", "client_secret": "s", "verificado": true}}')
    assert painel.estado()["aviso_nao_verificado"] is False
    # o app próprio do modo avançado vale antes do oficial, e com ele não há o aviso
    from alice.conexoes import ClienteOAuth

    conexoes.registrar_cliente("google", ClienteOAuth("meu.apps", "x"))
    assert conexoes.cliente("google").client_id == "meu.apps" and painel.estado()["aviso_nao_verificado"] is False
    painel.fechar()


def test_conectar_pela_tela(api, google):
    c, painel = api
    assert c.get("/api/conectores/google-agenda").json()["situacao"] == "desconectado"
    r = c.post("/api/conectores/google-agenda/conexao")
    assert r.status_code == 201
    st = parse_qs(urlsplit(r.json()["url"]).query)["state"][0]
    assert c.get("/api/conectores/google-agenda/conexao").json()["fase"] == "aguardando"
    with httpx.Client() as nav:
        nav.get(painel._fluxo.redirect_uri, params={"state": st, "code": "codigo-bom"})
    painel._fluxo.esperar(5)
    assert c.get("/api/conectores/google-agenda/conexao").json() == {"fase": "conectado", "conta": "dono@exemplo.com"}
    e = c.get("/api/conectores/google-agenda").json()
    assert e["situacao"] == "conectado" and e["conta"] == "dono@exemplo.com"
    assert e["atividade"][0]["texto"] == "Conectado à conta dono@exemplo.com. Nenhum evento hoje."
    assert "refresh-1" not in c.get("/api/conectores").text  # o token nunca sai pela API


def test_preferencias_e_desconectar(api, conexoes, google):
    c, _ = api
    conectar(conexoes, google)
    assert c.get("/api/conectores/google-agenda").json()["lembretes_possiveis"] == [10, 30, 60, 1440]
    r = c.put("/api/conectores/google-agenda/preferencias", json={"lembrete_minutos": 60})
    assert r.json()["preferencias"]["lembrete_minutos"] == 60
    assert c.put("/api/conectores/google-agenda/preferencias", json={"lembrete_minutos": 7}).status_code == 422
    assert c.delete("/api/conectores/google-agenda").json() == {"servico_confirmou": True}
    e = c.get("/api/conectores/google-agenda").json()
    assert e["situacao"] == "desconectado" and e["atividade"][0]["texto"].startswith("Desconectado")


def test_reconectar_quando_o_google_recusa(api, conexoes, google):
    c, _ = api
    conectar(conexoes, google)
    google.refresh_valido = "outro"
    with pytest.raises(Exception):  # noqa: B017 (qualquer erro de acesso serve aqui)
        conexoes.token("google-agenda")
    assert c.get("/api/conectores/google-agenda").json()["situacao"] == "reconectar"


def test_aprovar_convite_pelo_pc(api, conexoes, google):
    c, painel = api
    conectar(conexoes, google)
    x = painel._extras
    ev = x.agenda().criar(
        __import__("alice_google_agenda.agenda", fromlist=["NovoEvento"]).NovoEvento("Revisão", "2026-12-27T09:00")
    )
    p = x.pendentes_db.pedir_convite(ev, ["r@o.co"])
    assert c.get("/api/conectores/google-agenda").json()["pendentes"][0]["id"] == p["id"]
    assert c.post(f"/api/conectores/google-agenda/pedidos/{p['id']}/aprovar").json()["situacao"] == "aprovado"
    assert c.post(f"/api/conectores/google-agenda/pedidos/{p['id']}/recusar", json={}).status_code == 409
    assert c.post("/api/conectores/google-agenda/pedidos/nao-existe/aprovar").status_code == 404


def test_sem_conector_a_lista_e_vazia(tmp_path):
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    c = TestClient(criar_app(n), base_url="http://localhost:8766")
    assert c.get("/api/conectores").json() == []
    assert c.get("/api/conectores/google-agenda").status_code == 404
    n.fechar()


@pytest.mark.parametrize(
    ("caminho", "passa"),
    [
        ("/api/conectores", True),
        ("/api/conectores/google-agenda", True),
        ("/api/conectores/google-agenda/preferencias", True),
        ("/api/conectores/google-agenda/conexao", False),  # conectar é só no PC
        ("/api/conectores/google-agenda/pedidos/x/aprovar", False),  # aprovar convite também
    ],
)
def test_o_celular_so_alcanca_o_que_pode(caminho, passa):
    if passa:
        validar({"metodo": "GET", "caminho": caminho})
    else:
        with pytest.raises(PedidoInvalido):
            validar({"metodo": "POST", "caminho": caminho})
