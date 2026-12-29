"""Tira de cada arquivo o que a Alice lê (texto e imagem) e o que a prévia mostra. Nada aqui executa o que há dentro:
macro, script e link não rodam. Um arquivo estragado, ou feito para travar, vira ``NaoAbriu``."""

from __future__ import annotations

import base64
import contextlib
import csv
import io
import threading
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import Decimal
from pathlib import Path
from typing import Any

from .tipos import CSV, FOTO, MB, PDF, PLANILHA, TEXTO, WORD, extensao

LADO_DO_MODELO = 1568  # acima disso o modelo reduz sozinho
POUCO_TEXTO = 20  # página com menos letras que isso é foto de papel: vai como imagem
MAX_PIXELS = 120_000_000
MAX_ZIP_ABERTO = 600 * MB
MAX_LETRAS_TEXTO = 5_000_000
LINHAS_DA_PREVIA, COLUNAS_DA_PREVIA = 200, 30
LINHAS_DE_TEXTO = 2000  # por vez, na prévia de um arquivo de texto
LETRAS_DA_PREVIA = 400_000  # o que cabe num pedido do celular
LETRAS_POR_PAGINA = 2600
_PDFIUM = threading.RLock()  # o PDFium não aceita dois fios ao mesmo tempo


class NaoAbriu(ValueError):
    """Vazio, cortado ou estragado."""


class PedeSenha(ValueError):
    """PDF com senha: ainda não foi dada, ou a que veio não abriu."""


@dataclass(frozen=True)
class Parte:
    """Um pedaço do arquivo: a página de um PDF, a aba de uma planilha, ou ele inteiro."""

    numero: int
    rotulo: str
    texto: str
    imagem: bytes | None = None  # JPEG


# --- PDF ------------------------------------------------------------------------------------------


@contextlib.contextmanager
def _pdf(caminho: Path, senha: str | None = None) -> Iterator[Any]:
    import pypdfium2 as pdfium
    import pypdfium2.raw as cru

    with _PDFIUM:
        try:
            doc = pdfium.PdfDocument(str(caminho), password=senha)
        except pdfium.PdfiumError as e:
            if getattr(e, "err_code", None) == cru.FPDF_ERR_PASSWORD or "password" in str(e).lower():
                raise PedeSenha("este PDF pede uma senha") from None
            raise NaoAbriu("o PDF não abriu") from None
        try:
            if len(doc) < 1:
                raise NaoAbriu("o PDF não tem páginas")
            yield doc
        except pdfium.PdfiumError:
            raise NaoAbriu("o PDF não abriu") from None
        finally:
            doc.close()


def abrir_com_senha(caminho: Path, senha: str, destino: Path) -> None:
    """Grava uma cópia já aberta. A senha é usada só aqui."""
    with _pdf(caminho, senha) as doc:
        doc.save(str(destino), flags=3)  # FPDF_REMOVE_SECURITY


def _pagina_imagem(pagina: Any, lado: int) -> Any:
    larg, alt = pagina.get_size()
    escala = min(lado / max(larg, alt, 1), 6)
    return pagina.render(scale=escala, may_draw_forms=True).to_pil().convert("RGB")


def _ler_pdf(caminho: Path, inicio: int, fim: int) -> Iterator[Parte]:
    n = inicio
    while n <= fim:
        with _pdf(caminho) as doc:  # abre e fecha a cada lote, para não segurar a prévia de outro arquivo
            total = len(doc)
            for n in range(n, min(n + 10, fim + 1, total + 1)):  # noqa: B020
                pagina = doc[n - 1]
                texto = pagina.get_textpage().get_text_bounded().replace("\r\n", "\n").replace("\r", "\n").strip()
                img = _jpeg(_pagina_imagem(pagina, LADO_DO_MODELO)) if len(texto) < POUCO_TEXTO else None
                yield Parte(n, f"página {n}", texto, img)
        n += 1
        if n > total:
            return


# --- foto -----------------------------------------------------------------------------------------


def _abrir_foto(caminho: Path) -> Any:
    from PIL import Image, ImageOps

    try:
        img = Image.open(caminho, formats=("JPEG", "PNG", "WEBP", "GIF", "BMP", "MPO"))
        if img.width * img.height > MAX_PIXELS:
            raise NaoAbriu("a foto é grande demais")
        img.draft("RGB", (2400, 2400))  # JPEG grande: decodifica já menor
        img = ImageOps.exif_transpose(img)
        if img.mode in ("RGBA", "LA", "P"):
            img = img.convert("RGBA")
            fundo = Image.new("RGB", img.size, "white")
            fundo.paste(img, mask=img.getchannel("A"))
            return fundo
        return img.convert("RGB")
    except NaoAbriu:
        raise
    except Exception:  # noqa: BLE001 (o Pillow levanta de tudo com arquivo estragado)
        raise NaoAbriu("a foto não abriu") from None


