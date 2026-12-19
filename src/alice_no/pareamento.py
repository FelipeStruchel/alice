"""Pareamento visto do PC: pede um código ao relay, mostra o QR (ou o código) e aceita o aparelho."""

from __future__ import annotations

import inspect
from collections.abc import Awaitable, Callable

from alice_ponte.conexao import Sessao
from alice_ponte.pareamento import PareamentoInvalido, PareamentoNo, mostrar_codigo, novo_id

from .estado import Estado


class PareamentoFalhou(RuntimeError):
    pass


async def parear(
    estado: Estado,
    *,
    modo: str,
    mostrar: Callable[[str, str], None],
    confirmar: Callable[[str, str], bool | Awaitable[bool]],
) -> str:
    """Faz um pareamento completo e devolve o id do aparelho.

    ``mostrar(o_que, texto)`` recebe ("qr", texto_do_qr) ou ("codigo", "ABCD-EFGH").
    ``confirmar(nome_do_aparelho, sas)`` só é chamado no modo código: devolve True se os 6 dígitos batem.
    """
    ident = estado.identidade()
    async with Sessao(estado.relay, "no", estado.no_id, ident) as s:
        await s.mandar({"t": "parear", "ref": "p"})
        criado = await s.receber()
        if criado.get("t") != "pareamento.criado":
            raise PareamentoFalhou(criado.get("motivo") or "o relay não abriu o pareamento")
        codigo = criado["codigo"]
        pn = PareamentoNo(codigo, modo)
        if modo == "qr":
            mostrar("qr", pn.convite(estado.relay).texto_qr())
        else:
            mostrar("codigo", mostrar_codigo(codigo))
        while True:
            q = await s.receber()
            t = q.get("t")
            if t == "pareamento" and q.get("codigo") == codigo:
                try:
                    resposta = pn.receber(q.get("dados"))
                except PareamentoInvalido as e:
                    await s.mandar({"t": "parear.cancelar", "codigo": codigo})
                    raise PareamentoFalhou(str(e)) from None
                if resposta is not None:
                    await s.mandar({"t": "parear.enviar", "codigo": codigo, "dados": resposta})
                    continue
                ap = pn.aparelho
                if pn.precisa_confirmar:
                    ok = confirmar(ap.nome, pn.sas)
                    if inspect.isawaitable(ok):
                        ok = await ok
                    if not ok:
                        await s.mandar({"t": "parear.cancelar", "codigo": codigo})
                        raise PareamentoFalhou("os números não bateram; pareamento cancelado")
                disp_id = novo_id("ap")
                await s.mandar(
                    {
                        "t": "parear.aceitar",
                        "codigo": codigo,
                        "dispositivo": {"id": disp_id, "nome": ap.nome, "assinatura": ap.assinatura},
                        "dados": pn.aceitar(ident, estado.no_id, disp_id),
                    }
                )
            elif t == "pareamento.aceito" and q.get("codigo") == codigo:
                ap = pn.aparelho
                estado.adicionar_aparelho(q["dispositivo_id"], ap.nome, ap.assinatura, ap.troca)
                return q["dispositivo_id"]
            elif t in ("pareamento.fim", "erro"):
                raise PareamentoFalhou(q.get("motivo") or "o pareamento terminou")
