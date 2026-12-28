"""``alice claude``: achar, instalar e conferir o login do Claude Code que pensa pela Alice.

O app de PC usa isto na instalação (passo Este computador e passo Modelo). A cópia da Alice entra pelo npm do Node
da Alice, com versão fixa, em ``runtimes/claude/<versão>``; nada vai para o resto do sistema.
"""

from __future__ import annotations

import json
import os
import subprocess
from collections.abc import Callable
from pathlib import Path
from typing import Any

from alice_sistema import claude, processos

from . import runtimes

Rodar = Callable[..., subprocess.CompletedProcess]


def _rodar(cmd: list[str], **kw: Any) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, check=False, **processos.sem_janela(), **kw)  # noqa: S603 (o claude achado ou o npm da Alice)


def situacao(base: Path, rodar: Rodar = _rodar) -> dict[str, Any]:
    """{"caminho", "origem", "versao", "entrou"}; caminho None quando não há Claude neste PC."""
    env = {**os.environ, "ALICE_HOME": str(base)}
    achado = claude.achar(env)
    if not achado:
        return {"caminho": None, "origem": None, "versao": None, "entrou": False, "versao_da_alice": claude.VERSAO}
    exe, origem = achado
    versao = None
    entrou = False
    try:
        r = rodar([exe, "--version"], timeout=20)
        if r.returncode == 0 and r.stdout.strip():
            versao = r.stdout.strip().split()[0]
        r = rodar([exe, "auth", "status", "--json"], timeout=20)
        if r.returncode == 0:
            entrou = bool(json.loads(r.stdout or "{}").get("loggedIn"))
    except (OSError, subprocess.TimeoutExpired, ValueError):
        pass
    return {"caminho": exe, "origem": origem, "versao": versao, "entrou": entrou, "versao_da_alice": claude.VERSAO}


def instalar(base: Path, avisar: Callable[[str], None] = print, rodar: Rodar = _rodar) -> Path:
    """Instala a cópia da Alice (o Node da Alice primeiro, se faltar). Devolve o executável."""
    env = {**os.environ, "ALICE_HOME": str(base)}
    if (exe := claude.portatil(env)) is not None:
        avisar(f"  Claude Code {claude.VERSAO}: já instalado")
        return exe
    if runtimes.node_portatil(base) is None:
        avisar("  Node: instalando")
        runtimes.instalar_node(base, avisar=lambda _m: None)
    npm = runtimes.npm(base)
    if not npm:
        raise runtimes.ErroRuntime("o npm do Node da Alice não foi achado")
    destino = claude.pasta(env)
    destino.mkdir(parents=True, exist_ok=True)
    avisar(f"  Claude Code {claude.VERSAO}: baixando")
    r = rodar(
        [
            *npm,
            "install",
            "--prefix",
            str(destino),
            f"{claude.PACOTE}@{claude.VERSAO}",
            "--no-audit",
            "--no-fund",
            "--loglevel=error",
        ],
        timeout=900,
        env={**env, "npm_config_cache": str(base / "cache" / "npm"), "npm_config_update_notifier": "false"},
    )
    exe = claude.portatil(env)
    if r.returncode != 0 or exe is None:
        motivo = (r.stderr or r.stdout or "").strip().splitlines()[-1:] or ["o npm não instalou"]
        raise runtimes.ErroRuntime(motivo[0][:300])
    avisar(f"  Claude Code {claude.VERSAO}: pronto")
    return exe


def testar(base: Path, rodar: Rodar = _rodar) -> tuple[bool, str]:
    """Uma pergunta curta, sem ferramentas: o "Entrou e respondeu ao teste" do passo Modelo."""
    achado = claude.achar({**os.environ, "ALICE_HOME": str(base)})
    if not achado:
        return False, "o Claude não foi achado neste PC"
    try:
        r = rodar(
            [achado[0], "-p", "Responda só com a palavra ok.", "--output-format", "text", "--tools", ""],
            timeout=120,
            cwd=str(base),
        )
    except (OSError, subprocess.TimeoutExpired) as e:
        return False, str(e)
    if r.returncode == 0 and r.stdout.strip():
        return True, r.stdout.strip()[:200]
    return False, (r.stderr or r.stdout or "sem resposta").strip()[-500:]


def comando(acao: str, base: Path) -> int:
    if acao == "instalar":
        try:
            instalar(base)
        except (runtimes.ErroRuntime, OSError, subprocess.TimeoutExpired) as e:
            print(f"Não deu: {e}")
            return 1
        return 0
    if acao == "testar":
        ok, texto = testar(base)
        print(texto if ok else f"Não deu: {texto}")
        return 0 if ok else 1
    print(json.dumps(situacao(base), ensure_ascii=False))
    return 0
