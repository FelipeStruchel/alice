import json

import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo

VALOR = "s3gredo-MUITO-unico-9f8e7d"


@pytest.fixture
def ctx(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("certo, anotei"))
    yield TestClient(criar_app(n), base_url="http://localhost:8766"), n, tmp_path
    n.fechar()


def eventos(resp):
    out = []
    for bloco in resp.text.strip().split("\n\n"):
        linhas = dict(linha.split(": ", 1) for linha in bloco.splitlines())
        out.append((linhas["event"], json.loads(linhas["data"])))
    return out


def test_conversa_em_streaming(ctx):
    c, _, _ = ctx
    cid = c.post("/api/conversas").json()["id"]
    r = c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "oi"})
    evs = eventos(r)
    assert "".join(d["texto"] for e, d in evs if e == "texto") == "certo, anotei"
    assert evs[-1][0] == "fim"
    assert [m["papel"] for m in c.get(f"/api/conversas/{cid}/mensagens").json()] == ["felipe", "alice"]
    assert c.get("/api/conversas").json()[0]["titulo"] == "oi"


def test_lembra_no_dia_seguinte_com_novo_processo(tmp_path, monkeypatch):
    """Reabre tudo do zero (outro processo, outro dia): só o disco carrega a lembrança."""
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n1 = Nucleo.abrir(tmp_path, ProvedorFalso())
    c1 = TestClient(criar_app(n1), base_url="http://localhost:8766")
    cid = c1.post("/api/conversas").json()["id"]
    c1.post(f"/api/conversas/{cid}/mensagens", json={"texto": "Minha irmã Marina faz aniversário em 14 de março."})
    n1.fechar()
    falso = ProvedorFalso()
    n2 = Nucleo.abrir(tmp_path, falso)
    c2 = TestClient(criar_app(n2), base_url="http://localhost:8766")
    cid2 = c2.post("/api/conversas").json()["id"]
    c2.post(f"/api/conversas/{cid2}/mensagens", json={"texto": "Quando é o aniversário da Marina?"})
    assert "14 de março" in falso.chamadas[0]["prompt"]
    n2.fechar()


def test_conversa_inexistente(ctx):
    c, _, _ = ctx
    assert c.post("/api/conversas/nada/mensagens", json={"texto": "oi"}).status_code == 404


def _segredo(nome="openai", valor=VALOR, tipo="chave"):
    return {"tipo": tipo, "nome": nome, "campos": [{"nome": "Chave", "valor": valor}]}


def test_cofre_pela_ui_nunca_devolve_valor(ctx):
    c, n, tmp = ctx
    r = c.post("/api/cofre", json=_segredo())
    assert r.status_code == 201 and VALOR not in r.text and VALOR not in c.get("/api/cofre").text
    url = f"/api/cofre/itens/{r.json()['id']}"
    assert n.cofre.itens.entregar(r.json()["id"], quem="nucleo", aprovado=True) == VALOR
    assert c.get(url).json()["usos"][0]["quem"] == "nucleo"
    assert c.post(f"{url}/valor", json={"valor": "outro-valor-9"}).status_code == 200
    assert c.delete(url).status_code == 204
    assert c.delete(url).status_code == 404


def test_erro_de_validacao_nao_ecoa_o_valor(ctx):
    c, _, _ = ctx
    for corpo in (_segredo(nome=""), _segredo(tipo="inventado"), _segredo(valor="")):
        r = c.post("/api/cofre", json=corpo | {"serve": VALOR * 40})
        assert r.status_code == 422 and VALOR not in r.text


def test_nao_existe_rota_que_leia_o_valor(ctx):
    c, _, _ = ctx
    iid = c.post("/api/cofre", json=_segredo()).json()["id"]
    for caminho in (iid, f"itens/{iid}", f"itens/{iid}/valor", f"itens/{iid}/usar"):
        assert VALOR not in c.get(f"/api/cofre/{caminho}").text
    for caminho in ("mostrar", "deixar-ler"):
        corpo = {"mesmo_assim": True, "confirmado_com": "pin"}
        assert VALOR not in c.post(f"/api/cofre/itens/{iid}/{caminho}", json=corpo).text


def test_host_estranho_e_bloqueado(ctx):
    c, _, _ = ctx
    assert c.get("/api/saude", headers={"host": "evil.com"}).status_code == 403
    assert c.get("/api/saude", headers={"host": "localhost:8766"}).status_code == 200


def test_origem_cruzada_em_escrita_e_bloqueada(ctx):
    c, _, _ = ctx
    r = c.post("/api/conversas", headers={"host": "localhost:8766", "origin": "http://evil.com"})
    assert r.status_code == 403
    r = c.post("/api/conversas", headers={"host": "localhost:8766", "origin": "http://localhost:8766"})
    assert r.status_code == 201


