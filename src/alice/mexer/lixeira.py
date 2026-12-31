"""A Lixeira do sistema, e tirar de lá de novo.

``mandar`` nunca apaga: se o sistema não tem uma Lixeira para aquele disco, levanta ``SemLixeira`` e o arquivo fica
onde está. O que volta de ``mandar`` serve para ``voltar`` achar o arquivo depois; se ela foi esvaziada, ``voltar``
levanta ``FileNotFoundError``.

- Linux: a especificação do freedesktop (``~/.local/share/Trash`` ou ``.Trash-<uid>`` no próprio disco).
- Mac: ``~/.Trash`` ou ``.Trashes/<uid>`` no próprio disco.
- Windows: o Shell do sistema (``SHFileOperationW``); depois o arquivo é achado em ``$Recycle.Bin``.
"""

from __future__ import annotations

import os
import struct
import sys
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote


class SemLixeira(OSError):
    """Este disco não tem Lixeira: ela não apaga, então não mexe."""


def mandar(p: Path) -> dict[str, Any]:
    if sys.platform == "win32":
        return _windows(p)
    if sys.platform == "darwin":
        return _mac(p)
    return _linux(p)


def esta_la(d: dict[str, Any]) -> bool:
    try:
        return os.path.lexists(_onde(d))
    except OSError:
        return False


def tirar(d: dict[str, Any], destino: Path) -> None:
    """Devolve ao ``destino``, que não pode existir."""
    origem = _onde(d)
    if not os.path.lexists(origem):
        raise FileNotFoundError("não está mais na Lixeira")
    sem_trocar(origem, destino)
    if info := d.get("info"):
        Path(info).unlink(missing_ok=True)


def _onde(d: dict[str, Any]) -> Path:
    if not d.get("la"):
        raise FileNotFoundError("não sei onde ficou na Lixeira")
    return Path(d["la"])


def sem_trocar(de: Path, para: Path) -> None:
    """Renomeia no mesmo disco sem nunca passar por cima do que já existe."""
    if sys.platform == "win32":
        os.rename(de, para)  # no Windows já falha se existir
        return
    if de.is_dir() and not de.is_symlink():
        if os.path.lexists(para):
            raise FileExistsError(para)
        os.rename(de, para)
        return
    try:
        os.link(de, para, follow_symlinks=False)  # falha se existir, sem janela entre conferir e mover
    except FileExistsError:
        raise
    except (OSError, NotImplementedError) as e:
        if getattr(e, "errno", None) == 18:  # EXDEV: outro disco
            raise
        if os.path.lexists(para):
            raise FileExistsError(para) from None
        os.rename(de, para)  # sistema de arquivos sem link (exFAT)
        return
    os.unlink(de)


def _livre(pasta: Path, nome: str) -> str:
    base, ext = os.path.splitext(nome)
    n, x = 1, nome
    while os.path.lexists(pasta / x) or os.path.lexists(pasta.parent / "info" / f"{x}.trashinfo"):
        n += 1
        x = f"{base} {n}{ext}"
    return x


def _disco(p: Path) -> Path:
    q = p.parent
    while not os.path.ismount(q):
        q = q.parent
    return q


def _linux(p: Path) -> dict[str, Any]:
    dados = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share")
    if not dados.is_absolute():
        dados = Path.home() / ".local" / "share"
    da_casa = dados / "Trash"
    da_casa.mkdir(parents=True, exist_ok=True, mode=0o700)
    if da_casa.stat().st_dev == p.lstat().st_dev:
        lix, caminho = da_casa, str(p)
    else:
        raiz = _disco(p)
        lix, caminho = raiz / f".Trash-{os.getuid()}", str(p.relative_to(raiz))
        try:
            lix.mkdir(mode=0o700, exist_ok=True)
        except OSError:
            raise SemLixeira("este disco não tem Lixeira") from None
        if lix.is_symlink() or lix.stat().st_uid != os.getuid() or lix.stat().st_dev != p.lstat().st_dev:
            raise SemLixeira("este disco não tem Lixeira")
    for sub in ("files", "info"):
        (lix / sub).mkdir(mode=0o700, exist_ok=True)
    nome = _livre(lix / "files", p.name)
    info = lix / "info" / f"{nome}.trashinfo"
    with open(info, "x", encoding="utf-8") as f:
        f.write(f"[Trash Info]\nPath={quote(caminho)}\nDeletionDate={datetime.now().strftime('%Y-%m-%dT%H:%M:%S')}\n")
    try:
        sem_trocar(p, lix / "files" / nome)
    except OSError:
        info.unlink(missing_ok=True)
        raise
    return {"la": str(lix / "files" / nome), "info": str(info)}


