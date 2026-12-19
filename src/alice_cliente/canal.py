"""O lado do aparelho: pareamento, estado e pedidos cifrados ao nó. O app em Expo vai fazer o mesmo."""

from __future__ import annotations

import asyncio
import json
import os
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from alice_ponte.conexao import Sessao, abrir_pareamento
from alice_ponte.envelope import Abridor, EnvelopeInvalido, Mensagem, selar
from alice_ponte.identidade import Identidade, gravar_privado, ler_json, normalizar_relay
from alice_ponte.pareamento import Convite, NoPareado, PareamentoAparelho, PareamentoInvalido


def pasta_padrao() -> Path:
    base = Path(os.environ.get("ALICE_HOME", "~/.alice")).expanduser()
    return Path(os.environ.get("ALICE_CLIENTE_PASTA", base / "cliente")).expanduser()


@dataclass
class Aparelho:
    relay: str
    ident: Identidade
    dispositivo_id: str
    no: NoPareado

    @classmethod
    def carregar(cls, pasta: Path | None = None) -> Aparelho | None:
        d = ler_json((pasta or pasta_padrao()) / "aparelho.json")
        if not d:
            return None
        return cls(d["relay"], Identidade.de_dict(d["chaves"]), d["dispositivo_id"], NoPareado(**d["no"]))

    def salvar(self, pasta: Path | None = None) -> None:
        gravar_privado(
            (pasta or pasta_padrao()) / "aparelho.json",
            {
                "relay": self.relay,
                "dispositivo_id": self.dispositivo_id,
                "chaves": self.ident.como_dict(),
                "no": self.no.__dict__,
            },
        )


async def parear(convite: Convite, nome: str, *, ao_conferir: Callable[[str], None] | None = None) -> Aparelho:
    """Pareia pelo relay. ``ao_conferir(sas)`` recebe os 6 dígitos para mostrar: no modo código o PC sempre
    confere; no QR, as telas do PC conferem também (o ``alice-no parear`` no terminal não pede)."""
    ident = Identidade.nova()
    pa = PareamentoAparelho(convite, ident, nome)
    ws = await abrir_pareamento(convite.relay)
    try:
        await ws.send(json.dumps({"t": "oi", "codigo": convite.codigo}))
        ok = json.loads(await ws.recv())
        if ok.get("t") != "ok":
            raise PareamentoInvalido(ok.get("motivo") or "o relay recusou o código")
        await ws.send(json.dumps({"t": "dados", "dados": pa.inicio()}))
        if pa.transcricao is not None and ao_conferir:  # no QR, os números já saem do primeiro passo
            ao_conferir(pa.sas)
        no: NoPareado | None = None
        while True:
            q = json.loads(await ws.recv())
            if q.get("t") == "dados":
                r = pa.receber(q.get("dados"))
                if isinstance(r, NoPareado):
                    no = r
                    continue
                await ws.send(json.dumps({"t": "dados", "dados": r}))
                if ao_conferir:
                    ao_conferir(pa.sas)
            elif q.get("t") == "fim" and no is not None and q.get("dispositivo_id") == no.dispositivo_id:
                return Aparelho(normalizar_relay(convite.relay), ident, no.dispositivo_id, no)
            elif q.get("t") == "erro":
                raise PareamentoInvalido(q.get("motivo") or "pareamento recusado")
    finally:
        await ws.close()


class Canal:
    """Conexão do aparelho com o nó, através do relay, com pedidos cifrados de ponta a ponta."""

    def __init__(self, ap: Aparelho):
        self.ap = ap
        self.abridor = Abridor(ap.ident, ap.dispositivo_id)
        self.sessao: Sessao | None = None
        self.no_online = False
        self._filas: dict[str, asyncio.Queue] = {}
        self._leitor: asyncio.Task | None = None
        self.avisos: asyncio.Queue = asyncio.Queue()

    async def __aenter__(self) -> Canal:
        self.sessao = await Sessao(self.ap.relay, "dispositivo", self.ap.dispositivo_id, self.ap.ident).__aenter__()
        self.no_online = bool(self.sessao.pronto.get("no_online"))
        self._leitor = asyncio.create_task(self._ler())
        return self

    async def __aexit__(self, *exc: object) -> None:
        if self._leitor:
            self._leitor.cancel()
        if self.sessao:
            await self.sessao.__aexit__()

    def _sessao(self) -> Sessao:
        if self.sessao is None:
            raise RuntimeError("o canal não está aberto")
        return self.sessao

    async def _ler(self) -> None:
        try:
            while True:
                q = await self._sessao().receber()
                t = q.get("t")
                if t == "env":
                    try:
                        m = self.abridor.abrir(q.get("env"), self.ap.no.no_id, self.ap.no.troca)
                    except EnvelopeInvalido:
                        continue
                    ref = m.corpo.get("ref")
                    if isinstance(ref, str) and ref in self._filas:
                        await self._filas[ref].put(m)
                    else:
                        await self.avisos.put(("mensagem", m))
                elif t == "no":
                    self.no_online = bool(q.get("online"))
                    await self.avisos.put(("no", self.no_online))
                elif t == "guardado":
                    await self.avisos.put(("guardado", q))
                    if q.get("id") in self._filas:
                        await self._filas[q["id"]].put(q)
                elif t in ("erro", "revogado"):
                    await self.avisos.put((t, q))
                    if t == "erro" and q.get("id") in self._filas:
                        await self._filas[q["id"]].put(q)
        except Exception as e:  # conexão caiu: acorda quem espera
            for fila in self._filas.values():
                await fila.put(e)

    async def enviar(self, tipo: str, corpo: dict) -> str:
        env = selar(self.ap.ident, self.ap.dispositivo_id, self.ap.no.no_id, self.ap.no.troca, tipo, corpo)
        self._filas[env["id"]] = asyncio.Queue()
        await self._sessao().mandar({"t": "enviar", "env": env})
        return env["id"]

    async def registrar_push(self, token: str | None) -> None:
        await self._sessao().mandar({"t": "push", "token": token})

    async def pedir(
        self, metodo: str, caminho: str, corpo: Any = None, *, tempo: float = 300
    ) -> AsyncIterator[Mensagem | dict]:
        """Gera os eventos (``Mensagem`` tipo "evento") e termina com a resposta. Se o PC estiver offline,
        gera o aviso ``{"t": "guardado"}`` do relay e continua esperando até ``tempo``."""
        mid = await self.enviar("pedido", {"metodo": metodo, "caminho": caminho, "corpo": corpo})
        fila = self._filas[mid]
        try:
            while True:
                item = await asyncio.wait_for(fila.get(), tempo)
                if isinstance(item, Exception):
                    raise ConnectionError("a conexão com o relay caiu") from item
                yield item
                if isinstance(item, Mensagem) and item.tipo == "resposta":
                    return
                if isinstance(item, dict) and item.get("t") == "erro":
                    return
        finally:
            self._filas.pop(mid, None)

    async def chamar(self, metodo: str, caminho: str, corpo: Any = None, *, tempo: float = 60) -> dict:
        """Pedido simples: devolve o corpo da resposta (``{"status", "corpo"}``)."""
        async for item in self.pedir(metodo, caminho, corpo, tempo=tempo):
            if isinstance(item, Mensagem) and item.tipo == "resposta":
                return item.corpo
            if isinstance(item, dict) and item.get("t") == "erro":
                raise ConnectionError(item.get("motivo"))
        raise ConnectionError("sem resposta")