def test_memoria_buscar_ver_e_esquecer(ctx):
    c, n, _ = ctx
    cid = c.post("/api/conversas").json()["id"]
    c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "Meu cachorro se chama Thor."})
    achado = c.get("/api/memoria", params={"q": "cachorro"}).json()
    assert achado and "Thor" in achado[0]["texto"]
    eid = achado[0]["episodio_id"]
    assert c.get(f"/api/memoria/{eid}").json()["texto"].startswith("Meu cachorro")
    assert c.delete(f"/api/memoria/{eid}").json()["apagados"] == 1
    assert c.get("/api/memoria", params={"q": "cachorro"}).json() == []


def test_erro_do_provedor_vira_evento(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    from alice.llm import Evento

    class Quebrado:
        def conversar(self, *a, **k):
            yield Evento("erro", "limite do plano")

    n = Nucleo.abrir(tmp_path, Quebrado())
    c = TestClient(criar_app(n), base_url="http://localhost:8766")
    cid = c.post("/api/conversas").json()["id"]
    evs = eventos(c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "oi"}))
    assert [ev for ev in evs if ev[0] != "etapa"] == [("erro", {"mensagem": "limite do plano"})]
    n.fechar()


def test_mensagens_trazem_lembrancas_e_esquecer_as_tira(ctx):
    c, n, _ = ctx
    n.llm._resposta = "O nome dele é [[Thor, o seu cachorro]]."
    a = c.post("/api/conversas").json()["id"]
    c.post(f"/api/conversas/{a}/mensagens", json={"texto": "Meu cachorro se chama Thor."})
    b = c.post("/api/conversas").json()["id"]
    r = c.post(f"/api/conversas/{b}/mensagens", json={"texto": "Qual o nome do meu cachorro?"})
    assert "lembrancas" in [nome for nome, _ in eventos(r)]
    alice = [m for m in c.get(f"/api/conversas/{b}/mensagens").json() if m["papel"] == "alice"][0]
    eid = alice["lembrancas"][0]["episodio_id"]
    c.delete(f"/api/memoria/{eid}")
    alice = [m for m in c.get(f"/api/conversas/{b}/mensagens").json() if m["papel"] == "alice"][0]
    assert alice["lembrancas"] == []


def test_reenviar_sem_pendencia_da_409_e_texto_vazio_422(ctx):
    c, _, _ = ctx
    cid = c.post("/api/conversas").json()["id"]
    assert c.post(f"/api/conversas/{cid}/mensagens", json={"reenviar": True}).status_code == 409
    assert c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "  "}).status_code == 422


def test_gasto_do_grafo_no_mes_e_no_dia(ctx, monkeypatch):
    c, _, _ = ctx
    monkeypatch.setenv("ALICE_GRAFO_LIMITE_MES_USD", "7")
    g = c.get("/api/grafo/gasto").json()
    assert g["mes_usd"] == 0 and g["dia_usd"] == 0
    assert (g["limite_mes_usd"], g["limite_dia_usd"]) == (7.0, 1.0)
    assert 1 <= g["mes"] <= 12
    assert g["parou_em"] is None and g["parou_por"] is None


def test_grafo_no_limite_diz_quando_parou(ctx, monkeypatch):
    c, n, _ = ctx
    monkeypatch.setenv("ALICE_GRAFO_LIMITE_DIA_USD", "0.5")
    n.memoria.repo.registrar_gasto(
        uso="grafo-extracao",
        modelo="gemini-3.8-flash",
        chamadas=1,
        tokens_entrada=10,
        tokens_saida=10,
        usd=0.6,
        estimado=False,
        ref=None,
    )
    g = c.get("/api/grafo/gasto").json()
    assert g["parou_por"] in ("dia", "mes") and g["parou_em"]


def test_cobertura_da_busca(ctx):
    c, _, _ = ctx
    r = c.get("/api/busca/cobertura").json()
    assert r["episodios"] >= 0 and r["com_vetor"] >= 0 and r["jeito"] in ("pc", "voyage", "palavras")


def test_cabecalhos_de_seguranca(ctx):
    c, _, _ = ctx
    assert "default-src 'self'" in c.get("/api/saude").headers["content-security-policy"]