def _mac(p: Path) -> dict[str, Any]:
    lix = Path.home() / ".Trash"
    if not lix.exists() or lix.stat().st_dev != p.lstat().st_dev:
        lix = _disco(p) / ".Trashes" / str(os.getuid())
        try:
            lix.mkdir(mode=0o700, parents=True, exist_ok=True)
        except OSError:
            raise SemLixeira("este disco não tem Lixeira") from None
    nome = _livre(lix, p.name)
    sem_trocar(p, lix / nome)
    return {"la": str(lix / nome)}


def _windows(p: Path) -> dict[str, Any]:  # pragma: no cover (só no Windows)
    import ctypes
    from ctypes import wintypes

    class Op(ctypes.Structure):
        _fields_ = [
            ("hwnd", wintypes.HWND), ("wFunc", wintypes.UINT), ("pFrom", wintypes.LPCWSTR), ("pTo", wintypes.LPCWSTR),
            ("fFlags", ctypes.c_ushort), ("fAnyOperationsAborted", wintypes.BOOL),
            ("hNameMappings", ctypes.c_void_p), ("lpszProgressTitle", wintypes.LPCWSTR),
        ]  # fmt: skip

    lixeira = Path(p.anchor) / "$Recycle.Bin"
    if not lixeira.exists():
        raise SemLixeira("este disco não tem Lixeira")
    antes = {x for x, _ in _itens_windows(lixeira)}
    # DELETE; silencioso, sem perguntar, para a Lixeira; avisa se fosse apagar de vez (e aí a operação falha)
    de = ctypes.create_unicode_buffer(str(p) + "\0")  # a lista de arquivos termina com dois zeros
    op = Op(
        None, 3, ctypes.cast(de, wintypes.LPCWSTR), None, 0x0040 | 0x0010 | 0x0004 | 0x0400 | 0x4000, False, None, None
    )
    r = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))  # type: ignore[attr-defined]
    if r or op.fAnyOperationsAborted or p.exists():
        raise PermissionError(f"a Lixeira não aceitou ({r})")
    for r_, original in _itens_windows(lixeira):
        if r_ not in antes and os.path.normcase(original) == os.path.normcase(str(p)):
            return {"la": str(r_), "info": str(r_.with_name("$I" + r_.name[2:]))}
    return {"la": ""}


def _itens_windows(lixeira: Path) -> list[tuple[Path, str]]:  # pragma: no cover (só no Windows)
    """(o arquivo $R, de onde ele veio), lendo os $I de cada usuário que dá para ler."""
    out = []
    try:
        donos = [Path(x.path) for x in os.scandir(lixeira) if x.is_dir()]
    except OSError:
        return []
    for d in donos:
        try:
            infos = [Path(x.path) for x in os.scandir(d) if x.name.startswith("$I")]
        except OSError:
            continue
        for i in infos:
            try:
                b = i.read_bytes()
                if struct.unpack_from("<q", b)[0] == 2:
                    n = struct.unpack_from("<i", b, 24)[0]
                    nome = b[28 : 28 + 2 * n].decode("utf-16-le").rstrip("\0")
                else:
                    nome = b[24:544].decode("utf-16-le").split("\0")[0]
            except (OSError, struct.error, UnicodeDecodeError):
                continue
            out.append((i.with_name("$R" + i.name[2:]), nome))
    return out


def de_onde(info: Path) -> str:
    """O caminho original de um .trashinfo (Linux), para os testes e o suporte."""
    for linha in info.read_text(encoding="utf-8").splitlines():
        if linha.startswith("Path="):
            return unquote(linha[5:])
    return ""
