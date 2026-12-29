"""Monta PDF, planilha e documento do Word a partir do que o modelo escreveu.

PDF e Word usam o mesmo texto simples: ``# Título``, ``## Seção``, parágrafos, ``- item``, ``1. item``,
``[ ] item para marcar``, ``| tabela | assim |``, ``**negrito**``, ``*itálico*`` e ``---`` para começar outra página.
A planilha vem em colunas e linhas; o app põe os formatos e a linha de total. Nada do que vem de fora vira fórmula.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from . import tipos
from .tipos import CSV, PDF, PLANILHA, TEXTO, WORD, extensao

MAX_LETRAS = 400_000
MAX_LINHAS = 20_000
MAX_COLUNAS = 60
EXTENSAO = {PDF: "pdf", PLANILHA: "xlsx", WORD: "docx"}


class NaoMontou(ValueError):
    """Falta alguma coisa no que veio. A mensagem é para o modelo corrigir."""


@dataclass
class Bloco:
    t: str  # titulo, secao, subsecao, p, item, numero, caixa, tabela, pagina
    texto: str = ""
    linhas: list[list[str]] = field(default_factory=list)
    n: int = 0


_CAIXA = re.compile(r"^\s*(?:[-*]\s+)?\[( |x|X)?\]\s+(.*)$")
_ITEM = re.compile(r"^\s*[-*•]\s+(.*)$")
_NUM = re.compile(r"^\s*(\d{1,3})[.)]\s+(.*)$")
_SEP_TABELA = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")


def _colunas(linha: str) -> list[str]:
    return [c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", linha.strip().strip("|"))]


def blocos(texto: str) -> list[Bloco]:
    out: list[Bloco] = []
    par: list[str] = []

    def fechar() -> None:
        if par:
            out.append(Bloco("p", "\n".join(par)))
            par.clear()

    for bruta in texto.replace("\r\n", "\n").split("\n"):
        linha = bruta.rstrip()
        if not linha.strip():
            fechar()
        elif re.fullmatch(r"\s*-{3,}\s*", linha):
            fechar()
            out.append(Bloco("pagina"))
        elif m := re.match(r"^(#{1,6})\s+(.*)$", linha):
            fechar()
            out.append(Bloco(("titulo", "secao", "subsecao")[min(len(m[1]), 3) - 1], m[2].strip(" #")))
        elif linha.lstrip().startswith("|"):
            fechar()
            if _SEP_TABELA.match(linha):
                continue
            if not (out and out[-1].t == "tabela"):
                out.append(Bloco("tabela"))
            out[-1].linhas.append(_colunas(linha))
        elif m := _CAIXA.match(linha):
            fechar()
            out.append(Bloco("caixa", m[2], n=int((m[1] or " ") != " ")))
        elif m := _ITEM.match(linha):
            fechar()
            out.append(Bloco("item", m[1]))
        elif m := _NUM.match(linha):
            fechar()
            out.append(Bloco("numero", m[2], n=int(m[1])))
        else:
            par.append(linha.strip())
    fechar()
    while out and out[-1].t == "pagina":
        out.pop()
    for b in out:
        if b.t == "tabela":
            larg = max(len(ln) for ln in b.linhas)
            b.linhas = [ln + [""] * (larg - len(ln)) for ln in b.linhas]
    return out


_MARCA = re.compile(r"\*\*(.+?)\*\*|(?<![\w*])\*(?!\s)([^*]+?)(?<!\s)\*(?![\w*])")


def _trechos(texto: str) -> list[tuple[str, bool, bool]]:
    """[(texto, negrito, itálico)]"""
    out, i = [], 0
    for m in _MARCA.finditer(texto):
        if m.start() > i:
            out.append((texto[i : m.start()], False, False))
        out.append((m[1] or m[2], m[1] is not None, m[1] is None))
        i = m.end()
    if i < len(texto):
        out.append((texto[i:], False, False))
    return out


def limpo(texto: str) -> str:
    return "".join(t for t, _, _ in _trechos(texto))


# --- PDF ------------------------------------------------------------------------------------------

# As letras que toda instalação tem. O que elas não desenham (emoji, outros alfabetos) sai, em vez de virar quadrado.
_TROCAS = {"→": "->", "✓": "ok", "✔": "ok", "−": "-", "\u00a0": " ", "≤": "<=", "≥": ">="}


def _cabe(texto: str) -> str:
    for a, b in _TROCAS.items():
        texto = texto.replace(a, b)
    return texto.encode("cp1252", "ignore").decode("cp1252")


def _marcado(texto: str) -> str:
    out = []
    for t, negrito, italico in _trechos(_cabe(texto)):
        s = escape(t).replace("\n", "<br/>")
        out.append(f"<b>{s}</b>" if negrito else f"<i>{s}</i>" if italico else s)
    return "".join(out)


def montar_pdf(destino: Path, texto: str, titulo: str = "") -> dict[str, Any]:
    from reportlab.lib.colors import HexColor
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Flowable, PageBreak, Paragraph, SimpleDocTemplate, Table, TableStyle

    bs = _conferir(texto)
    tinta, fraca, linha = HexColor("#1A1A24"), HexColor("#55576B"), HexColor("#D9DAE6")
    corpo = ParagraphStyle("corpo", fontName="Helvetica", fontSize=11, leading=16.5, textColor=tinta, spaceAfter=8)
    est = {
        "titulo": ParagraphStyle(
            "titulo", parent=corpo, fontName="Helvetica-Bold", fontSize=21, leading=26, spaceAfter=5
        ),
        "secao": ParagraphStyle(
            "secao", parent=corpo, fontName="Helvetica-Bold", fontSize=13, leading=18, spaceBefore=12, spaceAfter=5,
            keepWithNext=1,
        ),
        "subsecao": ParagraphStyle(
            "subsecao", parent=corpo, fontName="Helvetica-Bold", fontSize=11, leading=16, spaceBefore=6, spaceAfter=3,
            keepWithNext=1,
        ),
        "p": corpo,
        "item": ParagraphStyle("item", parent=corpo, leftIndent=16, bulletIndent=4, spaceAfter=4),
        "caixa": ParagraphStyle("caixa", parent=corpo, leftIndent=20, spaceAfter=5),
        "celula": ParagraphStyle("celula", parent=corpo, fontSize=10, leading=13.5, spaceAfter=0),
    }  # fmt: skip
    sub = ParagraphStyle("sub", parent=corpo, textColor=fraca, spaceAfter=10)

    class Caixa(Flowable):
        """Um quadradinho para marcar no papel, com o texto ao lado."""

        def __init__(self, texto: str, marcada: bool):
            super().__init__()
            self.p, self.marcada = Paragraph(texto, est["caixa"]), marcada

        def wrap(self, larg: float, alt: float) -> tuple[float, float]:
            self.w, self.h = self.p.wrap(larg, alt)
            return self.w, self.h

        def split(self, larg: float, alt: float) -> list[Any]:
            return []

        def getSpaceAfter(self) -> float:  # noqa: N802 (nome do reportlab)
            return est["caixa"].spaceAfter

        def draw(self) -> None:
            c = self.canv
            self.p.drawOn(c, 0, 0)
            c.setStrokeColor(fraca)
            c.setLineWidth(1)
            c.roundRect(1, self.h - 13.5, 10, 10, 2)
            if self.marcada:
                c.lines([(3.2, self.h - 9, 5.2, self.h - 11.2), (5.2, self.h - 11.2, 9, self.h - 6)])

    util = A4[0] - 44 * mm
    fluxo: list[Any] = []
    for i, b in enumerate(bs):
        if b.t == "pagina":
            fluxo.append(PageBreak())
        elif b.t == "tabela":
            fluxo.append(_tabela_pdf(b.linhas, util, est["celula"], linha, Paragraph, Table, TableStyle))
        elif b.t == "caixa":
            fluxo.append(Caixa(_marcado(b.texto), bool(b.n)))
        elif b.t in ("item", "numero"):
            fluxo.append(Paragraph(_marcado(b.texto), est["item"], bulletText="•" if b.t == "item" else f"{b.n}."))
        elif b.t == "p" and i and bs[i - 1].t == "titulo" and len(b.texto) < 120:
            fluxo.append(Paragraph(_marcado(b.texto), sub))
        else:
            fluxo.append(Paragraph(_marcado(b.texto), est[b.t]))

    doc = SimpleDocTemplate(
        str(destino), pagesize=A4, leftMargin=22 * mm, rightMargin=22 * mm, topMargin=20 * mm, bottomMargin=20 * mm,
        title=_cabe(titulo) or None, author="", creator="Alice",
    )  # fmt: skip

    def rodape(c: Any, d: Any) -> None:
        if d.page > 1:
            c.setFont("Helvetica", 9)
            c.setFillColor(fraca)
            c.drawCentredString(A4[0] / 2, 11 * mm, str(d.page))

    doc.build(fluxo, onLaterPages=rodape)
    return {"paginas": doc.page}


def _tabela_pdf(linhas, util, estilo, cor, Paragraph, Table, TableStyle):  # noqa: ANN001, ANN202, N803
    from reportlab.lib.styles import ParagraphStyle

    n = len(linhas[0])
    pesos = [max(6, min(40, max(len(limpo(ln[c])) for ln in linhas))) for c in range(n)]
    larg = [util * p / sum(pesos) for p in pesos]
    num = [_so_numeros([ln[c] for ln in linhas[1:]]) for c in range(n)]
    direita = ParagraphStyle("direita", parent=estilo, alignment=2)
    negrito = ParagraphStyle("cab", parent=estilo, fontName="Helvetica-Bold")
    negrito_dir = ParagraphStyle("cabd", parent=negrito, alignment=2)
    dados = [
        [
            Paragraph(_marcado(c), (negrito_dir if num[k] else negrito) if i == 0 else (direita if num[k] else estilo))
            for k, c in enumerate(ln)
        ]
        for i, ln in enumerate(linhas)
    ]
    t = Table(dados, colWidths=larg, repeatRows=1, spaceBefore=4, spaceAfter=12)
    t.setStyle(
        TableStyle(
            [
                ("LINEBELOW", (0, 0), (-1, -1), 0.6, cor),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 3),
                ("RIGHTPADDING", (0, 0), (-1, -1), 3),
            ]
        )
    )
    return t


def _so_numeros(vals: list[str]) -> bool:
    cheios = [limpo(v) for v in vals if v.strip()]
    return bool(cheios) and all(re.fullmatch(r"-?\s*(R\$\s*)?-?[\d.,]+\s*%?", v) for v in cheios)


def _conferir(texto: str) -> list[Bloco]:
    if not texto.strip():
        raise NaoMontou("o texto do arquivo está vazio")
    if len(texto) > MAX_LETRAS:
        raise NaoMontou("o texto é longo demais para um arquivo só; divida em partes")
    return blocos(texto)


# --- Word -----------------------------------------------------------------------------------------


def montar_word(destino: Path, texto: str, titulo: str = "") -> dict[str, Any]:
    import docx
    from docx.enum.text import WD_BREAK
    from docx.shared import Pt

    bs = _conferir(texto)
    d = docx.Document()
    d.core_properties.title = titulo
    d.core_properties.author = ""
    d.core_properties.comments = ""
    normal = d.styles["Normal"]
    normal.font.name, normal.font.size = "Calibri", Pt(11)
    normal.paragraph_format.space_after = Pt(8)

    def por(p: Any, texto: str) -> None:
        for t, negrito, italico in _trechos(_xml(texto)):
            r = p.add_run(t)
            r.bold, r.italic = negrito or None, italico or None

    for b in bs:
        if b.t == "pagina":
            d.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        elif b.t in ("titulo", "secao", "subsecao"):
            por(d.add_heading(level={"titulo": 0, "secao": 1, "subsecao": 2}[b.t]), b.texto)
        elif b.t == "tabela":
            t = d.add_table(rows=0, cols=len(b.linhas[0]))
            t.style = "Table Grid"
            for i, ln in enumerate(b.linhas):
                cels = t.add_row().cells
                for c, v in zip(cels, ln, strict=True):
                    por(c.paragraphs[0], v)
                    if i == 0:
                        for r in c.paragraphs[0].runs:
                            r.bold = True
            d.add_paragraph()
        elif b.t == "caixa":
            por(d.add_paragraph(), ("☒ " if b.n else "☐ ") + b.texto)
        elif b.t == "numero":  # o número vai escrito: a numeração do Word continuaria de uma lista para a outra
            por(d.add_paragraph(), f"{b.n}. {b.texto}")
        else:
            por(d.add_paragraph(style="List Bullet" if b.t == "item" else None), b.texto)
    d.save(str(destino))
    return {}


def _xml(t: str) -> str:
    return "".join(c for c in t if c >= " " or c in "\n\t")


# --- planilha -------------------------------------------------------------------------------------

_FORMATOS = {"dinheiro": '"R$" #,##0.00', "numero": "#,##0.##", "data": "dd/mm/yyyy", "porcento": "0.##%"}


def _valor(v: Any, tipo: str) -> Any:
    """O número ou a data que o modelo mandou, também quando veio escrito ("R$ 1.240,50", "29/12/2026", "12%")."""
    if v is None or isinstance(v, bool):
        return "" if v is None else ("sim" if v else "não")
    if tipo in ("dinheiro", "numero", "porcento"):
        if isinstance(v, (int, float)):
            return v
        s = str(v).strip().replace("R$", "").replace("%", "").replace(" ", "").replace("\u00a0", "")
        if re.fullmatch(r"-?\d{1,3}(\.\d{3})+(,\d+)?|-?\d+,\d+", s):
            s = s.replace(".", "").replace(",", ".")
        if re.fullmatch(r"-?\d+(\.\d+)?", s):
            n = float(s)
            if tipo == "porcento" and "%" in str(v):
                n /= 100
            return int(n) if n.is_integer() and "." not in s else n
        return str(v)
    if tipo == "data":
        for f in ("%Y-%m-%d", "%d/%m/%Y", "%Y-%m-%dT%H:%M:%S"):
            try:
                return datetime.strptime(str(v).strip()[:19], f)  # noqa: DTZ007 (a planilha não guarda fuso)
            except ValueError:
                continue
    return str(v)


def _nome_da_aba(nome: str, i: int, usados: set[str]) -> str:
    base = re.sub(r"[\[\]:*?/\\]", " ", nome).strip(" '")[:28] or f"Planilha {i}"
    n, k = base, 2
    while n.lower() in usados:
        n, k = f"{base} {k}", k + 1
    usados.add(n.lower())
    return n


def montar_planilha(destino: Path, abas: list[dict[str, Any]], titulo: str = "") -> dict[str, Any]:
    """`abas`: [{nome, colunas: [{nome, tipo, somar}], linhas: [[...]]}]. `tipo`: texto, numero, dinheiro, data ou
    porcento. `somar`: a coluna ganha um total no fim, com a fórmula e o valor já calculado."""
    import xlsxwriter
    from xlsxwriter.utility import xl_rowcol_to_cell

    if not abas:
        raise NaoMontou("a planilha precisa de pelo menos uma aba")
    # Texto nunca vira fórmula nem link, venha de onde vier.
    wb = xlsxwriter.Workbook(
        str(destino), {"strings_to_formulas": False, "strings_to_urls": False, "strings_to_numbers": False}
    )
    wb.set_properties({"title": titulo, "author": "", "comments": ""})
    fonte = {"font_name": "Calibri", "font_size": 11, "valign": "top"}
    cab = {**fonte, "bold": True, "bottom": 1, "bottom_color": "#8A8CA3", "bg_color": "#F1F1F8"}
    usados: set[str] = set()
    total_linhas = 0
    try:
        for i, a in enumerate(abas[:20], 1):
            cols = [c if isinstance(c, dict) else {"nome": str(c)} for c in a.get("colunas") or []]
            linhas = a.get("linhas") or []
            if not cols:
                raise NaoMontou("cada aba precisa das colunas")
            if len(cols) > MAX_COLUNAS or len(linhas) > MAX_LINHAS:
                raise NaoMontou("a planilha é grande demais")
            tipos = [c.get("tipo") if c.get("tipo") in _FORMATOS else "texto" for c in cols]
            ws = wb.add_worksheet(_nome_da_aba(str(a.get("nome") or ""), i, usados))
            larg = [len(str(c.get("nome", ""))) for c in cols]
            for k, c in enumerate(cols):
                dir_ = {"align": "right"} if tipos[k] != "texto" else {}
                ws.write_string(0, k, str(c.get("nome", "")), wb.add_format({**cab, **dir_}))
            fmt = [wb.add_format({**fonte, **({"num_format": _FORMATOS[t]} if t in _FORMATOS else {"text_wrap": True})})
                   for t in tipos]  # fmt: skip
            somas = [0.0] * len(cols)
            for r, ln in enumerate(linhas, 1):
                if not isinstance(ln, list):
                    raise NaoMontou("cada linha é uma lista de valores, na ordem das colunas")
                for k, bruto in enumerate(ln[: len(cols)]):
                    v = _valor(bruto, tipos[k])
                    if isinstance(v, datetime):
                        ws.write_datetime(r, k, v, fmt[k])
                    elif isinstance(v, (int, float)):
                        ws.write_number(r, k, v, fmt[k])
                        somas[k] += v
                    elif v != "":
                        ws.write_string(r, k, str(v)[:32_000], fmt[k])
                    larg[k] = max(larg[k], min(50, len(str(bruto)) + (4 if tipos[k] == "dinheiro" else 0)))
            total_linhas += len(linhas)
            if linhas and any(c.get("somar") and t in ("numero", "dinheiro") for c, t in zip(cols, tipos, strict=True)):
                r = len(linhas) + 1  # a linha de total não conta no "5 linhas" do cartão
                for k, c in enumerate(cols):
                    f = wb.add_format(
                        {**fonte, "bold": True, "top": 1, "top_color": "#8A8CA3",
                         **({"num_format": _FORMATOS[tipos[k]]} if tipos[k] in _FORMATOS else {})}
                    )  # fmt: skip
                    if c.get("somar") and tipos[k] in ("numero", "dinheiro"):
                        faixa = f"{xl_rowcol_to_cell(1, k)}:{xl_rowcol_to_cell(r - 1, k)}"
                        ws.write_formula(r, k, f"=SUM({faixa})", f, round(somas[k], 10))
                    else:
                        ws.write_string(r, k, "Total" if k == 0 else "", f)
            for k, n in enumerate(larg):
                ws.set_column(k, k, max(9, min(50, n + 2)))
            ws.freeze_panes(1, 0)
    finally:
        wb.close()
    return {"abas": len(abas[:20]), "linhas": total_linhas}


def abas_da_tabela(nome: str, linhas: list[list[str]], com_total: bool) -> list[dict[str, Any]]:
    """Uma tabela da conversa ("Salvar como planilha"): o que está escrito vira número, dinheiro ou data de verdade.
    Com ``com_total``, a última linha é o total que a tela fez, e na planilha ele vira a soma das colunas."""
    cab, corpo = linhas[0], linhas[1:]
    fim = corpo.pop() if com_total and len(corpo) > 1 else None
    colunas = []
    for k, titulo in enumerate(cab):
        valores = [ln[k].strip() for ln in corpo if k < len(ln) and ln[k].strip() not in ("", "não sei")]
        tipo = "texto"
        if valores:
            for t in ("dinheiro", "porcento", "numero", "data"):
                marca = {"dinheiro": "R$", "porcento": "%"}.get(t, "")
                if all(marca in v and not isinstance(_valor(v, t), str) for v in valores):
                    tipo = t
                    break
        somar = bool(fim and k < len(fim) and tipo in ("numero", "dinheiro") and re.search(r"\d", fim[k]))
        colunas.append({"nome": titulo, "tipo": tipo, "somar": somar})
    return [{"nome": nome, "colunas": colunas, "linhas": corpo}]


# --- arquivo de texto e de código -------------------------------------------------------------------


def e_de_texto(nome: str) -> bool:
    """Os que ela escreve com montar_arquivo_de_texto: texto, código e CSV."""
    return tipos.tipo_de(nome) == TEXTO or extensao(nome) in CSV


def montar_texto(destino: Path, texto: str, nome: str) -> dict[str, Any]:
    from .leitura import examinar

    ext = extensao(nome)
    texto = _xml(texto.replace("\r\n", "\n")).strip("\n")
    if not texto.strip():
        raise NaoMontou("o texto do arquivo está vazio")
    if len(texto) > MAX_LETRAS:
        raise NaoMontou("o texto é longo demais para um arquivo só; divida em partes")
    if ext == "json":
        try:
            json.loads(texto)
        except ValueError as e:
            raise NaoMontou(f"o JSON não está certo: {e}") from None
    # O Excel só acerta os acentos de um CSV com a marca no começo, e o Windows quer \r\n nos comandos dele.
    codigo = "utf-8-sig" if ext in (*CSV, "ps1") else "utf-8"
    fim = "\r\n" if ext in ("bat", "cmd", "ps1") else "\n"
    destino.write_bytes((texto + "\n").replace("\n", fim).encode(codigo))
    return examinar(destino, tipos.tipo_de(nome) or TEXTO)


def montar(tipo: str, destino: Path, conteudo: Any, titulo: str = "", nome: str = "") -> dict[str, Any]:
    if nome and e_de_texto(nome):
        return montar_texto(destino, str(conteudo), nome)
    if tipo == PLANILHA:
        return montar_planilha(destino, conteudo, titulo)
    return (montar_pdf if tipo == PDF else montar_word)(destino, str(conteudo), titulo)


__all__ = ["EXTENSAO", "Bloco", "NaoMontou", "blocos", "e_de_texto", "limpo", "montar"]
