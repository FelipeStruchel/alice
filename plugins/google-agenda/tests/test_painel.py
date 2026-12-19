"""A tela Conectores pela alice-api, com o Google falso."""

from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo
from alice_google_agenda.config import SEGREDO_CLIENTE, SEGREDO_TOKEN, Estado
from alice_google_agenda.painel import Painel
from alice_no.proxy import PedidoInvalido, validar


@pytest.fixture
def api(tmp_path, monkeypatch, guarda, http):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    painel = Painel(tmp_path, guarda=guarda, http=http)
    c = TestClient(criar_app(n, conectores=[painel]), base_url="http://localhost:8766")
    yield c, painel, guarda
    painel.fechar()
    n.fechar()


def _registrar(guarda, painel):
    guarda.gravar(SEGREDO_CLIENTE, "seg", "")
    Estado(client_id="cid.apps").gravar(painel.ctx.pasta)


def test_situacoes(api):
    c, painel, guarda = api
    assert c.get("/api/conectores").json()[0]["situacao"] == "sem_cliente"
    r = c.post("/api/conectores/google-agenda/conexao")
    assert r.status_code == 409 and r.json()["codigo"] == "nao_configurado"
    _registrar(guarda, painel)
    assert c.get("/api/conectores/google-agenda").json()["situacao"] == "desconectado"


def test_conectar_pela_tela(api, google):
    c, painel, guarda = api
    _registrar(guarda, painel)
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
    assert e["atividade"][0]["texto"].startswith("Conectado à conta")
    assert "refresh-1" not in c.get("/api/conectores").text  # o token nunca sai pela API


def test_preferencias_e_desconectar(api, google):
    c, painel, guarda = api
    _registrar(guarda, painel)
    guarda.gravar(SEGREDO_TOKEN, "refresh-1", "")
    assert (
        c.put("/api/conectores/google-agenda/preferencias", json={"lembrete_minutos": 60}).json()["preferencias"][
            "lembrete_minutos"
        ]
        == 60
    )
    assert c.put("/api/conectores/google-agenda/preferencias", json={"lembrete_minutos": 7}).status_code == 422
    assert c.delete("/api/conectores/google-agenda").json() == {"google_confirmou": True}
    assert c.get("/api/conectores/google-agenda").json()["situacao"] == "desconectado"


def test_aprovar_convite_pelo_pc(api, google):
    from alice_google_agenda.agenda import NovoEvento
    from alice_google_agenda.config import Preferencias

    c, painel, guarda = api
    _registrar(guarda, painel)
    guarda.gravar(SEGREDO_TOKEN, "refresh-1", "")
    p = painel.ctx.pendentes.pedir_convite(
        NovoEvento("Revisão", "2026-12-27T09:00", convidados=["r@o.co"]), Preferencias()
    )
    assert c.get("/api/conectores/google-agenda").json()["pendentes"][0]["id"] == p["id"]
    r = c.post(f"/api/conectores/google-agenda/pedidos/{p['id']}/aprovar", json={"so_para_mim": True})
    assert r.json()["situacao"] == "so_para_mim"
    assert c.post(f"/api/conectores/google-agenda/pedidos/{p['id']}/recusar", json={}).status_code == 409
    assert c.post("/api/conectores/google-agenda/pedidos/nao-existe/aprovar", json={}).status_code == 404


def test_sem_plugin_a_lista_e_vazia(tmp_path):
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
