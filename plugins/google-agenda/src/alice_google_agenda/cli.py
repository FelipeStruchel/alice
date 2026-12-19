"""``alice-agenda``: o que é passo do dono no PC (registrar o cliente, conectar, aprovar convites).

O modelo não roda isto: a Alice conversa pelo claude-cli sem nenhuma ferramenta de terminal.
"""

from __future__ import annotations

import argparse
import sys
import webbrowser
from pathlib import Path

from .agenda import conta_com_token
from .config import Estado
from .contexto import Contexto
from .oauth import ErroAgenda, FluxoConexao, ler_json_do_google, registrar_cliente, revogar
from .pendentes import PedidoEncerrado, PedidoInexistente


def _registrar(ctx: Contexto, args: argparse.Namespace) -> int:
    arq = Path(args.arquivo).expanduser()
    cliente = ler_json_do_google(arq.read_text(encoding="utf-8"))
    registrar_cliente(cliente, ctx.guarda, ctx.pasta)
    print("Cliente OAuth registrado. O segredo foi para o cofre da Alice.")
    print(f"Pode apagar o arquivo baixado: {arq}")
    print("Agora conecte a sua conta: alice-agenda conectar")
    return 0


def _conectar(ctx: Contexto, args: argparse.Namespace) -> int:
    fluxo = FluxoConexao(ctx.guarda, ctx.pasta, ctx.http, descobrir_conta=lambda t: conta_com_token(ctx.http, t))
    url = fluxo.iniciar(args.porta)
    print("Abrindo o Google no navegador. Escolha a sua conta e toque em Continuar.")
    print(f"Se o navegador não abrir, copie este endereço:\n\n{url}\n")
    if not args.sem_navegador:
        webbrowser.open(url)
    try:
        r = fluxo.esperar(timeout=660)
    except KeyboardInterrupt:
        fluxo.cancelar()
        print("\nCancelado. Nada foi conectado.")
        return 1
    if not r.ok:
        print(f"Não conectado: {r.erro}.")
        return 1
    ctx.pendentes.anotar(f"Conectado à conta {r.conta}." if r.conta else "Conectado ao Google Agenda.")
    print(f"Google Agenda conectado{' à conta ' + r.conta if r.conta else ''}. O acesso se renova sozinho.")
    return 0


def _desconectar(ctx: Contexto, args: argparse.Namespace) -> int:
    confirmou = revogar(ctx.guarda, ctx.pasta, ctx.http)
    ctx.pendentes.anotar("Desconectado: o acesso saiu do cofre deste PC.")
    print("Desconectado: o acesso saiu do cofre deste PC.")
    if not confirmou:
        print("O Google não confirmou a revogação; para garantir, remova a Alice em myaccount.google.com/connections.")
    return 0


def _estado(ctx: Contexto, args: argparse.Namespace) -> int:
    est = Estado.ler(ctx.pasta)
    if not est.client_id:
        print("Cliente OAuth não registrado (veja docs/google-agenda.md).")
    elif est.precisa_reconectar:
        print(f"Precisa conectar de novo: {est.motivo}")
    elif est.conectado_em:
        print(f"Conectado{' à conta ' + est.conta if est.conta else ''} desde {est.conectado_em}.")
    else:
        print("Cliente registrado, conta ainda não conectada (alice-agenda conectar).")
    p = est.preferencias
    print(f"Agenda: {p.calendario} · fuso: {p.fuso} · aviso padrão: {p.lembrete_minutos} min antes")
    n = len(ctx.pendentes.listar())
    if n:
        print(f"{n} convite(s) esperando aprovação (alice-agenda pendentes).")
    return 0


def _pendentes(ctx: Contexto, args: argparse.Namespace) -> int:
    lista = ctx.pendentes.listar()
    if not lista:
        print("Nenhum convite esperando aprovação.")
    for p in lista:
        print(f"{p['id']}  {p['resumo']}  (vence {p['vence_em']})")
        if p["motivo"]:
            print(f"    última tentativa falhou: {p['motivo']}")
    return 0


def _aprovar(ctx: Contexto, args: argparse.Namespace) -> int:
    p = ctx.pendentes.aprovar(args.id, ctx.agenda(), so_para_mim=args.so_para_mim)
    ev = p["resultado"] or {}
    if args.so_para_mim:
        print(f"Criado só para você, sem convidados: {ev.get('titulo')} em {ev.get('inicio')}.")
    else:
        print(f"Convite enviado pelo Google: {ev.get('titulo')} em {ev.get('inicio')}.")
    return 0


def _recusar(ctx: Contexto, args: argparse.Namespace) -> int:
    ctx.pendentes.recusar(args.id, args.motivo)
    print("Recusado. Nada foi criado nem enviado.")
    return 0


def main(argv: list[str] | None = None, ctx: Contexto | None = None) -> int:
    ap = argparse.ArgumentParser(prog="alice-agenda", description="Google Agenda da Alice")
    sub = ap.add_subparsers(dest="comando", required=True)
    r = sub.add_parser("registrar-cliente", help="registra o cliente OAuth baixado do Google Cloud (uma vez)")
    r.add_argument("arquivo", help="o JSON baixado (client_secret_....json)")
    r.set_defaults(f=_registrar)
    c = sub.add_parser("conectar", help="escolher a conta no Google e aceitar")
    c.add_argument("--porta", type=int, default=0, help="porta local para a volta do Google (padrão: livre)")
    c.add_argument("--sem-navegador", action="store_true", help="só mostra o endereço")
    c.set_defaults(f=_conectar)
    sub.add_parser("desconectar", help="revoga o acesso e apaga do cofre").set_defaults(f=_desconectar)
    sub.add_parser("estado", help="conta conectada e preferências").set_defaults(f=_estado)
    sub.add_parser("pendentes", help="convites esperando o seu sim").set_defaults(f=_pendentes)
    a = sub.add_parser("aprovar", help="aprova um convite (o Google manda o e-mail aos convidados)")
    a.add_argument("id")
    a.add_argument("--so-para-mim", action="store_true", help="cria o evento sem convidados")
    a.set_defaults(f=_aprovar)
    x = sub.add_parser("recusar", help="recusa um convite")
    x.add_argument("id")
    x.add_argument("--motivo", default="")
    x.set_defaults(f=_recusar)
    args = ap.parse_args(argv)
    ctx = ctx or Contexto.montar()
    try:
        return args.f(ctx, args)
    except (ErroAgenda, PedidoInexistente, PedidoEncerrado) as e:
        print(f"Erro: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
