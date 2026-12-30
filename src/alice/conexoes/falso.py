"""Um Google falso para os testes (como ``alice.llm.falso``): nenhum teste fala com a API real."""

from __future__ import annotations

import json
from urllib.parse import parse_qs

import httpx

ESCOPO_AGENDA = "https://www.googleapis.com/auth/calendar.events.owned"


class GoogleFalso:
    def __init__(self) -> None:
        self.pedidos: list[httpx.Request] = []
        self.refresh_valido = "refresh-1"
        self.escopo_concedido = ESCOPO_AGENDA
        self.devolve_refresh = True
        self.tokens_emitidos = 0
        self.token_aceito: str | None = None  # None: aceita qualquer access token emitido
        self.eventos: list[dict] = []
        self.revogados: list[str] = []

    def cliente(self) -> httpx.Client:
        return httpx.Client(transport=httpx.MockTransport(self))

    def _evento(self, url: str) -> dict | None:
        eid = url.split("/events/")[-1].split("?")[0]
        return next((e for e in self.eventos if e["id"] == eid), None)

    def _token(self, req: httpx.Request) -> httpx.Response:
        f = {k: v[0] for k, v in parse_qs(req.content.decode()).items()}
        if f["grant_type"] == "authorization_code":
            if f.get("code") != "codigo-bom" or not f.get("code_verifier"):
                return httpx.Response(400, json={"error": "invalid_grant"})
            self.tokens_emitidos += 1
            corpo = {"access_token": f"at-{self.tokens_emitidos}", "expires_in": 3599, "scope": self.escopo_concedido}
            if self.devolve_refresh:
                corpo["refresh_token"] = self.refresh_valido
            return httpx.Response(200, json=corpo)
        if f["refresh_token"] != self.refresh_valido:
            return httpx.Response(400, json={"error": "invalid_grant"})
        self.tokens_emitidos += 1
        return httpx.Response(200, json={"access_token": f"at-{self.tokens_emitidos}", "expires_in": 3599})

    def _agenda(self, req: httpx.Request, url: str) -> httpx.Response:
        tok = req.headers.get("Authorization", "").removeprefix("Bearer ")
        if self.token_aceito is not None and tok != self.token_aceito:
            return httpx.Response(401, json={"error": {"message": "Invalid Credentials"}})
        if req.method == "POST":
            ev = {**json.loads(req.content), "id": f"ev{len(self.eventos) + 1}", "htmlLink": "https://x"}
            self.eventos.append(ev)
            return httpx.Response(200, json=ev)
        if "/events/" in url:
            ev = self._evento(url)
            if ev is None:
                return httpx.Response(404, json={"error": {"message": "Not Found"}})
            if req.method == "PATCH":
                for k, v in json.loads(req.content).items():  # como o Google: campo nulo sai
                    ev[k] = (
                        {a: b for a, b in {**(ev.get(k) or {}), **v}.items() if b is not None}
                        if (isinstance(v, dict))
                        else v
                    )
            elif req.method == "DELETE":
                ev["status"] = "cancelled"
                return httpx.Response(204)
            return httpx.Response(200, json=ev)
        return httpx.Response(
            200,
            json={"summary": "dono@exemplo.com", "items": [e for e in self.eventos if e.get("status") != "cancelled"]},
        )

    def __call__(self, req: httpx.Request) -> httpx.Response:
        self.pedidos.append(req)
        url = str(req.url)
        if url.startswith("https://oauth2.googleapis.com/token"):
            return self._token(req)
        if url.startswith("https://oauth2.googleapis.com/revoke"):
            self.revogados.append(parse_qs(req.content.decode())["token"][0])
            return httpx.Response(200)
        if url.startswith("https://www.googleapis.com/calendar/v3/"):
            return self._agenda(req, url.split("?")[0])
        return httpx.Response(404)
