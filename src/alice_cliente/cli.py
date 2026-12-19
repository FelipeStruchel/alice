"""``alice-cliente``: faz o papel do celular, para testar relay e nó sem o app.

alice-cliente parear "alice://parear?..."            # o texto que o alice-no parear mostra
alice-cliente parear --codigo ABCD-EFGH --relay URL    # modo código curto (confere 6 dígitos)
alice-cliente conversar                                # conversa com a Alice pelo relay
alice-cliente pedir GET /api/saude                     # qualquer rota /api da Alice
"""

from __future__ import annotations

import argparse
import asyncio
import json
import platform
import sys

from alice_ponte.envelope import Mensagem
from alice_ponte.pareamento import Convite, PareamentoInvalido, normalizar_codigo

from .canal import Aparelho, Canal, parear


def _carregar() -> Aparelho:
    ap = Aparelho.carregar()
    if ap is None:
        sys.exit("Este cliente ainda não está pareado. Rode: alice-cliente parear ...")
    return ap


def comando_parear(qr: str | None, codigo: str | None, relay: str | None, nome: str) -> None:
    try:
        if qr:
            convite = Convite.de_qr(qr)
        elif codigo and relay:
            convite = Convite(relay, normalizar_codigo(codigo))
        else:
            sys.exit("Passe o texto do QR, ou --codigo e --relay.")

        def conferir(sas: str) -> None:
            print(f"Número de conferência:  {sas[:3]} {sas[3:]}  (confirme no PC se for o mesmo)")

        ap = asyncio.run(parear(convite, nome, ao_conferir=conferir))
    except PareamentoInvalido as e:
        sys.exit(f"Pareamento não concluído: {e}")
    except OSError as e:
        sys.exit(f"Não consegui falar com o relay: {e}")
    ap.salvar()
    print(f"Pareado como {ap.dispositivo_id} com o nó {ap.no.no_id}.")


async def _conversar(conversa: str | None) -> None:
    async with Canal(_carregar()) as c:
        await conversar_no_terminal(c, conversa)


async def conversar_no_terminal(c: Canal, conversa: str | None = None) -> None:
    """Laço de conversa no terminal, por um canal já aberto (usado também pelo alice-demo)."""
    if not c.no_online:
        print("(o PC está offline: as mensagens ficam guardadas no relay por alguns minutos)")
    if conversa is None:
        r = await c.chamar("POST", "/api/conversas")
        if r["status"] != 201:
            sys.exit(f"Não consegui abrir uma conversa: {r}")
        conversa = r["corpo"]["id"]
    print(f"Conversa {conversa}. Escreva e tecle Enter (Ctrl+D sai).")
    while True:
        try:
            texto = await asyncio.to_thread(input, "\nvocê> ")
        except EOFError:
            return
        if not texto.strip():
            continue
        print("alice> ", end="", flush=True)
        async for item in c.pedir("POST", f"/api/conversas/{conversa}/mensagens", {"texto": texto}):
            if isinstance(item, dict):
                if item.get("t") == "guardado":
                    print("[PC offline; guardado no relay] ", end="", flush=True)
                elif item.get("t") == "erro":
                    print(f"[erro: {item.get('motivo')}]")
                continue
            if item.tipo == "evento" and item.corpo["evento"] == "texto":
                print(item.corpo["dados"].get("texto", ""), end="", flush=True)
            elif item.tipo == "evento" and item.corpo["evento"] == "erro":
                print(f"[erro: {item.corpo['dados'].get('mensagem')}]", end="")
            elif item.tipo == "resposta" and item.corpo.get("status") != 200:
                print(f"[{item.corpo.get('status')}: {item.corpo.get('corpo')}]", end="")
        print()


async def _pedir(metodo: str, caminho: str, corpo: str | None) -> None:
    async with Canal(_carregar()) as c:
        async for item in c.pedir(metodo.upper(), caminho, json.loads(corpo) if corpo else None):
            if isinstance(item, Mensagem):
                print(json.dumps({"tipo": item.tipo, **item.corpo}, ensure_ascii=False))
            else:
                print(json.dumps(item, ensure_ascii=False))


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="alice-cliente", description="Cliente de teste: faz o papel do celular.")
    sub = ap.add_subparsers(dest="comando", required=True)
    p = sub.add_parser("parear")
    p.add_argument("qr", nargs="?", help="texto do QR mostrado pelo alice-no parear")
    p.add_argument("--codigo")
    p.add_argument("--relay")
    p.add_argument("--nome", default=f"cliente de teste ({platform.node() or 'terminal'})")
    c = sub.add_parser("conversar")
    c.add_argument("--conversa", help="continuar uma conversa existente")
    pe = sub.add_parser("pedir")
    pe.add_argument("metodo")
    pe.add_argument("caminho")
    pe.add_argument("corpo", nargs="?", help="JSON")
    a = ap.parse_args(argv)
    try:
        if a.comando == "parear":
            comando_parear(a.qr, a.codigo, a.relay, a.nome)
        elif a.comando == "conversar":
            asyncio.run(_conversar(a.conversa))
        else:
            asyncio.run(_pedir(a.metodo, a.caminho, a.corpo))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
