"""``alice``: sobe tudo o que a Alice precisa no PC com um comando.

    alice iniciar      # embedding (se configurado) → WhatsApp (se ligado) → alice-api → nó; espera cada um responder
    alice status       # o que está de pé
    alice parar        # para o que o alice subiu (e qualquer alice-api antiga na porta)
    alice logs [api|no|embedding|whatsapp] [-f]
    alice rodar        # igual ao iniciar, mas fica em primeiro plano e reergue o que cair (para systemd)
    alice servico      # unidade systemd de usuário para subir a Alice com o PC

A configuração fica em ~/.alice/config.toml (criada na primeira vez).
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import shutil
import signal
import subprocess
import sys
import time

from .config import Config, carregar
from .processos import Gerente


def _mostrar_codigo_e_telas(g: Gerente) -> None:
    """De qual código é a API que responde e se as telas compiladas acompanham o código do app."""
    from alice.instancia import comando_compilar, pasta_web, telas_atrasadas, telas_geradas_em

    inst = g.instancia_api()
    if inst is not None:
        motivo = g.api_desatualizada()
        if not inst:
            print("  código da API: versão antiga, sem dizer de onde veio")
        else:
            commit = (inst.get("commit") or "")[:7] or "fora de um checkout git"
            print(f"  código da API: {commit} (pid {inst.get('pid')}, pasta {inst.get('raiz')})")
        if motivo:
            print(f"  aviso: a alice-api que está rodando {motivo}. Rode: alice parar && alice iniciar")
    web = pasta_web(g.cfg.api.ambiente)
    geradas = telas_geradas_em(web)
    print(f"  telas: {'geradas em ' + geradas.strftime('%d/%m/%Y %H:%M') if geradas else 'ainda não compiladas'}")
    if telas_atrasadas(web):
        print("  aviso: as telas são mais velhas que o código do app, então faltam telas novas. Compile com:")
        print(f"         {comando_compilar()}")


def _mostrar_status(g: Gerente) -> bool:
    todos = True
    for c in g.componentes:
        s = g.situacao(c)
        marca = "de pé " if s.de_pe else "fora  "
        todos &= s.de_pe
        extra = f"  pid {s.pid}" if s.pid else ""
        print(f"  {marca} {s.titulo:<22} {s.detalhe}{extra}")
    _mostrar_codigo_e_telas(g)
    return todos


def _parear_agora(cfg: Config) -> None:
    from alice_no.cli import _confirmar_async, _mostrar
    from alice_no.estado import Estado
    from alice_no.pareamento import PareamentoFalhou, parear

    print("\nNenhum aparelho pareado ainda. Leia o QR com o app (ou use o texto no alice-cliente parear).")
    print("Ctrl+C pula esta parte; a Alice continua rodando.\n")
    e = Estado(cfg.base / "no")
    try:
        disp = asyncio.run(parear(e, modo="qr", mostrar=_mostrar, confirmar=_confirmar_async))
        print(f"Pareado: {e.aparelhos()[disp].nome}.")
    except PareamentoFalhou as ex:
        print(f"Pareamento não concluído: {ex}. Tente de novo com: alice-no parear")
    except KeyboardInterrupt:
        print("\nPareamento pulado. Quando quiser: alice-no parear")


def _whatsapp_pronto(c) -> bool:  # noqa: ANN001
    """O worker é Node: sem o node ou sem as dependências instaladas, diz o que fazer e segue sem ele."""
    if shutil.which("node") is None:
        print("  WhatsApp: falta o Node.js (20 ou mais novo) neste PC; a Alice sobe sem o WhatsApp")
        return False
    if not (c.pasta / "node_modules").is_dir():
        print(f"  WhatsApp: falta instalar o worker uma vez: cd {c.pasta} && npm ci")
        return False
    return True


def _navegador_pronto(c) -> bool:  # noqa: ANN001
    """O navegador também é Node (22.18 ou mais novo, roda TypeScript direto); sem ele, a Alice sobe sem navegador."""
    if shutil.which("node") is None:
        print("  navegador: falta o Node.js (22.18 ou mais novo) neste PC; a Alice sobe sem o navegador")
        return False
    if c.pasta is None or not (c.pasta / "src" / "servidor.ts").is_file():
        print(f"  navegador: não achei o alice-navegador em {c.pasta}; confira [navegador] pasta no config")
        return False
    if not (c.pasta / "node_modules").is_dir():
        print(f"  navegador: falta instalar uma vez: cd {c.pasta} && npm ci")
        return False
    return True


def _pronto(c) -> bool:  # noqa: ANN001
    if c.nome == "whatsapp":
        return _whatsapp_pronto(c)
    if c.nome == "navegador":
        return _navegador_pronto(c)
    return True


def iniciar(cfg: Config, *, parear: bool = True) -> int:
    g = Gerente(cfg)
    print(f"Subindo a Alice (configuração em {cfg.arquivo})")
    ok = True
    for c in g.componentes:
        if c.nome == "no" and not g.no_registrado():
            print("  nó (relay): este PC ainda não foi registrado num relay; sem ele, só o acesso local funciona")
            print("              registre com: alice-no registrar --relay https://SEU_RELAY --convite TOKEN")
            continue
        if not _pronto(c):
            continue
        subiu = g.iniciar(c)
        if not subiu and c.nome == "api":
            print("A alice-api não subiu; parei aqui.")
            return 1
        ok &= subiu or c.nome != "api"  # sem embedding segue só por palavras; o nó reconecta sozinho
    print("\nSituação:")
    _mostrar_status(g)
    print(f"\nNo navegador deste PC: {cfg.api.url}")
    if parear and g.no_registrado() and cfg.no.ativo:
        from alice_no.estado import Estado

        if not Estado(cfg.base / "no").aparelhos() and sys.stdin.isatty():
            _parear_agora(cfg)
    return 0 if ok else 1


def parar(cfg: Config) -> None:
    g = Gerente(cfg)
    print("Parando a Alice:")
    for c in reversed(g.componentes):
        g.parar(c)


def logs(cfg: Config, nome: str, seguir: bool) -> None:
    arq = Gerente(cfg).arquivo_log(nome)
    if not arq.exists():
        sys.exit(f"Ainda não há log de {nome} ({arq}).")
    if seguir and shutil.which("tail"):
        with contextlib.suppress(KeyboardInterrupt):
            subprocess.run(["tail", "-n", "50", "-f", str(arq)], check=False)  # noqa: S603, S607
        return
    linhas = arq.read_text(encoding="utf-8", errors="replace").splitlines()
    print("\n".join(linhas[-80:]))


def rodar(cfg: Config) -> None:
    """Primeiro plano, para systemd: sobe tudo, reergue o que cair e para tudo ao receber SIGTERM."""
    g = Gerente(cfg)
    fim = {"pedido": False}

    def _sair(*_: object) -> None:
        fim["pedido"] = True

    signal.signal(signal.SIGTERM, _sair)
    signal.signal(signal.SIGINT, _sair)
    ativos = [c for c in g.componentes if (c.nome != "no" or g.no_registrado()) and _pronto(c)]
    for c in ativos:
        g.iniciar(c)
    espera: dict[str, float] = {}
    while not fim["pedido"]:
        for c in ativos:
            if fim["pedido"] or not g.caiu(c):
                continue
            if time.monotonic() >= espera.get(c.nome, 0):
                print(f"{c.titulo} caiu; subindo de novo", flush=True)
                g.iniciar(c)
                espera[c.nome] = time.monotonic() + 30
        time.sleep(5)
    for c in reversed(ativos):
        g.parar(c)


_UNIDADE = """[Unit]
Description=Alice (embedding, WhatsApp, alice-api e nó)
After=network-online.target