def _jpeg(img: Any, qualidade: int = 82) -> bytes:
    b = io.BytesIO()
    img.save(b, "JPEG", quality=qualidade, optimize=True)
    return b.getvalue()


def _reduzir(img: Any, lado: int) -> Any:
    if max(img.size) > lado:
        img = img.copy()
        img.thumbnail((lado, lado))
    return img


# --- planilha -------------------------------------------------------------------------------------


def _conferir_zip(caminho: Path) -> None:
    try:
        with zipfile.ZipFile(caminho) as z:
            if sum(i.file_size for i in z.infolist()) > MAX_ZIP_ABERTO:
                raise NaoAbriu("o arquivo aberto é grande demais")
    except (zipfile.BadZipFile, OSError):
        raise NaoAbriu("o arquivo não abriu") from None


def _numero(v: float | int | Decimal, casas: int | None = None) -> str:
    if casas is None:
        s = f"{v:,.10g}" if isinstance(v, float) else f"{v:,}"
        inteiro, _, resto = s.partition(".")
    else:
        inteiro, _, resto = f"{v:,.{casas}f}".partition(".")
    return inteiro.replace(",", ".") + (f",{resto}" if resto else "")


def celula(v: Any, formato: str = "") -> str:
    """O valor como ele vê na planilha, em português: "R$ 1.240,00", "29/12/2026", "12%"."""
    if v is None:
        return ""
    if isinstance(v, bool):
        return "sim" if v else "não"
    if isinstance(v, datetime):
        return v.strftime("%d/%m/%Y") if v.time() == time(0) else v.strftime("%d/%m/%Y %H:%M")
    if isinstance(v, date):
        return v.strftime("%d/%m/%Y")
    if isinstance(v, time):
        return v.strftime("%H:%M")
    if isinstance(v, (int, float, Decimal)):
        if "%" in formato:
            pct = float(v) * 100
            return _numero(pct, 0 if abs(pct - round(pct)) < 1e-9 else 2) + "%"
        if "R$" in formato or "[$R$" in formato:
            return ("-" if v < 0 else "") + "R$ " + _numero(abs(v), 2)
        if ".00" in formato:
            return _numero(v, 2)
        if isinstance(v, float) and v.is_integer():
            v = int(v)
        return _numero(v) if "#,##" in formato or isinstance(v, float) else str(v)
    return str(v)


@dataclass(frozen=True)
class Aba:
    nome: str
    linhas: list[list[str]]  # sem as linhas vazias do fim
    total: int  # quantas linhas com alguma coisa, contando o cabeçalho


def _aparar(linhas: list[list[str]]) -> list[list[str]]:
    while linhas and not any(linhas[-1]):
        linhas.pop()
    larg = max((i + 1 for ln in linhas for i, c in enumerate(ln) if c), default=0)
    return [(ln + [""] * larg)[:larg] for ln in linhas]


def _abas(caminho: Path, max_linhas: int = 5000, max_colunas: int = 100) -> list[Aba]:
    ext = extensao(caminho.name)
    if ext in ("csv", "tsv"):
        texto = _texto(caminho)
        amostra = texto[:4000]
        sep = "\t" if ext == "tsv" else max(";,\t", key=lambda s: amostra.count(s))
        todas: list[list[str]] = []
        n = 0
        try:
            for ln in csv.reader(io.StringIO(texto), delimiter=sep):
                if any(c.strip() for c in ln):
                    n += 1
                    if len(todas) < max_linhas:
                        todas.append([c.strip() for c in ln[:max_colunas]])
        except csv.Error:
            raise NaoAbriu("a planilha não abriu") from None
        return [Aba("Planilha", _aparar(todas), n)]
    _conferir_zip(caminho)
    import openpyxl

    try:
        wb = openpyxl.load_workbook(caminho, read_only=True, data_only=True, keep_links=False)
        try:
            out = []
            for ws in wb.worksheets:
                if ws.sheet_state != "visible":
                    continue
                linhas: list[list[str]] = []
                n = 0
                for ln in ws.iter_rows(max_col=max_colunas):
                    vals = [celula(c.value, c.number_format or "" if c.value is not None else "") for c in ln]
                    n += any(vals)
                    if len(linhas) < max_linhas:
                        linhas.append(vals)
                out.append(Aba(ws.title, _aparar(linhas), n))
            if not out:
                raise NaoAbriu("a planilha não tem abas")
            return out
        finally:
            wb.close()
    except NaoAbriu:
        raise
    except Exception:  # noqa: BLE001 (o openpyxl levanta de tudo com arquivo estragado)
        raise NaoAbriu("a planilha não abriu") from None


