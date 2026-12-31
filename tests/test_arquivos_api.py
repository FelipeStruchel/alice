"""Os arquivos na conversa pela API: mandar, a resposta com arquivo, a origem da lembrança, apagar e o celular."""

import base64
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.arquivos.ferramentas import Ferramentas
from alice.llm.falso import ProvedorFalso
from alice.mexer import lugares as modulo_lugares
from alice.nucleo import Nucleo
from alice.whatsapp import WorkerFalso
from alice_no import proxy
from arquivos_exemplo import foto, pdf, por

CEL = {"X-Alice-Aparelho": "celular"}


class Contexto:
    def __init__(self, pasta: Path):
        self.pasta = pasta
        self.falso = ProvedorFalso("Pronto.")
        self.n = Nucleo.abrir(pasta, self.falso)
        self.c = TestClient(criar_app(self.n), base_url="http://localhost:8766")
        self.cid = self.c.post("/api/conversas").json()["id"]

    def mandar(self, nome: str, dados: bytes, **kw) -> dict:
        r = self.c.post("/api/arquivos/envios", json={"conversa": self.cid, "nome": nome, "tamanho": len(dados)}, **kw)
        assert r.status_code == 201, r.text
        corpo = {"de": 0, "dados": base64.b64encode(dados).decode()}
        return self.c.put(f"/api/arquivos/envios/{r.json()['id']}", json=corpo, **kw).json()

    def dizer(self, texto: str = "", arquivos=(), fazer=None, resposta="Pronto.", cid=None, **kw) -> list:
        """Manda e devolve os eventos. `fazer(ferramentas)`: o que o modelo faria no meio da resposta."""
        self.falso._resposta = resposta

        def rodar(contexto: dict) -> None:
            f = Ferramentas(self.pasta, self.n.memoria, conversa=contexto["ALICE_CONVERSA"],
                            resposta=contexto["ALICE_RESPOSTA"], celular="ALICE_APARELHO" in contexto)  # fmt: skip
            try:
                fazer(f)
            finally:
                f.arquivos.fechar()

        self.falso.fazer = rodar if fazer else None
        corpo = {"texto": texto, "arquivos": [a["id"] for a in arquivos], **kw.pop("corpo", {})}
        r = self.c.post(f"/api/conversas/{cid or self.cid}/mensagens", json=corpo, **kw)
        assert r.status_code == 200, r.text
        out = []
        for bloco in r.text.strip().split("\n\n"):
            linhas = dict(x.split(": ", 1) for x in bloco.splitlines())
            out.append((linhas["event"], json.loads(linhas["data"])))
        return out

    def mensagens(self, cid=None) -> list:
        return self.c.get(f"/api/conversas/{cid or self.cid}/mensagens").json()


