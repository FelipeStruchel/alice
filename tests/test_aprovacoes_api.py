"""Rotas da fila de aprovação e do WhatsApp, o repasse do nó e o contrato HTTP do worker."""

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.llm.falso import ProvedorFalso
from alice.mcp_server import propor_rascunho
from alice.nucleo import Nucleo
from alice.whatsapp import WorkerFalso, WorkerHttp, WorkerIndisponivel
from alice_no import proxy


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"), llm_sintese=ProvedorFalso("Consigo sim, levo o pavê!"))
    worker = WorkerFalso()
    n.ligar_whatsapp(worker, tmp_path)
    c = TestClient(criar_app(n, whatsapp_em_fundo=False), base_url="http://localhost:8766")
    yield c, n, worker, tmp_path
    n.fechar()


def chegar(n, worker, conversa="marina", texto="Consegue levar a sobremesa?", **kw):
    kw.setdefault("nome", "Marina")
    kw.setdefault("autor", "Marina")
    worker.chegar(conversa, texto, **kw)
    n.whatsapp.sincronizar()


def test_sem_whatsapp_a_barra_fica_como_aprovada(tmp_path):
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    c = TestClient(criar_app(n), base_url="http://localhost:8766")
    assert c.get("/api/aprovacoes/resumo").json()["ativo"] is False
    assert c.get("/api/whatsapp").json()["configurado"] is False
    assert c.post("/api/whatsapp/pausar", json={}).status_code == 409
    n.fechar()


def test_fluxo_pelo_pc(api):
    c, n, worker, _ = api
    chegar(n, worker, texto="oi")
    r = c.patch("/api/whatsapp/conversas/marina", json={"memoria": True})
    assert r.json()["memoria"] is True and r.json()["sugerir"] is True
    chegar(n, worker)
    resumo = c.get("/api/aprovacoes/resumo").json()
    assert resumo.pop("mexendo", None) is None
    assert resumo.pop("pc_inteiro", {"ligado": False})["ligado"] is False
    assert resumo == {
        "ativo": True,
        "pendentes": 1,
        "whatsapp": {"configurado": True, "conexao": "conectado", "pausado": False},
    }
    lista = c.get("/api/aprovacoes").json()
    [p] = lista["itens"]
    assert p["frentes"] == [] and "aprovacao" not in p and lista["pendentes"] == 1
    det = c.get(f"/api/aprovacoes/{p['id']}").json()
    assert det["conversa"]["nome"] == "Marina" and [m["texto"] for m in det["mensagens"]] == [
        "Consegue levar a sobremesa?"
    ]
    # trocar ou somar a frente do trecho
    r = c.put(f"/api/aprovacoes/{p['id']}/frentes", json={"nova": "Natal 2026"})
    assert [f["nome"] for f in r.json()["frentes"]] == ["Natal 2026"]
    assert c.get("/api/whatsapp/conversas").json()[0]["frentes"][0]["trechos"] == 1
    r = c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={"texto": "Levo sim!"})
    assert r.json()["estado"] == "enviada" and r.json()["editado"] is True and r.json()["aprovado_onde"] == "pc"
    assert worker.enviados[0]["texto"] == "Levo sim!"
    assert c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={}).status_code == 409
    assert c.get("/api/aprovacoes?aba=aprovadas").json()["itens"][0]["id"] == p["id"]
    assert c.get("/api/whatsapp").json()["hoje"]["enviadas"] == 1


def test_ver_trechos_de_uma_conversa_numa_frente(api):
    c, n, worker, _ = api
    chegar(n, worker, texto="oi")
    c.patch("/api/whatsapp/conversas/marina", json={"memoria": True})
    chegar(n, worker)
    p = c.get("/api/aprovacoes").json()["itens"][0]
    fid = c.put(f"/api/aprovacoes/{p['id']}/frentes", json={"nova": "Natal 2026"}).json()["frentes"][0]["id"]
    base = f"/api/whatsapp/conversas/marina/frentes/{fid}"
    r = c.get(base).json()
    assert r["conversa"]["nome"] == "Marina" and r["frente"]["nome"] == "Natal 2026" and r["total"] == 1
    assert r["frente"]["inicial"] and r["frente"]["cor"] and r["frentes"][0]["cor"] == r["frente"]["cor"]
    [t] = r["trechos"]
    assert (t["texto"], t["de_mim"], t["outras"]) == ("Consegue levar a sobremesa?", False, [])
    # tirar e desfazer são ele mesmo agindo: nada vai para a fila
    pendentes = c.get("/api/aprovacoes/resumo").json()["pendentes"]
    assert c.delete(f"{base}/trechos/{t['id']}").json() == {"ok": True}
    assert c.get(base).json()["total"] == 0
    assert c.get("/api/whatsapp/conversas").json()[0]["frentes"] == []
    assert c.post(f"{base}/trechos/{t['id']}").json() == {"ok": True}
    assert c.get(base).json()["trechos"][0]["id"] == t["id"]
    assert c.get("/api/aprovacoes/resumo").json()["pendentes"] == pendentes
    # só mensagem guardada desta conversa volta; frente e conversa que não existem dão 404
    assert c.post(f"{base}/trechos/nao-existe").status_code == 404
    assert c.get("/api/whatsapp/conversas/marina/frentes/nao-existe").status_code == 404
    assert c.get(f"/api/whatsapp/conversas/ninguem/frentes/{fid}").status_code == 404
    # frente finalizada fica só para consulta
    n.frentes._x("UPDATE frente SET status='finalizada' WHERE id=?", (fid,))
    assert c.get(base).json()["frente"]["status"] == "finalizada"
    assert c.delete(f"{base}/trechos/{t['id']}").status_code == 409
    assert c.get(base).json()["total"] == 1


