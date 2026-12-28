"""Onde está o Claude Code que pensa pela Alice.

Quem já tem o Claude no PC usa o que existe; quem não tem recebe uma cópia na pasta da Alice
(``runtimes/claude/<versão>``), instalada pelo npm do Node da Alice com versão fixa (``alice claude instalar``).
O pacote do npm traz o executável de verdade (``bin/claude.exe`` nos três sistemas), então o núcleo nunca passa
pelo ``claude.cmd`` do Windows.
"""

from __future__ import annotations

import os
import shutil
from collections.abc import Mapping
from pathlib import Path

from . import pastas

VERSAO = "2.1.353"
PACOTE = "@anthropic-ai/claude-code"


def pasta(env: Mapping[str, str] | None = None) -> Path:
    return pastas.runtimes(env) / "claude" / VERSAO


def portatil(env: Mapping[str, str] | None = None) -> Path | None:
    exe = pasta(env) / "node_modules" / "@anthropic-ai" / "claude-code" / "bin" / "claude.exe"
    return exe if exe.is_file() else None


def achar(env: Mapping[str, str] | None = None) -> tuple[str, str] | None:
    """(caminho, origem): "configurado" (ALICE_CLAUDE_BIN), "alice" (a cópia da pasta da Alice) ou "pc"."""
    amb = os.environ if env is None else env
    if amb.get("ALICE_CLAUDE_BIN"):
        return amb["ALICE_CLAUDE_BIN"], "configurado"
    if exe := portatil(env):
        return str(exe), "alice"
    if no_pc := shutil.which("claude"):
        return no_pc, "pc"
    return None


def binario(env: Mapping[str, str] | None = None) -> str:
    """O que o núcleo chama: o achado, ou "claude" (o erro de não achar aparece na primeira conversa)."""
    achado = achar(env)
    return achado[0] if achado else "claude"
