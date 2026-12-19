"""Celulares e acesso, vistos pelas telas do PC (rotas ``/api/celulares`` da alice-api).

O painel lê o estado do nó no disco (``~/.alice/no``) e fala com o relay numa sessão própria, como o
``alice-no parear`` faz. Um pareamento abre dois códigos de uma vez: um para o QR e outro para quem prefere
digitar. O primeiro que um celular usar vale e o outro é cancelado. Nos dois casos o PC mostra os 6 dígitos de
conferência e só aceita o celular depois que a pessoa confirma que são os mesmos do celular.

Estas rotas não passam pelo relay (o ``proxy`` do nó só deixa passar conversas, memória e cofre): parear e
revogar celulares só se faz sentado no PC.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import os
import time
from dataclasses import dataclass, field
from typing import Any

from alice_ponte.base64url import b64d
from alice_ponte.conexao import Sessao
from alice_ponte.pareamento import PareamentoInvalido, PareamentoNo, mostrar_codigo, novo_id

from .estado import Estado


def modulos_do_qr(texto: str) -> list[str]:
    """O QR como linhas de "0" e "1" (com a margem), para a tela desenhar sem biblioteca no navegador."""
    import qrcode

    q = qrcode.QRCode(border=2, error_correction=qrcode.constants.ERROR_CORRECT_M)
    q.add_data(texto)
    q.make(fit=True)
    return ["".join("1" if m else "0" for m in linha) for linha in q.get_matrix()]


VALIDADE_PADRAO = 5 * 60  # segundos que o QR e o código valem na tela
ESPERA_RELAY = 8  # segundos para o relay responder a uma consulta da tela


class PainelIndisponivel(RuntimeError):
    """O nó não está registrado num relay ou o relay não respondeu."""


def impressao(assinatura_pub: str) -> str:
    """Impressão curta da chave do nó, para conferir de olho: 16 dígitos hexadecimais em grupos de 4."""
    h = hashlib.sha256(b64d(assinatura_pub, 32)).hexdigest()[:16].upper()
    return " ".join(h[i : i + 4] for i in range(0, 16, 4))


def _pid_vivo(pid: Any) -> bool:
    if not isinstance(pid, int) or pid <= 0:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except OSError:  # existe, mas é de outro usuário (ou o sistema não deixa perguntar)
        return True
    return True


@dataclass
class _Pareamento:
    id: str
    fase: str = "abrindo"  # abrindo | aguardando | conferir | pareado | recusado | vencido | erro
    qr: str | None = None
    qr_modulos: list[str] | None = None
    codigo: str | None = None
    expira_em: float | None = None
    aparelho: str | None = None
    sas: str | None = None
    dispositivo_id: str | None = None
    motivo: str | None = None
    resposta: asyncio.Future | None = None
    tarefa: asyncio.Task | None = field(default=None, repr=False)

    def como_dict(self) -> dict:
        return {
            "id": self.id,
            "fase": self.fase,
            "qr": self.qr if self.fase in ("aguardando", "conferir") else None,
            "qr_modulos": self.qr_modulos if self.fase in ("aguardando", "conferir") else None,
            "codigo": self.codigo if self.fase in ("aguardando", "conferir") else None,
            "expira_em": int(self.expira_em * 1000) if self.expira_em else None,
            "aparelho": self.aparelho,
            "sas": self.sas if self.fase == "conferir" else None,
            "dispositivo_id": self.dispositivo_id,
            "motivo": self.motivo,
        }


class PainelCelulares:
    def __init__(self, pasta=None, *, validade: int = VALIDADE_PADRAO):
        self.pasta = pasta
        self.validade = validade
        self._atual: _Pareamento | None = None

    def _estado(self) -> Estado:
        # Lido de novo a cada pedido: o registro e os aparelhos podem mudar por outro processo (alice-no).
        return Estado(self.pasta)

    def _registrado(self) -> Estado:
        e = self._estado()
        if not e.registrado:
            raise PainelIndisponivel("este PC ainda não está ligado a um servidor de passagem")
        return e

    # --- consulta -------------------------------------------------------------------------
    def _status(self, e: Estado) -> dict:
        try:
            st = json.loads((e.pasta / "status.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {"ligado": False, "desde": None}
        ligado = bool(st.get("conectado")) and _pid_vivo(st.get("pid")) and st.get("relay") == e.relay
        desde = st.get("desde") if ligado and isinstance(st.get("desde"), int) else None
        return {"ligado": ligado, "desde": desde * 1000 if desde else None}

    async def _admin(self, e: Estado, quadro: dict, esperado: str) -> dict:
        async def falar() -> dict:
            async with Sessao(e.relay, "no", e.no_id, e.identidade()) as s:
                await s.mandar(quadro)
                while True:
                    q = await s.receber()
                    if q.get("t") == esperado:
                        return q
                    if q.get("t") == "erro":
                        raise PainelIndisponivel(q.get("motivo") or "o relay recusou")

        try:
            return await asyncio.wait_for(falar(), ESPERA_RELAY)
        except PainelIndisponivel:
            raise
        except Exception:  # sem rede, relay fora do ar, recusa na entrada
            raise PainelIndisponivel("não consegui falar com o servidor de passagem agora") from None

    async def resumo(self) -> dict:
        e = self._estado()
        if not e.registrado:
            return {"registrado": False}
        locais = e.aparelhos()
        itens: list[dict] = []
        relay_ok = True
        try:
            q = await self._admin(e, {"t": "dispositivos", "ref": "l"}, "dispositivos")
            for d in q.get("itens", []):
                itens.append(
                    {
                        "id": d["id"],
                        "nome": d["nome"],
                        "criado_em": int(d["criado_em"]) * 1000,
                        "visto_em": int(d["visto_em"]) * 1000 if d.get("visto_em") else None,
                        "online": bool(d.get("online")),
                        "push": bool(d.get("push")),
                        "chaves_aqui": d["id"] in locais,
                    }
                )
        except PainelIndisponivel:
            relay_ok = False
            for a in locais.values():
                itens.append(
                    {
                        "id": a.id,
                        "nome": a.nome,
                        "criado_em": a.criado_em * 1000,
                        "visto_em": None,
                        "online": None,
                        "push": None,
                        "chaves_aqui": True,
                    }
                )
        return {
            "registrado": True,
            "nome": e.nome,
            "relay": e.relay,
            "impressao": impressao(e.identidade().assinatura_pub),
            **self._status(e),
            "relay_respondeu": relay_ok,
            "aparelhos": itens,
        }

    async def revogar(self, dispositivo_id: str) -> bool:
        e = self._registrado()
        q = await self._admin(e, {"t": "revogar", "ref": "r", "id": dispositivo_id}, "revogado")
        local = e.remover_aparelho(dispositivo_id)
        return bool(q.get("ok")) or local

    # --- pareamento -----------------------------------------------------------------------
    def pareamento(self) -> dict | None:
        return self._atual.como_dict() if self._atual else None

    async def iniciar(self) -> dict:
        e = self._registrado()
        await self.cancelar()
        p = _Pareamento(id=novo_id("pa"))
        p.resposta = asyncio.get_running_loop().create_future()
        p.tarefa = asyncio.create_task(self._rodar(e, p))
        self._atual = p
        # Espera os códigos chegarem, para a tela já abrir com o QR.
        limite = time.monotonic() + ESPERA_RELAY
        while p.fase == "abrindo" and time.monotonic() < limite:
            await asyncio.sleep(0.02)
        if p.fase == "abrindo":
            p.fase, p.motivo = "erro", "o servidor de passagem não respondeu"
            p.tarefa.cancel()
        return p.como_dict()

    def conferir(self, pareamento_id: str, igual: bool) -> dict:
        p = self._atual
        if p is None or p.id != pareamento_id or p.fase != "conferir" or p.resposta is None or p.resposta.done():
            raise PainelIndisponivel("este pareamento não está esperando conferência")
        p.resposta.set_result(igual)
        if not igual:
            p.fase, p.motivo = "recusado", "os números não bateram"
        return p.como_dict()

    async def cancelar(self) -> None:
        p, self._atual = self._atual, None
        if p and p.tarefa and not p.tarefa.done():
            p.tarefa.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await p.tarefa

    async def fechar(self) -> None:
        await self.cancelar()

    async def _rodar(self, e: Estado, p: _Pareamento) -> None:
        try:
            await self._parear(e, p)
        except asyncio.CancelledError:
            raise
        except PareamentoInvalido as ex:
            p.fase, p.motivo = "erro", str(ex)
        except Exception:
            if p.fase not in ("pareado", "recusado"):
                p.fase, p.motivo = "erro", "a conexão com o servidor de passagem caiu"

    async def _parear(self, e: Estado, p: _Pareamento) -> None:
        ident = e.identidade()
        async with Sessao(e.relay, "no", e.no_id, ident) as s:
            await s.mandar({"t": "parear", "ref": "qr"})
            await s.mandar({"t": "parear", "ref": "codigo"})
            criados: dict[str, dict] = {}
            while len(criados) < 2:
                q = await s.receber()
                if q.get("t") == "pareamento.criado" and q.get("ref") in ("qr", "codigo"):
                    criados[q["ref"]] = q
                elif q.get("t") == "erro":
                    p.fase, p.motivo = "erro", q.get("motivo") or "o servidor de passagem não abriu o pareamento"
                    return
            por_qr = PareamentoNo(criados["qr"]["codigo"], "qr")
            por_codigo = PareamentoNo(criados["codigo"]["codigo"], "codigo")
            abertos = {por_qr.codigo: por_qr, por_codigo.codigo: por_codigo}
            segundos = min(self.validade, *(int(c.get("segundos") or self.validade) for c in criados.values()))
            p.qr = por_qr.convite(e.relay).texto_qr()
            p.qr_modulos = modulos_do_qr(p.qr)
            p.codigo = mostrar_codigo(por_codigo.codigo)
            p.expira_em = time.time() + segundos
            p.fase = "aguardando"
            escolhido: PareamentoNo | None = None

            async def cancelar(codigo: str) -> None:
                if abertos.pop(codigo, None) is not None:
                    with contextlib.suppress(Exception):
                        await s.mandar({"t": "parear.cancelar", "codigo": codigo})

            while True:
                if escolhido is None:
                    falta = p.expira_em - time.time()
                    try:
                        q = await asyncio.wait_for(s.receber(), max(falta, 0.01))
                    except TimeoutError:
                        for c in list(abertos):
                            await cancelar(c)
                        p.fase, p.motivo = "vencido", "o QR e o código venceram"
                        return
                else:
                    q = await s.receber()
                t, codigo = q.get("t"), q.get("codigo")
                if t == "pareamento" and codigo in abertos:
                    pn = abertos[codigo]
                    if escolhido is not None and pn is not escolhido:
                        await cancelar(codigo)
                        continue
                    try:
                        resposta = pn.receber(q.get("dados"))
                    except PareamentoInvalido:
                        # Um celular que errou o protocolo não derruba o outro código.
                        await cancelar(codigo)
                        if not abertos:
                            p.fase, p.motivo = "erro", "o celular mandou um pareamento inválido"
                            return
                        continue
                    if resposta is not None:
                        await s.mandar({"t": "parear.enviar", "codigo": codigo, "dados": resposta})
                        continue
                    escolhido = pn
                    for outro in [c for c in abertos if c != codigo]:
                        await cancelar(outro)
                    p.aparelho, p.sas, p.fase = pn.aparelho.nome, pn.sas, "conferir"
                    igual = await p.resposta
                    if not igual:
                        await cancelar(codigo)
                        p.fase, p.motivo = "recusado", "os números não bateram"
                        return
                    disp_id = novo_id("ap")
                    ap = pn.aparelho
                    await s.mandar(
                        {
                            "t": "parear.aceitar",
                            "codigo": codigo,
                            "dispositivo": {
                                "id": disp_id,
                                "nome": pn.aparelho.nome,
                                "assinatura": pn.aparelho.assinatura,
                            },
                            "dados": pn.aceitar(ident, e.no_id, disp_id),
                        }
                    )
                elif t == "pareamento.aceito" and escolhido is not None and codigo == escolhido.codigo:
                    ap = escolhido.aparelho
                    e.adicionar_aparelho(q["dispositivo_id"], ap.nome, ap.assinatura, ap.troca)
                    p.dispositivo_id, p.fase = q["dispositivo_id"], "pareado"
                    return
                elif t == "pareamento.fim" and codigo in abertos:
                    abertos.pop(codigo, None)
                    if escolhido is not None and codigo == escolhido.codigo:
                        p.fase, p.motivo = "erro", q.get("motivo") or "o celular desistiu do pareamento"
                        return
                    if not abertos:
                        p.fase, p.motivo = "vencido", q.get("motivo") or "o QR e o código venceram"
                        return
                elif t == "erro" and escolhido is not None:
                    p.fase, p.motivo = "erro", q.get("motivo") or "o servidor de passagem recusou o pareamento"
                    return
