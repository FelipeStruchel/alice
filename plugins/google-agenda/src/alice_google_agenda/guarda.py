"""Onde os segredos do plugin ficam: no cofre da Alice, cifrados, fora do alcance do modelo.

``Guarda`` é a interface pequena que o resto do plugin usa; o núcleo pode trocar a implementação
quando as concessões por frente existirem (fatia 7). Nos testes, ``GuardaMemoria``.
"""

from __future__ import annotations

import contextlib
from pathlib import Path
from typing import Protocol


class Guarda(Protocol):
    def ler(self, nome: str) -> str | None: ...
    def gravar(self, nome: str, valor: str, descricao: str) -> None: ...
    def apagar(self, nome: str) -> None: ...


class GuardaMemoria:
    def __init__(self) -> None:
        self.valores: dict[str, str] = {}

    def ler(self, nome: str) -> str | None:
        return self.valores.get(nome)

    def gravar(self, nome: str, valor: str, descricao: str) -> None:
        self.valores[nome] = valor

    def apagar(self, nome: str) -> None:
        self.valores.pop(nome, None)


class GuardaCofre:
    """Usa o cofre da Alice (``~/.alice/cofre.db`` + ``cofre.key``). Cada leitura fica no histórico de uso."""

    def __init__(self, pasta: Path, quem: str = "plugin google-agenda"):
        from alice.cofre import Cofre

        self._cofre = Cofre(pasta / "cofre.db", pasta / "cofre.key")
        self._quem = quem

    def ler(self, nome: str) -> str | None:
        from alice.cofre import SegredoInexistente

        try:
            return self._cofre.usar(nome, quem=self._quem, motivo="falar com o Google Agenda")
        except SegredoInexistente:
            return None

    def gravar(self, nome: str, valor: str, descricao: str) -> None:
        if any(s["nome"] == nome for s in self._cofre.listar()):
            self._cofre.rotacionar(nome, valor)
        else:
            self._cofre.cadastrar(nome, valor, descricao=descricao, tipo="token")

    def apagar(self, nome: str) -> None:
        from alice.cofre import SegredoInexistente

        with contextlib.suppress(SegredoInexistente):
            self._cofre.apagar(nome)

    def fechar(self) -> None:
        self._cofre.fechar()
