"""A ligação do portão com um conector: um servidor MCP que a Alice abre (stdio) ou que já está num endereço (HTTP).

O cliente do MCP é assíncrono e precisa abrir e fechar na mesma tarefa; aqui ele mora numa thread própria, e quem usa
chama ``listar`` e ``chamar`` como funções comuns, de qualquer thread.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import queue
import threading
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

ESPERA_ABRIR = 25.0
ESPERA_CHAMADA = 120.0


class ConectorCaiu(RuntimeError):
    """O conector não abriu, fechou no meio ou não respondeu."""


@dataclass(frozen=True)
class Alvo:
    """Onde está o servidor MCP: um programa deste PC (``comando``) ou um endereço (``url``)."""

    comando: tuple[str, ...] = ()
    pasta: str | None = None
    ambiente: Mapping[str, str] = field(default_factory=dict)
    # False: o programa recebe só o ambiente mínimo do sistema (conector fora do catálogo)
    herda_ambiente: bool = True
    url: str = ""
    cabecalhos: Mapping[str, str] = field(default_factory=dict)


class Ligacao:
    def __init__(self, alvo: Alvo):
        self.alvo = alvo
        self._pedidos: queue.SimpleQueue[Any] = queue.SimpleQueue()
        self._pronto = threading.Event()
        self._erro: BaseException | None = None
        self._ferramentas: list[Any] = []
        self._laco: asyncio.AbstractEventLoop | None = None
        self._fim: asyncio.Event | None = None
        self._cliente: Any = None
        self._thread = threading.Thread(target=self._rodar, name="conector", daemon=True)

    # --- a thread do cliente -------------------------------------------------------------------------------
    def _transporte(self) -> Any:
        a = self.alvo
        if a.url:
            import httpx2
            from mcp.client.streamable_http import streamable_http_client

            return streamable_http_client(
                a.url,
                max_sse_event_size=8 * 1024 * 1024,  # uma foto de página do navegador passa de 1 MB
                http_client=httpx2.AsyncClient(
                    headers=dict(a.cabecalhos), timeout=httpx2.Timeout(30, read=ESPERA_CHAMADA), follow_redirects=False
                ),
            )
        from mcp import StdioServerParameters

        amb = dict(a.ambiente)
        if a.herda_ambiente:
            amb = {**os.environ, **amb}
        return StdioServerParameters(command=a.comando[0], args=list(a.comando[1:]), cwd=a.pasta, env=amb)

    async def _viver(self) -> None:
        from mcp import Client

        self._laco, self._fim = asyncio.get_running_loop(), asyncio.Event()
        async with Client(self._transporte(), read_timeout_seconds=ESPERA_CHAMADA) as c:
            ferramentas, cursor = [], None
            while True:
                r = await c.list_tools(cursor=cursor)
                ferramentas += r.tools
                cursor = r.next_cursor
                if not cursor or len(ferramentas) > 300:
                    break
            self._cliente, self._ferramentas = c, ferramentas
            self._pronto.set()
            await self._fim.wait()

    def _rodar(self) -> None:
        try:
            asyncio.run(self._viver())
        except BaseException as e:  # noqa: BLE001 (volta para quem chamou, como ConectorCaiu)
            self._erro = e
        finally:
            self._cliente = None
            self._pronto.set()

    # --- o que se usa de fora ----------------------------------------------------------------------------------
    def abrir(self, espera: float = ESPERA_ABRIR) -> Ligacao:
        self._thread.start()
        if not self._pronto.wait(espera):
            self.fechar()
            raise ConectorCaiu("não respondeu a tempo")
        if self._cliente is None:
            raise ConectorCaiu(_motivo(self._erro))
        return self

    @property
    def viva(self) -> bool:
        return self._cliente is not None and self._thread.is_alive()

    def ferramentas(self) -> list[Any]:
        return list(self._ferramentas)

    def nome(self) -> str:
        """Como o servidor se apresenta."""
        info = getattr(self._cliente, "server_info", None)
        return str(getattr(info, "title", None) or getattr(info, "name", None) or "")

    def chamar(self, nome: str, argumentos: dict[str, Any], espera: float = ESPERA_CHAMADA) -> Any:
        """O resultado como o conector mandou (``CallToolResult``). ConectorCaiu se ele fechou ou não respondeu."""
        c, laco = self._cliente, self._laco
        if c is None or laco is None:
            raise ConectorCaiu(_motivo(self._erro))
        futuro = asyncio.run_coroutine_threadsafe(c.call_tool(nome, argumentos), laco)
        try:
            while True:
                try:
                    return futuro.result(timeout=0.5)
                except TimeoutError:
                    espera -= 0.5
                    if not self._thread.is_alive():
                        raise ConectorCaiu(_motivo(self._erro)) from None
                    if espera <= 0:
                        futuro.cancel()
                        raise ConectorCaiu("não respondeu a tempo") from None
        except ConectorCaiu:
            raise
        except Exception as e:  # noqa: BLE001 (erro de protocolo ou processo que fechou)
            raise ConectorCaiu(_motivo(e)) from e

    def fechar(self) -> None:
        if self._laco is not None and self._fim is not None and self._thread.is_alive():
            with contextlib.suppress(RuntimeError):
                self._laco.call_soon_threadsafe(self._fim.set)
            self._thread.join(timeout=8)

    def __enter__(self) -> Ligacao:
        return self if self._cliente is not None else self.abrir()

    def __exit__(self, *_: object) -> None:
        self.fechar()


def _motivo(e: BaseException | None) -> str:
    """O motivo mais de dentro (o anyio embrulha em grupos), sem caminho nem detalhe interno."""
    while isinstance(e, BaseExceptionGroup) and e.exceptions:
        e = e.exceptions[0]
    if isinstance(e, FileNotFoundError):
        return "o programa dele não foi achado"
    if isinstance(e, PermissionError):
        return "o sistema não deixou abrir o programa dele"
    return "fechou sem responder"
