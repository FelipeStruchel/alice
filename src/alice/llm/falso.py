"""Provedor de mentira para testes: ecoa um roteiro, sem rede nem custo."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from typing import Any

from . import Evento


class ProvedorFalso:
    def __init__(self, resposta: str | Callable[[str, str], str] = "ok"):
        self._resposta = resposta
        self.chamadas: list[dict[str, Any]] = []

    def conversar(self, prompt: str, *, sistema: str, sessao_id: str | None = None) -> Iterator[Evento]:
        self.chamadas.append({"prompt": prompt, "sistema": sistema, "sessao_id": sessao_id})
        r = self._resposta(prompt, sistema) if callable(self._resposta) else self._resposta
        for i in range(0, len(r), 7):  # pedaços pequenos, para exercitar o streaming
            yield Evento("texto", r[i : i + 7])
        yield Evento("fim", sessao_id=sessao_id or "sessao-falsa")

    def completar_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        return {}
