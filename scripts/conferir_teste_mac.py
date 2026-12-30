"""Espera o "pytest nativo (macos-latest)" do commit da tag ficar verde antes de publicar uma versão.

Desde 30/12 esse teste não barra o merge na main (o GitHub demora ou cancela as máquinas do Mac), mas toda versão
publicada precisa dele verde. Os workflows das tags (.github/workflows/nucleo.yml e app-pc-versao.yml) rodam
este script antes de publicar: ele lê os testes do commit pela API do GitHub, espera enquanto o do Mac estiver na
fila, rodando ou cancelado (alguém pode rodar de novo), passa quando a última tentativa der certo e para logo se ela
falhar. Usa só o token do próprio workflow, que ele nunca imprime.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.request

NOME = "pytest nativo (macos-latest)"
ESPERA_MINUTOS = 110
INTERVALO_SEGUNDOS = 60
FALHOU = {"failure", "timed_out", "action_required", "startup_failure"}


def situacao(check_runs: list[dict]) -> tuple[str, str]:
    """("ok" | "esperar" | "falhou", motivo), pela tentativa mais nova do teste do Mac."""
    do_mac = [c for c in check_runs if c.get("name") == NOME]
    if not do_mac:
        return "esperar", "o teste do Mac ainda não começou neste commit"
    ultima = max(do_mac, key=lambda c: c.get("id", 0))
    if ultima.get("status") != "completed":
        return "esperar", f"o teste do Mac está {ultima.get('status')}"
    conclusao = ultima.get("conclusion")
    if conclusao == "success":
        return "ok", "o teste do Mac passou"
    if conclusao in FALHOU:
        return "falhou", f"o teste do Mac falhou ({conclusao}): {ultima.get('html_url', '')}"
    return "esperar", f"o teste do Mac terminou como {conclusao}: rode o job de novo para publicar"


def ler(repo: str, sha: str, token: str) -> list[dict]:
    url = f"https://api.github.com/repos/{repo}/commits/{sha}/check-runs?filter=all&per_page=100"
    pedido = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {token}",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    with urllib.request.urlopen(pedido, timeout=30) as resposta:  # noqa: S310 (endereço fixo em https)
        return json.load(resposta).get("check_runs", [])


def esperar(
    repo: str, sha: str, token: str, minutos: float = ESPERA_MINUTOS, dormir=time.sleep, agora=time.monotonic
) -> str:
    """Vazio quando passou; senão, o motivo."""
    fim = agora() + minutos * 60
    motivo = ""
    while True:
        try:
            estado, motivo = situacao(ler(repo, sha, token))
        except OSError as e:
            estado, motivo = "esperar", f"não consegui ler os testes do commit ({e.__class__.__name__})"
        print(motivo, flush=True)
        if estado == "ok":
            return ""
        if estado == "falhou":
            return motivo
        if agora() >= fim:
            return f"esperei {minutos:g} minutos e {motivo}"
        dormir(INTERVALO_SEGUNDOS)


if __name__ == "__main__":
    erro = esperar(os.environ["GITHUB_REPOSITORY"], os.environ["GITHUB_SHA"], os.environ["GH_TOKEN"])
    if erro:
        print(f"::error::Não publico sem o teste do Mac verde: {erro}")
        sys.exit(1)
