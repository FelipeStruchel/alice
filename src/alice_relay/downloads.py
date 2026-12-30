"""Instaladores do app de PC: a pasta servida em ``/download/`` e o que as páginas dizem sobre ela.

A pasta é a cópia de um release ``pc-vX.Y.Z`` (``deploy/relay/atualizar-downloads.sh``). A versão, a data e o tamanho
que aparecem no site saem dos ``latest*.yml`` que o electron-builder publica junto, os mesmos que o app de PC lê para
se atualizar, então ninguém escreve número de versão à mão. Um sistema só conta como publicado quando o instalador
dele está na pasta, inteiro: enquanto a cópia não termina, a página diz que ainda não saiu.

As páginas marcam o que o servidor preenche:

- ``{{windows.versao}}``, ``{{mac.tamanho}}``, ``{{linux.arquivo}}``...: dados de um sistema publicado;
- ``<!--[windows]-->...<!--[/windows]-->``: só aparece com o sistema publicado, e ``[sem-windows]`` com ele em falta;
- ``[algum]`` e ``[nenhum]``: com pelo menos um instalador publicado, ou com nenhum.
"""

from __future__ import annotations

import html
import logging
import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

log = logging.getLogger("alice_relay")

# Sistema: o arquivo de versão dele e o final do nome do instalador que a pessoa baixa (no Mac, o dmg; o zip é só
# da atualização sozinha).
SISTEMAS = {
    "windows": ("latest.yml", ".exe"),
    "mac": ("latest-mac.yml", ".dmg"),
    "linux": ("latest-linux.yml", ".AppImage"),
}
NOMES = {"windows": "para Windows", "mac": "para Mac com chip Apple", "linux": "para Linux"}
# Só o que um release tem sai em /download/: nada de outro arquivo que alguém deixe na pasta.
PUBLICO = re.compile(
    r"Alice-[\w.-]+\.(?:exe|dmg|zip|AppImage)(?:\.blockmap)?|latest(?:-mac|-linux)?\.yml|SHA256SUMS\.txt"
)
MESES = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split()
BRASILIA = timezone(timedelta(hours=-3))

_VERSAO = re.compile(r"^version:\s*['\"]?(\d+\.\d+\.\d+(?:-[\w.]+)?)['\"]?\s*$", re.M)
_DATA = re.compile(r"^releaseDate:\s*['\"]?([^'\"\n]+?)['\"]?\s*$", re.M)
_ARQUIVO = re.compile(r"^\s*-\s+url:\s*['\"]?([^'\"\n]+?)['\"]?\s*\n((?:\s{4,}\S.*\n?)*)", re.M)
_TAMANHO = re.compile(r"^\s+size:\s*(\d+)\s*$", re.M)
_BLOCO = re.compile(r"<!--\[([a-z-]+)\]-->(.*?)<!--\[/\1\]-->", re.S)
_CAMPO = re.compile(r"\{\{([a-z.]+)\}\}")


@dataclass(frozen=True)
class Instalador:
    versao: str
    arquivo: str
    bytes: int
    data: str  # "29 de dezembro de 2026"

    @property
    def tamanho(self) -> str:
        return f"{max(1, round(self.bytes / 1_000_000))} MB"


def _por_extenso(iso: str) -> str:
    d = datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(BRASILIA)
    return f"{'1º' if d.day == 1 else d.day} de {MESES[d.month - 1]} de {d.year}"


def _instalador(pasta: Path, latest: str, final: str) -> Instalador | None:
    try:
        texto = (pasta / latest).read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return None
    versao, data = _VERSAO.search(texto), _DATA.search(texto)
    if not versao or not data:
        log.warning("%s sem versão ou data", latest)
        return None
    for nome, resto in _ARQUIVO.findall(texto):
        tamanho = _TAMANHO.search(resto)
        if not nome.endswith(final) or not PUBLICO.fullmatch(nome) or not tamanho:
            continue
        try:
            if (pasta / nome).stat().st_size != int(tamanho[1]):
                return None  # a cópia ainda não terminou
            return Instalador(versao[1], nome, int(tamanho[1]), _por_extenso(data[1]))
        except (OSError, ValueError):
            return None
    return None


def instaladores(pasta: Path | None) -> dict[str, Instalador]:
    """Os instaladores publicados na pasta, na ordem de ``SISTEMAS``."""
    if pasta is None:
        return {}
    achados = {s: _instalador(pasta, latest, final) for s, (latest, final) in SISTEMAS.items()}
    return {s: i for s, i in achados.items() if i}


def _lista(itens: list[str]) -> str:
    return " e ".join(filter(None, [", ".join(itens[:-1]), itens[-1]])) if itens else ""


def preencher(pagina: str, publicados: Mapping[str, Instalador]) -> str:
    """A página com os blocos certos e os dados dos instaladores no lugar das marcas."""
    ligados = {"algum" if publicados else "nenhum"}
    ligados |= {s if s in publicados else f"sem-{s}" for s in SISTEMAS}

    def bloco(m: re.Match[str]) -> str:
        return _BLOCO.sub(bloco, m[2]) if m[1] in ligados else ""

    campos = {
        f"{s}.{campo}": getattr(i, campo)
        for s, i in publicados.items()
        for campo in ("versao", "arquivo", "tamanho", "data")
    }
    campos["sistemas"] = _lista([NOMES[s] for s in publicados])
    todos = len(publicados) == len(SISTEMAS)
    campos["quantos"] = "Os três instaladores estão" if todos else "O que já dá para baixar está"
    return _CAMPO.sub(lambda m: html.escape(campos.get(m[1], m[0])), _BLOCO.sub(bloco, pagina))
