"""``alice``: sobe tudo o que a Alice precisa no PC com um comando.

    alice iniciar      # embedding (se configurado) → WhatsApp (se ligado) → alice-api → nó; espera cada um responder
    alice status       # o que está de pé
    alice parar        # para o que o alice subiu (e qualquer alice-api antiga na porta)
    alice logs [api|no|embedding|whatsapp] [-f]
    alice rodar        # igual ao iniciar, mas fica em primeiro plano e reergue o que cair (serviço do sistema)
    alice supervisor [--ligar]  # o mesmo, com a porta de controle que o app de PC usa (ver controle.py)
    alice abrir        # abre a Alice no navegador deste PC (a API pede a chave; o link entra uma vez)
    alice servico      # como deixar a Alice subindo com o computador (Linux, Mac ou Windows)
    alice runtimes [instalar]   # os programas portáteis da Alice em ~/.alice/runtimes (Node, Python)
    alice pecas ...    # as peças: listar, instalar, ligar, desligar, voltar, remover, busca, medir

A configuração fica em ~/.alice/config.toml (criada na primeira vez).
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import shutil
import signal
import sys
import time

from . import runtimes
from .config import Config, carregar
from .config import pasta_base as carregar_base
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


def _comando_npm(cfg: Config, pasta) -> str:  # noqa: ANN001
    npm = runtimes.npm(cfg.base)
    return f"cd {pasta} && {' '.join(npm) if npm else 'npm'} ci"


def _avisar_node(cfg: Config) -> None:
    if aviso := runtimes.aviso_node(cfg.base):
        print(f"  aviso: {aviso}")


def _whatsapp_pronto(cfg: Config, c) -> bool:  # noqa: ANN001
    """O worker é Node: sem o Node ou sem as dependências instaladas, diz o que fazer e segue sem ele."""
    _avisar_node(cfg)
    if runtimes.node(cfg.base) is None:
        print("  WhatsApp: falta o Node; instale o da Alice com: alice runtimes instalar. A Alice sobe sem o WhatsApp")
        return False
    if not c.pasta.is_dir():
        print("  WhatsApp: o worker não veio nesta instalação (ele vira uma peça instalável na etapa 7b)")
        return False
    if not (c.pasta / "node_modules").is_dir():
        print(f"  WhatsApp: falta instalar o worker uma vez: {_comando_npm(cfg, c.pasta)}")
        return False
    return True


def _navegador_pronto(cfg: Config, c) -> bool:  # noqa: ANN001
    """O navegador também é Node (22.18 ou mais novo, roda TypeScript direto); sem ele, a Alice sobe sem navegador."""
    _avisar_node(cfg)
    if runtimes.node(cfg.base) is None:
        print(
            "  navegador: falta o Node; instale o da Alice com: alice runtimes instalar. A Alice sobe sem o navegador"
        )
        return False
    if c.pasta is None or not (c.pasta / "src" / "servidor.ts").is_file():
        print(f"  navegador: não achei o alice-navegador em {c.pasta}; confira [navegador] pasta no config")
        return False
    if not (c.pasta / "node_modules").is_dir():
        print(f"  navegador: falta instalar uma vez: {_comando_npm(cfg, c.pasta)}")
        return False
    return True


def _pronto(cfg: Config, c) -> bool:  # noqa: ANN001
    if c.nome == "whatsapp":
        return _whatsapp_pronto(cfg, c)
    if c.nome == "navegador":
        return _navegador_pronto(cfg, c)
    return True


def _pedir_supervisor(cfg: Config, caminho: str) -> dict | None:
    """Com o supervisor do app de PC rodando, ligar e desligar passam por ele (senão ele religaria o que o terminal
    parou). Devolve o estado dele, ou None se não há supervisor."""
    import httpx

    from .controle import ler_controle

    c = ler_controle(cfg.base)
    if c is None:
        return None
    try:
        r = httpx.post(
            c[0] + caminho, json={"como": "terminal"}, headers={"Authorization": f"Bearer {c[1]}"}, timeout=5
        )
    except httpx.HTTPError:
        return None
    return r.json() if r.status_code < 300 else None


def _esperar_supervisor(cfg: Config, quer: str, limite_s: float = 600) -> int:
    import httpx

    from .controle import ler_controle

    url, tok = ler_controle(cfg.base) or ("", "")
    fim = time.monotonic() + limite_s
    while time.monotonic() < fim:
        try:
            est = httpx.get(url + "/estado", headers={"Authorization": f"Bearer {tok}"}, timeout=5).json()
        except (httpx.HTTPError, ValueError):
            return 1
        if est["alice"]["estado"] == quer:
            for p in est["partes"]:
                print(f"  {p['situacao']:<12} {p['titulo']}")
            return 0
        time.sleep(1)
    return 1


def iniciar(cfg: Config, *, parear: bool = True) -> int:
    if _pedir_supervisor(cfg, "/ligar") is not None:
        print("O app de PC da Alice está aberto: pedi para ele ligar a Alice.")
        return _esperar_supervisor(cfg, "ligada")
    g = Gerente(cfg)
    print(f"Subindo a Alice (configuração em {cfg.arquivo})")
    ok = True
    for c in g.componentes:
        if c.nome == "no" and not g.no_registrado():
            print("  nó (relay): este PC ainda não foi registrado num relay; sem ele, só o acesso local funciona")
            print("              registre com: alice-no registrar --relay https://SEU_RELAY --convite TOKEN")
            continue
        if not _pronto(cfg, c):
            continue
        subiu = g.iniciar(c)
        if not subiu and c.nome == "api":
            print("A alice-api não subiu; parei aqui.")
            return 1
        ok &= subiu or c.nome != "api"  # sem embedding segue só por palavras; o nó reconecta sozinho
    print("\nSituação:")
    _mostrar_status(g)
    print("\nPara abrir no navegador deste PC: alice abrir")
    if parear and g.no_registrado() and cfg.no.ativo:
        from alice_no.estado import Estado

        if not Estado(cfg.base / "no").aparelhos() and sys.stdin.isatty():
            _parear_agora(cfg)
    return 0 if ok else 1


def parar(cfg: Config) -> None:
    if _pedir_supervisor(cfg, "/desligar") is not None:
        print("O app de PC da Alice está aberto: pedi para ele desligar a Alice (o app continua na bandeja).")
        _esperar_supervisor(cfg, "desligada", 120)
        return
    g = Gerente(cfg)
    print("Parando a Alice:")
    for c in reversed(g.componentes):
        g.parar(c)


def abrir(cfg: Config) -> int:
    """A alice-api pede a chave dela; um navegador deste PC entra uma vez por um link de uso único."""
    import webbrowser

    import httpx

    g = Gerente(cfg)
    try:
        r = httpx.post(cfg.api.url + "/api/entrar", headers=g.cabecalho_api(), timeout=5)
    except httpx.HTTPError:
        print("A Alice não está ligada. Ligue com: alice iniciar")
        return 1
    if r.status_code != 200:
        print(f"Não consegui o link de entrada ({r.status_code}).")
        return 1
    url = f"{cfg.api.url}/entrar?codigo={r.json()['codigo']}"
    print(f"Abrindo {cfg.api.url} (o link vale uma vez, por 1 minuto).")
    if not webbrowser.open(url):
        print(f"Abra no navegador: {url}")
    return 0


def logs(cfg: Config, nome: str, seguir: bool) -> None:
    arq = Gerente(cfg).arquivo_log(nome)
    if not arq.exists():
        sys.exit(f"Ainda não há log de {nome} ({arq}).")
    linhas = arq.read_text(encoding="utf-8", errors="replace").splitlines()
    print("\n".join(linhas[-(50 if seguir else 80) :]))
    if not seguir:
        return
    with contextlib.suppress(KeyboardInterrupt), arq.open("rb") as f:  # o mesmo nos três sistemas, sem o tail
        f.seek(0, 2)
        while True:
            pedaco = f.read()
            if pedaco:
                sys.stdout.write(pedaco.decode("utf-8", errors="replace"))
                sys.stdout.flush()
            else:
                time.sleep(0.5)


def rodar(cfg: Config) -> None:
    """Primeiro plano, para o serviço do sistema: sobe tudo, reergue o que cair e para tudo ao ser parado."""
    g = Gerente(cfg)
    fim = {"pedido": False}

    def _sair(*_: object) -> None:
        fim["pedido"] = True

    signal.signal(signal.SIGTERM, _sair)
    signal.signal(signal.SIGINT, _sair)
    ativos = [c for c in g.componentes if (c.nome != "no" or g.no_registrado()) and _pronto(cfg, c)]
    sup = getattr(g, "supervisor", None)
    for c in ativos:
        if c.peca and sup:
            sup.anotar(c.nome, "ligando")
        ok = g.iniciar(c)
        if c.peca and sup:
            sup.anotar(c.nome, "de_pe" if ok else "nao_subiu")
    religar = Religador(ativos, g, sup)
    while not fim["pedido"]:
        religar.rodada(lambda: fim["pedido"])
        time.sleep(5)
    for c in reversed(ativos):
        g.parar(c)


class Religador:
    """Religa o que cai: até 3 tentativas seguidas, com 30 s entre elas. Depois da terceira, a parte fica como
    "não religou" (o app mostra e oferece religar à mão) até a Alice ser reiniciada."""

    def __init__(self, ativos, g: Gerente, sup, espera_s: float = 30, tentativas: int = 3):  # noqa: ANN001
        self.ativos, self.g, self.sup = ativos, g, sup
        self.espera_s, self.maximo = espera_s, tentativas
        self.tentativas: dict[str, int] = {}
        self.proxima: dict[str, float] = {}
        self.desistiu: set[str] = set()

    def _anotar(self, c, situacao: str, **extra: object) -> None:  # noqa: ANN001
        if c.peca and self.sup:
            self.sup.anotar(c.nome, situacao, **extra)

    def rodada(self, parar=lambda: False) -> None:  # noqa: ANN001
        for c in self.ativos:
            if parar() or c.nome in self.desistiu or not self.g.caiu(c):
                continue
            if time.monotonic() < self.proxima.get(c.nome, 0):
                continue
            n = self.tentativas.get(c.nome, 0) + 1
            if n > self.maximo:
                print(f"{c.titulo} caiu e não religou depois de {self.maximo} tentativas", flush=True)
                self.desistiu.add(c.nome)
                self._anotar(c, "nao_religou", tentativas=self.maximo)
                continue
            print(f"{c.titulo} caiu; subindo de novo (tentativa {n} de {self.maximo})", flush=True)
            self._anotar(c, "religando", tentativa=n)
            self.tentativas[c.nome] = n
            self.proxima[c.nome] = time.monotonic() + self.espera_s
            if self.g.iniciar(c):
                self.tentativas[c.nome] = 0
                self._anotar(c, "de_pe")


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

_LAUNCHD = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.alice.lancador</string>
  <key>ProgramArguments</key><array><string>{exe}</string><string>rodar</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict></plist>
"""


