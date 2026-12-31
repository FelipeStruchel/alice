"""Rodar um comando que ele leu e aprovou, com começo, fim e um jeito de parar.

O comando roda no usuário dele, nunca como administrador, sem teclado (não dá para digitar uma senha) e sem as variáveis
da Alice. A checagem do texto do comando é uma segunda linha: ela barra o que é claro (pedir administrador, tocar o
cofre, as chaves ou as senhas do navegador), mas um comando pode muito. Por isso ele sempre pergunta, sempre mostra o
comando inteiro e não existe "não perguntar mais".
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from alice_sistema import processos

from ..arquivos.deposito import Problema
from .programas import ambiente

MAX_COMANDOS = 20
MAX_LETRAS = 4000
MAX_SAIDA = 200_000
MAX_TEMPO = 2 * 3600.0

_ADMIN = re.compile(
    r"(^|[\s;&|(`$])(sudo|doas|pkexec|su|runas|gsudo|psexec|osascript[^\n]*administrator)(\s|$)|-verb\s+runas"
    r"|with\s+administrator\s+privileges|set-executionpolicy|\b(reg|regedit)(\.exe)?\s+(add|delete|import)\b"
    r"|\b(schtasks|crontab|launchctl|systemctl|sc(\.exe)?\s+create|new-service)\b",
    re.I,
)
_LUGARES = re.compile(
    r"\.alice(?![\w-])|\.ssh\b|\.gnupg\b|\.aws\b|\.kube\b|\.password-store|\bid_(rsa|dsa|ecdsa|ed25519)\b|keychains?\b"
    r"|\bkeyrings?\b|login data|logins\.json|key4\.db|cofre\.(db|key)|\bcmdkey\b|\bvaultcmd\b|\bsecret-tool\b"
    r"|security\s+(find|dump|export|unlock)-|google[\\/ -]chrome[\\/]|user data[\\/]|\.mozilla|bravesoftware"
    r"|microsoft-edge|\.netrc|\bmimikatz\b|\bshadow\b|\bsam\s+hive\b",
    re.I,
)
_DISCO = re.compile(
    r"\brm\s+(-\w+\s+)*-\w*[rf]|\bmkfs|\bdd\s+[^\n]*of=/dev/|\bformat\s+[a-z]:|\bdiskpart\b|\bdel\s+[^\n]*/s"
    r"|\brmdir\s+[^\n]*/s|remove-item\b[^\n]*-recurse|\bshred\b|\bcipher\s+/w|\bfind\b[^\n]*-delete|:\(\)\s*\{",
    re.I,
)
_BAIXA_E_RODA = re.compile(
    r"\b(curl|wget|iwr|invoke-webrequest|irm|invoke-restmethod)\b[^\n]*\|\s*(ba|z|da|fi)?(sh|python3?|node|iex|perl)\b"
    r"|\biex\b|invoke-expression|-enc(odedcommand)?\s|frombase64string|\bbase64\b[^\n]*\|\s*(ba|z)?sh\b",
    re.I,
)


@dataclass
class Rodou:
    codigo: int = 0
    saida: str = ""
    feitos: int = 0
    total: int = 0
    parou: bool = False
    demorou: float = 0.0
    parou_em: str = field(default="")


def conferir(comandos: list[str]) -> list[str]:
    """Os comandos como vão rodar, ou o motivo de não rodar."""
    limpos = [c.strip() for c in comandos if isinstance(c, str) and c.strip()]
    if not limpos or len(limpos) > MAX_COMANDOS:
        raise Problema("comando", f"Mande de 1 a {MAX_COMANDOS} comandos.")
    for c in limpos:
        if len(c) > MAX_LETRAS or any(ord(x) < 32 and x not in "\n\t" for x in c) or _invisivel(c):
            raise Problema("comando", "Este comando tem partes que não dá para mostrar.")
        if _ADMIN.search(c):
            raise Problema("admin", "Isso pede permissão de administrador, e eu não uso.")
        if _LUGARES.search(c):
            raise Problema("nunca", "Isso mexe com senhas, chaves ou com a pasta da Alice, e fica fora do meu alcance.")
        if _DISCO.search(c):
            raise Problema("apaga", "Eu não apago de vez: o que é para apagar vai para a Lixeira.")
        if _BAIXA_E_RODA.search(c):
            raise Problema("escondido", "Esse comando roda algo que não dá para ler antes.")
    return limpos


def _invisivel(t: str) -> bool:
    """Letra que não aparece ou que vira a ordem do texto: o que ele lê precisa ser o que roda."""
    return any(x in t for x in "\u200b\u200c\u200d\u2060\ufeff\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")


def elevado() -> bool:
    if sys.platform == "win32":  # pragma: no cover (só no Windows)
        import ctypes

        return bool(ctypes.windll.shell32.IsUserAnAdmin())  # type: ignore[attr-defined]
    return os.geteuid() == 0


def _linha(c: str) -> list[str]:
    if sys.platform == "win32":  # pragma: no cover (só no Windows)
        return ["powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", c]
    return ["/bin/sh", "-c", c]


def rodar(
    comandos: list[str], pasta: Path, *, andar: Callable[[int, int, str], None] | None = None,
    parar: threading.Event | None = None, tempo: float = MAX_TEMPO,
) -> Rodou:  # fmt: skip
    """Um depois do outro; o primeiro que der erro para tudo."""
    if elevado():
        raise Problema("admin", "A Alice está aberta como administrador, e assim eu não rodo nada. Abra de novo sem.")
    r, comeco = Rodou(total=len(comandos)), time.monotonic()
    pedacos: list[str] = []
    for n, c in enumerate(comandos, 1):
        if parar is not None and parar.is_set():
            r.parou, r.parou_em = True, c
            break
        if andar:
            andar(n, len(comandos), "")
        p = subprocess.Popen(  # noqa: S603
            _linha(c), cwd=pasta, env=ambiente(), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT, **processos.opcoes_novo_grupo(),
        )  # fmt: skip
        leitor = threading.Thread(target=_ler, args=(p, pedacos), daemon=True)
        leitor.start()
        visto = 0.0
        while p.poll() is None:
            if andar and time.monotonic() - visto > 1:
                visto = time.monotonic()
                andar(n, len(comandos), _ultima("".join(pedacos[-20:])))
            if parar is not None and parar.is_set() or time.monotonic() - comeco > tempo:
                processos.encerrar_popen(p, 3)
                r.parou, r.parou_em = True, c
                break
            time.sleep(0.05)
        leitor.join(2)
        if r.parou:
            break
        r.codigo = p.returncode or 0
        if r.codigo:
            r.parou_em = c
            break
        r.feitos += 1
    r.saida, r.demorou = "".join(pedacos)[-MAX_SAIDA:], time.monotonic() - comeco
    return r


def _ultima(saida: str) -> str:
    """A última linha do que o programa disse, para ele ver que anda."""
    linhas = [x.strip() for x in re.split(r"[\r\n]+", saida) if x.strip()]
    return linhas[-1][-120:] if linhas else ""


def _ler(p: subprocess.Popen[bytes], pedacos: list[str]) -> None:
    assert p.stdout is not None  # noqa: S101
    tamanho = sum(len(x) for x in pedacos)
    for bruto in iter(lambda: p.stdout.read1(8192), b""):  # type: ignore[union-attr]
        if tamanho < MAX_SAIDA * 2:
            t = bruto.decode("utf-8", errors="replace")
            pedacos.append(t)
            tamanho += len(t)


def tempo_curto(s: float) -> str:
    if s < 60:
        n = max(1, round(s))
        return f"{n} segundo" + ("s" if n > 1 else "")
    n = round(s / 60)
    return f"{n} minuto" + ("s" if n > 1 else "")