[Service]
Type=simple
ExecStart={exe} rodar
Restart=on-failure
RestartSec=10
TimeoutStopSec=30

[Install]
WantedBy=default.target
"""


def servico() -> None:
    exe = shutil.which("alice") or f"{sys.executable} -m alice_lancador.cli"
    print("Para a Alice subir sozinha (Linux ou WSL com systemd), salve em ~/.config/systemd/user/alice.service:\n")
    print(_UNIDADE.format(exe=exe))
    print("Depois: systemctl --user daemon-reload && systemctl --user enable --now alice")
    print("Para rodar sem sessão aberta: loginctl enable-linger $USER")
    print("No WSL, o systemd precisa estar ligado em /etc/wsl.conf ([boot] systemd=true).")


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="alice", description="Sobe e acompanha a Alice neste PC.")
    sub = ap.add_subparsers(dest="comando", required=True)
    i = sub.add_parser("iniciar", help="sobe tudo, na ordem, esperando cada parte")
    i.add_argument("--sem-parear", action="store_true", help="não abrir o pareamento no fim")
    sub.add_parser("parar", help="para o que o alice subiu e qualquer alice-api antiga nesta porta")
    sub.add_parser("status", help="mostra o que está de pé")
    lg = sub.add_parser("logs", help="mostra o log de uma parte")
    lg.add_argument("parte", nargs="?", default="api", choices=["api", "no", "embedding", "whatsapp"])
    lg.add_argument("-f", action="store_true", help="acompanhar")
    sub.add_parser("rodar", help="primeiro plano, para virar serviço do sistema")
    sub.add_parser("servico", help="como deixar a Alice subindo com o PC")
    a = ap.parse_args(argv)
    try:
        cfg = carregar()
    except ValueError as e:
        sys.exit(f"Erro na configuração: {e}")
    if a.comando == "iniciar":
        sys.exit(iniciar(cfg, parear=not a.sem_parear))
    elif a.comando == "parar":
        parar(cfg)
    elif a.comando == "status":
        print("Alice:")
        sys.exit(0 if _mostrar_status(Gerente(cfg)) else 1)
    elif a.comando == "logs":
        logs(cfg, a.parte, a.f)
    elif a.comando == "rodar":
        rodar(cfg)
    else:
        servico()


if __name__ == "__main__":
    main()
