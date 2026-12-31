"""Os lugares do computador: onde a Alice nunca entra, e o que ela pula dentro de uma pasta grande.

Três perguntas, sempre sobre o caminho de verdade (já sem atalho nem "..", com ``Path.resolve``):

- ``recusada``: a pasta é do sistema, da própria Alice ou escondida. Nem ele pedindo;
- ``muito_grande``: o usuário inteiro ou mais. Dá para liberar, com aviso;
- ``nunca``: senha de navegador, chave, credencial. Fica de fora mesmo dentro de uma pasta liberada e com o PC
  inteiro ligado.
"""

from __future__ import annotations

import fnmatch
import os
import sys
from pathlib import Path

# Pastas que guardam senha, chave ou sessão, em qualquer lugar do caminho (minúsculas).
_PASTAS = {
    ".ssh", ".gnupg", ".gpg", ".aws", ".azure", ".kube", ".docker", ".password-store", ".mozilla", ".thunderbird",
    ".alice", ".config", ".local", ".cache", ".claude", ".git-credentials", "keyrings", "keychains", "credentials",
    "google-chrome", "chromium", "bravesoftware", "microsoft-edge", "alice-navegador", "appdata", "application data",
    "$recycle.bin", "system volume information", "1password", "bitwarden", "keepass", "lastpass",
}  # fmt: skip
# Arquivos que são uma senha, uma chave ou um cofre.
_ARQUIVOS = (
    "id_rsa*", "id_dsa*", "id_ecdsa*", "id_ed25519*", "*.pem", "*.key", "*.p12", "*.pfx", "*.jks", "*.keystore",
    "*.kdbx", "*.kdb", "*.1pux", "*.agilekeychain", "*.opvault", "*.ppk", "*.ovpn", "*.gpg", "*.asc", ".env", ".env.*",
    "*.env", ".netrc", "_netrc", ".pgpass", ".npmrc", ".pypirc", "credentials", "credentials.*", "login data*",
    "logins.json", "logins-backup.json", "key4.db", "key3.db", "cert9.db", "cookies", "cookies.sqlite",
    "wallet.dat", "cofre.db*", "cofre.key", "ntuser.dat*", "segredos.env",
)  # fmt: skip


def casa() -> Path:
    return Path.home().resolve()


def de_sempre() -> list[tuple[str, Path]]:
    """Área de Trabalho, Documentos, Downloads...: o nome e onde estão de verdade (podem ter ido para o OneDrive)."""
    nomes = {
        "DESKTOP": ("Área de Trabalho", "Desktop"),
        "DOCUMENTS": ("Documentos", "Documents"),
        "DOWNLOAD": ("Downloads", "Downloads"),
        "PICTURES": ("Imagens", "Pictures"),
        "MUSIC": ("Músicas", "Music"),
        "VIDEOS": ("Vídeos", "Movies" if sys.platform == "darwin" else "Videos"),
    }
    dele = _do_registro() if sys.platform == "win32" else _do_xdg() if sys.platform != "darwin" else {}
    out = []
    for chave, (nome, padrao) in nomes.items():
        for p in (dele.get(chave), casa() / padrao, casa() / nome):
            if p is not None and p.is_dir() and p.resolve() != casa():
                out.append((nome, p.resolve()))
                break
    return out


def _do_xdg() -> dict[str, Path]:
    """``user-dirs.dirs``: XDG_DOCUMENTS_DIR="$HOME/Documentos"."""
    base = Path(os.environ.get("XDG_CONFIG_HOME") or casa() / ".config")
    try:
        linhas = (base / "user-dirs.dirs").read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeDecodeError):
        return {}
    out = {}
    for x in linhas:
        chave, _, v = x.strip().partition("=")
        if chave.startswith("XDG_") and chave.endswith("_DIR"):
            out[chave[4:-4]] = Path(v.strip('"').replace("$HOME", str(casa())))
    return out


