"""O portão pelas rotas: o que as telas do PC e do celular usam."""

import shutil
import time

import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.conectores import de_manifesto
from alice.llm.falso import ProvedorFalso
from alice.mcp_server import criar_servidor
from alice.nucleo import Nucleo
from alice.portao import casa
from alice.portao.portao import Contexto
from alice.whatsapp import WorkerFalso
from alice_no import proxy
from alice_no.proxy import PedidoInvalido
from conector_exemplo import DISCOS, LigacaoFalsa, manifesto

PC = "http://localhost:8766"


@pytest.fixture
def m(tmp_path, monkeypatch):
    monkeypatch.setenv("ALICE_HOME", str(tmp_path / "alice"))
    monkeypatch.setenv("ALICE_CONECTORES", "nenhum")
    monkeypatch.setenv("ALICE_NAV_CONFIG", str(tmp_path / "nada"))

    class M:
        pass

    x = M()
    x.pasta = tmp_path / "alice"
    x.n = Nucleo.abrir(x.pasta, ProvedorFalso("ok"), llm_sintese=ProvedorFalso("ok"))
    x.lig = LigacaoFalsa()
    x.c = TestClient(criar_app(x.n), base_url=PC)
    x.p = x.n.portao
    x.p.conectores["discos"] = de_manifesto(manifesto())
    x.p._ligar = lambda _c: x.lig
    yield x
    x.n.fechar()


def pedir(m, conversa="", nome="Clube", **k):
    r = m.p.passar("discos", "adicionar_disco", {"nome": nome, "ano": 1972}, Contexto(conversa=conversa, **k))[1]
    return r["pedido"]


def test_aprovar_editando_e_sem_perguntar_mais(m):
    cid = m.n.conversas.criar()["id"]
    m.n.conversas.adicionar(cid, "felipe", "põe o Clube na coleção")
    pid = pedir(m, cid)
    (p,) = m.c.get("/api/aprovacoes").json()["itens"]
    assert p["pediu"] == "põe o Clube na coleção" and p["situacao"] == "conectado" and p["acao"] is None
    v = m.c.post(f"/api/aprovacoes/{pid}/previa", json={"campos": {"nome": "Clube 2"}}).json()
    assert v["resumo"] == "Adicionar **Clube 2** à coleção."
    assert m.c.post(f"/api/aprovacoes/{pid}/previa", json={"campos": {"ano": "x"}}).status_code == 400
    r = m.c.post(
        f"/api/aprovacoes/{pid}/aprovar", json={"campos": {"nome": "Clube 2"}, "nao_perguntar": True, "visto": ""}
    )
    d = r.json()
    assert r.status_code == 200 and d["estado"] == "feita" and d["acao"]["pode_desfazer"]
    assert d["dados"]["regra"]["agora"].startswith("De agora em diante")
    regras = m.c.get("/api/portao/regras").json()
    assert [x["texto"] for x in regras["regras"]] == ["Adicionar discos"]
    h = m.c.get("/api/portao/historico").json()
    (a,) = h["itens"]
    assert a["texto"] == "Adicionou Clube 2 à coleção" and a["conversa"] == cid and a["aprovado_onde"] == "pc"
    assert "desfazer" not in a
    assert m.c.post(f"/api/portao/acoes/{a['id']}/desfazer").json()["estado"] == "desfeito"
    (feita,) = m.c.get("/api/aprovacoes?aba=aprovadas").json()["itens"]
    assert feita["acao"]["progresso"]["onde"] == "pc" and feita["acao"]["texto"] == "Adicionou Clube 2 à coleção"
    assert m.c.post(f"/api/portao/acoes/{a['id']}/desfazer").status_code == 409
    rid = regras["regras"][0]["id"]
    assert m.c.delete(f"/api/portao/regras/{rid}").json()["regras"] == []
    assert len(m.c.post(f"/api/portao/regras/{rid}/voltar").json()["regras"]) == 1
    assert m.c.delete("/api/portao/regras/nada").status_code == 404


def test_pelo_celular_pede_a_digital(m):
    pid = m.p.passar("discos", "apagar_disco", {"id": 1}, Contexto(celular=True))[1]["pedido"]
    cab = {"x-alice-aparelho": "Pixel"}
    assert m.c.post(f"/api/aprovacoes/{pid}/aprovar", json={}, headers=cab).status_code == 403
    assert m.c.post(f"/api/aprovacoes/{pid}/aprovar", json={"nao_perguntar": True}).status_code == 400
    r = m.c.post(f"/api/aprovacoes/{pid}/aprovar", json={"confirmado_com": "digital"}, headers=cab)
    assert r.json()["estado"] == "feita"
    assert m.c.get("/api/portao/historico").json()["itens"][0]["aprovado_onde"] == "celular"


def test_a_conversa_fica_sabendo_uma_vez(m):
    cid = m.n.conversas.criar()["id"]
    a, b = pedir(m, cid, "Um"), pedir(m, cid, "Dois")
    m.c.post(f"/api/aprovacoes/{a}/aprovar", json={})
    m.c.post(f"/api/aprovacoes/{b}/recusar", json={"motivo": "já tenho"})
    t = m.n._decididos(cid)
    assert "Ela aprovou e foi feito: Adicionar Um à coleção. Um entrou na coleção." in t
    assert "Ela recusou: Adicionar Dois à coleção. Motivo: já tenho" in t
    assert m.n._decididos(cid) == ""


