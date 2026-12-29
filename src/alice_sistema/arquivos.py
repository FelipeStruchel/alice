"""Arquivos que só o seu usuário lê: chaves, tokens, senhas e bancos com segredo.

No Linux e no Mac é o modo 600 (pastas, 700). No Windows, onde o modo não existe, é uma lista de acesso
protegida (sem herança) que libera só o seu usuário e o SYSTEM, o equivalente ao root. Para conferir um arquivo
que já existe, o Windows também aceita o grupo Administradores, que já vem nos arquivos da sua pasta pessoal.

Quem grava um segredo usa ``gravar_privado``; quem lê um segredo que outra parte gravou usa ``ler_privado``, que
recusa o arquivo se outra pessoa do mesmo computador puder lê-lo.
"""

from __future__ import annotations

import contextlib
import functools
import os
import re
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import TypeVar

WINDOWS = sys.platform == "win32"
T = TypeVar("T")


class ArquivoAberto(PermissionError):
    """O arquivo de segredo pode ser lido por outras pessoas deste computador."""


def como_corrigir(caminho: str | os.PathLike[str]) -> str:
    """O que dizer a quem achou um arquivo de segredo aberto demais."""
    if WINDOWS:
        return f"{caminho} pode ser lido por outras contas deste computador; deixe-o só para o seu usuário"
    return f"{caminho} pode ser lido por outras contas deste computador; rode: chmod 600 '{caminho}'"


# --- Windows: lista de acesso (DACL) pela API do sistema ----------------------------------------------------
# Feito com ctypes para não depender do idioma do Windows (o icacls escreve "Administradores" em português).

_SIDS_DO_SISTEMA = {"SY", "S-1-5-18", "BA", "S-1-5-32-544"}  # SYSTEM e Administradores
_ACE = re.compile(r"\(([^()]*)\)")


def sddl_privado(sddl: str, sid_usuario: str, resolver: Callable[[str], str] = lambda sid: sid) -> bool:
    """Se a parte D: de um descritor em SDDL só libera o usuário, o SYSTEM e os Administradores.

    Entradas só de herança (IO) não valem para o próprio arquivo e ficam de fora; entradas de negar não abrem nada.
    Sem lista (D:NO_ACCESS_CONTROL ou sem D:), qualquer um entra. ``resolver`` troca um apelido do SDDL (como LA,
    a conta Administrador do próprio computador) pelo SID completo, para comparar com o do usuário.
    """
    m = re.search(r"D:([^()]*)((?:\([^()]*\))*)", sddl)
    if not m or "NO_ACCESS_CONTROL" in m.group(1):
        return False
    for ace in _ACE.findall(m.group(2)):
        campos = ace.split(";")
        if len(campos) < 6:
            return False
        tipo, flags, sid = campos[0], campos[1], campos[5]
        if tipo not in ("A", "OA", "XA", "ZA"):
            continue  # negar, auditar, rótulo: não dão acesso
        if "IO" in flags:
            continue
        if sid in _SIDS_DO_SISTEMA or sid == sid_usuario:
            continue
        if not sid.startswith("S-") and resolver(sid) == sid_usuario:
            continue
        return False
    return True


def _win():  # noqa: ANN202 (as bibliotecas só existem no Windows)
    import ctypes
    from ctypes import wintypes

    advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.GetCurrentProcess.restype = wintypes.HANDLE
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    kernel32.LocalFree.restype = ctypes.c_void_p
    advapi32.OpenProcessToken.argtypes = [wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE)]
    advapi32.OpenProcessToken.restype = wintypes.BOOL
    advapi32.GetTokenInformation.argtypes = [
        wintypes.HANDLE,
        ctypes.c_int,
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(wintypes.DWORD),
    ]
    advapi32.GetTokenInformation.restype = wintypes.BOOL
    advapi32.ConvertSidToStringSidW.argtypes = [ctypes.c_void_p, ctypes.POINTER(wintypes.LPWSTR)]
    advapi32.ConvertSidToStringSidW.restype = wintypes.BOOL
    advapi32.ConvertStringSidToSidW.argtypes = [wintypes.LPCWSTR, ctypes.POINTER(ctypes.c_void_p)]
    advapi32.ConvertStringSidToSidW.restype = wintypes.BOOL
    advapi32.ConvertStringSecurityDescriptorToSecurityDescriptorW.argtypes = [
        wintypes.LPCWSTR,
        wintypes.DWORD,
        ctypes.POINTER(ctypes.c_void_p),
        ctypes.POINTER(wintypes.ULONG),
    ]
    advapi32.ConvertStringSecurityDescriptorToSecurityDescriptorW.restype = wintypes.BOOL
    advapi32.GetSecurityDescriptorDacl.argtypes = [
        ctypes.c_void_p,
        ctypes.POINTER(wintypes.BOOL),
        ctypes.POINTER(ctypes.c_void_p),
        ctypes.POINTER(wintypes.BOOL),
    ]
    advapi32.GetSecurityDescriptorDacl.restype = wintypes.BOOL
    advapi32.SetNamedSecurityInfoW.argtypes = [
        wintypes.LPWSTR,
        ctypes.c_int,
        wintypes.DWORD,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
    ]
    advapi32.SetNamedSecurityInfoW.restype = wintypes.DWORD
    advapi32.GetNamedSecurityInfoW.argtypes = [
        wintypes.LPCWSTR,
        ctypes.c_int,
        wintypes.DWORD,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.POINTER(ctypes.c_void_p),
    ]
    advapi32.GetNamedSecurityInfoW.restype = wintypes.DWORD
    advapi32.ConvertSecurityDescriptorToStringSecurityDescriptorW.argtypes = [
        ctypes.c_void_p,
        wintypes.DWORD,
        wintypes.DWORD,
        ctypes.POINTER(wintypes.LPWSTR),
        ctypes.POINTER(wintypes.ULONG),
    ]
    advapi32.ConvertSecurityDescriptorToStringSecurityDescriptorW.restype = wintypes.BOOL
    return ctypes, wintypes, advapi32, kernel32


