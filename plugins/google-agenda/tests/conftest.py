"""Um Google falso: nenhum teste fala com a API real."""

from __future__ import annotations

import json
from urllib.parse import parse_qs

import httpx
import pytest

from alice_google_agenda.config import ESCOPO, SEGREDO_CLIENTE, SEGREDO_TOKEN, Estado
from alice_google_agenda.contexto import Contexto
from alice_google_agenda.guarda import GuardaMemoria
from alice_google_agenda.oauth import Tokens
from alice_google_agenda.pendentes import Pendentes


class GoogleFalso:
    def __init__(self) -> None:
        self.pedidos: list[httpx.Request] = []
        self.refresh_valido = "refresh-1"
        self.escopo_concedido = ESCOPO
        self.devolve_refresh = True
        self.tokens_emitidos = 0
        self.token_aceito: str | None = None  # None: aceita qualquer access token emitido
        self.eventos: list[dict] = []
        self.revogados: list[str] = []

    def __call__(self, req: httpx.Request) -> httpx.Response:
        self.pedidos.append(req)
        url = str(req.url)
        if url.startswith("https://oauth2.googleapis.com/token"):
            f = {k: v[0] for k, v in parse_qs(req.content.decode()).items()}
            if f["grant_type"] == "authorization_code":
                if f.get("code") != "codigo-bom" or not f.get("code_verifier"):
                    return httpx.Response(400, json={"error": "invalid_grant"})
                self.tokens_emitidos += 1
                corpo = {
                    "access_token": f"at-{self.tokens_emitidos}",
                    "expires_in": 3599,
                    "scope": self.escopo_concedido,
                }
                if self.devolve_refresh:
                    corpo["refresh_token"] = self.refresh_valido
                return httpx.Response(200, json=corpo)
            if f["grant_type"] == "refresh_token":
                if f["refresh_token"] != self.refresh_valido:
                    return httpx.Response(400, json={"error": "invalid_grant"})
                self.tokens_emitidos += 1
                return httpx.Response(200, json={"access_token": f"at-{self.tokens_emitidos}", "expires_in": 3599})
        if url.startswith("https://oauth2.googleapis.com/revoke"):
            self.revogados.append(parse_qs(req.content.decode())["token"][0])
            return httpx.Response(200)
        if url.startswith("https://www.googleapis.com/calendar/v3/"):
            tok = req.headers.get("Authorization", "").removeprefix("Bearer ")
            if self.token_aceito is not None and tok != self.token_aceito:
                return httpx.Response(401, json={"error": {"message": "Invalid Credentials"}})
            if req.method == "POST":
                ev = json.loads(req.content)
                ev = {**ev, "id": f"ev{len(self.eventos) + 1}", "htmlLink": "https://calendar.google.com/x"}
                self.eventos.append(ev)
                return httpx.Response(200, json=ev)
            return httpx.Response(200, json={"summary": "dono@exemplo.com", "items": self.eventos})
        return httpx.Response(404)


@pytest.fixture
def google() -> GoogleFalso:
    return GoogleFalso()


@pytest.fixture
def http(google: GoogleFalso):
    with httpx.Client(transport=httpx.MockTransport(google)) as c:
        yield c


@pytest.fixture
def pasta(tmp_path):
    return tmp_path / "plugins" / "google-agenda"


@pytest.fixture
def guarda():
    return GuardaMemoria()


@pytest.fixture
def registrado(guarda, pasta):
    """Cliente OAuth registrado, conta ainda não conectada."""
    guarda.gravar(SEGREDO_CLIENTE, "segredo-do-cliente", "")
    est = Estado(client_id="cliente-123.apps.googleusercontent.com")
    est.gravar(pasta)
    return guarda


@pytest.fixture
def ctx(registrado, pasta, http, google):
    registrado.gravar(SEGREDO_TOKEN, google.refresh_valido, "")
    c = Contexto(pasta, registrado, http, Tokens(registrado, pasta, http), Pendentes(pasta / "pendentes.db"))
    yield c
    c.pendentes.fechar()
