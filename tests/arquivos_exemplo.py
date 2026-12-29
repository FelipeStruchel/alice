"""Arquivos de mentira para os testes, feitos na hora."""

from __future__ import annotations

import io
from pathlib import Path


def pdf(paginas: list[str], *, senha: str | None = None) -> bytes:
    from reportlab.lib.pdfencrypt import StandardEncryption
    from reportlab.pdfgen import canvas

    b = io.BytesIO()
    c = canvas.Canvas(b, encrypt=StandardEncryption(senha, canPrint=0) if senha else None)
    for texto in paginas:
        for i, linha in enumerate(texto.split("\n")):
            c.drawString(72, 780 - 16 * i, linha)
        c.showPage()
    c.save()
    return b.getvalue()


def foto(larg: int = 640, alt: int = 480, *, formato: str = "PNG") -> bytes:
    from PIL import Image

    b = io.BytesIO()
    Image.new("RGB", (larg, alt), "#88aacc").save(b, formato)
    return b.getvalue()


def docx(paragrafos: list[str]) -> bytes:
    import docx as d

    doc = d.Document()
    for p in paragrafos:
        doc.add_paragraph(p)
    b = io.BytesIO()
    doc.save(b)
    return b.getvalue()


def xlsx(linhas: list[list[object]]) -> bytes:
    import openpyxl

    wb = openpyxl.Workbook()
    for ln in linhas:
        wb.active.append(ln)
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


def por(pasta: Path, nome: str, dados: bytes) -> Path:
    p = pasta / nome
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(dados)
    return p
