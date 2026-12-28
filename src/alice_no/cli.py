"""``alice-no``: o nó da Alice no PC.

alice-no registrar --relay https://alice.exemplo.com --convite TOKEN [--nome "PC de casa"]
alice-no parear [--codigo]          # mostra o QR (ou o código curto) e pareia um aparelho
alice-no rodar                      # o serviço: conecta ao relay e atende os aparelhos
alice-no aparelhos                  # lista os aparelhos pareados
alice-no revogar ID                 # corta um aparelho (perdido, trocado)
alice-no servico                    # como deixar o nó rodando como serviço do sistema
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import logging
import os
import platform
import shutil
import signal
import sys

import httpx

from alice_ponte.conexao import Sessao
from alice_ponte.identidade import assinar_registro, normalizar_relay

from .estado import Estado
from .pareamento import PareamentoFalhou, parear
from .servico import No


def _estado_registrado() -> Estado:
    e = Estado()
    if not e.registrado:
        sys.exit("Este PC ainda não está registrado num relay. Rode: alice-no registrar --relay URL --convite TOKEN")
    return e


class RegistroFalhou(RuntimeError):
    pass


def registrar_no(
    e: Estado,
    relay: str,
    convite: str | None,
    nome: str,
    *,
    http: httpx.Client | None = None,
    sessao: str | None = None,
    de_novo: bool = False,
) -> str:
    """Registra a chave deste nó no relay e grava o estado. Devolve o id do nó. Com ``sessao`` (a conta do app de PC,
    já aprovada), o nó fica na conta; ``de_novo`` leva para a conta um nó que já estava registrado no mesmo relay."""
    if e.registrado and not de_novo:
        raise RegistroFalhou(
            f"este nó já está registrado em {e.relay} como {e.no_id}; para recomeçar, apague {e.pasta}"
        )
    relay = normalizar_relay(relay)
    ident = e.identidade()
    corpo = {"nome": nome, "assinatura": ident.assinatura_pub, "prova": assinar_registro(ident.assinatura, relay, nome)}
    if convite:
        corpo["convite"] = convite
    cab = {"Authorization": f"Bearer {sessao}"} if sessao else {}
    try:
        r = (http or httpx).post(f"{relay}/v1/nos", json=corpo, headers=cab, timeout=15)
    except httpx.HTTPError as ex:
        raise RegistroFalhou(f"não consegui falar com o relay: {ex}") from None
    if r.status_code != 201:
        try:
            motivo = r.json().get("erro", r.text)
        except ValueError:
            motivo = r.text
        raise RegistroFalhou(f"o relay recusou: {motivo}")
    e.salvar_no(relay, r.json()["no_id"], nome)
    return e.no_id


def registrar(relay: str, convite: str | None, nome: str) -> None:
    e = Estado()
    try:
        registrar_no(e, relay, convite, nome)
    except RegistroFalhou as ex:
        sys.exit(str(ex))
    print(f"Registrado em {e.relay} como {e.no_id}. Agora: alice-no parear")


def _mostrar(o_que: str, texto: str) -> None:
    if o_que == "qr":
        try:
            import qrcode

            q = qrcode.QRCode(border=1)
            q.add_data(texto)
            q.print_ascii(invert=True)
        except ImportError:
            print("(instale o pacote qrcode para ver o QR aqui no terminal)")
        print("Leia o QR no app da Alice. Para o cliente de teste, use este texto:\n")
        print(f"  {texto}\n")
    else:
        print(f"\nNo app da Alice, digite o código:  {texto}\n")
    print("Deixe este comando rodando até o aparelho terminar de parear (Ctrl+C cancela o código).")
    print("Em outro terminal, rode o alice-cliente parear com o texto acima.")


def _confirmar(nome: str, sas: str) -> bool:
    print(f'\nO aparelho "{nome}" quer se parear.')
    print(f"Número de conferência:  {sas[:3]} {sas[3:]}")
    resposta = input("É o mesmo número que aparece no aparelho? [s/N] ")
    return resposta.strip().lower() in ("s", "sim", "y")


async def _confirmar_async(nome: str, sas: str) -> bool:
    return await asyncio.to_thread(_confirmar, nome, sas)


def comando_parear(codigo: bool) -> None:
    e = _estado_registrado()
    try:
        disp = asyncio.run(parear(e, modo="codigo" if codigo else "qr", mostrar=_mostrar, confirmar=_confirmar_async))
    except PareamentoFalhou as ex:
        sys.exit(f"Pareamento não concluído: {ex}")
    except KeyboardInterrupt:
        sys.exit("Cancelado.")
    print(f"Pareado: {e.aparelhos()[disp].nome} ({disp}).")


async def _admin(e: Estado, quadro: dict, esperado: str) -> dict:
    async with Sessao(e.relay, "no", e.no_id, e.identidade()) as s:
        await s.mandar(quadro)
        while True:
            q = await s.receber()
            if q.get("t") in (esperado, "erro"):
                return q


def comando_aparelhos() -> None:
    e = _estado_registrado()
    q = asyncio.run(_admin(e, {"t": "dispositivos", "ref": "l"}, "dispositivos"))
    locais = e.aparelhos()
    if not q.get("itens"):
        print("Nenhum aparelho pareado.")
    for d in q.get("itens", []):
        marca = "online" if d["online"] else "offline"
        aviso = "" if d["id"] in locais else "  (sem chaves neste PC: revogue e pareie de novo)"
        print(f"{d['id']}  {d['nome']}  {marca}{'  push' if d['push'] else ''}{aviso}")


def comando_revogar(alvo: str) -> None:
    e = _estado_registrado()
    q = asyncio.run(_admin(e, {"t": "revogar", "ref": "r", "id": alvo}, "revogado"))
    local = e.remover_aparelho(alvo)
    if q.get("ok") or local:
        print(f"Aparelho {alvo} revogado. Ele não entra mais no relay nem abre nada deste PC.")
    else:
        sys.exit("Esse aparelho não existe.")


def _cabecalho_api() -> dict[str, str]:
    """A chave da alice-api local, que o lançador passa em ALICE_API_TOKEN_ARQUIVO."""
    arq = os.environ.get("ALICE_API_TOKEN_ARQUIVO")
    if not arq:
        return {}
    from alice_sistema import arquivos

    return {"Authorization": f"Bearer {arquivos.ler_privado(arq, nome='a chave da API').strip()}"}


def comando_rodar(api_url: str) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    e = _estado_registrado()

    async def principal() -> None:
        parar = asyncio.Event()
        laco = asyncio.get_running_loop()
        for sinal in (signal.SIGINT, signal.SIGTERM):
            with contextlib.suppress(NotImplementedError, RuntimeError):  # Windows não tem
                laco.add_signal_handler(sinal, parar.set)
        async with httpx.AsyncClient(
            base_url=api_url, headers=_cabecalho_api(), timeout=httpx.Timeout(10, read=300)
        ) as api:
            await No(e, api).rodar(parar=parar)

    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(principal())


_SYSTEMD = """[Unit]
Description=Alice (nó)
After=network-online.target
Wants=network-online.target