def test_conector_que_caiu_e_ligar_de_novo(m):
    from alice.portao.ligacao import ConectorCaiu

    def cair(_c):
        raise ConectorCaiu("fechou sem responder")

    pid = pedir(m)
    m.p._ligar = cair
    m.p.passar("discos", "procurar_disco", {"nome": "x"}, Contexto())
    m.p.fechar()
    p = next(x for x in m.c.get("/api/aprovacoes").json()["itens"] if x["id"] == pid)
    assert p["situacao"] == "desligado"
    r = m.c.post("/api/conectores/discos/ligar-de-novo").json()
    assert not r["ligou"] and r["queda"]["desligado"]
    m.p._ligar = lambda _c: m.lig
    assert m.c.post("/api/conectores/discos/ligar-de-novo").json()["ligou"]
    assert m.c.post("/api/conectores/nada/ligar-de-novo").status_code == 404


def test_ligar_de_fora_do_catalogo(m, tmp_path):
    del m.p.conectores["discos"]
    origem = tmp_path / "discos-mcp"
    shutil.copytree(DISCOS, origem, ignore=shutil.ignore_patterns("dados", "__pycache__"))
    cel = {"x-alice-aparelho": "Pixel"}
    assert m.c.post("/api/conectores-fora/olhar", json={"pasta": str(origem)}, headers=cel).status_code == 403
    e = m.c.post("/api/conectores-fora/olhar", json={"pasta": str(tmp_path)})
    assert e.status_code == 422 and e.json()["detail"]["codigo"] == "sem_manifesto"
    v = m.c.post("/api/conectores-fora/olhar", json={"pasta": str(origem)}).json()
    assert v["titulo"] == "Coleção de discos" and "fonte" not in v
    assert m.c.post("/api/conectores-fora/ligar", json={"id": v["id"], "marca": "x" * 20}).status_code == 409
    assert m.c.post("/api/conectores-fora/ligar", json={"id": v["id"], "marca": v["marca"]}).status_code == 202
    for _ in range(200):
        s = m.c.get("/api/conectores-fora/ligando").json()
        if s["fase"] in ("ligado", "erro"):
            break
        time.sleep(0.05)
    assert s["fase"] == "ligado", s
    (r,) = m.c.get("/api/conectores-fora").json()
    assert not r["mudou"] and r["veio_de"].startswith("Pasta discos-mcp")
    assert "discos" in m.p.conectores
    (origem / "novo.txt").write_text("x", encoding="utf-8")
    assert m.c.get("/api/conectores-fora").json()[0]["mudou"]
    v2 = m.c.post("/api/conectores-fora/discos/conferir").json()
    assert v2["marca"] != v["marca"]
    assert m.c.delete("/api/conectores-fora/discos", headers=cel).status_code == 403
    assert m.c.delete("/api/conectores-fora/discos").status_code == 204
    assert m.c.get("/api/conectores-fora").json() == [] and "discos" not in m.p.conectores


def test_mensagem_aprovada_entra_no_historico(m):
    worker = WorkerFalso()
    m.n.ligar_whatsapp(worker, m.pasta)
    p = m.n.aprovacoes.criar("mensagem", texto="oi", destino="Marina", conversa_ext="marina")
    m.c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={})
    (a,) = m.c.get("/api/portao/historico").json()["itens"]
    assert "Marina" in a["texto"] and a["conector"] == "whatsapp" and "oi" not in a["texto"]


def test_rascunho_que_pergunta_antes(m):
    import asyncio

    m.n.ligar_whatsapp(WorkerFalso(), m.pasta)
    d = m.c.get("/api/portao/regras").json()["padroes"]
    assert [x["titulo"] for x in d] == ["Guardar o rascunho de uma mensagem"] and d[0]["modo"] == "livre"
    assert m.c.put("/api/portao/padrao", json={"chave": casa.RASCUNHO, "modo": "avisa"}).status_code == 422
    m.c.put("/api/portao/padrao", json={"chave": casa.RASCUNHO, "modo": "pergunta"})
    srv = criar_servidor(m.pasta / "memoria.db")
    r = asyncio.run(srv.call_tool("propor_mensagem_whatsapp", {"contato": "Marina", "texto": "oi"}))
    assert r.structured_content["situacao"] == "pergunte_antes"
    # nada de liberar pela rota dos padrões o que não vem assim
    assert m.c.put("/api/portao/padrao", json={"chave": "discos:apagar_disco", "modo": "livre"}).status_code == 422


@pytest.mark.parametrize("caminho", [
    "/api/portao/regras", "/api/portao/regras/abc/voltar", "/api/portao/historico", "/api/portao/acoes/a1/desfazer",
    "/api/aprovacoes/p1/previa", "/api/conectores-fora", "/api/conectores/google-agenda/ligar-de-novo",
])  # fmt: skip
def test_o_no_repassa_ao_celular(caminho):
    assert proxy.validar({"metodo": "GET", "caminho": caminho}).caminho == caminho


@pytest.mark.parametrize("caminho", ["/api/conectores-fora/olhar", "/api/conectores-fora/ligar", "/api/portao/liberar"])
def test_ligar_conector_de_fora_nao_passa_pelo_no(caminho):
    with pytest.raises(PedidoInvalido):
        proxy.validar({"metodo": "POST", "caminho": caminho})
