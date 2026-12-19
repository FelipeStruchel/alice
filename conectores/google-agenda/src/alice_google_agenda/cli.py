"""``alice-agenda``: convites esperando o sim do dono, pelo terminal. Conectar fica em ``alice-conexao``.

O modelo não roda isto: a Alice conversa pelo claude-cli sem nenhuma ferramenta de terminal.
"""

from __future__ import annotations

import argparse
import sys

from alice.conexoes import Conexoes, ErroConexao, pasta_alice

from .extras import Extras
from .pendentes import PedidoEncerrado, PedidoInexistente


def main(argv: list[str] | None = None, extras: Extras | None = None) -> int:
    ap = argparse.ArgumentParser(prog="alice-agenda", description="Convites do Google Agenda esperando o seu sim")
    sub = ap.add_subparsers(dest="comando", required=True)
    sub.add_parser("pendentes", help="convites esperando o seu sim")
    a = sub.add_parser("aprovar", help="aprova um convite (o Google manda o e-mail aos convidados)")
    a.add_argument("id")
    x = sub.add_parser("recusar", help="recusa um convite (o evento continua só seu)")
    x.add_argument("id")
    x.add_argument("--motivo", default="")
    args = ap.parse_args(argv)
    if extras is None:
        base = pasta_alice()
        extras = Extras(base, Conexoes(base))
    try:
        if args.comando == "pendentes":
            lista = extras.pendentes_db.listar()
            if not lista:
                print("Nenhum convite esperando aprovação.")
            for p in lista:
                print(f"{p['id']}  {p['resumo']}  (vence {p['vence_em']})")
                if p["motivo"]:
                    print(f"    última tentativa falhou: {p['motivo']}")
        elif args.comando == "aprovar":
            p = extras.aprovar(args.id)
            print(f"Convite enviado pelo Google: {p['resumo']}.")
        else:
            extras.recusar(args.id, args.motivo)
            print("Recusado. Nada foi enviado; o evento continua só seu.")
    except (ErroConexao, PedidoInexistente, PedidoEncerrado) as e:
        print(f"Erro: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
