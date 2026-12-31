"""Confirma que quem está no computador é a pessoa: a digital, o rosto ou a senha que o próprio sistema já usa.

``pedir`` abre a janela do sistema e devolve ``OK``, ``NAO`` (ela fechou ou errou) ou ``INDISPONIVEL`` (este computador
não tem como perguntar). A Alice nunca vê a senha nem a digital: só a resposta.

- Windows: Windows Hello (digital, rosto ou PIN), pelo PowerShell que vem no sistema.
- Mac: Touch ID ou a senha do Mac, pelo osascript que vem no sistema.
- Linux: a janela de senha do ambiente gráfico (polkit), se houver uma.
"""

from __future__ import annotations

import os
import subprocess
import sys
from collections.abc import Callable

OK, NAO, INDISPONIVEL = "ok", "nao", "indisponivel"
ESPERA = 90

# O motivo vai pelo ambiente, nunca dentro do comando.
_WINDOWS = r"""
$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  [void][Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
  $m = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  function Espera($op, $tipo) {
    $t = $m.MakeGenericMethod($tipo).Invoke($null, @($op)); [void]$t.Wait(-1); $t.Result }
  $ui = [Windows.Security.Credentials.UI.UserConsentVerifier]
  $tem = Espera ($ui::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])
  if ("$tem" -ne 'Available') { exit 3 }
  $r = Espera ($ui::RequestVerificationAsync($env:ALICE_MOTIVO)) `
    ([Windows.Security.Credentials.UI.UserConsentVerificationResult])
  if ("$r" -eq 'Verified') { exit 0 }
  if ("$r" -in 'Canceled','RetriesExhausted') { exit 1 }
  exit 3
} catch { exit 3 }
"""

_MAC = r"""
ObjC.import('Foundation'); ObjC.import('LocalAuthentication');
const motivo = ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ALICE_MOTIVO'));
const c = $.LAContext.alloc.init; let r = null;
if (!c.canEvaluatePolicyError(2, null)) $.exit(3);
c.evaluatePolicyLocalizedReasonReply(2, $(motivo), (ok) => { r = ok; });
while (r === null) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1));
$.exit(r ? 0 : 1);
"""

# 0 é a pessoa; 3 (Linux: fechou a janela) e 1 são um não; o resto é não ter como perguntar
_RESPOSTA = {"win32": {0: OK, 1: NAO}, "darwin": {0: OK, 1: NAO}, "linux": {0: OK, 1: NAO, 3: NAO}}


def _comando() -> list[str] | None:
    if sys.platform == "win32":
        ps = os.path.join(os.environ.get("SYSTEMROOT", r"C:\Windows"), "System32", "WindowsPowerShell", "v1.0")
        return [os.path.join(ps, "powershell.exe"), "-NoProfile", "-NonInteractive", "-Command", _WINDOWS]
    if sys.platform == "darwin":
        return ["/usr/bin/osascript", "-l", "JavaScript", "-e", _MAC]
    if not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        return None
    # a ação que todo polkit tem: pede a senha de quem administra o computador
    return ["pkcheck", "--action-id", "org.freedesktop.policykit.exec", "--process", str(os.getpid()),
            "--allow-user-interaction"]  # fmt: skip


def pedir(motivo: str, *, rodar: Callable[..., subprocess.CompletedProcess[bytes]] = subprocess.run) -> str:
    """Pergunta agora e espera a resposta. ``motivo`` aparece na janela do sistema."""
    if os.environ.get("ALICE_PRESENCA") == "desligada":  # testes e computador sem tela
        return INDISPONIVEL
    comando = _comando()
    if comando is None:
        return INDISPONIVEL
    extra = {"creationflags": subprocess.CREATE_NO_WINDOW} if sys.platform == "win32" else {}
    try:
        r = rodar(comando, env={**os.environ, "ALICE_MOTIVO": " ".join(motivo.split())[:200]}, capture_output=True,
                  timeout=ESPERA, check=False, **extra)  # fmt: skip
    except subprocess.TimeoutExpired:
        return NAO
    except OSError:
        return INDISPONIVEL
    return _RESPOSTA.get(sys.platform, _RESPOSTA["linux"]).get(r.returncode, INDISPONIVEL)