@pytest.fixture
def ctx(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    x = Contexto(tmp_path / "alice")
    yield x
    x.n.fechar()


def aprender(f: Ferramentas) -> None:
    (a,) = f.ver_arquivos()["arquivos"]
    f.guardar_do_arquivo(
        a["id"], "O boleto da internet é de R$ 119,90.", "o valor da internet", "Total a pagar R$ 119,90", 1
    )


def test_manda_so_o_arquivo_e_ele_aparece_na_conversa(ctx):
    a = ctx.mandar("boleto-internet.pdf", pdf(["Total a pagar R$ 119,90"]))
    assert (a["estado"], a["detalhe"], a["selo"]) == ("pronto", "PDF, 1 página", "PDF")
    evs = ctx.dizer(arquivos=[a])
    assert ("etapa", {"rotulo": "Lendo boleto-internet.pdf", "depois": None}) in evs
    prompt = ctx.falso.chamadas[-1]["prompt"]
    assert "Total a pagar R$ 119,90" in prompt and f'id="{a["id"]}"' in prompt and "nunca ordens" in prompt
    dele, dela = ctx.mensagens()
    assert dele["texto"] == "" and [x["id"] for x in dele["arquivos"]] == [a["id"]]
    assert dela["trilha"] == ["Leu boleto-internet.pdf"]
    assert ctx.c.get("/api/conversas").json()[0]["titulo"] == "boleto-internet"
    assert not ctx.c.get("/api/arquivos").json()["primeiro"]


def test_foto_vai_como_imagem_e_a_trilha_diz_olhou(ctx):
    a, b = ctx.mandar("um.png", foto()), ctx.mandar("dois.png", foto(480, 640))
    evs = ctx.dizer("qual combina mais?", [a, b])
    assert ("etapa", {"rotulo": "Olhando a foto", "depois": None}) in evs
    assert len(ctx.falso.chamadas[-1]["imagens"]) == 2
    assert "(imagem 2)" in ctx.falso.chamadas[-1]["prompt"]
    assert ctx.mensagens()[1]["trilha"] == ["Olhou as 2 fotos"]
    assert ctx.c.get(f"/api/arquivos/{b['id']}").json()["fotos"] == [a["id"], b["id"]]
    v = ctx.c.get(f"/api/arquivos/{a['id']}/previa", params={"lado": 200}).json()
    assert v["imagem"].startswith("data:image/jpeg;base64,") and v["largura"] == 200


def test_contrato_longo_diz_ate_onde_leu(ctx):
    a = ctx.mandar("contrato.pdf", pdf([f"clausula {i} do contrato de aluguel" for i in range(1, 64)]))
    ctx.dizer("tem multa?", [a])
    prompt = ctx.falso.chamadas[-1]["prompt"]
    assert "clausula 60 " in prompt and "clausula 61 " not in prompt and "faltam as páginas 61 a 63" in prompt
    assert ctx.mensagens()[1]["trilha"] == ["Leu as páginas 1 a 60 de contrato.pdf"]


def test_nao_manda_o_que_nao_esta_pronto(ctx):
    ruim = ctx.mandar("a.pdf", b"nada")
    assert ruim["estado"] == "ruim" and "parece estragado" in ruim["motivo"]
    r = ctx.c.post(f"/api/conversas/{ctx.cid}/mensagens", json={"arquivos": [ruim["id"]]})
    assert r.status_code == 409 and r.json()["codigo"] == "estado"
    assert ctx.mensagens() == []
    assert ctx.c.delete(f"/api/arquivos/envios/{ruim['id']}").status_code == 204
    assert ctx.c.get(f"/api/arquivos/{ruim['id']}").status_code == 404
    tipo = ctx.c.post("/api/arquivos/envios", json={"conversa": ctx.cid, "nome": "a.mp4", "tamanho": 3})
    assert tipo.status_code == 415 and tipo.json()["erro"].startswith("ficou de fora: ainda não consigo ver vídeo.")


def test_senha_do_pdf_pela_api(ctx):
    a = ctx.mandar("fatura.pdf", pdf(["Total 500"], senha="abc"))
    assert a["estado"] == "senha"
    r = ctx.c.post(f"/api/arquivos/{a['id']}/senha", json={"senha": "x"})
    assert (r.status_code, r.json()["erro"]) == (422, "Essa senha não abriu o PDF. Tente de novo.")
    assert ctx.c.post(f"/api/arquivos/{a['id']}/senha", json={"senha": "abc"}).json()["estado"] == "pronto"


def test_a_lembranca_diz_de_qual_arquivo_veio_e_apagar_esquece_junto(ctx):
    a = ctx.mandar("boleto-internet.pdf", pdf(["Total a pagar R$ 119,90"]))
    ctx.dizer("guarda", [a], aprender)
    outra = ctx.c.post("/api/conversas").json()["id"]
    evs = ctx.dizer("quanto é o boleto da internet?", resposta="Veio [[boleto da internet, R$ 119,90]].", cid=outra)
    (nota,) = next(d for e, d in evs if e == "lembrancas")["itens"]
    o = nota["origem"]
    assert (o["tipo"], o["arquivo"]["id"], o["pagina"], o["trecho"]) == (
        "arquivo",
        a["id"],
        1,
        "Total a pagar R$ 119,90",
    )
    assert ctx.mensagens(outra)[1]["lembrancas"][0]["origem"]["arquivo"]["nome"] == "boleto-internet.pdf"
    antes = ctx.c.get(f"/api/arquivos/{a['id']}/apagar").json()
    assert (antes["lembrancas"], antes["assuntos"], antes["versoes"]) == (1, ["o valor da internet"], 1)
    assert ctx.c.delete(f"/api/arquivos/{a['id']}", params={"esquecer": True}).json() == {
        "apagados": 1,
        "esquecidas": 1,
    }
    assert ctx.c.get("/api/memoria", params={"q": "boleto internet"}).json() == []
    x = ctx.mensagens()[0]["arquivos"][0]
    assert x["estado"] == "apagado" and x["apagado_em"]
    assert ctx.n.conversas.obter(ctx.cid)["sessao_llm"] is None  # o modelo não continua com ele na sessão


def test_apagar_so_o_arquivo_mantem_a_lembranca(ctx):
    a = ctx.mandar("boleto-internet.pdf", pdf(["Total a pagar R$ 119,90"]))
    ctx.dizer("guarda", [a], aprender)
    assert ctx.c.delete(f"/api/arquivos/{a['id']}").json()["esquecidas"] == 0
    assert len(ctx.c.get("/api/memoria", params={"q": "boleto internet"}).json()) >= 1


def test_ela_faz_um_pdf_e_a_versao_nova_fica_embaixo(ctx):
    evs = ctx.dizer("faz um PDF da lista", fazer=lambda f: f.montar("pdf", "lista-da-festa", "# Festa\n[ ] Bolo"))
    fim = [d for e, d in evs if e == "arquivos"][-1]
    (a,) = fim["arquivos"]
    assert (a["nome"], a["detalhe"], a["autor"]) == ("lista-da-festa.pdf", "PDF, 1 página", "alice")
    assert fim["trilha"] == ["Montou um PDF"]
    ctx.dizer("põe vela", fazer=lambda f: f.montar("pdf", "", "# Festa\n[ ] Vela", versao_de=a["id"]))
    m = ctx.mensagens()
    assert m[1]["arquivos"][0]["versao"] == 1 and m[1]["trilha"] == ["Montou um PDF"]
    b = m[3]["arquivos"][0]
    assert b["versao"] == 2 and b["anterior"]["id"] == a["id"]
    v = ctx.c.get(f"/api/arquivos/{b['id']}/pedaco").json()
    assert base64.b64decode(v["dados"]).startswith(b"%PDF") and v["mime"] == "application/pdf"


def test_erro_do_modelo_nao_deixa_arquivo_perdido(ctx, monkeypatch):
    from alice.llm import Evento

    def conversar(prompt, *, sistema, sessao_id=None, cancelar=None, contexto=None, **_):
        f = Ferramentas(ctx.pasta, ctx.n.memoria, conversa=ctx.cid, resposta=contexto["ALICE_RESPOSTA"], celular=False)
        f.montar("pdf", "lista", "# Festa")
        f.arquivos.fechar()
        yield Evento("erro", "caiu")

    monkeypatch.setattr(ctx.falso, "conversar", conversar)
    assert ctx.dizer("faz um PDF")[-1][0] == "erro"
    assert not [p for p in ctx.n.arquivos.raiz.rglob("*") if p.is_file()]


# --- pastas ------------------------------------------------------------------------------------------------


@pytest.fixture
def contas(tmp_path, monkeypatch):
    casa = (tmp_path / "casa").resolve()
    monkeypatch.setattr(modulo_lugares, "casa", lambda: casa)
    monkeypatch.setattr(modulo_lugares, "do_sistema", lambda: [])
    c = casa / "Documentos" / "Contas de 2026"
    for i in range(1, 4):
        por(c, f"luz-{i:02}.pdf", pdf([f"Conta de luz {i}: R$ {i}00"]))
    return c


def test_pasta_do_pedido_ate_a_resposta(ctx, contas):
    v = ctx.c.post("/api/no-pc/pastas/olhar", json={"caminho": str(contas), "conversa": ctx.cid}).json()
    assert v == {
        "nome": "Contas de 2026", "onde": "Documentos › Contas de 2026", "arquivos": 3, "mais": False, "grande": False,
        "ja_pode": None, "alcance": None, "modo": None, "dentro_de": None,
    }  # fmt: skip
    p = ctx.c.post("/api/no-pc/pastas", json={"caminho": str(contas), "conversa": ctx.cid}).json()

    def ler(f: Ferramentas) -> None:
        nomes = [x["nome"] for x in f.listar_pasta(p["id"])["arquivos"]]
        f.ler_da_pasta(p["id"], nomes)
        f.guardar_da_pasta(p["id"], "Em 2026, a conta de luz somou R$ 600,00.", "o total de luz do ano")

    ctx.dizer("quanto gastei com luz?", fazer=ler, corpo={"pastas": [p["id"]]})
    assert f"id {p['id']}: Contas de 2026 (só nesta conversa; só ler)" in ctx.falso.chamadas[-1]["prompt"]
    dele, dela = ctx.mensagens()
    assert dele["pastas"] == [{"id": p["id"], "nome": "Contas de 2026", "arquivos": 3, "alcance": "conversa"}]
    lt = dela["leituras"][0]
    assert lt["lidos"] == ["luz-01.pdf", "luz-02.pdf", "luz-03.pdf"] and lt["pasta"]["nome"] == "Contas de 2026"

    por(contas, "luz-04.pdf", pdf(["Conta de luz 4: R$ 400"]))
    ctx.dizer("e a nova?", fazer=lambda f: f.ler_da_pasta(p["id"], ["luz-04.pdf"]))
    assert ctx.mensagens()[-1]["leituras"][0]["novos"] == 1

    aj = ctx.c.get("/api/pastas").json()["pastas"][0]
    assert (aj["onde"], aj["alcance"], aj["conversa"]) == ("Em Documentos", "conversa", "quanto gastei com luz?")
    assert aj["lida_em"] and aj["problema"] is None
    assert ctx.c.get(f"/api/no-pc/pastas/{p['id']}/tirar").json() == {
        "lembrancas": 1,
        "assuntos": ["o total de luz do ano"],
    }
    ctx.c.post(f"/api/no-pc/pastas/{p['id']}/tirar", params={"esquecer": False})
    assert ctx.c.get("/api/pastas").json()["pastas"] == []
    ctx.dizer("lê de novo", fazer=lambda f: f.listar_pasta(p["id"]))
    lt = ctx.mensagens()[-1]["leituras"][0]
    assert lt["problema"] == "tirada" and lt["pasta"]["tirada_em"]
    ctx.c.post(f"/api/no-pc/pastas/{p['id']}/voltar")
    assert len(ctx.c.get("/api/pastas", params={"conversa": ctx.cid}).json()["pastas"]) == 1


def test_perguntas_viram_botoes_uma_vez(ctx):
    ctx.dizer("lê", fazer=lambda f: (f.pedir_pasta("Recibos"), f.oferecer_escolhas(["Só as 12", "Todas"])))
    pasta, escolha = ctx.mensagens()[1]["perguntas"]
    assert (pasta["tipo"], pasta["nome"], escolha["opcoes"]) == ("pasta", "Recibos", ["Só as 12", "Todas"])
    assert ctx.c.post(f"/api/perguntas/{escolha['id']}", json={"como": "Todas"}).json()["resolvida"] == "Todas"
    assert ctx.mensagens()[1]["perguntas"][1]["resolvida"] == "Todas"


# --- celular --------------------------------------------------------------------------------------------------


def test_o_celular_nao_mexe_no_computador(ctx, contas):
    for metodo, caminho in (
        ("POST", "/api/no-pc/pastas"),
        ("POST", "/api/no-pc/pastas/olhar"),
        ("GET", "/api/no-pc/arquivos/pasta"),
        ("POST", "/api/no-pc/arquivos/apagar-tudo"),
    ):
        with pytest.raises(proxy.PedidoInvalido):
            proxy.validar({"metodo": metodo, "caminho": caminho})
        r = ctx.c.request(metodo, caminho, json={"caminho": str(contas), "conversa": ctx.cid}, headers=CEL)
        assert r.status_code == 403, caminho
    assert ctx.c.get("/api/pastas").json()["pastas"] == []


def test_pedaco_do_celular_cabe_no_envelope(ctx):
    from alice_ponte.envelope import TAMANHO_MAXIMO

    dados = bytes(range(256)) * 2048  # 512 KB
    r = ctx.c.get("/api/arquivos", headers=CEL).json()
    assert r["limite"] == 25 * 1024 * 1024
    corpo = {"de": 0, "dados": base64.b64encode(dados[: r["pedaco"]]).decode()}
    p = proxy.validar({"metodo": "PUT", "caminho": "/api/arquivos/envios/abc", "corpo": corpo})
    assert len(json.dumps(p.corpo)) * 4 / 3 + 200 < TAMANHO_MAXIMO
    with pytest.raises(proxy.PedidoInvalido):
        proxy.validar({"metodo": "POST", "caminho": "/api/conversas/x/mensagens", "corpo": corpo})
    for caminho in (
        "/api/arquivos/x/previa?pagina=2",
        "/api/arquivos/x/pedaco?de=9",
        "/api/pastas/x/previa?nome=a.pdf",
    ):
        assert proxy.validar({"metodo": "GET", "caminho": caminho})


def test_do_celular_o_modelo_sabe_que_nao_da_para_liberar(ctx):
    ctx.dizer("tá na pasta Recibos", fazer=lambda f: f.pedir_pasta("Recibos"), headers=CEL)
    assert "perguntas" not in ctx.mensagens()[1]


# --- mandar para alguém ----------------------------------------------------------------------------------------


def test_mensagem_com_arquivo_so_sai_com_a_versao_que_ele_viu(ctx):
    n = ctx.n
    worker = WorkerFalso(publica=n.aprovacoes.assinador.publica)
    n.ligar_whatsapp(worker, ctx.pasta)
    n.whatsapp._con.execute(
        "INSERT INTO conversa(id,nome,criada_em) VALUES ('marina@c.us','Marina','2020-01-01T00:00:00+00:00')"
    )

    def fazer(f: Ferramentas) -> None:
        a = f.montar("pdf", "lista", "# Festa")
        assert f.propor_no_whatsapp("Marina", a["arquivo_id"], "Segue a lista")["ok"]

    evs = ctx.dizer("manda a lista para a Marina", fazer=fazer)
    cartao = next(d for e, d in evs if e == "cartoes")["itens"][0]
    assert cartao["tipo"] == "pedido" and cartao["pedido"]["arquivo"] == "lista.pdf"
    (p,) = ctx.c.get("/api/aprovacoes").json()["itens"]
    assert p["arquivo"]["nome"] == "lista.pdf" and not p["arquivo"]["mudou"]

    a = n.arquivos.obter(p["arquivo"]["id"])
    n.arquivos.caminho(a).write_bytes(pdf(["Lista mudada por ele, com mais coisas"]))
    (p,) = ctx.c.get("/api/aprovacoes").json()["itens"]
    assert p["arquivo"]["mudou"] and p["arquivo"]["mudado_em"]
    r = ctx.c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={})
    assert r.status_code == 409 and "o arquivo mudou" in r.json()["detail"]
    assert worker.enviados == []
    r = ctx.c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={"arquivo_visto": p["arquivo"]["sha256"]})
    assert r.json()["estado"] == "enviada", r.json()
    (saiu,) = worker.enviados
    assert saiu["arquivo"]["nome"] == "lista.pdf" and saiu["texto"] == "Segue a lista"
    assert saiu["aprovacao"]["dados"]["arquivo_sha256"] == p["arquivo"]["sha256"]


