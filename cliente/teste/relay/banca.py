"""Banca de teste do app com o relay de verdade: relay, alice-api de medição e nó, tudo local e temporário.

Fala por linhas JSON (stdin/stdout) com o teste do app (teste/relay/ponta-a-ponta.test.ts):
- ao subir, escreve {"pronto": true, "relay": url}
- "qr"      -> abre um pareamento por QR e escreve {"qr": texto}; ao terminar, {"pareado": id}
- "codigo"  -> abre um pareamento por código e escreve {"codigo": "ABCD-EFGH"}; quando o aparelho se
               apresenta, {"sas": "123456"} e espera "sim" ou "nao"; ao terminar, {"pareado": id} ou {"falhou": motivo}
- "revogar <id>" -> revoga o aparelho e escreve {"revogado": id}
- "parar"   -> encerra
"""

from __future__ import annotations

import asyncio
import contextlib
import importlib.util
import json
import sys
import tempfile
import threading
import time
from pathlib import Path

import httpx
import uvicorn

from alice_no.cli import registrar_no
from alice_no.estado import Estado
from alice_no.pareamento import PareamentoFalhou
from alice_no.pareamento import parear as parear_no
from alice_no.servico import No
from alice_ponte.conexao import Sessao
from alice_relay.app import criar_app as criar_relay
from alice_relay.banco import Banco
from alice_relay.config import Config

AQUI = Path(__file__).resolve().parent


def dizer(d: dict) -> None:
    print(json.dumps(d), flush=True)


def subir(app, porta: int) -> uvicorn.Server:
    s = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=porta, log_level="warning"))
    threading.Thread(target=s.run, daemon=True).start()
    limite = time.time() + 20
    while not s.started:
        if time.time() > limite:
            sys.exit("não subiu")
        time.sleep(0.05)
    return s


def subir_api(porta: int, pasta: Path) -> None:
    spec = importlib.util.spec_from_file_location("servidor_medicao", AQUI.parents[1] / "medicao" / "servidor.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    from alice.api import criar_app
    from alice.nucleo import Nucleo

    n = Nucleo.abrir(pasta / "alice", mod.ProvedorRoteiro())
    mod.semear(n)
    subir(criar_app(n), porta)


async def ler_linha() -> str:
    return (await asyncio.to_thread(sys.stdin.readline)).strip()


async def principal(pasta: Path, porta_relay: int, porta_api: int) -> None:
    cfg = Config(url_publica=f"http://127.0.0.1:{porta_relay}", porta=porta_relay, banco=str(pasta / "relay.db"))
    banco = Banco(cfg.banco)
    subir(criar_relay(cfg, banco), porta_relay)
    subir_api(porta_api, pasta)
    estado = Estado(pasta / "no")
    await asyncio.to_thread(registrar_no, estado, cfg.url_publica, banco.criar_convite(None, 600), "PC de teste")
    async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{porta_api}", timeout=httpx.Timeout(10, read=300)) as api:
        no = No(estado, api)
        parar = asyncio.Event()
        servico = asyncio.create_task(no.rodar(parar=parar))
        await asyncio.wait_for(no.conectado.wait(), 15)
        dizer({"pronto": True, "relay": cfg.url_publica})
        respostas: asyncio.Queue[str] = asyncio.Queue()
        tarefas: set[asyncio.Task] = set()

        async def pareamento(modo: str) -> None:
            async def confirmar(_nome: str, sas: str) -> bool:
                dizer({"sas": sas})
                return (await respostas.get()) == "sim"

            def mostrar(o_que: str, texto: str) -> None:
                dizer({"qr": texto} if o_que == "qr" else {"codigo": texto})

            try:
                dizer({"pareado": await parear_no(estado, modo=modo, mostrar=mostrar, confirmar=confirmar)})
            except PareamentoFalhou as e:
                dizer({"falhou": str(e)})

        while True:
            linha = await ler_linha()
            if linha in ("qr", "codigo"):
                t = asyncio.create_task(pareamento(linha))
                tarefas.add(t)
                t.add_done_callback(tarefas.discard)
            elif linha in ("sim", "nao"):
                await respostas.put(linha)
            elif linha.startswith("revogar "):
                ap = linha.split(" ", 1)[1]
                async with Sessao(estado.relay, "no", estado.no_id, estado.identidade()) as s:
                    await s.mandar({"t": "revogar", "ref": "r", "id": ap})
                    await s.receber()
                estado.remover_aparelho(ap)
                dizer({"revogado": ap})
            elif linha in ("parar", ""):
                break
        parar.set()
        with contextlib.suppress(Exception):
            await asyncio.wait_for(servico, 5)
    banco.fechar()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="alice-banca-") as d:
        asyncio.run(principal(Path(d), int(sys.argv[1]), int(sys.argv[2])))
