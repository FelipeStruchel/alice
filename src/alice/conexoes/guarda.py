"""Onde os segredos das conexões ficam: no cofre da Alice, cifrados, fora do alcance do modelo.

``Guarda`` é a interface pequena que as conexões usam; nos testes, ``GuardaMemoria``.
"""

from __future__ import annotations

import contextlib
from pathlib import Path
from typing import Protocol


class Guarda(Protocol):
    def ler(self, nome: str) -> str | None: ...
    def gravar(self, nome: str, valor: str, descricao: str, tipo: str = "token") -> None: ...
    def apagar(self, nome: str) -> None: ...


class GuardaMemoria:
    def __init__(self) -> None:
        self.valores: dict[str, str] = {}

    def ler(self, nome: str) -> str | None:
        return self.valores.get(nome)

    def gravar(self, nome: str, valor: str, descricao: str, tipo: str = "token") -> None:
        self.valores[nome] = valor

    def apagar(self, nome: str) -> None:
        self.valores.pop(nome, None)


class GuardaCofre:
    """Usa o cofre da Alice (``~/.alice/cofre.db`` + ``cofre.key``). Cada leitura fica no histórico de uso."""

    def __init__(self, pasta: Path, quem: str = "conexões da Alice"):
        from ..cofre import Cofre

        self._cofre = Cofre(pasta / "cofre.db", pasta / "cofre.key")
        self._quem = quem

    def ler(self, nome: str) -> str | None:
        from ..cofre import SegredoInexistente

        try:
            return self._cofre.usar(nome, quem=self._quem, motivo="renovar o acesso de uma conexão")
        except SegredoInexistente:
            return None

    def gravar(self, nome: str, valor: str, descricao: str, tipo: str = "token") -> None:
        if any(s["nome"] == nome for s in self._cofre.listar()):
            self._cofre.rotacionar(nome, valor)
            self._cofre.editar(nome, descricao=descricao)
        else:
            self._cofre.cadastrar(nome, valor, descricao=descricao, tipo=tipo)

    def apagar(self, nome: str) -> None:
        from ..cofre import SegredoInexistente

        with contextlib.suppress(SegredoInexistente):
            self._cofre.apagar(nome)

    def fechar(self) -> None:
        self._cofre.fechar()
