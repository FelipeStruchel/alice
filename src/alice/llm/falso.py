"""Provedor de mentira para testes: ecoa um roteiro, sem rede nem custo."""

from __future__ import annotations

import threading
from collections.abc import Callable, Iterator
from typing import Any

from . import Evento


class ProvedorFalso:
    def __init__(
        self,
        resposta: str | Callable[[str, str], str] = "ok",
        *,
        uso: dict[str, Any] | None = None,
        etapas: list[tuple[str, str | None]] | None = None,
        fazer: Callable[[dict[str, str]], None] | None = None,
    ):
        self._resposta = resposta
        self.uso = uso  # o que um provedor de verdade conta no fim (tokens, custo), para testar quem soma
        self.etapas = list(etapas or [])  # ferramentas de mentira, antes do texto: (agora, depois)
        self.fazer = fazer  # o que as ferramentas fariam no meio da resposta (recebe o contexto)
        self.chamadas: list[dict[str, Any]] = []

    def conversar(
        self,
        prompt: str,
        *,
        sistema: str,
        sessao_id: str | None = None,
        cancelar: threading.Event | None = None,
        imagens: list[bytes] | None = None,
        contexto: dict[str, str] | None = None,
    ) -> Iterator[Evento]:
        chamada = {"prompt": prompt, "sistema": sistema, "sessao_id": sessao_id}
        self.chamadas.append({**chamada, "imagens": imagens} if imagens else chamada)
        for agora, depois in self.etapas:
            yield Evento("etapa", agora, dados={"depois": depois})
        if self.fazer is not None:
            self.fazer(contexto or {})
        r = self._resposta(prompt, sistema) if callable(self._resposta) else self._resposta
        for i in range(0, len(r), 7):  # pedaços pequenos, para exercitar o streaming
            if cancelar is not None and cancelar.is_set():
                yield Evento("parada")
                return
            yield Evento("texto", r[i : i + 7])
        yield Evento("fim", sessao_id=sessao_id or "sessao-falsa", dados=dict(self.uso) if self.uso else None)

    def completar_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        return {}
