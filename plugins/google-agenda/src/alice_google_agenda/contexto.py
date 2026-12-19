"""Monta as peças do plugin (cofre, HTTP, tokens, agenda, pendentes) a partir da pasta da Alice."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import httpx

from .agenda import Agenda
from .config import Estado, pasta_alice, pasta_plugin
from .guarda import Guarda, GuardaCofre
from .oauth import Tokens
from .pendentes import Pendentes


@dataclass
class Contexto:
    pasta: Path  # pasta do plugin (~/.alice/plugins/google-agenda)
    guarda: Guarda
    http: httpx.Client
    tokens: Tokens
    pendentes: Pendentes

    def agenda(self) -> Agenda:
        return Agenda(self.tokens, self.http, Estado.ler(self.pasta).preferencias)

    @classmethod
    def montar(
        cls, base: Path | None = None, *, guarda: Guarda | None = None, http: httpx.Client | None = None
    ) -> Contexto:
        base = base or pasta_alice()
        pasta = pasta_plugin(base)
        guarda = guarda or GuardaCofre(base)
        http = http or httpx.Client()
        return cls(pasta, guarda, http, Tokens(guarda, pasta, http), Pendentes(pasta / "pendentes.db"))