[Service]
ExecStart={exe} rodar
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
"""

_LAUNCHD = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.alice.no</string>
  <key>ProgramArguments</key><array><string>{exe}</string><string>rodar</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict></plist>
"""


def comando_servico() -> None:
    exe = shutil.which("alice-no") or sys.argv[0]
    sistema = platform.system()
    if sistema == "Linux":
        print("Salve em ~/.config/systemd/user/alice-no.service:\n")
        print(_SYSTEMD.format(exe=exe))
        print("Depois: systemctl --user daemon-reload && systemctl --user enable --now alice-no")
        print("Para rodar sem sessão aberta: loginctl enable-linger $USER")
    elif sistema == "Darwin":
        print("Salve em ~/Library/LaunchAgents/com.alice.no.plist:\n")
        print(_LAUNCHD.format(exe=exe))
        print("Depois: launchctl load ~/Library/LaunchAgents/com.alice.no.plist")
    else:
        print("No Windows, crie uma tarefa que roda ao entrar e reinicia se cair (PowerShell):\n")
        print(
            f'$a = New-ScheduledTaskAction -Execute "{exe}" -Argument "rodar"\n'
            "$t = New-ScheduledTaskTrigger -AtLogOn\n"
            "$s = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)\n"
            'Register-ScheduledTask -TaskName "Alice nó" -Action $a -Trigger $t -Settings $s'
        )


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="alice-no", description="Nó da Alice: liga este PC ao relay.")
    sub = ap.add_subparsers(dest="comando", required=True)
    r = sub.add_parser("registrar", help="registra este PC num relay")
    r.add_argument("--relay", required=True)
    r.add_argument("--convite")
    r.add_argument("--nome", default=platform.node() or "PC")
    p = sub.add_parser("parear", help="pareia um aparelho (QR por padrão)")
    p.add_argument("--codigo", action="store_true", help="usar código curto digitado em vez do QR")
    ro = sub.add_parser("rodar", help="o serviço do nó")
    porta = os.environ.get("ALICE_PORTA", "8766")
    ro.add_argument("--api", default=f"http://127.0.0.1:{porta}", help="endereço da alice-api local")
    sub.add_parser("aparelhos", help="lista os aparelhos pareados")
    rv = sub.add_parser("revogar", help="revoga um aparelho")
    rv.add_argument("id")
    sub.add_parser("servico", help="como instalar o nó como serviço do sistema")
    a = ap.parse_args(argv)
    if a.comando == "registrar":
        registrar(a.relay, a.convite, a.nome)
    elif a.comando == "parear":
        comando_parear(a.codigo)
    elif a.comando == "rodar":
        comando_rodar(a.api)
    elif a.comando == "aparelhos":
        comando_aparelhos()
    elif a.comando == "revogar":
        comando_revogar(a.id)
    else:
        comando_servico()


if __name__ == "__main__":
    main()
