"""Contas do relay: entrar com o Google ou com código por e-mail, pedidos de acesso aprovados por quem cuida do
servidor, e o PC que só se liga ao relay com a conta aprovada."""

import time
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from nacl.signing import SigningKey

from alice_ponte.base64url import b64e
from alice_ponte.identidade import assinar_registro
from alice_relay import entrar
from alice_relay.app import criar_app
from alice_relay.banco import Banco
from alice_relay.config import Config
from alice_relay.email import EnviadorFalso
from alice_relay.push import PushFalso

URL = "http://127.0.0.1:8770"


class GoogleFalso:
    def __init__(self):
        self.perfis: dict[str, dict] = {}
        self.desafios: list[str] = []

    def endereco(self, pedido: str, desafio: str) -> str:
        self.desafios.append(desafio)
        return f"https://accounts.google.com/o/oauth2/v2/auth?state={pedido}"

    async def trocar(self, codigo: str, verificador: str) -> dict:
        assert entrar._desafio(verificador) == self.desafios[-1]
        if codigo not in self.perfis:
            raise RuntimeError("código desconhecido")
        return self.perfis[codigo]


@pytest.fixture
def relay(tmp_path):
    cfg = Config(url_publica=URL, banco=str(tmp_path / "relay.db"), administradores=["Dona@Exemplo.com"])
    banco = Banco(cfg.banco)
    google, email = GoogleFalso(), EnviadorFalso()
    cliente = TestClient(criar_app(cfg, banco, PushFalso(), google=google, email=email))
    with cliente:
        yield cliente, banco, google, email
    banco.fechar()


def _pelo_email(cliente, email, para, nome="Ana") -> dict:
    r = cliente.post("/v1/entrar/email", json={"email": para, "nome": nome, "maquina": "pc-ana", "sistema": "linux"})
    assert r.status_code == 200, r.text
    p = r.json()
    codigo = email.enviados[-1][1]
    r = cliente.post(
        "/v1/entrar/email/conferir", json={"pedido": p["pedido"], "segredo": p["segredo"], "codigo": codigo}
    )
    assert r.status_code == 200, r.text
    return r.json()


def _auth(sessao: str) -> dict:
    return {"Authorization": f"Bearer {sessao}"}


def test_saude_diz_quais_jeitos_de_entrar_estao_ligados(relay, tmp_path):
    cliente, *_ = relay
    assert cliente.get("/v1/saude").json()["entrar"] == {"google": True, "email": True}
    cfg = Config(url_publica=URL, banco=str(tmp_path / "outro.db"))
    with TestClient(criar_app(cfg, Banco(cfg.banco), PushFalso())) as c:
        assert c.get("/v1/saude").json()["entrar"] == {"google": False, "email": False}
        assert c.post("/v1/entrar/email", json={"email": "a@b.com"}).status_code == 503
        assert c.post("/v1/entrar/google", json={}).status_code == 503


def test_codigo_por_email_cria_conta_esperando_aprovacao(relay):
    cliente, banco, _, email = relay
    r = _pelo_email(cliente, email, "Ana@Exemplo.com")
    assert r["situacao"] == "entrou"
    conta = r["conta"]
    assert (conta["email"], conta["nome"], conta["metodo"], conta["situacao"], conta["admin"]) == (
        "ana@exemplo.com",
        "Ana",
        "email",
        "esperando",
        False,
    )
    assert email.enviados[-1][0] == "ana@exemplo.com"
    eu = cliente.get("/v1/conta", headers=_auth(r["sessao"])).json()
    assert eu["conta"]["situacao"] == "esperando" and eu["servidor"] == "127.0.0.1"
    # o código não fica guardado como veio
    linha = banco._um("SELECT codigo FROM entradas")
    assert linha["codigo"] is None or email.enviados[-1][1] not in linha["codigo"]


def test_codigo_errado_conta_tentativas_e_trava_cinco_minutos(relay):
    cliente, _, _, email = relay
    p = cliente.post("/v1/entrar/email", json={"email": "ana@exemplo.com"}).json()
    certo = email.enviados[-1][1]
    errado = "000000" if certo != "000000" else "111111"
    corpo = {"pedido": p["pedido"], "segredo": p["segredo"], "codigo": errado}
    for restam in (4, 3, 2, 1):
        r = cliente.post("/v1/entrar/email/conferir", json=corpo)
        assert r.status_code == 400 and r.json() == {"erro": "nao_confere", "restam": restam}
    r = cliente.post("/v1/entrar/email/conferir", json=corpo)
    assert r.status_code == 429 and r.json()["erro"] == "travado"
    assert r.json()["travado_ate"] >= time.time() + 290
    r = cliente.post("/v1/entrar/email/conferir", json={**corpo, "codigo": certo})
    assert r.status_code == 429  # nem o certo passa enquanto está travado