def test_celular_registra_onde_e_exige_digital(api):
    c, n, worker, _ = api
    chegar(n, worker, texto="oi")
    c.patch("/api/whatsapp/conversas/marina", json={"memoria": True})
    chegar(n, worker)
    pid = c.get("/api/aprovacoes").json()["itens"][0]["id"]
    cab = {"X-Alice-Aparelho": "Pixel%20do%20Felipe"}
    assert c.post(f"/api/aprovacoes/{pid}/aprovar", json={}, headers=cab).status_code == 403
    r = c.post(f"/api/aprovacoes/{pid}/aprovar", json={"confirmado_com": "digital"}, headers=cab).json()
    assert (r["aprovado_onde"], r["aparelho"], r["confirmado_com"]) == ("celular", "Pixel do Felipe", "digital")


def test_recusar_reabrir_outra_versao_e_esquecer(api):
    c, n, worker, _ = api
    chegar(n, worker, texto="oi")
    c.patch("/api/whatsapp/conversas/marina", json={"memoria": True})
    chegar(n, worker)
    pid = c.get("/api/aprovacoes").json()["itens"][0]["id"]
    assert c.post(f"/api/aprovacoes/{pid}/recusar", json={"motivo": "não vou"}).json()["motivo"] == "não vou"
    assert c.get("/api/aprovacoes?aba=recusadas").json()["itens"][0]["id"] == pid
    assert c.post(f"/api/aprovacoes/{pid}/reabrir").json()["estado"] == "pendente"
    r = c.post(f"/api/aprovacoes/{pid}/outra-versao", json={"pedido": "mais curta"})
    assert r.status_code == 200 and r.json()["versoes"] == 2
    assert c.delete("/api/whatsapp/conversas/marina/memoria").json() == {"esquecidas": 1}
    assert c.patch("/api/whatsapp/conversas/marina", json={"retencao_dias": 7}).status_code == 422
    assert c.get("/api/aprovacoes/nao-existe").status_code == 404


def test_estado_do_whatsapp_e_vinculo(api):
    c, n, worker, _ = api
    worker.conexao = "vincular"
    r = c.get("/api/whatsapp").json()
    assert r["conexao"] == "vincular" and r["atividade"][0]["texto"].startswith("Desconectado pelo WhatsApp")
    r = c.post("/api/whatsapp/vincular", json={"modo": "qr"}).json()
    assert r["vinculo"]["qr_modulos"] and r["vinculo"]["qr"] is None
    r = c.post("/api/whatsapp/vincular", json={"modo": "codigo"}).json()
    assert r["vinculo"]["codigo"] == "K7QM-2XRP"
    assert c.post("/api/whatsapp/pausar", json={"pausar": True}).json()["pausado"] is True
    assert c.post("/api/whatsapp/desvincular").json()["conexao"] == "desvinculado"
    # o celular é avisado pelo nó
    avisos = c.get("/api/avisos").json()
    assert avisos["avisos"][0]["titulo"] == "O WhatsApp precisa ser vinculado de novo"


def test_pedido_numa_conversa_vira_rascunho_ligado_a_ela(api, tmp_path):
    c, n, worker, pasta = api
    chegar(n, worker, "paulo", "Bom dia!", nome="Clínica Vet. Dr. Paulo", autor="Dr. Paulo")
    cid = c.post("/api/conversas").json()["id"]
    # o modelo chama a ferramenta durante a resposta (aqui, direto)
    falso = n.llm

    def responder(prompt, sistema):
        r = propor_rascunho(pasta, "dr. paulo", "Bom dia, Dr. Paulo! Queria remarcar a consulta do Thor.", "você pediu")
        assert r["ok"] and r["para"] == "Clínica Vet. Dr. Paulo"
        return "Deixei o rascunho em Aprovações."

    falso._resposta = responder
    c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "pede pro Dr. Paulo remarcar a consulta do Thor"})
    [p] = c.get("/api/aprovacoes").json()["itens"]
    assert p["origem"] == "pedido" and p["conversa_origem"] == cid
    assert p["conversa_origem_titulo"] == "pede pro Dr. Paulo remarcar a consulta do Thor"
    assert propor_rascunho(pasta, "ninguém", "oi")["ok"] is False