def servico() -> None:
    """Modo avançado: o app de PC (etapa 7c) faz isso com a opção "Abrir a Alice com o sistema"."""
    exe = shutil.which("alice") or f"{sys.executable} -m alice_lancador.cli"
    if sys.platform.startswith("linux"):
        print("Para a Alice subir sozinha, salve em ~/.config/systemd/user/alice.service:\n")
        print(_UNIDADE.format(exe=exe))
        print("Depois: systemctl --user daemon-reload && systemctl --user enable --now alice")
        print("Para rodar sem sessão aberta: loginctl enable-linger $USER")
    elif sys.platform == "darwin":
        print("Para a Alice subir sozinha, salve em ~/Library/LaunchAgents/com.alice.lancador.plist:\n")
        print(_LAUNCHD.format(exe=exe))
        print("Depois: launchctl load ~/Library/LaunchAgents/com.alice.lancador.plist")
    else:
        print("Para a Alice subir sozinha, crie uma tarefa que roda ao entrar (PowerShell):\n")
        print(
            f'$a = New-ScheduledTaskAction -Execute "{exe}" -Argument "rodar"\n'
            "$t = New-ScheduledTaskTrigger -AtLogOn\n"
            "$s = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)\n"
            'Register-ScheduledTask -TaskName "Alice" -Action $a -Trigger $t -Settings $s'
        )


