import base64
import hashlib
import json
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from alice_google_agenda.config import ESCOPO, SEGREDO_CLIENTE, SEGREDO_TOKEN, Estado
from alice_google_agenda.oauth import (
    AcessoRecusado,
    FluxoConexao,
    NaoConectado,
    NaoConfigurado,
    Tokens,
    ler_json_do_google,
    par_pkce,
    registrar_cliente,
    revogar,
    url_autorizacao,
)


def test_le_o_json_de_app_para_computador(guarda, pasta):
    c = ler_json_do_google(json.dumps({"installed": {"client_id": "id.apps", "client_secret": "s3"}}))
    registrar_cliente(c, guarda, pasta)
    assert guarda.ler(SEGREDO_CLIENTE) == "s3"
    est = Estado.ler(pasta)
    assert est.client_id == "id.apps"
    assert "s3" not in (pasta / "config.json").read_text()  # segredo só no cofre


@pytest.mark.parametrize(
    "texto",
    ["isto não é json", json.dumps({"web": {"client_id": "a", "client_secret": "b"}}), json.dumps({"installed": {}})],
)
def test_json_errado_e_recusado(texto):
    with pytest.raises(NaoConfigurado):
        ler_json_do_google(texto)


def test_pkce_s256():
    v, d = par_pkce()
    assert d == base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).rstrip(b"=").decode()
    assert 43 <= len(v) <= 128


def test_url_pede_so_o_escopo_da_agenda_com_pkce():
    from alice_google_agenda.oauth import ClienteOAuth

    u = url_autorizacao(ClienteOAuth("cid", "seg"), "http://127.0.0.1:5000/", "st", "desafio")
    q = {k: v[0] for k, v in parse_qs(urlsplit(u).query).items()}
    assert q["scope"] == ESCOPO and q["code_challenge_method"] == "S256" and q["access_type"] == "offline"
    assert q["state"] == "st" and q["redirect_uri"] == "http://127.0.0.1:5000/"
    assert "seg" not in u  # o segredo do cliente nunca vai na URL


def _volta(url: str, **q: str) -> httpx.Response:
    """O navegador voltando do Google para o servidor local."""
    with httpx.Client() as nav:
        return nav.get(url, params=q)


def test_conectar_de_ponta_a_ponta(registrado, pasta, http, google):
    fluxo = FluxoConexao(registrado, pasta, http, descobrir_conta=lambda t: "dono@exemplo.com")
    url = fluxo.iniciar()
    q = {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}
    assert fluxo.redirect_uri.startswith("http://127.0.0.1:")
    r = _volta(fluxo.redirect_uri, state=q["state"], code="codigo-bom")
    assert r.status_code == 200 and "conectado" in r.text
    res = fluxo.esperar(5)
    assert res.ok and res.conta == "dono@exemplo.com"
    assert registrado.ler(SEGREDO_TOKEN) == "refresh-1"
    est = Estado.ler(pasta)
    assert est.conta == "dono@exemplo.com" and est.conectado_em and not est.precisa_reconectar
    troca = parse_qs(google.pedidos[-1].content.decode())
    assert troca["code_verifier"][0] and troca["redirect_uri"][0] == fluxo.redirect_uri
    assert "refresh-1" not in (pasta / "config.json").read_text()


def test_volta_de_outro_pedido_nao_conecta(registrado, pasta, http, google):
    fluxo = FluxoConexao(registrado, pasta, http, validade_s=2)
    fluxo.iniciar()
    r = _volta(fluxo.redirect_uri, state="forjado", code="codigo-bom")
    assert "não reconhecido" in r.text
    assert registrado.ler(SEGREDO_TOKEN) is None and google.pedidos == []
    assert not fluxo.esperar(5).ok  # vence sozinho


def test_recusar_no_google(registrado, pasta, http):
    fluxo = FluxoConexao(registrado, pasta, http)
    url = fluxo.iniciar()
    st = parse_qs(urlsplit(url).query)["state"][0]
    _volta(fluxo.redirect_uri, state=st, error="access_denied")
    res = fluxo.esperar(5)
    assert not res.ok and "não aceitou" in res.erro
    assert registrado.ler(SEGREDO_TOKEN) is None


def test_permissao_desmarcada_nao_conecta(registrado, pasta, http, google):
    google.escopo_concedido = "openid"
    fluxo = FluxoConexao(registrado, pasta, http)
    st = parse_qs(urlsplit(fluxo.iniciar()).query)["state"][0]
    _volta(fluxo.redirect_uri, state=st, code="codigo-bom")
    res = fluxo.esperar(5)
    assert not res.ok and "permissão" in res.erro
    assert registrado.ler(SEGREDO_TOKEN) is None


def test_sem_cliente_registrado_nem_comeca(guarda, pasta, http):
    with pytest.raises(NaoConfigurado):
        FluxoConexao(guarda, pasta, http).iniciar()


def test_tokens_renovam_e_guardam_em_memoria(ctx, google):
    t = ctx.tokens
    agora = [1000.0]
    t._relogio = lambda: agora[0]
    a = t.access_token()
    assert t.access_token() == a and google.tokens_emitidos == 1
    agora[0] += 3600
    assert t.access_token() != a and google.tokens_emitidos == 2


def test_sem_conexao(registrado, pasta, http):
    with pytest.raises(NaoConectado):
        Tokens(registrado, pasta, http).access_token()


def test_acesso_revogado_pede_para_conectar_de_novo(ctx, google, pasta):
    google.refresh_valido = "outro"
    with pytest.raises(AcessoRecusado):
        ctx.tokens.access_token()
    assert Estado.ler(pasta).precisa_reconectar


def test_desconectar_revoga_e_apaga(ctx, google, pasta):
    assert revogar(ctx.guarda, pasta, ctx.http)
    assert google.revogados == ["refresh-1"]
    assert ctx.guarda.ler(SEGREDO_TOKEN) is None
    assert Estado.ler(pasta).conta == ""
