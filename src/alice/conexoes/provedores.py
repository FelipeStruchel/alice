"""Provedores OAuth conhecidos. Hoje só o Google; outro provedor é mais uma entrada aqui."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Provedor:
    nome: str
    titulo: str
    url_autorizar: str
    url_token: str
    url_revogar: str
    prefixo_escopo: str = ""  # escopo curto no manifesto ("calendar.events") vira a URL completa
    extras_autorizar: dict[str, str] = field(default_factory=dict)
    painel_acessos: str = ""  # onde a pessoa vê e remove os apps com acesso

    def escopo(self, curto: str) -> str:
        return curto if "://" in curto or not self.prefixo_escopo else self.prefixo_escopo + curto


GOOGLE = Provedor(
    nome="google",
    titulo="Google",
    url_autorizar="https://accounts.google.com/o/oauth2/v2/auth",
    url_token="https://oauth2.googleapis.com/token",  # noqa: S106 (endereço, não senha)
    url_revogar="https://oauth2.googleapis.com/revoke",
    prefixo_escopo="https://www.googleapis.com/auth/",
    # offline: para vir o refresh token; consent: garante um refresh token novo a cada conexão
    extras_autorizar={"access_type": "offline", "prompt": "consent"},
    painel_acessos="https://myaccount.google.com/connections",
)

PROVEDORES: dict[str, Provedor] = {GOOGLE.nome: GOOGLE}
