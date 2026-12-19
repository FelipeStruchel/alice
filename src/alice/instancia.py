"""Quem é a alice-api que está rodando: de qual pasta e commit veio, e de quando são as telas.

A API responde isso em ``/api/instancia`` (só no PC; o nó não deixa o celular chegar lá). O lançador compara com
o código desta pasta para não seguir usando uma API velha depois de um ``git pull``.
"""

from __future__ import annotations

import os
import subprocess
from datetime import datetime
from pathlib import Path
from typing import Any

RAIZ = Path(__file__).resolve().parents[2]
_FONTES_DAS_TELAS = ("src", "public")


def commit(raiz: Path = RAIZ) -> str | None:
    """Commit do checkout, ou None fora de um repositório git (ou sem o git instalado)."""
    if not (raiz / ".git").exists():
        return None
    try:
        r = subprocess.run(  # noqa: S603 (git do próprio usuário, argumentos fixos)
            ["git", "-C", str(raiz), "rev-parse", "HEAD"],  # noqa: S607
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if r.returncode != 0:
        return None
    return r.stdout.strip() or None


def pasta_web(ambiente: dict[str, str] | None = None) -> Path:
    """Onde ficam as telas compiladas: ALICE_WEB, se definida, ou cliente/dist deste checkout."""
    amb = {**os.environ, **(ambiente or {})}
    return Path(amb["ALICE_WEB"]).expanduser() if amb.get("ALICE_WEB") else RAIZ / "cliente" / "dist"


def _mtime(p: Path) -> float | None:
    try:
        return p.stat().st_mtime
    except OSError:
        return None


def telas_geradas_em(web: Path) -> datetime | None:
    m = _mtime(web / "index.html")
    return datetime.fromtimestamp(m) if m is not None else None


def _fonte_mais_nova(raiz: Path) -> float | None:
    mais_nova: float | None = None
    for nome in _FONTES_DAS_TELAS:
        pasta = raiz / "cliente" / nome
        if not pasta.is_dir():
            continue
        for dirpath, _, arquivos in os.walk(pasta):
            for a in arquivos:
                m = _mtime(Path(dirpath) / a)
                if m is not None and (mais_nova is None or m > mais_nova):
                    mais_nova = m
    return mais_nova


def telas_atrasadas(web: Path, raiz: Path = RAIZ) -> bool:
    """True se as telas não foram compiladas ou se o código do app mudou depois da última compilação."""
    fonte = _fonte_mais_nova(raiz)
    if fonte is None:
        return False  # sem o código do app aqui (ALICE_WEB aponta para outro lugar): nada a comparar
    gerada = _mtime(web / "index.html")
    return gerada is None or fonte > gerada + 1


def comando_compilar(raiz: Path = RAIZ) -> str:
    return f"cd {raiz / 'cliente'} && npm ci && npm run build:pc"


def descrever(web: Path) -> dict[str, Any]:
    """O que a API diz de si ao subir; as telas são lidas de novo a cada pedido (o build troca os arquivos)."""
    return {"pid": os.getpid(), "raiz": str(RAIZ), "commit": commit(), "web": str(web)}
