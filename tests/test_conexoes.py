import json
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from alice.conexoes import (
    AcessoRecusado,
    ClienteOAuth,
    Conexoes,
    GuardaMemoria,
    NaoConectado,
    NaoConfigurado,
    ler_json_do_google,
)
from alice.conexoes.falso import ESCOPO_AGENDA, GoogleFalso
from alice.conexoes.oauth import par_pkce


@pytest.fixture
def google():
    return GoogleFalso()


@pytest.fixture
def cx(tmp_path, google):
    c = Conexoes(tmp_path, guarda=GuardaMemoria(), http=google.cliente())
    c.registrar_cliente("google", ClienteOAuth("cid.apps", "segredo-do-cliente"))
    return c


def _volta(url: str, **q: str) -> httpx.Response:
    with httpx.Client() as nav:  # o navegador voltando do Google para o servidor local
        return nav.get(url, params=q)


def _conectar(cx, cid="google-agenda", **kw):
    f = cx.fluxo(cid, "google", ["calendar.events.owned"], **kw)
    url = f.iniciar()
    return f, {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}


def test_registrar_cliente_do_json(tmp_path):
    c = Conexoes(tmp_path, guarda=GuardaMemoria(), http=httpx.Client())
    c.registrar_cliente(
        "google", ler_json_do_google(json.dumps({"installed": {"client_id": "a", "client_secret": "b"}}))
    )
    assert c.cliente("google") == ClienteOAuth("a", "b")
    assert "b" not in (tmp_path / "conexoes" / "clientes.json").read_text()  # segredo só no cofre


@pytest.mark.parametrize(
    "texto",
    ["não é json", json.dumps({"web": {"client_id": "a", "client_secret": "b"}}), json.dumps({"installed": {}})],
)
def test_json_errado(texto):
    with pytest.raises(NaoConfigurado):
        ler_json_do_google(texto)


def test_sem_cliente_nao_comeca(tmp_path):
    with pytest.raises(NaoConfigurado):
        Conexoes(tmp_path, guarda=GuardaMemoria(), http=httpx.Client()).fluxo("x", "google", ["a"])


def test_pkce_e_url(cx):
    import base64
    import hashlib

    v, d = par_pkce()
    assert d == base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).rstrip(b"=").decode()
    f, q = _conectar(cx)
    assert q["scope"] == ESCOPO_AGENDA and q["code_challenge_method"] == "S256" and q["access_type"] == "offline"
    assert q["redirect_uri"] == f.redirect_uri and f.redirect_uri.startswith("http://127.0.0.1:")
    assert "segredo-do-cliente" not in json.dumps(q)
    f.cancelar()


def test_conectar_de_ponta_a_ponta(cx, google, tmp_path):
    f, q = _conectar(cx, descobrir_conta=lambda t: "dono@exemplo.com", titulo="Google Agenda")
    r = _volta(f.redirect_uri, state=q["state"], code="codigo-bom")
    assert r.status_code == 200 and "Conectado" in r.text
    res = f.esperar(5)
    assert res.ok and res.conta == "dono@exemplo.com"
    assert cx.guarda.ler("conexao:google-agenda") == "refresh-1"
    e = cx.estado("google-agenda")
    assert e.provedor == "google" and e.conta == "dono@exemplo.com" and e.escopos == [ESCOPO_AGENDA]
    assert "refresh-1" not in (tmp_path / "conexoes" / "google-agenda.json").read_text()
    assert cx.token("google-agenda") == "at-1"  # o token da conexão já serve, sem renovar


def test_volta_forjada_nao_conecta(cx, google):
    f, _ = _conectar(cx)
    assert "não reconhecido" in _volta(f.redirect_uri, state="forjado", code="codigo-bom").text
    assert google.pedidos == [] and not cx.conectada("google-agenda")
    f.cancelar()