def comando_runtimes(instalar: bool) -> int:
    base = carregar_base()
    if instalar:
        print(f"Instalando os programas da Alice em {base / 'runtimes'}:")
        try:
            runtimes.instalar_node(base)
        except (runtimes.ErroRuntime, OSError) as e:
            print(f"  não deu: {e}")
            return 1
    runtimes.mostrar(base)
    return 0


def comando_nome(novo: str) -> int:
    from alice import pessoa

    base = carregar_base()
    if not novo.strip():
        atual = pessoa.nome(base)
        print(atual or "A Alice ainda não sabe o seu nome. Para dizer: alice nome SEU NOME")
        return 0
    try:
        print(f"A Alice vai te chamar de {pessoa.gravar_nome(novo, base)}.")
    except ValueError as e:
        print(f"Não deu: {e}")
        return 1
    return 0


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="alice", description="Sobe e acompanha a Alice neste PC.")
    sub = ap.add_subparsers(dest="comando", required=True)
    i = sub.add_parser("iniciar", help="sobe tudo, na ordem, esperando cada parte")
    i.add_argument("--sem-parear", action="store_true", help="não abrir o pareamento no fim")
    sub.add_parser("parar", help="para o que o alice subiu e qualquer alice-api antiga nesta porta")
    sub.add_parser("status", help="mostra o que está de pé")
    lg = sub.add_parser("logs", help="mostra o log de uma parte")
    lg.add_argument("parte", nargs="?", default="api", help="api, no, whatsapp ou o nome de uma peça (busca, grafo...)")
    lg.add_argument("-f", action="store_true", help="acompanhar")
    sub.add_parser("rodar", help="primeiro plano, para virar serviço do sistema")
    sub.add_parser("servico", help="como deixar a Alice subindo com o computador")
    sv = sub.add_parser("supervisor", help="o supervisor com porta de controle, que o app de PC usa")
    sv.add_argument("--ligar", action="store_true", help="liga a Alice assim que o supervisor sobe")
    sub.add_parser("abrir", help="abre a Alice no navegador deste PC")
    pc = sub.add_parser("pecas", help="as peças da Alice: busca, grafo, WhatsApp, navegador", add_help=False)
    pc.add_argument("resto", nargs=argparse.REMAINDER)
    nm = sub.add_parser("nome", help="como a Alice te chama (sem nome: mostra o atual)")
    nm.add_argument("novo", nargs="*", help="o nome novo")
    cl = sub.add_parser("claude", help="o Claude Code que pensa pela Alice: situação (JSON), instalar ou testar")
    cl.add_argument("acao", nargs="?", choices=["situacao", "instalar", "testar"], default="situacao")
    rt = sub.add_parser("runtimes", help="os programas portáteis da Alice (Node, Python) em ~/.alice/runtimes")
    rt.add_argument("acao", nargs="?", choices=["instalar"], help="baixa e confere o que falta")
    a = ap.parse_args(argv)
    if a.comando == "pecas":
        from alice_pecas.cli import main as pecas_main

        sys.exit(pecas_main(a.resto))
    if a.comando == "runtimes":
        sys.exit(comando_runtimes(a.acao == "instalar"))
    if a.comando == "claude":
        from .claude_pc import comando as comando_claude

        sys.exit(comando_claude(a.acao, carregar_base()))
    if a.comando == "nome":
        sys.exit(comando_nome(" ".join(a.novo)))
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
    elif a.comando == "supervisor":
        from .controle import supervisor

        sys.exit(supervisor(cfg.base, ligar=a.ligar))
    elif a.comando == "abrir":
        sys.exit(abrir(cfg))
    else:
        servico()


if __name__ == "__main__":
    main()