def test_proxy_repassa_fila_e_whatsapp_mas_nao_avisos_nem_celulares():
    for caminho in (
        "/api/aprovacoes",
        "/api/aprovacoes/resumo",
        "/api/aprovacoes/abc/aprovar",
        "/api/aprovacoes/abc/outra-versao",
        "/api/frentes",
        "/api/whatsapp",
        "/api/whatsapp/vincular",
        "/api/whatsapp/conversas/x/memoria",
        "/api/whatsapp/conversas/x/frentes/f",
        "/api/whatsapp/conversas/x/frentes/f/trechos/m",
    ):
        assert proxy.validar({"metodo": "GET", "caminho": caminho}).caminho == caminho
    for caminho in ("/api/avisos", "/api/celulares", "/api/aprovacoes/abc/apagar", "/api/whatsapp/worker"):
        with pytest.raises(proxy.PedidoInvalido):
            proxy.validar({"metodo": "GET", "caminho": caminho})


@pytest.mark.anyio
async def test_proxy_poe_o_nome_do_aparelho_no_cabecalho():
    vistos = []

    def resp(req: httpx.Request):
        vistos.append(req.headers.get("x-alice-aparelho"))
        return httpx.Response(200, json={})

    api = httpx.AsyncClient(transport=httpx.MockTransport(resp), base_url="http://127.0.0.1:8766")
    p = proxy.validar({"metodo": "POST", "caminho": "/api/aprovacoes/x/aprovar", "corpo": {}})
    async for _ in proxy.executar(api, p, "Pixel · João"):
        pass
    assert vistos == ["Pixel %C2%B7 Jo%C3%A3o"]


def test_worker_http_segue_o_contrato():
    pedidos = []

    def resp(req: httpx.Request):
        pedidos.append((req.method, req.url.path, req.headers.get("authorization"), req.content))
        if req.url.path == "/estado":
            return httpx.Response(200, json={"conexao": "conectado", "pecas": []})
        if req.url.path == "/eventos":
            return httpx.Response(
                200, json={"seq": 3, "eventos": [{"tipo": "entrega", "envio_id": "a", "estado": "lida"}]}
            )
        if req.url.path == "/enviar":
            return httpx.Response(200, json={"id": "ABC"})
        return httpx.Response(500, json={"erro": "caiu"})

    w = WorkerHttp("http://127.0.0.1:9", "tok", cliente=httpx.Client(transport=httpx.MockTransport(resp)))
    assert w.estado()["conexao"] == "conectado"
    assert w.eventos(0) == (3, [{"tipo": "entrega", "envio_id": "a", "estado": "lida"}])
    assert w.enviar("marina", "oi", {"dados": {}, "assinatura": "x"}) == "ABC"
    assert json.loads(pedidos[-1][3]) == {
        "conversa": "marina",
        "texto": "oi",
        "aprovacao": {"dados": {}, "assinatura": "x"},
    }
    assert all(p[2] == "Bearer tok" for p in pedidos)
    with pytest.raises(WorkerIndisponivel, match="caiu"):
        w.religar()


def test_no_manda_os_avisos_novos_a_cada_celular(monkeypatch):
    import asyncio

    from alice_no import servico

    monkeypatch.setattr(servico, "INTERVALO_AVISOS", 0.01)
    avisos = [{"seq": 8, "titulo": "Aprovar mensagem para Marina?", "texto": "Oi!", "caminho": "aprovacoes/x"}]

    def resp(req: httpx.Request):
        desde = int(req.url.params["desde"])
        if desde > 1000:  # primeira leitura: só quer saber o último
            return httpx.Response(200, json={"avisos": [], "ultimo": 7})
        return httpx.Response(200, json={"avisos": [a for a in avisos if a["seq"] > desde], "ultimo": 8})

    class Estado:
        def aparelhos(self):
            return {"a": "celular A", "b": "celular B"}

    no = servico.No.__new__(servico.No)
    no.estado, no.sessao = Estado(), object()
    no.api = httpx.AsyncClient(transport=httpx.MockTransport(resp), base_url="http://127.0.0.1:8766")
    enviados = []

    async def enviar(ap, tipo, corpo, *, push=None):
        enviados.append((ap, tipo, corpo["titulo"], push["texto"]))
        return True

    no.enviar = enviar

    async def rodar():
        parar = asyncio.Event()
        t = asyncio.create_task(no._avisos(parar))
        await asyncio.sleep(0.1)
        parar.set()
        await t

    asyncio.run(rodar())
    assert enviados == [
        ("celular A", "aviso", "Aprovar mensagem para Marina?", "Oi!"),
        ("celular B", "aviso", "Aprovar mensagem para Marina?", "Oi!"),
    ]
