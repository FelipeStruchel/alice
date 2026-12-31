"""Achar e abrir um programa instalado, pelo nome que ele diz ("abre o Spotify").

O nome vira sempre um programa do sistema: um atalho do menu Iniciar, um ``.app`` ou um ``.desktop``. Um caminho, um
script ou um arquivo baixado nunca é aceito como programa, então liberar "Spotify" não libera outra coisa.
"""

from __future__ import annotations

import configparser
import os
import shlex
import shutil
import subprocess
import sys
import threading
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote

from alice_sistema import processos

from ..arquivos.deposito import Problema
from ..portao.livro import sem_acento

# abrem um terminal ou rodam o que se pede: para isso existe rodar_comando, que mostra o comando
_NAO = {
    "terminal", "powershell", "windows powershell", "cmd", "command prompt", "prompt de comando", "windows terminal",
    "iterm", "iterm2", "konsole", "gnome-terminal", "xterm", "uxterm", "alacritty", "kitty", "wezterm", "bash",
    "regedit", "registry editor", "editor do registro", "run", "executar", "script editor", "editor de scripts",
    "automator", "keychain access", "acesso as chaves", "wsl", "ubuntu",  # amarracao: ok (não abre o terminal dele)
}  # fmt: skip


@dataclass(frozen=True)
class Programa:
    id: str  # o que fica na permissão: muda se o programa for outro
    nome: str
    alvo: str


def _pastas() -> list[Path]:
    if sys.platform == "win32":
        return [Path(b) / "Microsoft/Windows/Start Menu/Programs" for n in ("ProgramData", "APPDATA")
                if (b := os.environ.get(n))]  # fmt: skip
    if sys.platform == "darwin":
        return [Path("/Applications"), Path("/System/Applications"), Path.home() / "Applications"]
    dados = os.environ.get("XDG_DATA_HOME") or str(Path.home() / ".local/share")
    outros = (os.environ.get("XDG_DATA_DIRS") or "/usr/local/share:/usr/share").split(":")
    extras = ["/var/lib/flatpak/exports/share", str(Path.home() / ".local/share/flatpak/exports/share"),
              "/var/lib/snapd/desktop"]  # fmt: skip
    return [Path(d) / "applications" for d in dict.fromkeys([dados, *outros, *extras]) if d]


def listar() -> list[Programa]:
    achados: dict[str, Programa] = {}
    for base in _pastas():
        for p in _programas_em(base):
            achados.setdefault(sem_acento(p.nome), p)
    return [p for n, p in achados.items() if n not in _NAO]


def _programas_em(base: Path) -> list[Programa]:
    if not base.is_dir():
        return []
    if sys.platform == "win32":
        return [Programa(f"lnk:{x.relative_to(base).as_posix().lower()}", x.stem, str(x)) for x in base.rglob("*.lnk")]
    if sys.platform == "darwin":
        return [Programa(f"app:{x}", x.stem, str(x)) for d in (base, *_subpastas(base)) for x in d.glob("*.app")]
    return [p for x in base.rglob("*.desktop") if (p := _do_desktop(x, base)) is not None]


def _subpastas(base: Path) -> list[Path]:
    return [x for x in base.iterdir() if x.is_dir() and x.suffix != ".app"]


def _do_desktop(x: Path, base: Path) -> Programa | None:
    c = configparser.ConfigParser(interpolation=None, strict=False)
    try:
        c.read(x, encoding="utf-8")
        d = c["Desktop Entry"]
    except (configparser.Error, KeyError, OSError, UnicodeDecodeError):
        return None
    if d.get("Type") != "Application" or d.get("NoDisplay") == "true" or d.get("Terminal") == "true":
        return None
    if not d.get("Exec") or not d.get("Name"):
        return None
    return Programa(f"desktop:{x.relative_to(base).as_posix()}", d.get("Name[pt_BR]") or d["Name"], str(x))