def test_mandar_de_novo_espera_45_segundos_e_troca_o_codigo(relay):
    cliente, banco, _, email = relay
    p = cliente.post("/v1/entrar/email", json={"email": "ana@exemplo.com"}).json()
    primeiro = email.enviados[-1][1]
    de_novo = {"email": "ana@exemplo.com", "pedido": p["pedido"], "segredo": p["segredo"]}
    r = cliente.post("/v1/entrar/email", json=de_novo)
    assert r.status_code == 429 and 0 < r.json()["reenviar_em_s"] <= 45
    banco.mudar_entrada(p["pedido"], enviado_em=int(time.time()) - 60)
    r = cliente.post("/v1/entrar/email", json=de_novo)
    assert r.status_code == 200 and r.json()["pedido"] == p["pedido"]
    segundo = email.enviados[-1][1]
    if segundo != primeiro:
        r = cliente.post("/v1/entrar/email/conferir", json={**p, "codigo": primeiro})
        assert r.json()["erro"] == "nao_confere"
    r = cliente.post(
        "/v1/entrar/email/conferir", json={"pedido": p["pedido"], "segredo": p["segredo"], "codigo": segundo}
    )
    assert r.status_code == 200


def test_codigo_vencido_e_falha_do_envio(relay, tmp_path):
    cliente, banco, _, email = relay
    p = cliente.post("/v1/entrar/email", json={"email": "ana@exemplo.com"}).json()
    banco.mudar_entrada(p["pedido"], codigo_expira_em=int(time.time()) - 1)
    r = cliente.post("/v1/entrar/email/conferir", json={**p, "codigo": email.enviados[-1][1]})
    assert r.status_code == 410 and r.json()["erro"] == "venceu"
    email.falhar = True
    r = cliente.post("/v1/entrar/email", json={"email": "bia@exemplo.com"})
    assert r.status_code == 502 and r.json()["erro"] == "envio"
    assert cliente.post("/v1/entrar/email", json={"email": "não é e-mail"}).status_code == 400


def test_google_entra_pelo_navegador_e_o_pc_recebe_a_sessao_uma_vez(relay):
    cliente, _, google, _ = relay
    p = cliente.post("/v1/entrar/google", json={"maquina": "acerola", "sistema": "linux", "nome": "F"}).json()
    assert p["endereco"] == f"{URL}/v1/entrar/google/ir/{p['pedido']}"
    ir = cliente.get(urlsplit(p["endereco"]).path, follow_redirects=False)
    assert ir.status_code == 302
    assert parse_qs(urlsplit(ir.headers["location"]).query)["state"] == [p["pedido"]]
    google.perfis["abc"] = {"sub": "g-1", "email": "dona@exemplo.com", "email_verified": True, "name": "Felipe"}
    volta = cliente.get(f"/v1/entrar/google/volta?state={p['pedido']}&code=abc")
    assert volta.status_code == 200 and "Pronto, você entrou" in volta.text and "dona@exemplo.com" in volta.text
    assert "script" not in volta.headers["content-security-policy"]
    r = cliente.post(f"/v1/entrar/{p['pedido']}/esperar", json={"segredo": p["segredo"]}).json()
    assert r["situacao"] == "entrou"
    assert r["conta"]["situacao"] == "aprovada" and r["conta"]["admin"] is True and r["conta"]["nome"] == "Felipe"
    again = cliente.post(f"/v1/entrar/{p['pedido']}/esperar", json={"segredo": p["segredo"]})
    assert again.status_code == 410
    # o link já usado não entra de novo
    assert "Não deu para entrar" in cliente.get(f"/v1/entrar/google/volta?state={p['pedido']}&code=abc").text


def test_google_recusado_volta_com_erro_e_segredo_errado_nao_ve_nada(relay):
    cliente, *_ = relay
    p = cliente.post("/v1/entrar/google", json={}).json()
    falso = cliente.post(f"/v1/entrar/{p['pedido']}/esperar", json={"segredo": "x" * 20})
    assert falso.status_code == 404
    volta = cliente.get(f"/v1/entrar/google/volta?state={p['pedido']}&error=access_denied")
    assert "Não deu para entrar" in volta.text
    r = cliente.post(f"/v1/entrar/{p['pedido']}/esperar", json={"segredo": p["segredo"]}).json()
    assert r == {"situacao": "erro", "erro": "recusou"}


