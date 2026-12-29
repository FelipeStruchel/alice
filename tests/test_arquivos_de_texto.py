"""Arquivos de texto e de código que a Alice faz, as versões deles, "só em texto" e as fotos que a tela faz."""

import base64
import io
import json
from datetime import datetime

import openpyxl
import pytest

from alice.arquivos import Problema, deposito
from alice.arquivos.montar import NaoMontou
from alice.arquivos.tipos import TEXTO, WORD
from alice.whatsapp import WorkerFalso
from arquivos_exemplo import foto
from test_arquivos import arq, mandar  # noqa: F401 (fixture)
from test_arquivos_api import CEL, ctx  # noqa: F401 (fixture)


def fazer(a, nome, texto, **k):
    return a.publico(a.montar("c1", "r1", nome, TEXTO, texto, **k))


def test_cada_arquivo_sai_como_o_programa_dele_espera(arq):  # noqa: F811
    md = fazer(arq, "receita-da-vo.md", "# Bolo\n\n- 3 ovos")
    assert (md["detalhe"], md["selo"], md["tipo"]) == ("Texto formatado, 1 página", "MD", "texto")
    py = fazer(arq, "conta.py", "x = 1\nprint(x)\n")
    assert py["detalhe"] == "Python, 2 linhas"
    bat = arq.obter(fazer(arq, "copia.bat", "@echo off\nmkdir copia")["id"])
    assert arq.caminho(bat).read_bytes() == b"@echo off\r\nmkdir copia\r\n"
    csv = fazer(arq, "gastos.csv", "Gasto;Valor\nÁgua;42\nLuz;212")
    assert (csv["tipo"], csv["detalhe"]) == ("planilha", "CSV, 2 linhas")
    assert arq.caminho(arq.obter(csv["id"])).read_bytes().startswith(b"\xef\xbb\xbf")
    assert arq.previa(csv["id"])["abas"][0]["linhas"][1] == ["Água", "42"]
    assert arq.previa(csv["id"], original=True)["texto"].startswith("Gasto;Valor")
    assert fazer(arq, "bilhete", "oi")["nome"] == "bilhete.txt"


def test_o_que_nao_da_para_montar_volta_para_o_modelo(arq):  # noqa: F811
    for nome, texto in (("a.json", "{x}"), ("a.txt", "  ")):
        with pytest.raises(NaoMontou):
            fazer(arq, nome, texto)
    assert json.loads(arq.caminho(arq.obter(fazer(arq, "a.json", '{"a": 1}')["id"])).read_text()) == {"a": 1}
    with pytest.raises(NaoMontou, match="outro tipo"):  # um Word não vira texto pela ferramenta errada
        w = arq.montar("c1", "r1", "carta", WORD, "oi")
        fazer(arq, "x", "oi", versao_de=w["id"])


def test_o_que_mudou_e_voltar_para_a_versao_de_antes(arq):  # noqa: F811
    v1 = fazer(arq, "r.md", "- açúcar\n- leite\n- erva-doce")
    v2 = fazer(arq, "", "- açúcar\n- leite morno\n- óleo\n- erva-doce", versao_de=v1["id"])
    assert (v2["nome"], v2["versao"], v2["anterior"]["versao"]) == ("r.md", 2, 1)
    m = arq.o_que_mudou(v2["id"])
    assert m["linhas"] == [
        ("", "- açúcar"), ("-", "- leite"), ("+", "- leite morno"), ("+", "- óleo"), ("", "- erva-doce"),
    ]  # fmt: skip
    v3 = arq.publico(arq.voltar(v2["id"]))
    assert (v3["versao"], v3["versoes"], v3["estado"]) == (3, 3, "pronto")
    assert arq.previa(v3["id"])["texto"] == "- açúcar\n- leite\n- erva-doce"
    assert arq.previa(v2["id"])["texto"].count("morno") == 1  # a outra continua onde estava
    with pytest.raises(Problema):
        arq.o_que_mudou(v1["id"])


def test_previa_de_texto_comprido_vem_aos_pedacos_e_vazio_nao_e_erro(arq):  # noqa: F811
    a = mandar(arq, "erros.log", "\n".join(f"linha {i}" for i in range(1, 4501)).encode())
    p = arq.previa(a["id"])
    assert (p["de"], p["ate"], p["linhas"], p["cortado"]) == (1, 2000, 4500, True)
    p = arq.previa(a["id"], pagina=3)
    assert (p["de"], p["ate"], p["cortado"], p["texto"].splitlines()[-1]) == (4001, 4500, False, "linha 4500")
    assert arq.previa(mandar(arq, "notas.txt", b"")["id"])["linhas"] == 0


def test_so_em_texto_vale_na_conversa_ou_para_sempre(arq):  # noqa: F811
    assert arq.so_texto("c1") is None
    arq.por_so_texto("c1", True)
    assert (arq.so_texto("c1"), arq.so_texto("c2")) == ("conversa", None)
    arq.por_so_texto("", True)
    assert arq.so_texto("c2") == "sempre"
    arq.por_so_texto("c2", False)
    assert arq.so_texto("c2") is None


def test_uma_tela_por_vez_faz_a_foto(arq, monkeypatch):  # noqa: F811
    f = arq.pedir_foto("c1", "Gastos", "pc", mensagem_id=7)
    assert arq.pegar_foto(f["id"]) and not arq.pegar_foto(f["id"])
    monkeypatch.setattr(deposito, "timedelta", lambda **k: __import__("datetime").timedelta(seconds=-5))
    assert arq.pegar_foto(f["id"])  # quem pegou sumiu
    arq.fechar_foto(f["id"], "pronta", "a1")
    assert not arq.pegar_foto(f["id"])