def achar(nome: str) -> Programa:
    """O programa com esse nome. Quem se parece com vários pede o nome certo."""
    q = sem_acento(" ".join(nome.split()))
    if not q or "/" in nome or "\\" in nome:
        raise Problema("programa", "Diga o nome do programa, como aparece no menu do computador.")
    if q in _NAO:
        raise Problema("programa", "Para rodar um comando eu uso rodar_comando, que mostra o comando antes.")
    todos = listar()
    iguais = [p for p in todos if sem_acento(p.nome) == q]
    if iguais:
        return iguais[0]
    parecidos = [p for p in todos if q in sem_acento(p.nome).split() or sem_acento(p.nome).startswith(q)]
    if len(parecidos) == 1:
        return parecidos[0]
    if parecidos:
        raise Problema("programa", "Há mais de um com esse nome: " + ", ".join(p.nome for p in parecidos[:5]) + ".")
    raise Problema("programa", f"Não achei o {nome.strip()[:60]} neste computador.")


def abrir(p: Programa, arquivo: Path | None = None) -> None:
    """Abre como se ele tivesse clicado. Não espera o programa fechar."""
    try:
        if sys.platform == "win32":  # pragma: no cover (só no Windows)
            if arquivo is None:
                os.startfile(p.alvo)  # type: ignore[attr-defined]  # noqa: S606
            else:
                os.startfile(p.alvo, "open", subprocess.list2cmdline([str(arquivo)]))  # type: ignore[attr-defined]  # noqa: S606
            return
        if sys.platform == "darwin":
            _soltar(["/usr/bin/open", "-a", p.alvo, *([str(arquivo)] if arquivo else [])])
            return
        _soltar(_exec_do_desktop(Path(p.alvo), arquivo))
    except (OSError, ValueError) as e:
        raise Problema("programa", f"Não consegui abrir o {p.nome}.") from e


def abrir_arquivo(arquivo: Path) -> None:
    """Com o programa padrão dele."""
    if sys.platform == "win32":  # pragma: no cover (só no Windows)
        os.startfile(str(arquivo))  # type: ignore[attr-defined]  # noqa: S606
    elif sys.platform == "darwin":
        _soltar(["/usr/bin/open", str(arquivo)])
    else:
        _soltar(["xdg-open", str(arquivo)])


def abrir_nota(nota: Path) -> None:
    """No Obsidian, pelo endereço que ele registra no sistema (``obsidian://open?path=``)."""
    uri = f"obsidian://open?path={quote(str(nota), safe='')}"
    try:
        if sys.platform == "win32":  # pragma: no cover (só no Windows)
            os.startfile(uri)  # type: ignore[attr-defined]  # noqa: S606
        else:
            _soltar(["/usr/bin/open" if sys.platform == "darwin" else "xdg-open", uri])
    except OSError as e:
        raise Problema("programa", "Não consegui abrir o Obsidian.") from e


def _exec_do_desktop(x: Path, arquivo: Path | None) -> list[str]:
    c = configparser.ConfigParser(interpolation=None, strict=False)
    c.read(x, encoding="utf-8")
    out: list[str] = []
    usou = False
    for parte in shlex.split(c["Desktop Entry"]["Exec"]):
        if parte in ("%f", "%F", "%u", "%U"):
            usou = True
            if arquivo is not None:
                out.append(str(arquivo) if parte.lower() == "%f" else arquivo.as_uri())
        elif parte in ("%i", "%c", "%k", "%d", "%D", "%n", "%N", "%v", "%m"):
            continue
        else:
            out.append(parte.replace("%%", "%"))
    if arquivo is not None and not usou:
        out.append(str(arquivo))
    if not out or shutil.which(out[0]) is None:
        raise OSError("o programa não está mais instalado")
    return out


def _soltar(cmd: list[str]) -> None:
    p = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,  # noqa: S603
                         env=ambiente(), **processos.opcoes_novo_grupo())  # fmt: skip
    threading.Thread(target=p.wait, daemon=True).start()  # recolhe quando ele fechar


def ambiente() -> dict[str, str]:
    """O ambiente dele, sem nada da Alice: endereço, pasta e chaves não vão para programa nenhum."""
    fora = ("ALICE", "ANTHROPIC", "CLAUDE", "VOYAGE", "GEMINI", "GOOGLE_API", "OPENAI", "NEO4J")
    return {
        k: v
        for k, v in os.environ.items()
        if not k.upper().startswith(fora) and not any(x in k.upper() for x in ("TOKEN", "SECRET", "PASSWORD"))
    }