_SE_FILE_OBJECT = 1
_DACL = 0x00000004
_PROTEGIDA = 0x80000000
_TOKEN_QUERY = 0x0008
_TOKEN_USER = 1
_SDDL_REVISAO = 1
_sid_cache: str | None = None


def _erro(ctypes, msg: str) -> OSError:  # noqa: ANN001
    return OSError(ctypes.get_last_error(), msg)


def sid_do_usuario() -> str:
    """SID do usuário que roda a Alice, como texto (S-1-5-21-...). Só no Windows."""
    global _sid_cache
    if _sid_cache:
        return _sid_cache
    ctypes, wintypes, advapi32, kernel32 = _win()
    token = wintypes.HANDLE()
    if not advapi32.OpenProcessToken(kernel32.GetCurrentProcess(), _TOKEN_QUERY, ctypes.byref(token)):
        raise _erro(ctypes, "OpenProcessToken")
    try:
        tamanho = wintypes.DWORD()
        advapi32.GetTokenInformation(token, _TOKEN_USER, None, 0, ctypes.byref(tamanho))
        buf = ctypes.create_string_buffer(tamanho.value)
        if not advapi32.GetTokenInformation(token, _TOKEN_USER, buf, tamanho, ctypes.byref(tamanho)):
            raise _erro(ctypes, "GetTokenInformation")
        psid = ctypes.cast(buf, ctypes.POINTER(ctypes.c_void_p))[0]  # TOKEN_USER.User.Sid
        texto = wintypes.LPWSTR()
        if not advapi32.ConvertSidToStringSidW(psid, ctypes.byref(texto)):
            raise _erro(ctypes, "ConvertSidToStringSidW")
        try:
            _sid_cache = texto.value
        finally:
            kernel32.LocalFree(texto)
    finally:
        kernel32.CloseHandle(token)
    return _sid_cache


@functools.lru_cache(maxsize=64)
def _resolver_apelido(apelido: str) -> str:
    """O SID completo de um apelido do SDDL (LA, LG, ...), ou o próprio apelido se o Windows não conhece."""
    ctypes, wintypes, advapi32, kernel32 = _win()
    psid = ctypes.c_void_p()
    if not advapi32.ConvertStringSidToSidW(apelido, ctypes.byref(psid)):
        return apelido
    try:
        texto = wintypes.LPWSTR()
        if not advapi32.ConvertSidToStringSidW(psid, ctypes.byref(texto)):
            return apelido
        try:
            return texto.value or apelido
        finally:
            kernel32.LocalFree(texto)
    finally:
        kernel32.LocalFree(psid)


def descrever(caminho: str | os.PathLike[str]) -> str:
    """A permissão do arquivo, para mensagens de erro e testes: o modo no POSIX, o SDDL no Windows."""
    p = Path(caminho)
    if WINDOWS:
        return _sddl_windows(p)
    return oct(os.stat(p).st_mode & 0o777)


def _restringir_windows(caminho: Path) -> None:
    ctypes, wintypes, advapi32, kernel32 = _win()
    sid = sid_do_usuario()
    heranca = "OICI" if caminho.is_dir() else ""
    sddl = f"D:P(A;{heranca};FA;;;{sid})(A;{heranca};FA;;;SY)"
    psd = ctypes.c_void_p()
    if not advapi32.ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, _SDDL_REVISAO, ctypes.byref(psd), None):
        raise _erro(ctypes, "ConvertStringSecurityDescriptorToSecurityDescriptorW")
    try:
        presente, padrao, dacl = wintypes.BOOL(), wintypes.BOOL(), ctypes.c_void_p()
        if not advapi32.GetSecurityDescriptorDacl(
            psd, ctypes.byref(presente), ctypes.byref(dacl), ctypes.byref(padrao)
        ):
            raise _erro(ctypes, "GetSecurityDescriptorDacl")
        err = advapi32.SetNamedSecurityInfoW(str(caminho), _SE_FILE_OBJECT, _DACL | _PROTEGIDA, None, None, dacl, None)
        if err:
            raise OSError(err, f"não consegui restringir {caminho}")
    finally:
        kernel32.LocalFree(psd)


