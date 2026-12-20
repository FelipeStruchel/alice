"""Confere uma Alice recém-instalada numa máquina limpa (teste de máquina limpa no GitHub).

Roda com o Python que o instalador pôs em ~/.alice, depois do ``instalar.sh`` ou do ``instalar.ps1``:

    ~/.alice/nucleo/bin/python instalar/conferir.py        # Linux e Mac
    ~/.alice/nucleo/Scripts/python.exe instalar/conferir.py  # Windows

Confere que o Python e o Node são os portáteis da pasta da Alice, liga a Alice com o modelo de mentira, conversa,
acha a conversa na memória por palavra, guarda um segredo no cofre, desliga e confere que nada ficou rodando.
Não gasta nada nem chama serviço de fora.
"""

from __future__ import annotations

import contextlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx

from alice_lancador import runtimes
from alice_sistema import arquivos, chaveiro, pastas, processos

BASE = pastas.base()
SEGREDO = "valor-de-teste-que-nao-pode-vazar-7c41"


def passo(texto: str) -> None:
    print(f"== {texto}", flush=True)


def falhar(texto: str) -> None:
    print(f"FALHOU: {texto}", flush=True)
    pid = BASE / "run" / "api.pid"
    if not runtimes.WINDOWS and pid.exists():  # onde a alice-api está parada: o faulthandler escreve no log
        import signal

        with contextlib.suppress(OSError, ValueError):
            os.kill(int(pid.read_text(encoding="utf-8")), signal.SIGABRT)
            time.sleep(2)
    for log in sorted((BASE / "logs").glob("*.log")):
        print(f"--- {log.name} ---\n{log.read_text(encoding='utf-8', errors='replace')[-4000:]}")
    sys.exit(1)


def dentro_da_alice(caminho: str | None) -> bool:
    if not caminho:
        return False
    try:
        Path(caminho).resolve().relative_to(BASE.resolve())
    except ValueError:
        return False
    return True


def alice(*args: str) -> subprocess.CompletedProcess:
    exe = Path(sys.executable).with_name("alice.exe" if runtimes.WINDOWS else "alice")
    env = {**os.environ, "ALICE_LLM": "falso", "ALICE_FRENTES_TRABALHO": "0", "PYTHONFAULTHANDLER": "1"}
    r = subprocess.run([str(exe), *args], capture_output=True, text=True, env=env, timeout=180, check=False)  # noqa: S603
    print(r.stdout + r.stderr, flush=True)
    return r


def main() -> None:
    passo(f"pasta da Alice: {BASE}")
    if not dentro_da_alice(sys.executable):
        falhar(f"o núcleo roda num Python fora da pasta da Alice: {sys.executable}")
    situacao = runtimes.situacao()
    print(json.dumps(situacao, ensure_ascii=False, indent=2))
    if not dentro_da_alice(situacao["node"]["usando"]):
        falhar(f"o Node usado não é o portátil da Alice: {situacao['node']['usando']}")
    versao = subprocess.run([situacao["node"]["usando"], "--version"], capture_output=True, text=True, check=True)  # noqa: S603
    if versao.stdout.strip() != f"v{runtimes.NODE_VERSAO}":
        falhar(f"Node {versao.stdout.strip()}, esperado v{runtimes.NODE_VERSAO}")
    npm = runtimes.npm()
    if not npm or not dentro_da_alice(npm[-1]):
        falhar(f"o npm não é o da Alice: {npm}")

    passo("ligando a Alice (modelo de mentira)")
    if alice("iniciar", "--sem-parear").returncode != 0:
        falhar("alice iniciar")
    api = "http://127.0.0.1:8766"
    with httpx.Client(base_url=api, timeout=30) as c:
        if c.get("/api/saude").status_code != 200:
            falhar("/api/saude")
        passo("conversa")
        cid = c.post("/api/conversas").json()["id"]
        r = c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "Meu cachorro se chama Thor."})
        if r.status_code != 200 or "event: fim" not in r.text:
            falhar(f"a conversa não terminou: {r.status_code} {r.text[:300]}")
        papeis = [m["papel"] for m in c.get(f"/api/conversas/{cid}/mensagens").json()]
        if papeis != ["felipe", "alice"]:
            falhar(f"mensagens: {papeis}")
        passo("memória (por palavra; a busca por sentido é uma peça da etapa 7b)")
        achado = c.get("/api/memoria", params={"q": "cachorro"}).json()
        if not achado or "Thor" not in achado[0]["texto"]:
            falhar(f"a memória não achou a conversa: {achado}")
        passo("cofre")
        if c.post("/api/cofre", json={"nome": f"teste-{time.time_ns()}", "valor": SEGREDO}).status_code != 201:
            falhar("cadastrar no cofre")
        if SEGREDO in c.get("/api/cofre").text:
            falhar("o valor do segredo apareceu na API")
    for arq in BASE.rglob("*"):
        if (
            arq.is_file()
            and arq.suffix in (".db", ".log", ".key", ".json", ".toml")
            and SEGREDO.encode() in arq.read_bytes()
        ):
            falhar(f"o valor do segredo está em claro em {arq}")
    chave = BASE / "cofre.key"
    if chave.exists():
        print(f"chave do cofre: arquivo de reserva (cofre do sistema: {chaveiro.disponivel()})", flush=True)
        if not arquivos.e_privado(chave):
            falhar("a chave do cofre está num arquivo que outras contas leem")
    else:
        print("chave do cofre: no cofre do sistema", flush=True)
        if not chaveiro.ler(BASE, "chave-do-cofre:cofre.key"):
            falhar("a chave do cofre não está nem no arquivo nem no cofre do sistema")
    for nome in ("aprovacao.key", "cofre.db"):
        if (BASE / nome).exists() and not arquivos.e_privado(BASE / nome):
            falhar(f"{nome} pode ser lido por outras contas")

    passo("status e desligar")
    alice("status")  # sem relay registrado, o nó aparece fora e o status não sai com zero
    alice("parar")
    for _ in range(40):
        try:
            httpx.get(api + "/api/saude", timeout=1)
        except httpx.HTTPError:
            break
        time.sleep(0.5)
    else:
        falhar("a alice-api continuou respondendo depois de parar")
    import psutil

    meus = {p.pid for p in psutil.Process().parents()}  # no Windows, o python.exe do venv abre o de verdade
    sobra = [pid for pid, argv, _ in processos.do_usuario() if argv[:1] and dentro_da_alice(argv[0])]
    sobra = [p for p in sobra if p not in meus]
    if sobra:
        falhar(f"processos da Alice ainda rodando: {sobra}")
    passo("tudo certo")


if __name__ == "__main__":
    main()
