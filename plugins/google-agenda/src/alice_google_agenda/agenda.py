"""Cliente fino da API do Google Agenda (v3): listar e criar eventos. Só o que a Alice usa."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any
from urllib.parse import quote
from zoneinfo import ZoneInfo

import httpx

from .config import Preferencias
from .oauth import AcessoRecusado, ConexaoFalhou, ErroAgenda, Tokens

URL_API = "https://www.googleapis.com/calendar/v3"
MAX_CONVIDADOS = 20


class PedidoInvalido(ErroAgenda):
    codigo = "pedido_invalido"


@dataclass
class NovoEvento:
    titulo: str
    inicio: str  # ISO 8601: "2026-12-23T14:00" (sem fuso = fuso das preferências) ou "2026-12-23" (dia inteiro)
    fim: str | None = None
    descricao: str = ""
    local: str = ""
    lembrete_minutos: int | None = None
    convidados: list[str] = field(default_factory=list)


def _quando(valor: str, fuso: ZoneInfo) -> datetime | date:
    valor = valor.strip()
    try:
        if "T" not in valor and len(valor) == 10:
            return date.fromisoformat(valor)
        dt = datetime.fromisoformat(valor)
    except ValueError as e:
        raise PedidoInvalido(f"data ou hora inválida: {valor!r} (use 2026-12-23T14:00 ou 2026-12-23)") from e
    return dt if dt.tzinfo else dt.replace(tzinfo=fuso)


def _validar_email(e: str) -> str:
    e = e.strip()
    local, arroba, dominio = e.partition("@")
    if not arroba or not local or "." not in dominio or any(c.isspace() for c in e):
        raise PedidoInvalido(f"convidado precisa ser um e-mail: {e!r}")
    return e


def corpo_do_evento(ev: NovoEvento, prefs: Preferencias, *, com_convidados: bool) -> dict[str, Any]:
    """Monta o JSON do Google. Convidados só entram quando ``com_convidados`` (depois do sim do dono)."""
    if not ev.titulo.strip():
        raise PedidoInvalido("o evento precisa de um título")
    fuso = ZoneInfo(prefs.fuso)
    ini = _quando(ev.inicio, fuso)
    fim = _quando(ev.fim, fuso) if ev.fim else None
    if isinstance(ini, datetime):
        fim = fim or ini + timedelta(hours=1)
        if not isinstance(fim, datetime) or fim <= ini:
            raise PedidoInvalido("o fim precisa ser depois do início")
        janela = {
            "start": {"dateTime": ini.isoformat(), "timeZone": prefs.fuso},
            "end": {"dateTime": fim.isoformat(), "timeZone": prefs.fuso},
        }
    else:
        fim = fim or ini + timedelta(days=1)  # no Google o fim de um dia inteiro é exclusivo
        if isinstance(fim, datetime) or fim <= ini:
            raise PedidoInvalido("o fim de um evento de dia inteiro precisa ser uma data depois do início")
        janela = {"start": {"date": ini.isoformat()}, "end": {"date": fim.isoformat()}}
    minutos = prefs.lembrete_minutos if ev.lembrete_minutos is None else ev.lembrete_minutos
    if not 0 <= minutos <= 40320:  # limite do Google: 4 semanas
        raise PedidoInvalido("o aviso precisa ser entre 0 e 40320 minutos antes")
    corpo: dict[str, Any] = {
        "summary": ev.titulo.strip()[:300],
        **janela,
        "reminders": {"useDefault": False, "overrides": [{"method": "popup", "minutes": minutos}]},
        "extendedProperties": {"private": {"criado_por": "alice"}},
    }
    if ev.descricao:
        corpo["description"] = ev.descricao[:4000]
    if ev.local:
        corpo["location"] = ev.local[:300]
    if com_convidados and ev.convidados:
        corpo["attendees"] = [{"email": _validar_email(e)} for e in ev.convidados]
    return corpo


def resumo_evento(e: dict[str, Any]) -> dict[str, Any]:
    """O que o modelo vê de um evento. Texto escrito por outras pessoas vai marcado como não confiável."""
    ini, fim = e.get("start", {}), e.get("end", {})
    return {
        "id": e.get("id"),
        "titulo": e.get("summary", "(sem título)"),
        "inicio": ini.get("dateTime") or ini.get("date"),
        "fim": fim.get("dateTime") or fim.get("date"),
        "dia_inteiro": "date" in ini,
        "local": e.get("location", ""),
        "convidados": len(e.get("attendees", [])),
        "link": e.get("htmlLink", ""),
    }


class Agenda:
    def __init__(self, tokens: Tokens, http: httpx.Client, prefs: Preferencias):
        self._tokens, self._http, self.prefs = tokens, http, prefs

    def _pedir(self, metodo: str, caminho: str, **kw: Any) -> dict[str, Any]:
        for tentativa in (1, 2):
            tok = self._tokens.access_token(forcar=tentativa == 2)
            try:
                r = self._http.request(
                    metodo, URL_API + caminho, headers={"Authorization": f"Bearer {tok}"}, timeout=20, **kw
                )
            except httpx.HTTPError as e:
                raise ConexaoFalhou(f"não consegui falar com o Google Agenda ({type(e).__name__})") from e
            if r.status_code == 401 and tentativa == 1:
                continue  # token venceu antes da hora: renova uma vez
            if r.status_code == 401:
                raise AcessoRecusado("o Google não aceitou o acesso; conecte de novo")
            if r.status_code == 403:
                raise ConexaoFalhou("o Google negou: confira se a API do Google Agenda está ativa no projeto")
            if r.status_code >= 400:
                try:
                    msg = r.json().get("error", {}).get("message", "")
                except ValueError:
                    msg = ""
                raise ConexaoFalhou(f"o Google Agenda respondeu {r.status_code} {msg}".strip())
            return r.json() if r.content else {}
        raise AssertionError("inalcançável")

    def _cal(self) -> str:
        return quote(self.prefs.calendario, safe="")

    def listar(self, inicio: str, fim: str, maximo: int = 25) -> dict[str, Any]:
        fuso = ZoneInfo(self.prefs.fuso)
        ini, fi = _quando(inicio, fuso), _quando(fim, fuso)
        if not isinstance(ini, datetime):
            ini = datetime.combine(ini, datetime.min.time(), fuso)
        if not isinstance(fi, datetime):
            fi = datetime.combine(fi, datetime.min.time(), fuso) + timedelta(days=1)
        d = self._pedir(
            "GET",
            f"/calendars/{self._cal()}/events",
            params={
                "timeMin": ini.isoformat(),
                "timeMax": fi.isoformat(),
                "singleEvents": "true",
                "orderBy": "startTime",
                "maxResults": str(max(1, min(maximo, 100))),
                "timeZone": self.prefs.fuso,
            },
        )
        return {"agenda": d.get("summary", ""), "eventos": [resumo_evento(e) for e in d.get("items", [])]}

    def criar(self, ev: NovoEvento, *, com_convidados: bool = False) -> dict[str, Any]:
        corpo = corpo_do_evento(ev, self.prefs, com_convidados=com_convidados)
        # Sem convidados, ninguém recebe e-mail. Com convidados (só depois do sim do dono), o Google avisa todos.
        envio = "all" if "attendees" in corpo else "none"
        e = self._pedir("POST", f"/calendars/{self._cal()}/events", params={"sendUpdates": envio}, json=corpo)
        return resumo_evento(e)

    def conta(self) -> str:
        """E-mail da conta (o nome da agenda principal é o e-mail). Só para mostrar."""
        d = self._pedir("GET", f"/calendars/{self._cal()}/events", params={"maxResults": "1"})
        return d.get("summary", "")


def conta_com_token(http: httpx.Client, access_token: str) -> str:
    """E-mail da conta logo depois de conectar (o nome da agenda principal é o e-mail)."""
    r = http.get(
        URL_API + "/calendars/primary/events",
        params={"maxResults": "1"},
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=20,
    )
    return r.json().get("summary", "") if r.status_code == 200 else ""
