"""``alice-relay``: sobe o relay e administra contas e convites.

alice-relay rodar --config relay.toml
alice-relay convite --config relay.toml [--conta ID] [--dias 7]
alice-relay contas --config relay.toml
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
from pathlib import Path

from .banco import Banco
from .config import Config


def _config(caminho: str | None) -> Config:
    if caminho:
        return Config.ler(caminho)
    padrao = Path("relay.toml")
    return Config.ler(padrao) if padrao.exists() else Config()


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="alice-relay", description="Relay da Alice (contas, aparelhos e repasse).")
    sub = ap.add_subparsers(dest="comando", required=True)
    for nome in ("rodar", "convite", "contas"):
        s = sub.add_parser(nome)
        s.add_argument("--config", help="arquivo TOML (padrão: ./relay.toml)")
        if nome == "convite":
            s.add_argument("--conta", help="junta o nó a uma conta existente; sem isso, cria conta nova")
            s.add_argument("--dias", type=float, default=7, help="validade do convite (padrão: 7)")
    args = ap.parse_args(argv)
    cfg = _config(args.config)

    if args.comando == "rodar":
        import uvicorn

        from .acessos import silenciar_ips_do_uvicorn
        from .app import criar_app

        logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
        silenciar_ips_do_uvicorn()
        banco = Banco(cfg.banco)
        # No Docker o relay escuta na rede do compose e confia no Caddy de lá; o resto vem do arquivo.
        endereco = os.environ.get("ALICE_RELAY_ENDERECO", cfg.endereco)
        ips_proxy = os.environ.get("ALICE_RELAY_IPS_DO_PROXY", ",".join(cfg.ips_do_proxy))
        uvicorn.run(
            criar_app(cfg, banco),
            host=endereco,
            port=cfg.porta,
            proxy_headers=True,
            # sem log de acesso na saída (no Docker ele fica sem prazo): os acessos vão para o banco e vencem
            # em registros_dias (acessos.py)
            access_log=False,
            forwarded_allow_ips=ips_proxy,
            ws_max_size=2 * 1024 * 1024,
            ws_ping_interval=20,
            ws_ping_timeout=20,
        )
        return

    banco = Banco(cfg.banco)
    try:
        if args.comando == "convite":
            try:
                token = banco.criar_convite(args.conta, int(args.dias * 86400))
            except ValueError as e:
                sys.exit(str(e))
            print(token)
            print(f"\nNo PC: alice-no registrar --relay {cfg.url_publica} --convite {token}", file=sys.stderr)
        else:
            for c in banco.contas():
                print(f"{c['id']}  {c['nome']}  nós: {c['nos']}")
    finally:
        banco.fechar()


if __name__ == "__main__":
    main()