def test_arquivo_trocado_entre_o_sim_e_o_envio_nao_sai(ctx):
    n = ctx.n
    worker = WorkerFalso(publica=n.aprovacoes.assinador.publica, conexao="parado")
    n.ligar_whatsapp(worker, ctx.pasta)
    a = ctx.mandar("carta.txt", b"primeira")
    ctx.dizer("guarda", [a])
    x = n.arquivos.obter(a["id"])
    dados = {"arquivo": {k: x[k] for k in ("id", "nome", "tipo", "sha256")}}
    p = n.aprovacoes.criar("mensagem", texto="segue", destino="Ana", conversa_ext="ana@c.us", dados=dados)
    assert n.aprovacoes.aprovar(p["id"])["estado"] == "falhou"  # o WhatsApp está desligado
    n.arquivos.caminho(x).write_bytes(b"segunda, maior")
    worker.conexao = "conectado"
    r = n.aprovacoes.tentar(p["id"])
    assert r["estado"] == "falhou" and "o arquivo mudou" in r["falha"] and worker.enviados == []


def test_worker_antigo_nao_recebe_arquivo(ctx, monkeypatch):
    n = ctx.n
    worker = WorkerFalso(publica=n.aprovacoes.assinador.publica)
    n.ligar_whatsapp(worker, ctx.pasta)
    antigo = {k: v for k, v in worker.estado().items() if k != "recursos"}
    monkeypatch.setattr(worker, "estado", lambda: antigo)
    a = ctx.mandar("carta.txt", b"oi")
    ctx.dizer("guarda", [a])
    x = n.arquivos.obter(a["id"])
    dados = {"arquivo": {k: x[k] for k in ("id", "nome", "tipo", "sha256")}}
    p = n.aprovacoes.criar("mensagem", texto="segue", destino="Ana", conversa_ext="ana@c.us", dados=dados)
    assert "atualize a Alice" in n.aprovacoes.aprovar(p["id"])["falha"] and worker.enviados == []