def _do_registro() -> dict[str, Path]:  # pragma: no cover (só no Windows)
    import winreg

    nomes = {"DESKTOP": "Desktop", "DOCUMENTS": "Personal", "PICTURES": "My Pictures", "MUSIC": "My Music",
             "VIDEOS": "My Video", "DOWNLOAD": "{374DE290-123F-4565-9164-39C4925E467B}"}  # fmt: skip
    out = {}
    with winreg.OpenKey(  # type: ignore[attr-defined]
        winreg.HKEY_CURRENT_USER,  # type: ignore[attr-defined]
        r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
    ) as k:
        for chave, nome in nomes.items():
            try:
                out[chave] = Path(os.path.expandvars(winreg.QueryValueEx(k, nome)[0]))  # type: ignore[attr-defined]
            except OSError:
                continue
    return out


def do_sistema() -> list[Path]:
    if sys.platform == "win32":
        nomes = ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "APPDATA", "LOCALAPPDATA")
        return [Path(v).resolve() for n in nomes if (v := os.environ.get(n))]
    linux = ("bin", "boot", "dev", "etc", "lib", "lib64", "opt", "proc", "root", "run", "sbin", "sys", "usr", "var")
    mac = ("System", "Library", "Applications", "private/etc", "private/var/db", "cores")
    return [Path("/") / f for f in (*linux, *mac)]


def _no_sistema(p: Path) -> bool:
    if p.is_relative_to(casa()):
        partes = p.relative_to(casa()).parts
        return bool(partes) and (partes[0].startswith(".") or partes[0] in ("Library", "AppData"))
    fora = [Path("/run/media"), Path("/var/folders"), Path("/private/var/folders")]
    if any(p.is_relative_to(f) for f in fora) and len(p.parts) > 4:
        return False
    return any(p.is_relative_to(s) for s in do_sistema())


def recusada(p: Path, da_alice: Path) -> bool:
    """Do sistema, escondida ou da própria Alice (o cofre mora lá). O disco do sistema inteiro também."""
    alice = da_alice.resolve()
    if p.is_relative_to(alice):
        return True
    if p == Path(p.anchor) and any(s.is_relative_to(p) for s in do_sistema()):
        return True
    return _no_sistema(p) or nunca(p)


def do_sistema_ou_escondida(caminho: str) -> bool:
    """Para pular, dentro de uma pasta que contém o usuário inteiro, o que nunca é dele."""
    return _no_sistema(Path(caminho))


def muito_grande(p: Path, da_alice: Path) -> bool:
    """O usuário inteiro, o que está acima dele ou um disco inteiro: tem quase tudo dele."""
    c = casa()
    if p == c or c.is_relative_to(p) or da_alice.resolve().is_relative_to(p):
        return True
    return p == Path(p.anchor) or os.path.ismount(p)


def nunca(p: Path) -> bool:
    """Um lugar ou arquivo que ela não abre, não lista e não mexe."""
    c = casa()
    partes = p.relative_to(c).parts if p.is_relative_to(c) else p.parts
    if any(x.lower() in _PASTAS for x in partes):
        return True
    return arquivo_nunca(p.name)


def arquivo_nunca(nome: str) -> bool:
    n = nome.lower()
    return any(fnmatch.fnmatchcase(n, m) for m in _ARQUIVOS)


def pasta_nunca(nome: str) -> bool:
    return nome.lower() in _PASTAS


def trilha(p: Path, separador: str = " › ") -> str:
    """ "Documentos › RPG", como ele conhece o lugar."""
    from ..arquivos.pastas import NOMES

    c = casa()
    if p == c:
        return "Sua pasta de usuário"
    if p.is_relative_to(c):
        partes = list(p.relative_to(c).parts)
        partes[0] = NOMES.get(partes[0].lower(), partes[0])
        return separador.join(partes)
    return separador.join(x.rstrip("\\/") or x for x in p.parts if x != "/")
