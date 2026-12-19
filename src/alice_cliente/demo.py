"""``alice-demo``: sobe um relay local, registra um nó, pareia o cliente e abre a conversa, tudo num comando.

Serve para ver o caminho inteiro (celular → relay → PC → alice-api) funcionando no próprio PC, sem o app e
sem VPS. Tudo fica numa pasta temporária que some no fim; a única coisa que precisa já estar no ar é a
alice-api (``alice-api``, em 127.0.0.1:8766).
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import os
import socket
import sys
import tempfile
import threading
import time
from pathlib import Path

import httpx

from alice_no.cli import RegistroFalhou, registrar_no
from alice_no.estado import Estado
from alice_no.pareamento import parear as parear_no
from alice_no.servico import No
from alice_ponte.pareamento import Convite

from .canal import Canal
from .canal import parear as parear_aparelho
from .cli import conversar_no_terminal


def _porta_livre(preferida: int) -> int:
    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", preferida))
            return preferida
        except OSError:
            s.bind(("127.0.0.1", 0))
            return s.getsockname()[1]


def _subir_relay(pasta: Path):
    import uvicorn

    from alice_relay.app import criar_app
    from alice_relay.banco import Banco
    from alice_relay.config import Config

    porta = _porta_livre(8770)
    cfg = Config(url_publica=f"http://127.0.0.1:{porta}", porta=porta, banco=str(pasta / "relay.db"))
    banco = Banco(cfg.banco)
    servidor = uvicorn.Server(uvicorn.Config(criar_app(cfg, banco), host="127.0.0.1", port=porta, log_level="warning"))
    threading.Thread(target=servidor.run, daemon=True).start()
    limite = time.time() + 15
    while not servidor.started:
        if time.time() > limite:
            sys.exit("O relay não subiu.")
        time.sleep(0.05)
    return cfg, banco, servidor


async def _principal(api_url: str, pasta: Path, relay_externo: str | None = None) -> None:
    banco = servidor = None
    if relay_externo:
        print(f"1/4 usando o relay publicado em {relay_externo}")
        url = relay_externo.rstrip("/")
        convite = os.environ.get("ALICE_RELAY_CONVITE") or sys.exit(
            "Com --relay, passe o convite na variável ALICE_RELAY_CONVITE (alice-relay convite, na VPS)."
        )
    else:
        print("1/4 subindo um relay local...")
        cfg, banco, servidor = _subir_relay(pasta)
        url, convite = cfg.url_publica, banco.criar_convite(None, 600)
    try:
        print(f"    relay em {url}")
        print("2/4 registrando este PC como nó...")
        estado = Estado(pasta / "no")
        try:
            await asyncio.to_thread(registrar_no, estado, url, convite, "PC (demo)")
        except RegistroFalhou as e:
            sys.exit(f"Registro falhou: {e}")

        print("3/4 pareando o cliente por QR (o mesmo caminho do app)...")
        qr: asyncio.Future = asyncio.get_running_loop().create_future()

        async def recusar(_nome: str, _sas: str) -> bool:
            return False  # modo QR não pede confirmação

        lado_no = asyncio.create_task(
            parear_no(estado, modo="qr", mostrar=lambda _o, t: qr.set_result(t), confirmar=recusar)
        )
        aparelho = await parear_aparelho(Convite.de_qr(await qr), "cliente (demo)")
        await lado_no
        print(f"    pareado: {aparelho.dispositivo_id}")

        print("4/4 ligando o nó à alice-api e abrindo a conversa pelo relay...\n")
        async with httpx.AsyncClient(base_url=api_url, timeout=httpx.Timeout(10, read=300)) as api:
            no = No(estado, api)
            parar = asyncio.Event()
            servico = asyncio.create_task(no.rodar(parar=parar))
            await asyncio.wait_for(no.conectado.wait(), 15)
            try:
                async with Canal(aparelho) as canal:
                    await conversar_no_terminal(canal)
            finally:
                parar.set()
                with contextlib.suppress(Exception):
                    await asyncio.wait_for(servico, 5)
    finally:
        if servidor:
            servidor.should_exit = True
        if banco:
            banco.fechar()


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(
        prog="alice-demo", description="Relay + nó + cliente num comando só, para testar no próprio PC."
    )
    porta = os.environ.get("ALICE_PORTA", "8766")
    ap.add_argument("--api", default=f"http://127.0.0.1:{porta}", help="endereço da alice-api local")
    ap.add_argument(
        "--relay",
        help="usa um relay já publicado (ex.: https://alice.seudominio.com) em vez de subir um local; "
        "o convite vai em ALICE_RELAY_CONVITE",
    )
    a = ap.parse_args(argv)
    try:
        httpx.get(f"{a.api}/api/saude", timeout=5).raise_for_status()
    except httpx.HTTPError:
        sys.exit(f"A alice-api não respondeu em {a.api}. Suba ela antes, em outro terminal: .venv/bin/alice-api")
    with tempfile.TemporaryDirectory(prefix="alice-demo-") as pasta, contextlib.suppress(KeyboardInterrupt):
        asyncio.run(_principal(a.api, Path(pasta), a.relay))
    print("\nFim da demonstração. Nada ficou guardado (relay, nó e cliente eram temporários).")


if __name__ == "__main__":
    main()