def _de_dados(a: Aba) -> int:
    """As linhas de dados: sem o cabeçalho e sem a de total."""
    tem_total = len(a.linhas) > 2 and a.linhas[-1][0].strip().lower().startswith("total")
    return max(0, a.total - 1 - tem_total)


# --- Word -----------------------------------------------------------------------------------------


def blocos_do_word(caminho: Path) -> list[dict[str, Any]]:
    """[{t: titulo|p|item|tabela, ...}] na ordem do documento."""
    _conferir_zip(caminho)
    import docx
    from docx.table import Table

    try:
        out: list[dict[str, Any]] = []
        for x in docx.Document(str(caminho)).iter_inner_content():
            if isinstance(x, Table):
                out.append({"t": "tabela", "linhas": [[c.text.strip() for c in ln.cells] for ln in x.rows[:500]]})
                continue
            texto = x.text.strip()
            if not texto:
                continue
            estilo = (x.style.name if x.style is not None else "") or ""
            if estilo == "Title":
                out.append({"t": "titulo", "n": 1, "texto": texto})
            elif estilo.startswith("Heading"):
                n = int(estilo[-1]) if estilo[-1].isdigit() else 2
                out.append({"t": "titulo", "n": min(n + 1, 3), "texto": texto})
            elif estilo.startswith("List"):
                out.append({"t": "item", "texto": texto})
            else:
                out.append({"t": "p", "texto": texto})
        return out
    except Exception:  # noqa: BLE001
        raise NaoAbriu("o documento não abriu") from None


# --- texto ----------------------------------------------------------------------------------------


def _texto(caminho: Path) -> str:
    with caminho.open("rb") as f:
        b = f.read(MAX_LETRAS_TEXTO)
    if b.startswith((b"\xff\xfe", b"\xfe\xff")):
        with contextlib.suppress(UnicodeDecodeError):
            return b.decode("utf-16")
    if b"\x00" in b:
        raise NaoAbriu("o arquivo não é de texto")
    try:
        return b.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        if e.start >= len(b) - 4:  # cortado no meio de uma letra pelo limite
            return b[: e.start].decode("utf-8-sig")
        return b.decode("cp1252", errors="replace")


# --- a porta de entrada -----------------------------------------------------------------------------


def examinar(caminho: Path, tipo: str) -> dict[str, Any]:
    """Confere que o arquivo abre e devolve o que o cartão mostra: páginas, abas, linhas, largura e altura."""
    if caminho.stat().st_size == 0 and tipo != TEXTO:
        raise NaoAbriu("o arquivo está vazio")
    if tipo == PDF:
        with _pdf(caminho) as doc:
            return {"paginas": len(doc)}
    if tipo == FOTO:
        img = _abrir_foto(caminho)
        return {"largura": img.width, "altura": img.height}
    if tipo == PLANILHA:
        abas = _abas(caminho)
        csv_ = {"csv": True} if extensao(caminho.name) in CSV else {}
        return {"abas": len(abas), "linhas": sum(_de_dados(a) for a in abas), **csv_}
    if tipo == WORD:
        blocos_do_word(caminho)
        return {}
    return {**_medir_texto(caminho), "ext": extensao(caminho.name)}


def texto_de(caminho: Path) -> str:
    return _texto(caminho)


