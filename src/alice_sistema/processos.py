"""Achar, conferir e parar processos, do mesmo jeito no Linux, no Windows e no Mac.

Tudo passa pelo psutil, que lê o que cada sistema oferece (Linux, Windows e Mac têm cada um o seu jeito).
Parar um processo é parar a árvore toda: um serviço que abriu filhos (o ``claude`` abre ferramentas, o navegador da
Alice abre o Chrome) não deixa nada para trás.

Atenção a ``os.kill(pid, 0)``: no Linux só pergunta se o processo existe, mas no Windows o 0 é o Ctrl+C e
interrompe o processo de verdade. Por isso a Alice nunca usa isso; usa ``existe``.
"""

from __future__ import annotations

import contextlib
import os
import subprocess
import sys
from collections.abc import Iterator

import psutil

WINDOWS = sys.platform == "win32"


def existe(pid: object) -> bool:
    """Se há um processo vivo com esse pid (um zumbi, que já saiu e só falta o pai recolher, não conta)."""
    if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
        return False
    try:
        return psutil.Process(pid).status() != psutil.STATUS_ZOMBIE
    except psutil.NoSuchProcess:
        return False
    except psutil.AccessDenied:
        return True  # existe, mas é de outro usuário


def linha_de_comando(pid: int) -> str | None:
    """A linha de comando de um processo vivo, ou None se ele não existe. "" se existe mas não dá para ler
    (outro usuário, ou o sistema não deixa)."""
    if not existe(pid):
        return None
    try:
        return " ".join(psutil.Process(pid).cmdline())
    except psutil.NoSuchProcess:
        return None
    except (psutil.AccessDenied, OSError):
        return ""


def do_usuario() -> Iterator[tuple[int, list[str], dict[str, str]]]:
    """Processos deste usuário (fora o atual): pid, argumentos e ambiente. Os que não dá para ler ficam de fora."""
    eu = os.getpid()
    try:
        usuario = psutil.Process(eu).username()
    except (psutil.Error, OSError):
        return
    for p in psutil.process_iter(["pid", "username"]):
        if p.info["pid"] == eu or p.info.get("username") != usuario:
            continue
        try:
            yield p.pid, p.cmdline(), p.environ()
        except (psutil.Error, OSError):
            continue


def sem_janela() -> dict:
    """Argumentos do ``subprocess.run`` para um comando rápido que, no Windows, não pisca uma janela de console."""
    return {"creationflags": subprocess.CREATE_NO_WINDOW} if WINDOWS else {}


def opcoes_novo_grupo() -> dict:
    """Argumentos do ``subprocess.Popen`` para um serviço que segue rodando depois que o terminal fecha e que pode
    ser parado com tudo o que abrir. No Windows, sem janela de console aparecendo."""
    if WINDOWS:
        return {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW}
    return {"start_new_session": True}


def _arvore(pid: int) -> list[psutil.Process]:
    try:
        pai = psutil.Process(pid)
    except psutil.NoSuchProcess:
        return []
    try:
        filhos = pai.children(recursive=True)
    except (psutil.Error, OSError):
        filhos = []
    return [pai, *filhos]


def _grupo_proprio(pid: int) -> bool:
    """No Linux e no Mac, se o processo lidera o próprio grupo (subido com ``opcoes_novo_grupo``)."""
    if WINDOWS:
        return False
    try:
        return os.getpgid(pid) == pid
    except OSError:
        return False


def _sinal_no_grupo(pid: int, forcar: bool) -> None:
    import signal

    with contextlib.suppress(OSError):
        os.killpg(pid, signal.SIGKILL if forcar else signal.SIGTERM)


def encerrar(pid: int, espera: float = 10, *, arvore: bool = True) -> None:
    """Pede para o processo (e, com ``arvore``, tudo o que ele abriu) sair; se não sair em ``espera`` segundos,
    força. No Windows, "pedir" já é encerrar: o sistema não tem um SIGTERM que um programa possa tratar."""
    alvos = _arvore(pid) if arvore else _arvore(pid)[:1]
    if not alvos:
        return
    grupo = arvore and _grupo_proprio(pid)
    if grupo:
        _sinal_no_grupo(pid, forcar=False)  # pega também netos que já se soltaram do pai
    for p in alvos:
        with contextlib.suppress(psutil.Error, OSError):
            p.terminate()
    _, vivos = psutil.wait_procs(alvos, timeout=espera)
    if not vivos:
        return
    if grupo:
        _sinal_no_grupo(pid, forcar=True)
    for p in vivos:
        with contextlib.suppress(psutil.Error, OSError):
            p.kill()
    psutil.wait_procs(vivos, timeout=3)


def encerrar_popen(proc: subprocess.Popen, espera: float = 0) -> None:
    """Para na hora um processo que esta Alice subiu, com tudo o que ele abriu (relógio de parede estourado)."""
    if proc.poll() is not None:
        return
    encerrar(proc.pid, espera)