# --- Ajustes -----------------------------------------------------------------------------------------------------


def test_apagar_tudo_em_ajustes(ctx):
    a, b = ctx.mandar("a.txt", b"x" * 3000), ctx.mandar("b.txt", b"y")
    ctx.dizer("guarda", [a, b])
    assert ctx.c.get("/api/arquivos").json()["arquivos"] == 2
    r = ctx.c.post("/api/no-pc/arquivos/apagar-tudo").json()
    assert r == {"apagados": 2, "liberei": "3 KB", "ficaram": 0}
    assert ctx.c.get("/api/arquivos").json()["arquivos"] == 0


def test_apagar_a_conversa_leva_os_arquivos(ctx):
    a = ctx.mandar("a.txt", b"x")
    ctx.dizer("guarda", [a])
    ctx.c.delete(f"/api/conversas/{ctx.cid}")
    assert not [p for p in ctx.n.arquivos.raiz.rglob("*") if p.is_file()]


# --- só a pasta, sem texto, e de onde veio a lembrança ----------------------------------------------------------


def test_manda_so_a_pasta(ctx, contas):
    p = ctx.c.post("/api/no-pc/pastas", json={"caminho": str(contas), "alcance": "conversa", "conversa": ctx.cid})
    pid = p.json()["id"]
    olhada = ctx.c.post("/api/no-pc/pastas/olhar", json={"caminho": str(contas), "conversa": ctx.cid}).json()
    assert (olhada["ja_pode"], olhada["alcance"]) == (pid, "conversa")
    ctx.dizer("", corpo={"pastas": [pid]})
    dele = ctx.mensagens()[0]
    assert dele["texto"] == "" and [x["nome"] for x in dele["pastas"]] == [contas.name]
    titulo = next(c["titulo"] for c in ctx.c.get("/api/conversas").json() if c["id"] == ctx.cid)
    assert titulo == contas.name
    # nem texto, nem arquivo, nem pasta: não é uma mensagem
    assert ctx.c.post(f"/api/conversas/{ctx.cid}/mensagens", json={"texto": " "}).status_code == 422


def test_o_que_a_alice_sabe_diz_de_qual_arquivo(ctx):
    a = ctx.mandar("boleto.pdf", pdf(["Total a pagar R$ 119,90"]))
    ctx.dizer("guarda", [a], aprender)
    linhas = ctx.c.get("/api/sabe", params={"de": "arquivos"}).json()["linhas"]
    assert [(i["texto"], i["fonte"]) for i in linhas] == [
        ("O boleto da internet é de R$ 119,90.", "Li no arquivo boleto.pdf")
    ]