def _medir_texto(caminho: Path) -> dict[str, int]:
    t = _texto(caminho)
    linhas = len(t.rstrip("\n").split("\n")) if t.strip() else 0
    if caminho.stat().st_size > MAX_LETRAS_TEXTO:  # um registro enorme: conta sem abrir tudo de uma vez
        with caminho.open("rb") as f:
            linhas = sum(p.count(b"\n") for p in iter(lambda: f.read(MB), b""))
    return {"linhas": linhas, "paginas_de_texto": max(1, -(-len(t) // LETRAS_POR_PAGINA))}


def partes(caminho: Path, tipo: str, inicio: int = 1, fim: int | None = None) -> Iterator[Parte]:
    """O conteúdo para o modelo ler, aos pedaços. `inicio` e `fim` são páginas, só para PDF."""
    if tipo == PDF:
        yield from _ler_pdf(caminho, max(1, inicio), fim or 10**9)
    elif tipo == FOTO:
        yield Parte(1, "", "", _jpeg(_reduzir(_abrir_foto(caminho), LADO_DO_MODELO)))
    elif tipo == PLANILHA:
        for n, a in enumerate(_abas(caminho), 1):
            corpo = "\n".join(" | ".join(ln) for ln in a.linhas)
            yield Parte(n, f"aba {a.nome}", corpo)
    elif tipo == WORD:
        linhas = []
        for b in blocos_do_word(caminho):
            if b["t"] == "tabela":
                linhas += [" | ".join(ln) for ln in b["linhas"]]
            else:
                linhas.append({"titulo": "# ", "item": "- "}.get(b["t"], "") + b["texto"])
        yield Parte(1, "", "\n".join(linhas))
    else:
        yield Parte(1, "", _texto(caminho))


def _url(img: Any, lado: int, teto: int) -> dict[str, Any]:
    """Uma imagem pronta para a tela, que cabe num pedido do celular (`teto` em bytes)."""
    img = _reduzir(img, lado)
    for q in (82, 70, 55, 40):
        b = _jpeg(img, q)
        if len(b) <= teto:
            break
    else:
        while len(b) > teto and max(img.size) > 200:
            img = _reduzir(img, int(max(img.size) * 0.75))
            b = _jpeg(img, 60)
    return {
        "imagem": "data:image/jpeg;base64," + base64.b64encode(b).decode(),
        "largura": img.width,
        "altura": img.height,
    }


TETO_DA_IMAGEM = 220 * 1024


def _previa_texto(caminho: Path, pagina: int, resumo: bool) -> dict[str, Any]:
    """Aos pedaços de 2.000 linhas (`pagina`), como a tela pede."""
    todas = _texto(caminho).rstrip("\n").split("\n")
    if todas == [""] or not any(ln.strip() for ln in todas):
        return {"tipo": TEXTO, "texto": "", "cortado": False, "de": 0, "ate": 0, "linhas": 0}
    n = max(1, pagina)
    de = (n - 1) * LINHAS_DE_TEXTO
    quantas, letras = (30, 1200) if resumo else (LINHAS_DE_TEXTO, LETRAS_DA_PREVIA)
    pedaco = "\n".join(todas[de : de + quantas])
    total = _medir_texto(caminho)["linhas"]
    ate = min(de + quantas, len(todas))
    return {
        "tipo": TEXTO,
        "texto": pedaco[:letras],
        "cortado": ate < total or len(pedaco) > letras,
        "de": de + 1,
        "ate": ate,
        "linhas": total,
    }


def previa(
    caminho: Path, tipo: str, *, pagina: int = 1, lado: int = 1400, resumo: bool = False, original: bool = False
) -> dict[str, Any]:
    """O que a tela mostra dentro da Alice. `resumo`: só o começo, para o cartão. `original`: o texto cru de um CSV."""
    if original and extensao(caminho.name) in CSV:
        tipo = TEXTO
    if tipo == PDF:
        with _pdf(caminho) as doc:
            total = len(doc)
            n = max(1, min(pagina, total))
            img = _pagina_imagem(doc[n - 1], lado)
        return {"tipo": tipo, "pagina": n, "paginas": total, **_url(img, lado, TETO_DA_IMAGEM)}
    if tipo == FOTO:
        return {"tipo": tipo, **_url(_abrir_foto(caminho), lado, TETO_DA_IMAGEM)}
    if tipo == PLANILHA:
        n_lin, n_col = (5, 4) if resumo else (LINHAS_DA_PREVIA, COLUNAS_DA_PREVIA)
        abas = _abas(caminho, max_linhas=n_lin, max_colunas=n_col)
        abas = abas[:1] if resumo else abas[:20]
        return {"tipo": tipo, "abas": [{"nome": a.nome, "linhas": a.linhas, "total": a.total} for a in abas]}
    if tipo == WORD:
        b = blocos_do_word(caminho)
        return {"tipo": tipo, "blocos": b[:8] if resumo else b[:600], "cortado": len(b) > 600}
    return _previa_texto(caminho, pagina, resumo)


__all__ = [
    "Aba",
    "NaoAbriu",
    "Parte",
    "PedeSenha",
    "TEXTO",
    "abrir_com_senha",
    "blocos_do_word",
    "examinar",
    "partes",
    "previa",
    "texto_de",
]