def test_serve_o_frontend(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    web = tmp_path / "web"
    web.mkdir()
    (web / "index.html").write_text("<!doctype html><title>Alice</title>")
    n = Nucleo.abrir(tmp_path / "home", ProvedorFalso())
    c = TestClient(criar_app(n, web), base_url="http://localhost:8766")
    r = c.get("/")
    assert r.status_code == 200 and "Alice" in r.text and "default-src 'self'" in r.headers["content-security-policy"]
    assert c.get("/api/saude").status_code == 200  # a API continua à frente dos arquivos
    n.fechar()


def test_frontend_real_nao_usa_recursos_externos():
    from pathlib import Path

    cliente = Path(__file__).resolve().parents[1] / "cliente"
    arquivos = [cliente / "public" / f for f in ("index.html", "app.css", "celulares.css")]
    # O que o PC carrega: as telas do PC e o núcleo. src/nucleo/relay e as telas do celular lidam com o endereço
    # do relay (vem do QR ou é digitado): ali "https://" é texto, não recurso carregado pela página.
    fora = [cliente / "src" / "nucleo" / "relay", cliente / "src" / "celular"]
    arquivos += [a for a in sorted((cliente / "src").rglob("*.ts*")) if not any(f in a.parents for f in fora)]
    arquivos += [cliente / "index.web.tsx"]
    for arq in arquivos:
        # a dica do campo "Endereço" do conector de fora é texto, não recurso
        texto = arq.read_text(encoding="utf-8").replace('placeholder="https://"', "")
        assert "http://" not in texto.replace("http://www.w3.org", "") and "https://" not in texto, arq


def test_perguntar_memoria_com_cobertura(tmp_path, monkeypatch):
    from alice.vetorial import ServicoFalso

    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"), servico=ServicoFalso(), llm_sintese=ProvedorFalso("Thor [1]"))
    c = TestClient(criar_app(n), base_url="http://localhost:8766")
    n.memoria.registrar("Meu cachorro se chama Thor.", origem="teste", escopo="pessoal")
    d = c.get("/api/memoria/perguntar", params={"q": "nome do cachorro"}).json()
    assert d["resposta"] == "Thor [1]" and not d["nao_consta"] and len(d["fontes"]) == 1
    assert d["cobertura"]["modo"] == "palavras+vetor+rerank"
    assert c.get("/api/memoria/perguntar", params={"q": " "}).status_code == 422
    n.fechar()


def test_instancia_diz_de_onde_veio_e_nao_passa_pelo_celular(tmp_path, monkeypatch):
    from alice.instancia import descrever
    from alice_no.proxy import PedidoInvalido, validar

    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    try:
        sem = TestClient(criar_app(n), base_url="http://localhost:8766")
        assert sem.get("/api/instancia").status_code == 404
        web = tmp_path / "web"
        web.mkdir()
        c = TestClient(criar_app(n, instancia=descrever(web)), base_url="http://localhost:8766")
        d = c.get("/api/instancia").json()
        assert d["pid"] > 0 and d["web"] == str(web) and d["telas_geradas_em"] is None
        (web / "index.html").write_text("<html></html>")
        assert c.get("/api/instancia").json()["telas_geradas_em"]
    finally:
        n.fechar()
    with pytest.raises(PedidoInvalido):
        validar({"metodo": "GET", "caminho": "/api/instancia"})


def test_etapas_chegam_antes_do_texto_e_a_trilha_fica(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    falso = ProvedorFalso(
        "Tem, sim.", etapas=[("Relendo o que você contou", None), ("Olhando sua agenda", "Olhou sua agenda")]
    )
    n = Nucleo.abrir(tmp_path, falso)
    c = TestClient(criar_app(n), base_url="http://localhost:8766")
    cid = c.post("/api/conversas").json()["id"]
    evs = eventos(c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "tenho algo na segunda?"}))
    etapas = [d["rotulo"] for e, d in evs if e == "etapa"]
    assert etapas == ["Procurando na memória", "Pensando", "Relendo o que você contou", "Olhando sua agenda"]
    primeiro_texto = next(i for i, (e, _) in enumerate(evs) if e == "texto")
    assert all(e != "etapa" for e, _ in evs[primeiro_texto:])
    msgs = c.get(f"/api/conversas/{cid}/mensagens").json()
    assert msgs[-1]["trilha"] == ["Olhou sua agenda"]
    n.fechar()


def test_parar_sem_resposta_em_curso(ctx):
    c, _, _ = ctx
    cid = c.post("/api/conversas").json()["id"]
    assert c.post(f"/api/conversas/{cid}/parar").status_code == 409
    assert c.post("/api/conversas/nada/parar").status_code == 404


def test_parar_no_meio_nao_grava_e_deixa_tentar_de_novo(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    caixa: dict = {}

    def resposta(prompt, sistema):  # o Felipe aperta Parar enquanto ela começa a escrever
        assert caixa["n"].parar(caixa["cid"]) is True
        return "uma resposta que não termina"

    n = Nucleo.abrir(tmp_path, ProvedorFalso(resposta))
    c = TestClient(criar_app(n), base_url="http://localhost:8766")
    cid = c.post("/api/conversas").json()["id"]
    caixa.update(n=n, cid=cid)
    evs = eventos(c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "oi"}))
    assert evs[-1][0] == "parada"
    assert [m["papel"] for m in c.get(f"/api/conversas/{cid}/mensagens").json()] == ["felipe"]
    assert n.pode_reenviar(cid) and not n.respondendo(cid)
    n.fechar()