def test_recusar_no_google(cx):
    f, q = _conectar(cx)
    _volta(f.redirect_uri, state=q["state"], error="access_denied")
    assert "não aceitou" in f.esperar(5).erro and not cx.conectada("google-agenda")


def test_permissao_desmarcada(cx, google):
    google.escopo_concedido = "openid"
    f, q = _conectar(cx)
    _volta(f.redirect_uri, state=q["state"], code="codigo-bom")
    assert "permissão" in f.esperar(5).erro and not cx.conectada("google-agenda")


def test_dois_conectores_mesmo_google_conexoes_separadas(cx, google):
    for cid in ("google-agenda", "google-contatos"):
        f, q = _conectar(cx, cid)
        _volta(f.redirect_uri, state=q["state"], code="codigo-bom")
        assert f.esperar(5).ok
    assert cx.conectada("google-agenda") and cx.conectada("google-contatos")
    cx.revogar("google-contatos")
    assert cx.conectada("google-agenda") and not cx.conectada("google-contatos")


def test_token_renova_e_fica_em_memoria(tmp_path, google):
    agora = [1000.0]
    cx = Conexoes(tmp_path, guarda=GuardaMemoria(), http=google.cliente(), relogio=lambda: agora[0])
    cx.registrar_cliente("google", ClienteOAuth("cid", "seg"))
    with pytest.raises(NaoConectado):
        cx.token("google-agenda")
    f, q = _conectar(cx)
    _volta(f.redirect_uri, state=q["state"], code="codigo-bom")
    f.esperar(5)
    assert cx.token("google-agenda") == "at-1" and google.tokens_emitidos == 1
    agora[0] += 3600
    assert cx.token("google-agenda") == "at-2"


def test_acesso_revogado_pede_reconectar(cx, google):
    f, q = _conectar(cx)
    _volta(f.redirect_uri, state=q["state"], code="codigo-bom")
    f.esperar(5)
    google.refresh_valido = "outro"
    with pytest.raises(AcessoRecusado):
        cx.token("google-agenda", forcar=True)
    assert cx.estado("google-agenda").precisa_reconectar


def test_desconectar_revoga_e_apaga(cx, google):
    f, q = _conectar(cx)
    _volta(f.redirect_uri, state=q["state"], code="codigo-bom")
    f.esperar(5)
    assert cx.revogar("google-agenda")
    assert google.revogados == ["refresh-1"] and not cx.conectada("google-agenda")
    assert cx.estado("google-agenda").provedor == ""


def test_cliente_proprio_guarda_o_da_alice_e_pede_reconectar(cx, google):
    f, q = _conectar(cx, titulo="Google Agenda")
    _volta(f.redirect_uri, state=q["state"], code="codigo-bom")
    assert f.esperar(5).ok
    assert cx.cliente_proprio("google") == {"proprio": False, "desde": None}

    cx.registrar_cliente("google", ClienteOAuth("meu.apps", "meu-segredo"), proprio=True)
    info = cx.cliente_proprio("google")
    assert info["proprio"] and info["desde"]
    assert cx.cliente("google") == ClienteOAuth("meu.apps", "meu-segredo")
    assert cx.estado("google-agenda").precisa_reconectar  # o refresh token era do cliente da Alice

    cx.voltar_para_o_da_alice("google")
    assert cx.cliente("google") == ClienteOAuth("cid.apps", "segredo-do-cliente")
    assert cx.cliente_proprio("google") == {"proprio": False, "desde": None}
    assert cx.guarda.ler("oauth-cliente-alice:google") is None


def test_cliente_proprio_sem_o_da_alice_volta_para_sem_cliente(tmp_path):
    c = Conexoes(tmp_path, guarda=GuardaMemoria(), http=httpx.Client())
    c.registrar_cliente("google", ClienteOAuth("meu.apps", "s"), proprio=True)
    c.voltar_para_o_da_alice("google")
    assert not c.tem_cliente("google")
