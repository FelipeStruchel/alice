"""Lado cliente da conexão com o relay (usado pelo nó e pelo cliente de teste)."""

from __future__ import annotations

import json
from typing import Any

from websockets.asyncio.client import ClientConnection, connect

from .base64url import b64d
from .identidade import Identidade, assinar_entrada, normalizar_relay

TAMANHO_QUADRO = 2 * 1024 * 1024


class EntradaRecusada(RuntimeError):
    pass


def url_ws(relay: str, rota: str) -> str:
    base = normalizar_relay(relay)
    if base.startswith("https://"):
        return "wss://" + base[8:] + rota
    if base.startswith("http://"):
        return "ws://" + base[7:] + rota
    raise ValueError("o endereço do relay deve começar com https:// (ou http:// só para teste local)")


class Sessao:
    """Conexão autenticada com o relay. Uso: ``async with Sessao(...) as s: await s.mandar(...)``."""

    def __init__(self, relay: str, papel: str, ident_id: str, ident: Identidade, *, servico: bool = False):
        self.relay = relay
        self.papel = papel
        self.ident_id = ident_id
        self.ident = ident
        self.servico = servico
        self.ws: ClientConnection | None = None
        self.pronto: dict[str, Any] = {}

    async def __aenter__(self) -> Sessao:
        self.ws = await connect(url_ws(self.relay, "/v1/conexao"), max_size=TAMANHO_QUADRO, open_timeout=15)
        try:
            desafio = await self.receber()
            if desafio.get("t") != "desafio":
                raise EntradaRecusada("o relay não mandou o desafio")
            nonce = b64d(desafio["nonce"], 32)
            assinatura = assinar_entrada(self.ident.assinatura, self.relay, self.papel, self.ident_id, nonce)
            await self.mandar(
                {
                    "t": "entrar",
                    "papel": self.papel,
                    "id": self.ident_id,
                    "assinatura": assinatura,
                    "servico": self.servico,
                }
            )
            self.pronto = await self.receber()
            if self.pronto.get("t") != "pronto":
                raise EntradaRecusada(self.pronto.get("motivo") or "o relay recusou a entrada")
        except BaseException:
            await self.ws.close()
            raise
        return self

    async def __aexit__(self, *exc: object) -> None:
        if self.ws:
            await self.ws.close()

    def _ws(self) -> ClientConnection:
        if self.ws is None:
            raise RuntimeError("a sessão não está aberta")
        return self.ws

    async def mandar(self, dados: dict) -> None:
        await self._ws().send(json.dumps(dados, ensure_ascii=False))

    async def receber(self) -> dict:
        dados = json.loads(await self._ws().recv())
        if not isinstance(dados, dict):
            raise ValueError("quadro inválido")
        return dados


async def abrir_pareamento(relay: str) -> ClientConnection:
    return await connect(url_ws(relay, "/v1/pareamento"), max_size=TAMANHO_QUADRO, open_timeout=15)
