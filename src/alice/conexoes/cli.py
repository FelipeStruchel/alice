"""``alice-conexao``: registrar o app da Alice num provedor (passo do dono, uma vez) e conectar contas.

O mesmo que a tela Conectores faz, pelo terminal do PC.
"""

from __future__ import annotations

import argparse
import sys
import webbrowser
from pathlib import Path

from .erros import ErroConexao
from .loja import Conexoes
from .oauth import ler_json_do_google


def _painel(conexoes: Conexoes, cid: str):
    from ..conectores import Painel, carregar

    for c in carregar(escolha=""):
        if c.id == cid:
            return Painel(c, conexoes)
    raise ErroConexao(f"conector não instalado: {cid}")


def main(argv: list[str] | None = None, conexoes: Conexoes | None = None) -> int:
    ap = argparse.ArgumentParser(prog="alice-conexao", description="Login dos conectores da Alice")
    sub = ap.add_subparsers(dest="comando", required=True)
    r = sub.add_parser("registrar-cliente", help="registra o cliente OAuth da Alice num provedor (uma vez)")
    r.add_argument("provedor", choices=["google"])
    r.add_argument("arquivo", help="o JSON baixado do Google Cloud (client_secret_....json)")
    c = sub.add_parser("conectar", help="escolher a conta no serviço e aceitar")
    c.add_argument("conector", help="ex.: google-agenda")
    c.add_argument("--sem-navegador", action="store_true", help="só mostra o endereço")
    d = sub.add_parser("desconectar", help="revoga o acesso no serviço e apaga do cofre")
    d.add_argument("conector")
    e = sub.add_parser("estado", help="situação de um conector")
    e.add_argument("conector")
    args = ap.parse_args(argv)
    conexoes = conexoes or Conexoes()
    try:
        if args.comando == "registrar-cliente":
            arq = Path(args.arquivo).expanduser()
            conexoes.registrar_cliente(args.provedor, ler_json_do_google(arq.read_text(encoding="utf-8")))
            print("App da Alice registrado. O segredo do cliente foi para o cofre.")
            print(f"Pode apagar o arquivo baixado: {arq}")
            return 0
        painel = _painel(conexoes, args.conector)
        if args.comando == "conectar":
            url = painel.conectar()["url"]
            print("Abrindo o serviço no navegador. Escolha a sua conta e toque em Continuar.")
            print(f"Se o navegador não abrir, copie este endereço:\n\n{url}\n")
            if not args.sem_navegador:
                webbrowser.open(url)
            try:
                res = painel._fluxo.esperar(timeout=660)
            except KeyboardInterrupt:
                painel.cancelar()
                print("\nCancelado. Nada foi conectado.")
                return 1
            painel.conexao()  # anota no histórico e faz a leitura de teste
            if not res.ok:
                print(f"Não conectado: {res.erro}.")
                return 1
            conta = f" à conta {res.conta}" if res.conta else ""
            print(f"{painel.c.titulo} conectado{conta}. O acesso se renova sozinho.")
        elif args.comando == "desconectar":
            ok = painel.desconectar()["servico_confirmou"]
            print("Desconectado: o acesso saiu do cofre deste PC.")
            if not ok:
                print("O serviço não confirmou a revogação; confira os apps com acesso na sua conta.")
        else:
            s = painel.estado()
            print(f"{s['titulo']}: {s['situacao']}{' · ' + s['conta'] if s['conta'] else ''}")
            for a in s["atividade"]:
                print(f"  {a['em']}  {a['texto']}")
            for p in s["pendentes"]:
                print(f"  esperando o seu sim: {p['resumo']} ({p['id']})")
        painel.fechar()
    except ErroConexao as e:
        print(f"Erro: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
