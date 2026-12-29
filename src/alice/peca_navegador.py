"""O Navegador em Conectores visto do núcleo: repassa ao supervisor da Alice (a porta de controle deste PC).

A linha do Navegador e as telas de ligar, versão nova e "Esta peça" precisam do que só o supervisor sabe: o
catálogo, o download, a parte religando e se há um Chrome. O app de PC e o celular (pelo nó) falam só com a API,
então ela pergunta ao supervisor, que roda no mesmo PC e com o mesmo usuário (ver
``alice_lancador/navegador_peca.py``). Sem o supervisor (a Alice rodando direto do código), não há peça para mostrar.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx


class SemSupervisor(RuntimeError):
    """O supervisor da Alice não está rodando neste PC."""


class SupervisorNavegador:
    def __init__(self, base: Path, *, timeout: float = 15):
        self.base = Path(base)
        self.timeout = timeout

    def _porta(self) -> tuple[str, str]:
        from alice_sistema import arquivos

        run = self.base / "run"
        try:
            porta = int(json.loads((run / "controle.json").read_text(encoding="utf-8"))["porta"])
            token = arquivos.ler_privado(run / "controle.token", nome="a chave do supervisor").strip()
        except (OSError, ValueError, KeyError, SystemExit):
            raise SemSupervisor("o supervisor da Alice não está rodando neste PC") from None
        return f"http://127.0.0.1:{porta}", token

    def _pedir(self, metodo: str, rota: str, corpo: dict[str, Any] | None = None) -> tuple[int, dict[str, Any]]:
        url, token = self._porta()
        try:
            r = httpx.request(
                metodo, url + rota, headers={"Authorization": f"Bearer {token}"}, json=corpo, timeout=self.timeout
            )
        except httpx.HTTPError:
            raise SemSupervisor("o supervisor da Alice não respondeu") from None
        try:
            return r.status_code, r.json()
        except ValueError:
            return r.status_code, {}

    def dados(self) -> dict[str, Any]:
        codigo, d = self._pedir("GET", "/navegador")
        if codigo != 200:
            raise SemSupervisor(d.get("erro") or "o supervisor da Alice não mostrou o navegador")
        return d

    def agir(self, acao: str, corpo: dict[str, Any] | None = None) -> tuple[int, dict[str, Any]]:
        return self._pedir("POST", f"/navegador/{acao}", corpo or {})