def test_mesmo_email_pelo_google_e_pelo_codigo_e_a_mesma_conta(relay):
    cliente, _, google, email = relay
    a = _pelo_email(cliente, email, "ana@exemplo.com")
    p = cliente.post("/v1/entrar/google", json={}).json()
    cliente.get(urlsplit(p["endereco"]).path, follow_redirects=False)
    google.perfis["c"] = {"sub": "g-ana", "email": "ANA@exemplo.com", "email_verified": True, "name": "Ana R"}
    cliente.get(f"/v1/entrar/google/volta?state={p['pedido']}&code=c")
    b = cliente.post(f"/v1/entrar/{p['pedido']}/esperar", json={"segredo": p["segredo"]}).json()
    assert b["conta"]["id"] == a["conta"]["id"]


def test_pedidos_so_para_quem_cuida_do_servidor_e_aprovar_libera_o_pc(relay):
    cliente, banco, _, email = relay
    dona = _pelo_email(cliente, email, "dona@exemplo.com", nome="Felipe")
    ana = _pelo_email(cliente, email, "ana@exemplo.com")
    assert cliente.get("/v1/pedidos", headers=_auth(ana["sessao"])).status_code == 403
    lista = cliente.get("/v1/pedidos", headers=_auth(dona["sessao"])).json()
    assert [x["email"] for x in lista["esperando"]] == ["ana@exemplo.com"]
    assert lista["esperando"][0]["maquina"] == "pc-ana" and lista["esperando"][0]["sistema"] == "linux"
    assert [x["voce"] for x in lista["com_acesso"]] == [True]

    # registrar o PC: só com a conta aprovada
    chave = SigningKey.generate()
    no = {
        "nome": "pc-ana",
        "assinatura": b64e(bytes(chave.verify_key)),
        "prova": assinar_registro(chave, URL, "pc-ana"),
    }
    assert cliente.post("/v1/nos", json=no, headers=_auth(ana["sessao"])).status_code == 403
    r = cliente.post(f"/v1/pedidos/{ana['conta']['id']}/aprovar", headers=_auth(dona["sessao"]))
    assert r.json()["conta"]["situacao"] == "aprovada"
    r = cliente.post("/v1/nos", json=no, headers=_auth(ana["sessao"]))
    assert r.status_code == 201 and r.json()["conta_id"] == ana["conta"]["id"]
    # de novo com a mesma chave (reinstalou): o mesmo nó
    assert cliente.post("/v1/nos", json=no, headers=_auth(ana["sessao"])).json()["no_id"] == r.json()["no_id"]

    r = cliente.post(
        f"/v1/pedidos/{ana['conta']['id']}/recusar", json={"mensagem": "Fechado"}, headers=_auth(dona["sessao"])
    )
    assert r.json()["conta"]["situacao"] == "recusada" and r.json()["conta"]["mensagem"] == "Fechado"
    assert not banco.conta_aprovada(ana["conta"]["id"])
    eu = cliente.get("/v1/conta", headers=_auth(ana["sessao"])).json()["conta"]
    assert eu["situacao"] == "recusada" and eu["mensagem"] == "Fechado"
    assert cliente.post(f"/v1/pedidos/{dona['conta']['id']}/tirar", headers=_auth(dona["sessao"])).status_code == 400


def test_pc_ligado_por_convite_passa_para_a_conta_aprovada(relay):
    cliente, banco, _, email = relay
    chave = SigningKey.generate()
    no = {
        "nome": "acerola",
        "assinatura": b64e(bytes(chave.verify_key)),
        "prova": assinar_registro(chave, URL, "acerola"),
    }
    antigo = cliente.post("/v1/nos", json={**no, "convite": banco.criar_convite(None, 600)}).json()
    assert banco.conta_aprovada(antigo["conta_id"])  # contas de antes ficam aprovadas
    dona = _pelo_email(cliente, email, "dona@exemplo.com")
    r = cliente.post("/v1/nos", json=no, headers=_auth(dona["sessao"])).json()
    assert r == {"no_id": antigo["no_id"], "conta_id": dona["conta"]["id"]}


def test_sair_encerra_a_sessao(relay):
    cliente, _, _, email = relay
    a = _pelo_email(cliente, email, "ana@exemplo.com")
    assert cliente.post("/v1/conta/sair", headers=_auth(a["sessao"])).json() == {"ok": True}
    assert cliente.get("/v1/conta", headers=_auth(a["sessao"])).status_code == 401
