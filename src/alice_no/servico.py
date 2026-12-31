"""O serviço do nó: fica conectado ao relay, reconecta sozinho e atende os aparelhos pareados."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import random
import time
from typing import Any

import httpx
from websockets.exceptions import ConnectionClosed, InvalidStatus, InvalidURI

from alice_ponte.conexao import EntradaRecusada, Sessao
from alice_ponte.envelope import Abridor, EnvelopeInvalido, Mensagem, cabecalho, selar

from . import proxy
from .estado import Aparelho, Estado

log = logging.getLogger("alice_no")

RESUMO_PUSH = 140
INTERVALO_AVISOS = 5.0  # segundos entre uma leitura e outra dos avisos da alice-api


class No:
    def __init__(self, estado: Estado, api: httpx.AsyncClient):
        if not estado.registrado:
            raise RuntimeError("o nó ainda não foi registrado: rode alice-no registrar")
        self.estado = estado
        self.api = api
        self.ident = estado.identidade()
        self.abridor = Abridor(self.ident, estado.no_id)
        self.sessao: Sessao | None = None
        self.conectado = asyncio.Event()
        self._tarefas: set[asyncio.Task] = set()

    # --- laço principal -----------------------------------------------------------------
    async def rodar(self, *, parar: asyncio.Event | None = None) -> None:
        espera = 1.0
        parar = parar or asyncio.Event()
        avisos = asyncio.create_task(self._avisos(parar))
        self._tarefas.add(avisos)
        while not parar.is_set():
            try:
                async with Sessao(self.estado.relay, "no", self.estado.no_id, self.ident, servico=True) as s:
                    self.sessao = s
                    self.conectado.set()
                    self._gravar_status(True)
                    espera = 1.0
                    log.info("conectado ao relay %s", self.estado.relay)
                    await self._atender(s, parar)
            except EntradaRecusada as e:
                log.error("o relay recusou o nó: %s", e)
            except (OSError, ConnectionClosed, InvalidStatus, InvalidURI, TimeoutError) as e:
                log.warning("sem conexão com o relay (%s); tentando de novo em %.0f s", type(e).__name__, espera)
            finally:
                self.sessao = None
                if self.conectado.is_set():
                    self._gravar_status(False)
                self.conectado.clear()
            if parar.is_set():
                break
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(parar.wait(), espera + random.uniform(0, espera / 2))  # noqa: S311
            espera = min(espera * 2, 60)
        for t in list(self._tarefas):
            t.cancel()

    def _gravar_status(self, conectado: bool) -> None:
        """Deixa no disco se o nó está ligado ao relay, para o ``alice status`` mostrar."""
        with contextlib.suppress(OSError):
            dados = {"conectado": conectado, "relay": self.estado.relay, "desde": int(time.time()), "pid": os.getpid()}
            (self.estado.pasta / "status.json").write_text(json.dumps(dados), encoding="utf-8")

    async def _atender(self, s: Sessao, parar: asyncio.Event) -> None:
        fim = asyncio.create_task(parar.wait())
        try:
            while True:
                rx = asyncio.create_task(s.receber())
                feito, _ = await asyncio.wait({rx, fim}, return_when=asyncio.FIRST_COMPLETED)
                if fim in feito:
                    rx.cancel()
                    return
                quadro = rx.result()
                if quadro.get("t") == "env":
                    t = asyncio.create_task(self._envelope(quadro.get("env")))
                    self._tarefas.add(t)
                    t.add_done_callback(self._tarefas.discard)
                elif quadro.get("t") == "erro":
                    log.warning("relay: %s", quadro.get("motivo"))
        finally:
            fim.cancel()

    # --- avisos (rascunho para aprovar, relatório pronto, WhatsApp parado) e lembretes que mudaram ------------
    async def _avisos(self, parar: asyncio.Event) -> None:
        """Lê os avisos da alice-api e manda a cada celular pareado, com push cifrado. Só avança quando está
        ligado ao relay; na primeira leitura começa do aviso mais novo (não repete o que já passou).

        Lembrete vai sem push: o celular avisa sozinho na hora, mesmo com o PC desligado, e um push tocaria duas
        vezes. O que ele precisa daqui é saber que algum mudou, para buscar a lista de novo."""
        desde: int | None = None
        while not parar.is_set():
            with contextlib.suppress(httpx.HTTPError, ValueError, KeyError, TypeError):
                if desde is None:
                    r = await self.api.get("/api/avisos", params={"desde": 1 << 62})
                    desde = int(r.json()["ultimo"])
                elif self.sessao is not None:
                    d = (await self.api.get("/api/avisos", params={"desde": desde})).json()
                    for a in d["avisos"]:
                        if a.get("tipo") not in ("lembrete", "lembretes", "no_pc"):  # este é só para o computador
                            corpo = {
                                "titulo": a["titulo"],
                                "texto": a["texto"],
                                "caminho": a["caminho"],
                                "tipo": a.get("tipo") or "",
                            }
                            for ap in self.estado.aparelhos().values():
                                await self.enviar(ap, "aviso", corpo, push=corpo)
                        desde = int(a["seq"])
                    if d.get("mudancas"):
                        for ap in self.estado.aparelhos().values():
                            await self.enviar(ap, "lembretes", {})
                        if not d["avisos"]:  # com aviso na frente, a próxima volta avança (não pula nenhum)
                            desde = int(d["mudancas"][-1]["seq"])
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(parar.wait(), INTERVALO_AVISOS)

    # --- envelopes ----------------------------------------------------------------------
    def _aparelho(self, env: Any) -> Aparelho | None:
        try:
            _, de, _ = cabecalho(env)
        except EnvelopeInvalido:
            return None
        return self.estado.aparelhos().get(de)

    async def _envelope(self, env: Any) -> None:
        ap = self._aparelho(env)
        if ap is None:
            log.info("envelope de aparelho desconhecido ou revogado; ignorado")
            return
        try:
            msg = self.abridor.abrir(env, ap.id, ap.troca)
        except EnvelopeInvalido as e:
            log.info("envelope recusado: %s", e)
            return
        if msg.tipo == "pedido":
            await self._pedido(ap, msg)
        elif msg.tipo == "ping":
            await self.enviar(ap, "pong", {"ref": msg.id})

    async def enviar(self, ap: Aparelho, tipo: str, corpo: dict, *, push: dict | None = None) -> bool:
        s = self.sessao
        if s is None:
            return False
        quadro: dict[str, Any] = {
            "t": "enviar",
            "env": selar(self.ident, self.estado.no_id, ap.id, ap.troca, tipo, corpo),
        }
        if push is not None:
            quadro["push"] = selar(self.ident, self.estado.no_id, ap.id, ap.troca, "notificacao", push)
        try:
            await s.mandar(quadro)
        except ConnectionClosed:
            return False
        return True

    async def _pedido(self, ap: Aparelho, msg: Mensagem) -> None:
        try:
            pedido = proxy.validar(msg.corpo)
        except proxy.PedidoInvalido as e:
            await self.enviar(ap, "resposta", {"ref": msg.id, "status": 400, "corpo": {"erro": str(e)}})
            return
        texto: list[str] = []
        async for tipo, corpo in proxy.executar(self.api, pedido, ap.nome or ap.id):
            corpo["ref"] = msg.id
            if tipo == "evento" and corpo["evento"] == "texto":
                texto.append(str(corpo["dados"].get("texto", "")))
            push = None
            if tipo == "resposta" and corpo.get("fim") and texto:
                resumo = "".join(texto).strip()
                if len(resumo) > RESUMO_PUSH:
                    resumo = resumo[: RESUMO_PUSH - 1].rstrip() + "…"
                push = {"titulo": "Alice", "texto": resumo, "caminho": pedido.caminho}
            await self.enviar(ap, tipo, corpo, push=push)