def _sddl_windows(caminho: Path) -> str:
    ctypes, wintypes, advapi32, kernel32 = _win()
    psd = ctypes.c_void_p()
    err = advapi32.GetNamedSecurityInfoW(
        str(caminho), _SE_FILE_OBJECT, _DACL, None, None, None, None, ctypes.byref(psd)
    )
    if err:
        raise OSError(err, f"não consegui ler a permissão de {caminho}")
    try:
        texto = wintypes.LPWSTR()
        if not advapi32.ConvertSecurityDescriptorToStringSecurityDescriptorW(
            psd, _SDDL_REVISAO, _DACL, ctypes.byref(texto), None
        ):
            raise _erro(ctypes, "ConvertSecurityDescriptorToStringSecurityDescriptorW")
        try:
            return texto.value or ""
        finally:
            kernel32.LocalFree(texto)
    finally:
        kernel32.LocalFree(psd)


# --- o que o resto da Alice usa --------------------------------------------------------------------------


def restringir(caminho: str | os.PathLike[str]) -> None:
    """Deixa um arquivo (600) ou uma pasta (700) que já existe só para o seu usuário."""
    p = Path(caminho)
    if WINDOWS:
        _restringir_windows(p)
    else:
        os.chmod(p, 0o700 if p.is_dir() else 0o600)


def e_privado(caminho: str | os.PathLike[str]) -> bool:
    """Se só o seu usuário (e o administrador do computador) pode ler o arquivo. Sobe OSError se ele não existe."""
    p = Path(caminho)
    if WINDOWS:
        return sddl_privado(_sddl_windows(p), sid_do_usuario(), _resolver_apelido)
    return not (os.stat(p).st_mode & 0o077)


def criar_pasta_privada(caminho: str | os.PathLike[str]) -> Path:
    """Cria a pasta (e as de cima) e, se ela é nova, deixa só para o seu usuário. Uma pasta que já existe fica
    como está: pode ser a sua pasta pessoal, ou uma que você ajustou de propósito."""
    p = Path(caminho)
    if p.is_dir():
        return p
    p.mkdir(parents=True, exist_ok=True)
    with contextlib.suppress(OSError):
        restringir(p)
    return p


def gravar_privado(caminho: str | os.PathLike[str], dados: bytes | str, *, exclusivo: bool = False) -> None:
    """Grava um segredo só para o seu usuário. A permissão vale antes de o conteúdo entrar no arquivo.

    Com ``exclusivo``, só cria: se o arquivo já existe, sobe ``FileExistsError`` e não mexe nele (para quando
    duas partes da Alice podem criar o mesmo token ao mesmo tempo). Sem ele, troca o arquivo de uma vez só
    (grava ao lado e renomeia), para ninguém ler um segredo pela metade.
    """
    p = Path(caminho)
    p.parent.mkdir(parents=True, exist_ok=True)
    conteudo = dados.encode("utf-8") if isinstance(dados, str) else dados
    alvo = p if exclusivo else p.with_name(p.name + ".tmp")
    flags = os.O_WRONLY | os.O_CREAT | getattr(os, "O_BINARY", 0)
    flags |= os.O_EXCL if exclusivo else os.O_TRUNC
    fd = os.open(alvo, flags, 0o600)
    try:
        if WINDOWS:
            _restringir_windows(alvo)
        elif not exclusivo:
            os.fchmod(fd, 0o600)  # um .tmp esquecido de antes pode ter outro modo
        os.write(fd, conteudo)
    finally:
        os.close(fd)
    if not exclusivo:
        os.replace(alvo, p)


_ESPERA_WINDOWS_S = 5.0


def _insistir(fazer: Callable[[], T]) -> T:
    """No Windows, um arquivo aberto por outra parte da Alice não pode ser trocado, e um que está sendo trocado não
    abre: os dois dão "acesso negado" por milissegundos. Tenta de novo antes de desistir."""
    fim = time.monotonic() + _ESPERA_WINDOWS_S
    while True:
        try:
            return fazer()
        except PermissionError:
            if not WINDOWS or time.monotonic() > fim:
                raise
            time.sleep(0.02)


def trocar(novo: str | os.PathLike[str], alvo: str | os.PathLike[str]) -> None:
    """``os.replace`` para um arquivo que outras partes da Alice leem o tempo todo."""
    _insistir(lambda: os.replace(novo, alvo))


def ler_texto(caminho: str | os.PathLike[str]) -> str:
    """Lê um arquivo que outra parte da Alice pode estar trocando agora (ver ``trocar``)."""
    return _insistir(lambda: Path(caminho).read_text(encoding="utf-8"))


def ler_privado(caminho: str | os.PathLike[str], *, nome: str = "o arquivo") -> str:
    """Lê um segredo, recusando o arquivo que outras contas do computador podem ler (``ArquivoAberto``).
    Sobe ``FileNotFoundError`` se ele não existe."""
    p = Path(caminho)
    if not e_privado(p):
        raise ArquivoAberto(f"{nome}: {como_corrigir(p)}")
    return p.read_text(encoding="utf-8")
