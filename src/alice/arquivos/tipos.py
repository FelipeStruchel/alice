"""O que a Alice abre, os limites e as frases de quando não dá."""

from __future__ import annotations

import re
import unicodedata
from pathlib import PurePath

MB = 1024 * 1024
POR_VEZ = 10
LIMITE_PC = 100 * MB
LIMITE_CELULAR = 25 * MB

FOTO, PDF, PLANILHA, WORD, TEXTO = "foto", "pdf", "planilha", "word", "texto"

_EXTENSOES = {
    FOTO: ("jpg", "jpeg", "png", "webp", "gif", "bmp"),
    PDF: ("pdf",),
    PLANILHA: ("xlsx", "xlsm", "csv", "tsv"),
    WORD: ("docx",),
    TEXTO: (
        "txt", "md", "markdown", "log", "json", "xml", "yaml", "yml", "toml", "ini", "html", "htm", "css", "svg",
        "py", "js", "jsx", "ts", "tsx", "sql", "java", "kt", "c", "h", "cpp", "cs", "go", "rs", "php", "rb", "lua", "r",
        "sh", "bash", "bat", "cmd", "ps1", "command",
    ),
}  # fmt: skip
_TIPO = {ext: tipo for tipo, exts in _EXTENSOES.items() for ext in exts}
# O que aparece no cartão: "Python, 10 linhas". O que não está aqui é "Texto".
_NOMES = {
    "json": "JSON", "xml": "XML", "yaml": "YAML", "yml": "YAML", "toml": "TOML", "ini": "INI", "html": "HTML",
    "htm": "HTML", "css": "CSS", "svg": "SVG", "py": "Python", "js": "JavaScript", "jsx": "JavaScript",
    "ts": "TypeScript", "tsx": "TypeScript", "sql": "SQL", "java": "Java", "kt": "Kotlin", "c": "C", "h": "C",
    "cpp": "C++", "cs": "C#", "go": "Go", "rs": "Rust", "php": "PHP", "rb": "Ruby", "lua": "Lua", "r": "R",
    "bat": "Comandos do Windows", "cmd": "Comandos do Windows", "ps1": "Comandos do Windows",
    "sh": "Comandos do Linux e do Mac", "bash": "Comandos do Linux e do Mac", "command": "Comandos do Mac",
}  # fmt: skip
# Rodam com dois cliques em algum sistema: a Alice mostra o texto e nunca manda o computador abrir.
COMANDOS = {"bat", "cmd", "ps1", "sh", "bash", "command"}
MARKDOWN = {"md", "markdown"}
CSV = {"csv", "tsv"}
MIMES = {
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "gif": "image/gif",
    "bmp": "image/bmp",
    "pdf": "application/pdf",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xlsm": "application/vnd.ms-excel.sheet.macroEnabled.12",
    "csv": "text/csv",
    "tsv": "text/tab-separated-values",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}

LEIO = "Leio foto, PDF, planilha, documento do Word e texto."
_VIDEO = {"mp4", "mov", "avi", "mkv", "webm", "m4v", "wmv", "3gp"}
_AUDIO = {"mp3", "m4a", "ogg", "opus", "wav", "aac", "flac", "wma"}
_COMPACTADO = {"zip", "rar", "7z", "gz", "tar", "bz2", "xz"}
_ANTIGOS = {"doc": "docx", "xls": "xlsx", "odt": "docx", "ods": "xlsx", "rtf": "docx"}


def extensao(nome: str) -> str:
    return PurePath(nome).suffix.lower().lstrip(".")


def tipo_de(nome: str) -> str | None:
    """O tipo pelo nome, ou None se ela não abre."""
    return _TIPO.get(extensao(nome))


def mime(nome: str) -> str:
    return MIMES.get(
        extensao(nome), "text/plain; charset=utf-8" if tipo_de(nome) == TEXTO else "application/octet-stream"
    )


def selo(nome: str) -> str:
    return (extensao(nome) or "?").upper()[:5]