GRAFICO = 'Olhe:\n\n```grafico\n{"titulo":"Gastos","tipo":"barras","rotulos":["a","b"],"valores":[1,2]}\n```'


def test_manda_esse_grafico_para_a_marina_vira_foto_em_aprovacoes(ctx):  # noqa: F811
    ctx.n.ligar_whatsapp(WorkerFalso(publica=ctx.n.aprovacoes.assinador.publica), ctx.pasta)
    ctx.n.whatsapp._con.execute(
        "INSERT INTO conversa(id,nome,criada_em) VALUES ('marina@c.us','Marina','2020-01-01T00:00:00+00:00')"
    )
    ctx.dizer("como foram os gastos?", resposta=GRAFICO)
    evs = ctx.dizer(
        "manda esse gráfico para a Marina",
        fazer=lambda f: resultados.append(f.propor_visual("Marina", "Gastos", "Olha os gastos")),
    )
    assert resultados.pop()["ok"]
    (fotos,) = [d["fotos"] for t, d in evs if t == "arquivos"]
    assert (fotos[0]["estado"], fotos[0]["para"]) == ("esperando", "Marina")
    (x,) = ctx.c.get("/api/fotos").json()["fotos"]
    assert [m["texto"] for m in x["mensagens"]] == [GRAFICO]  # a tela acha o desenho pelo título
    assert ctx.c.post(f"/api/fotos/{x['id']}/pegar", headers=CEL).json() == {"pegou": True}
    png = ctx.mandar("gastos.png", foto())
    r = ctx.c.post(f"/api/fotos/{x['id']}/pronta", json={"arquivo": png["id"]}).json()
    p = ctx.n.aprovacoes.obter(r["pedido"])
    assert (p["destino"], p["texto"], p["dados"]["arquivo"]["nome"]) == ("Marina", "Olha os gastos", "gastos.png")
    ultima = ctx.mensagens()[-1]
    assert "arquivos" not in ultima and ultima["fotos"][0]["pedido"] == r["pedido"]
    assert ctx.c.get("/api/fotos").json() == {"fotos": []}


def test_o_celular_deixa_a_foto_para_o_pc_e_ela_fica_na_conversa(ctx):  # noqa: F811
    ctx.dizer("gastos?", resposta=GRAFICO)
    mid = ctx.mensagens()[-1]["id"]
    x = ctx.c.post("/api/fotos", json={"mensagem": mid, "titulo": "Gastos"}, headers=CEL).json()
    png = ctx.mandar("gastos.png", foto())
    ctx.c.post(f"/api/fotos/{x['id']}/pronta", json={"arquivo": png["id"]})
    m = ctx.mensagens()[-1]
    assert [a["nome"] for a in m["arquivos"]] == ["gastos.png"] and "fotos" not in m


def test_so_em_texto_chega_ao_modelo(ctx):  # noqa: F811
    ctx.dizer("me responde só em texto", fazer=lambda f: f.so_em_texto(True, False))
    ctx.dizer("e os gastos?")
    assert "respostas só em texto nesta conversa" in ctx.falso.chamadas[-1]["prompt"]


def test_o_que_mudou_pela_api(ctx):  # noqa: F811
    ctx.dizer("anota", fazer=lambda f: resultados.append(f.montar(TEXTO, "r.md", "a\nb")))
    v1 = resultados.pop()["arquivo_id"]
    ctx.dizer("muda", fazer=lambda f: resultados.append(f.montar(TEXTO, "", "a\nc", versao_de=v1)))
    v2 = resultados.pop()["arquivo_id"]
    assert ctx.c.get(f"/api/arquivos/{v2}/mudou").json()["linhas"] == [["", "a"], ["-", "b"], ["+", "c"]]
    assert ctx.c.post(f"/api/arquivos/{v2}/voltar").json()["versao"] == 3
    assert [a["versao"] for a in ctx.mensagens()[-1]["arquivos"]] == [2, 3]
    assert ctx.mensagens()[-1]["trilha"] == ["Montou um arquivo"]


def test_tabela_da_conversa_vira_planilha_de_verdade(ctx):  # noqa: F811
    linhas = [["Gasto", "Novembro", "Quando", "Parte"], ["Mercado", "R$ 1.520,50", "12/12/2026", "63%"],
              ["Água", "não sei", "14/12/2026", "4%"], ["=1+1", "R$ 80", "15/12/2026", "33%"],
              ["Total", "R$ 1.600,50", "", ""]]  # fmt: skip
    r = ctx.c.post("/api/planilha", json={"titulo": "Contas: dezembro", "linhas": linhas, "total": True}, headers=CEL)
    d = r.json()
    assert d["nome"].endswith(".xlsx") and ":" not in d["nome"]
    ws = openpyxl.load_workbook(io.BytesIO(base64.b64decode(d["dados"]))).active
    assert [c.value for c in ws[2]] == ["Mercado", 1520.5, datetime(2026, 12, 12), 0.63]
    assert ws["B3"].value == "não sei" and ws["B5"].value == "=SUM(B2:B4)"
    assert ws["A4"].value == "=1+1" and ws["A4"].data_type == "s"  # texto nunca vira fórmula


resultados: list = []
