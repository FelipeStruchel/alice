"""Navegador da Alice ligado à fila: pedidos viram itens, o sim volta pelo canal de controle, login de passagem."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from alice.api import CABECALHO_APARELHO, criar_app
from alice.llm.falso import ProvedorFalso
from alice.navegador import ControleNavegador
from alice.nucleo import Nucleo
from alice_no import proxy

SENHA = "segredo-muito-unico-42"


def pedido(pid="n1", **kw):
    p = {
        "id": pid,
        "tipo": "confirmacao",
        "acao": "type",
        "aba": "t3",
        "dominio": "github.com",
        "url": "https://github.com/FelipeStruchel/alice/issues/new",
        "titulo": "New issue",
        "elemento": 'textbox "Title"',
        "efeito": 'Digitar em textbox "Title"',
        "motivo": "Site exige confirmação para escrever.",
        "valores": ["Ícone do app no celular"],
        "criado": "2026-12-19T15:02:11.000Z",
        "vence": "2099-12-19T15:12:11.000Z",
        "sensivel": False,
        "temImagem": True,
    }
    p.update(kw)
    return p


def login(pid="l1", **kw):
    base = dict(
        tipo="hand_off",
        acao="hand_off",
        handoff="login",
        dominio="www.amazon.com.br",
        url="https://www.amazon.com.br/ap/signin",
        efeito="Entrar na conta",
        motivo="Entrar na conta",
        valores=None,
        vence=None,
        campos=[
            {"chave": "usuario", "numero": 1, "rotulo": "E-mail ou celular"},
            {"chave": "senha", "numero": 2, "rotulo": "Senha"},
        ],
        enviar={"numero": 3, "rotulo": "Continuar"},
    )
    return pedido(pid, **{**base, **kw})


class GatewayFalso:
    """O canal de controle do alice-navegador, em memória."""

    def __init__(self):
        self.pendentes: dict[str, dict] = {}
        self.chamadas: list[tuple[str, str, str | None]] = []
        self.preenchidos: list[dict] = []
        self.parado = False
        self.config = {"modo": "cdp", "sites": {"github.com": "confirmar"}, "sempreBloqueados": ["nubank.com.br"]}
        self.resposta_preencher: dict = {"status": "ok", "desfecho": "entrou"}

    def __call__(self, req: httpx.Request) -> httpx.Response:
        assert req.headers["authorization"] == "Bearer tok"
        _, rota, *resto = req.url.path.split("/")
        nid = resto[0] if resto else None
        self.chamadas.append((req.method, rota, req.headers.get("x-quem")))
        corpo = json.loads(req.content) if req.content else None
        if req.method == "GET":
            if rota == "estado":
                return httpx.Response(
                    200, json={"parado": self.parado, "modo": "cdp", "pendentes": len(self.pendentes)}
                )
            if rota == "pendentes" and nid and resto[1:] == ["imagem"]:
                if nid not in self.pendentes:
                    return httpx.Response(404, json={})
                return httpx.Response(200, content=b"\xff\xd8foto", headers={"content-type": "image/jpeg"})
            if rota == "pendentes":
                return httpx.Response(200, json=list(self.pendentes.values()))
            if rota == "logins":
                return httpx.Response(
                    200, json=[{"dominio": "github.com", "desde": "2026-12-19", "ultimo": "2026-12-19"}]
                )
            if rota == "config":
                return httpx.Response(200, json=self.config)
        if rota == "confirmar":
            self.pendentes.pop(nid, None)
            return httpx.Response(200, json={"status": "ok", "aba": "t3"})
        if rota in ("negar", "devolvido", "janela"):
            ok = nid in self.pendentes
            if rota != "janela":
                self.pendentes.pop(nid, None)
            return httpx.Response(200, json={"ok": ok})
        if rota == "preencher":
            self.preenchidos.append(corpo)
            r = self.resposta_preencher
            if r.get("status") == "ok":
                self.pendentes.pop(nid, None)
                if r.get("proximo"):
                    self.pendentes[r["proximo"]["id"]] = r["proximo"]
            return httpx.Response(200 if r["status"] == "ok" else 409, json=r)
        if rota == "entrar":
            p = login("e1", dominio="amazon.com.br", url="https://" + corpo["url"].split("//")[-1])
            self.pendentes["e1"] = p
            return httpx.Response(200, json={"status": "aguardando_usuario", "id": "e1", "motivo": "entrar"})
        if rota == "config":
            if corpo.get("modo") not in (None, "cdp", "extensao"):
                return httpx.Response(400, json={"erro": "modo inválido"})
            self.config = {**self.config, **corpo}
            return httpx.Response(200, json=self.config)
        if rota in ("parar", "retomar"):
            self.parado = rota == "parar"
            return httpx.Response(200, json={"ok": True})
        return httpx.Response(404, json={})


@pytest.fixture
def nav(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    g = GatewayFalso()
    ctl = ControleNavegador("http://127.0.0.1:7421", "tok", cliente=httpx.Client(transport=httpx.MockTransport(g)))
    n.ligar_navegador(ctl)
    c = TestClient(criar_app(n, whatsapp_em_fundo=False), base_url="http://localhost:8766")
    yield c, n, g, tmp_path
    n.fechar()


def chegar(n, g, p):
    g.pendentes[p["id"]] = p
    n.navegador.processar({"tipo": "pedido", "pedido": p})


def test_acao_vira_item_e_o_sim_volta_pelo_controle(nav):
    c, n, g, _ = nav
    chegar(n, g, pedido())
    n.navegador.processar({"tipo": "pedido", "pedido": pedido()})  # repetido: não duplica
    [item] = c.get("/api/aprovacoes").json()["itens"]
    d = item["dados"]
    assert item["tipo"] == "navegador" and item["destino"] == "github.com"
    assert d["navegador_id"] == "n1" and d["valores"] == ["Ícone do app no celular"] and d["pedido"] == "confirmacao"
    assert item["vence_em"].startswith("2099-12-19")
    foto = c.get(f"/api/aprovacoes/{item['id']}/navegador/imagem").json()
    assert foto["tipo"] == "image/jpeg" and foto["dados"]
    r = c.post(f"/api/aprovacoes/{item['id']}/aprovar", json={})
    assert r.json()["estado"] == "feita"
    assert ("POST", "confirmar", "app-pc") in g.chamadas
    # o evento do navegador chega depois: não mexe no que já foi feito
    n.navegador.processar({"tipo": "resolvido", "id": "n1", "desfecho": "confirmado", "quem": "app-pc"})
    assert n.aprovacoes.obter(item["id"])["estado"] == "feita"


def test_recusar_nega_e_eventos_de_fora_fecham_o_item(nav):
    c, n, g, _ = nav
    chegar(n, g, pedido("a"))
    chegar(n, g, pedido("b"))
    chegar(n, g, pedido("c"))
    ids = {i["dados"]["navegador_id"]: i["id"] for i in c.get("/api/aprovacoes").json()["itens"]}
    c.post(f"/api/aprovacoes/{ids['a']}/recusar", json={})
    assert ("POST", "negar", "app-pc") in g.chamadas
    n.navegador.processar({"tipo": "resolvido", "id": "b", "desfecho": "vencido", "quem": "prazo"})
    n.navegador.processar(
        {"tipo": "resolvido", "id": "c", "desfecho": "cancelado", "motivo": "dominio_mudou", "dominioAtual": "x.net"}
    )
    b, cc = n.aprovacoes.obter(ids["b"]), n.aprovacoes.obter(ids["c"])
    assert b["estado"] == "vencida" and "Nada foi feito" in b["nota"]
    assert cc["estado"] == "cancelada" and cc["dados"]["dominio_atual"] == "x.net" and "x.net" in cc["nota"]
    assert c.post(f"/api/aprovacoes/{ids['b']}/reabrir").status_code == 409


def test_ressincronia_cancela_o_que_o_navegador_esqueceu(nav):
    _, n, g, _ = nav
    chegar(n, g, pedido("velho"))
    n.navegador.processar({"tipo": "pendentes", "pedidos": [pedido("novo")]})
    pend = n.aprovacoes.listar("pendentes")
    assert [p["dados"]["navegador_id"] for p in pend] == ["novo"]
    velho = n.aprovacoes.por_dado("navegador", "navegador_id", "velho")
    assert velho["estado"] == "cancelada" and "reiniciou" in velho["nota"]


def test_acao_sensivel_pede_digital_no_celular(nav):
    c, n, g, _ = nav
    chegar(n, g, pedido("s", acao="click", efeito='Clicar em button "Enviar"', sensivel=True, valores=None))
    pid = c.get("/api/aprovacoes").json()["itens"][0]["id"]
    cel = {CABECALHO_APARELHO: "Pixel"}
    assert c.post(f"/api/aprovacoes/{pid}/aprovar", json={}, headers=cel).status_code == 403
    r = c.post(f"/api/aprovacoes/{pid}/aprovar", json={"confirmado_com": "digital"}, headers=cel)
    assert r.json()["estado"] == "feita" and ("POST", "confirmar", "app-celular") in g.chamadas


def test_login_de_passagem_nunca_fica_gravado(nav):
    c, n, g, pasta = nav
    chegar(n, g, login())
    item = c.get("/api/aprovacoes").json()["itens"][0]
    assert item["vence_em"] is None and item["dados"]["campos"][1]["chave"] == "senha"
    url = f"/api/aprovacoes/{item['id']}/navegador/preencher"
    corpo = {"usuario": "felipe@exemplo.com", "senha": SENHA}
    # senha pelo celular pede a digital
    assert c.post(url, json=corpo, headers={CABECALHO_APARELHO: "Pixel"}).status_code == 403
    r = c.post(url, json=corpo).json()
    assert r["desfecho"] == "entrou" and r["pedido"]["estado"] == "feita"
    assert g.preenchidos == [{"valores": corpo, "enviar": True}]
    assert ("POST", "preencher", "app-pc") in g.chamadas
    n.fechar()
    for arq in pasta.rglob("*"):
        if arq.is_file():
            assert SENHA.encode() not in arq.read_bytes(), arq
    n.aprovacoes = None  # já fechado


def test_login_proximo_passo_e_dominio_trocado(nav):
    c, n, g, _ = nav
    chegar(n, g, login())
    pid = c.get("/api/aprovacoes").json()["itens"][0]["id"]
    codigo = login("l2", campos=[{"chave": "codigo", "numero": 1, "rotulo": "Código"}])
    g.resposta_preencher = {"status": "ok", "desfecho": "proximo_passo", "proximo": codigo}
    r = c.post(f"/api/aprovacoes/{pid}/navegador/preencher", json={"senha": SENHA}).json()
    assert r["desfecho"] == "proximo_passo" and r["proximo"]["dados"]["campos"][0]["chave"] == "codigo"
    n.navegador.processar({"tipo": "pedido", "pedido": codigo})  # o evento chega depois: não duplica
    assert len(n.aprovacoes.listar("pendentes")) == 1
    g.resposta_preencher = {
        "status": "erro",
        "erro": "dominio_mudou",
        "mensagem": "x",
        "dominioAtual": "amazon-conta-segura.net",
    }
    pid2 = r["proximo"]["id"]
    r = c.post(f"/api/aprovacoes/{pid2}/navegador/preencher", json={"codigo": "482913", "confirmado_com": "pin"})
    assert r.status_code == 200
    assert r.json()["desfecho"] == "dominio_mudou" and r.json()["pedido"]["estado"] == "cancelada"
    assert r.json()["pedido"]["dados"]["dominio_atual"] == "amazon-conta-segura.net"
    g.resposta_preencher = {"status": "erro", "erro": "campos_mudaram", "mensagem": "x"}
    chegar(n, g, login("l3"))
    pid3 = n.aprovacoes.por_dado("navegador", "navegador_id", "l3")["id"]
    r = c.post(f"/api/aprovacoes/{pid3}/navegador/preencher", json={"usuario": "a@b.c"})
    assert r.status_code == 409 and "janela" in r.json()["detail"]
    assert c.post(f"/api/aprovacoes/{pid3}/navegador/janela").json() == {"ok": True}


def test_painel_entrar_config_e_parar(nav):
    c, n, g, _ = nav
    r = c.get("/api/navegador").json()
    assert r["online"] is True and r["logins"][0]["dominio"] == "github.com" and r["config"]["modo"] == "cdp"
    item = c.post("/api/navegador/entrar", json={"url": "amazon.com.br"}).json()
    assert item["tipo"] == "navegador" and item["dados"]["handoff"] == "login"
    assert (
        c.put("/api/navegador/config", json={"sites": {"wikipedia.org": "livre", "github.com": None}}).status_code
        == 200
    )
    assert g.config["sites"] == {"wikipedia.org": "livre", "github.com": None}
    assert c.put("/api/navegador/config", json={"modo": "outro"}).status_code == 422
    assert c.post("/api/navegador/parar").json()["parado"] is True
    assert c.post("/api/navegador/retomar").json()["parado"] is False


def test_sem_navegador_e_navegador_fora(tmp_path):
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    c = TestClient(criar_app(n), base_url="http://localhost:8766")
    assert c.get("/api/navegador").json() == {"instalado": False}
    assert c.post("/api/navegador/parar").status_code == 409

    def fora(_req):
        raise httpx.ConnectError("recusado")

    n.ligar_navegador(
        ControleNavegador("http://127.0.0.1:1", "t", cliente=httpx.Client(transport=httpx.MockTransport(fora)))
    )
    assert c.get("/api/navegador").json()["online"] is False
    assert c.post("/api/navegador/parar").status_code == 503
    n.fechar()


def test_config_lida_da_pasta_do_navegador(tmp_path):
    assert ControleNavegador.do_config(tmp_path) is None
    (tmp_path / "admin.token").write_text("abc\n")
    (tmp_path / "config.json").write_text('{"controle": 7555}')
    ctl = ControleNavegador.do_config(tmp_path)
    assert ctl.url == "http://127.0.0.1:7555"


def test_no_repassa_navegador_ao_celular_menos_a_configuracao():
    for ok in (
        "/api/navegador",
        "/api/navegador/parar",
        "/api/navegador/entrar",
        "/api/aprovacoes/abc/navegador/imagem",
        "/api/aprovacoes/abc/navegador/preencher",
    ):
        proxy.validar({"metodo": "POST", "caminho": ok})
    with pytest.raises(proxy.PedidoInvalido):
        proxy.validar({"metodo": "PUT", "caminho": "/api/navegador/config"})


def test_eventos_lidos_do_sse():
    import threading

    corpo = (
        'event: pendentes\ndata: {"tipo": "pendentes", "pedidos": []}\n\n'
        ": ok\n\n"
        "data: nao-e-json\n\n"
        'event: parado\ndata: {"tipo": "parado"}\n\n'
    )
    t = httpx.MockTransport(lambda r: httpx.Response(200, content=corpo.encode()))
    ctl = ControleNavegador("http://127.0.0.1:7421", "tok", cliente=httpx.Client(transport=t))
    assert [e["tipo"] for e in ctl.eventos(threading.Event())] == ["pendentes", "parado"]