def por_que_nao(nome: str) -> str | None:
    """A frase de quem ficou de fora pelo tipo (vem depois do nome do arquivo), ou None se ela abre."""
    ext = extensao(nome)
    if ext in _TIPO:
        return None
    if ext in _VIDEO:
        return f"ficou de fora: ainda não consigo ver vídeo. {LEIO}"
    if ext in _AUDIO:
        return f"ficou de fora: ainda não consigo ouvir áudio. {LEIO}"
    if ext in _COMPACTADO:
        return "ficou de fora: ainda não consigo abrir arquivo compactado. Se der, mande o que está dentro dele."
    if ext in _ANTIGOS:
        return f"ficou de fora: esse formato eu ainda não abro. Salve como .{_ANTIGOS[ext]} e mande de novo."
    if ext in ("heic", "heif"):
        return "ficou de fora: esse formato de foto eu ainda não abro. Salve como JPG e mande de novo."
    return f"ficou de fora: esse tipo eu ainda não abro. {LEIO}"


def motivo_curto(nome: str) -> str:
    """Para a lista do que ficou de fora numa pasta."""
    ext = extensao(nome)
    if ext in _VIDEO:
        return "Vídeo"
    if ext in _AUDIO:
        return "Áudio"
    if ext in _COMPACTADO:
        return "Arquivo compactado"
    return "Tipo que eu ainda não abro"


def tamanho(b: int) -> str:
    if b >= 1024 * MB:
        return f"{b / (1024 * MB):.1f} GB".replace(".", ",").replace(",0 ", " ")
    if b >= MB:
        return f"{round(b / MB)} MB"
    return f"{max(1, round(b / 1024))} KB"


def grande_demais(b: int, celular: bool) -> str:
    if celular:
        return f"tem {tamanho(b)}, e pelo celular vão até 25 MB. No app do PC cabe até 100 MB."
    return f"tem {tamanho(b)} e eu abro até 100 MB. Se der, mande só as páginas que importam."


def _n(n: int, um: str, varios: str) -> str:
    return f"{n:,}".replace(",", ".") + f" {um if n == 1 else varios}"


def detalhe(tipo: str, info: dict, autor: str = "felipe") -> str:
    """A linha embaixo do nome: "PDF, 1 página", "Planilha, 2 abas", "Planilha, 5 linhas" (as que ela faz)."""
    if tipo == PDF:
        return "PDF, " + _n(info["paginas"], "página", "páginas") if info.get("paginas") else "PDF"
    if tipo == PLANILHA:
        if info.get("csv"):
            return "CSV, " + _n(info["linhas"], "linha", "linhas") if info.get("linhas") else "CSV"
        if autor == "alice" or info.get("abas", 1) < 2:
            return "Planilha, " + _n(info["linhas"], "linha", "linhas") if info.get("linhas") else "Planilha"
        return "Planilha, " + _n(info["abas"], "aba", "abas")
    if tipo == TEXTO and "linhas" in info:
        ext = info.get("ext", "")
        if not info["linhas"]:
            return "Texto, vazio"
        if ext in MARKDOWN:
            return "Texto formatado" + (
                ", " + _n(info["paginas_de_texto"], "página", "páginas") if autor == "alice" else ""
            )
        return f"{_NOMES.get(ext, 'Texto')}, " + _n(info["linhas"], "linha", "linhas")
    return {FOTO: "Foto", WORD: "Documento", TEXTO: "Texto"}.get(tipo, "Arquivo")


_RESERVADOS = {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)), *(f"lpt{i}" for i in range(1, 10))}


def nome_seguro(nome: str, padrao: str = "arquivo") -> str:
    """Um nome que vale nos três sistemas, sem pasta no meio. Mantém os acentos dele."""
    nome = unicodedata.normalize("NFC", nome).replace("\\", "/").rsplit("/", 1)[-1]
    nome = "".join(c for c in nome if unicodedata.category(c)[0] != "C")
    nome = re.sub(r'[<>:"|?*]', " ", nome)
    nome = re.sub(r"\s+", " ", nome).strip().rstrip(" .")
    if nome.startswith("."):  # ".txt" não tem nome, e ponto na frente esconde o arquivo no Linux e no Mac
        nome = padrao + nome
    ext = PurePath(nome).suffix
    base = (nome[: -len(ext)] if ext else nome).strip(" .")
    if not base or base.lower() in _RESERVADOS:
        base = f"{padrao} {base}".strip()
    return base[: 100 - len(ext)].rstrip(" .") + ext[:12]
