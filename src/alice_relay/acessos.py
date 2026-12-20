"""Registros de acesso do relay: IP, horário e endereço pedido, guardados no banco por ``registros_dias`` dias.

O relay não deixa IP nenhum na saída do processo (que no Docker vira log sem prazo): o log de acesso do
uvicorn fica desligado, a linha que o uvicorn escreve ao aceitar um WebSocket (com o IP) é filtrada, e cada
pedido ou conexão vira uma linha na tabela ``acessos``, que a faxina do relay apaga depois do prazo. É esse o
prazo que a política de privacidade promete.
"""

from __future__ import annotations

import logging
from typing import Any

log = logging.getLogger("alice_relay")


class SemIpNoLog(logging.Filter):
    """Tira do log do uvicorn as linhas de WebSocket aceito ou recusado, que trazem o IP de quem conectou."""

    def filter(self, registro: logging.LogRecord) -> bool:
        return not str(registro.msg).startswith('%s - "WebSocket')


def silenciar_ips_do_uvicorn() -> None:
    logging.getLogger("uvicorn.error").addFilter(SemIpNoLog())


class RegistroDeAcessos:
    """Middleware ASGI: uma linha por pedido HTTP e uma por conexão WebSocket, gravada quando a resposta sai
    (HTTP) ou quando a conexão é aceita ou recusada (WebSocket). O endereço vai sem a parte depois do ``?``."""

    def __init__(self, app: Any, banco: Any):
        self.app = app
        self.banco = banco

    async def __call__(self, scope: dict, receive: Any, send: Any) -> None:
        tipo = scope.get("type")
        if tipo not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        ip = scope["client"][0] if scope.get("client") else "?"
        metodo = scope.get("method", "GET") if tipo == "http" else "WS"
        caminho = scope.get("path", "")
        gravado = False

        def gravar(status: int | None) -> None:
            nonlocal gravado
            if gravado:
                return
            gravado = True
            try:
                self.banco.registrar_acesso(ip, metodo, caminho, status)
            except Exception:  # um registro que falhou não pode derrubar o pedido
                log.warning("não consegui gravar um registro de acesso")

        async def enviar(msg: dict) -> None:
            t = msg["type"]
            if t in ("http.response.start", "websocket.http.response.start"):
                gravar(msg.get("status"))
            elif t == "websocket.accept":
                gravar(101)
            elif t == "websocket.close":
                gravar(403)  # fechada antes de aceitar; se já aceitou, a linha já foi gravada
            await send(msg)

        try:
            await self.app(scope, receive, enviar)
        finally:
            gravar(None)  # caiu antes de responder
