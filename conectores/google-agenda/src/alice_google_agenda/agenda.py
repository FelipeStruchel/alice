"""Cliente fino da API do Google Agenda (v3): listar, criar e convidar. Só o que a Alice usa."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from urllib.parse import quote
from zoneinfo import ZoneInfo

import httpx

from alice.conexoes import AcessoRecusado, ConexaoFalhou, ErroConexao

URL_API = "https://www.googleapis.com/calendar/v3"
MAX_CONVIDADOS = 20


class PedidoInvalido(ErroConexao):
    codigo = "pedido_invalido"


class EventoSumiu(PedidoInvalido):
    """O evento foi apagado (ou saiu das agendas dele) depois do pedido."""

    codigo = "evento_sumiu"


@dataclass
class Preferencias:
    calendario: str = "primary"
    fuso: str = "America/Sao_Paulo"
    lembrete_minutos: int = 30

    @classmethod
    def de(cls, cfg: dict[str, Any]) -> Preferencias:
        return cls(**{k: v for k, v in cfg.items() if k in cls.__dataclass_fields__})


@dataclass
class NovoEvento:
    titulo: str
    inicio: str  # ISO 8601: "2026-12-23T14:00" (sem fuso = fuso das preferências) ou "2026-12-23" (dia inteiro)
    fim: str | None = None
    descricao: str = ""
    local: str = ""
    lembrete_minutos: int | None = None


def _quando(valor: str, fuso: ZoneInfo) -> datetime | date:
    valor = valor.strip()
    try:
        if "T" not in valor and len(valor) == 10:
            return date.fromisoformat(valor)
        dt = datetime.fromisoformat(valor)
    except ValueError as e:
        raise PedidoInvalido(f"data ou hora inválida: {valor!r} (use 2026-12-23T14:00 ou 2026-12-23)") from e
    return dt if dt.tzinfo else dt.replace(tzinfo=fuso)


def validar_emails(emails: list[str]) -> list[str]:
    if not emails:
        raise PedidoInvalido("diga quem convidar (e-mails)")
    if len(emails) > MAX_CONVIDADOS:
        raise PedidoInvalido(f"no máximo {MAX_CONVIDADOS} convidados por pedido")
    out = []
    for e in emails:
        e = e.strip()
        local, arroba, dominio = e.partition("@")
        if not arroba or not local or "." not in dominio or any(c.isspace() for c in e):
            raise PedidoInvalido(f"convidado precisa ser um e-mail: {e!r}")
        out.append(e)
    return out


def convidados_de(lista: list[str]) -> list[dict[str, str]]:
    """``["Rogério <rogerio@oficina.example>", "bia@exemplo.com"]`` vira ``[{"nome", "email"}]`` (nome pode ser "")."""
    out, vistos = [], set()
    for item in lista:
        item = item.strip()
        nome, email = "", item
        if item.endswith(">") and "<" in item:
            nome, _, resto = item.rpartition("<")
            nome, email = nome.strip().strip('"'), resto[:-1].strip()
        (email,) = validar_emails([email])
        if email.lower() in vistos:
            continue
        vistos.add(email.lower())
        out.append({"nome": nome[:80], "email": email})
    if len(out) > MAX_CONVIDADOS:
        raise PedidoInvalido(f"no máximo {MAX_CONVIDADOS} convidados por pedido")
    if not out:
        raise PedidoInvalido("diga quem convidar (e-mails)")
    return out


def corpo_do_evento(ev: NovoEvento, prefs: Preferencias) -> dict[str, Any]:
    """Monta o JSON do Google. Um evento criado aqui nunca tem convidados."""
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
    return corpo


def resumo_evento(e: dict[str, Any]) -> dict[str, Any]:
    """O que o modelo vê de um evento."""
    ini, fim = e.get("start", {}), e.get("end", {})
    return {
        "id": e.get("id"),
        "titulo": e.get("summary", "(sem título)"),
        "inicio": ini.get("dateTime") or ini.get("date"),
        "fim": fim.get("dateTime") or fim.get("date"),
        "dia_inteiro": bool(ini.get("date")),
        "local": e.get("location", ""),
        "convidados": [a.get("email") for a in e.get("attendees", []) if not a.get("self")],
        "link": e.get("htmlLink", ""),
    }


class Agenda:
    """``token`` devolve um access token de vida curta (do núcleo); ``forcar=True`` pede um novo."""

    def __init__(self, token: Callable[..., str], http: httpx.Client, prefs: Preferencias):
        self._token, self._http, self.prefs = token, http, prefs

    def _pedir(self, metodo: str, caminho: str, **kw: Any) -> dict[str, Any]:
        for tentativa in (1, 2):
            tok = self._token(forcar=tentativa == 2)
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
            if r.status_code in (404, 410):
                raise EventoSumiu("esse evento não existe mais nas suas agendas")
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

    def obter(self, evento_id: str) -> dict[str, Any]:
        return self._pedir("GET", f"/calendars/{self._cal()}/events/{quote(evento_id, safe='')}")

    def criar(self, ev: NovoEvento) -> dict[str, Any]:
        # Sem convidados, ninguém recebe e-mail.
        corpo = corpo_do_evento(ev, self.prefs)
        e = self._pedir("POST", f"/calendars/{self._cal()}/events", params={"sendUpdates": "none"}, json=corpo)
        return resumo_evento(e)

    def _caminho(self, evento_id: str) -> str:
        return f"/calendars/{self._cal()}/events/{quote(evento_id, safe='')}"

    def mudar(
        self,
        evento_id: str,
        *,
        titulo: str | None = None,
        inicio: str | None = None,
        fim: str | None = None,
        local: str | None = None,
    ) -> dict[str, Any]:
        """Só o que veio muda. Com outras pessoas no evento, o Google avisa elas (o portão sempre pergunta antes)."""
        atual = self.obter(evento_id)
        a = resumo_evento(atual)
        corpo: dict[str, Any] = {}
        if titulo is not None and titulo.strip():
            corpo["summary"] = titulo.strip()[:300]
        if local is not None:
            corpo["location"] = local[:300]
        if inicio or fim:
            novo = corpo_do_evento(NovoEvento(a["titulo"], inicio or a["inicio"], fim or a["fim"]), self.prefs)
            # trocar entre hora marcada e dia inteiro pede para apagar o outro campo
            corpo["start"] = {"date": None, "dateTime": None, **novo["start"]}
            corpo["end"] = {"date": None, "dateTime": None, **novo["end"]}
        if not corpo:
            raise PedidoInvalido("diga o que muda no evento")
        avisa = "all" if a["convidados"] else "none"
        e = self._pedir("PATCH", self._caminho(evento_id), params={"sendUpdates": avisa}, json=corpo)
        return resumo_evento(e)

    def apagar(self, evento_id: str) -> dict[str, Any]:
        a = resumo_evento(self.obter(evento_id))
        avisa = "all" if a["convidados"] else "none"
        self._pedir("DELETE", self._caminho(evento_id), params={"sendUpdates": avisa})
        return a

    def voltar(self, evento_id: str) -> dict[str, Any]:
        """O evento apagado volta da lixeira do Google Agenda, com tudo o que tinha."""
        e = self._pedir("PATCH", self._caminho(evento_id), params={"sendUpdates": "none"}, json={"status": "confirmed"})
        return resumo_evento(e)

    def choques(self, evento: dict[str, Any]) -> list[dict[str, Any]]:
        """Outros eventos dele que pegam o mesmo horário (``evento``: resumo_evento). Dia inteiro não conta."""
        if evento.get("dia_inteiro") or not evento.get("inicio") or not evento.get("fim"):
            return []
        ini, fim = datetime.fromisoformat(evento["inicio"]), datetime.fromisoformat(evento["fim"])
        out = []
        for e in self.listar(evento["inicio"], evento["fim"], 20)["eventos"]:
            if e["id"] == evento["id"] or e["dia_inteiro"] or not e["inicio"] or not e["fim"]:
                continue
            if datetime.fromisoformat(e["inicio"]) < fim and datetime.fromisoformat(e["fim"]) > ini:
                out.append({"titulo": e["titulo"], "inicio": e["inicio"], "fim": e["fim"]})
        return out[:3]

    def convidar(self, evento_id: str, emails: list[str]) -> dict[str, Any]:
        """Só depois do sim do dono: soma os convidados ao evento e o Google manda o convite aos novos.
        Quem já estava convidado não recebe outro e-mail."""
        atual = self.obter(evento_id)
        ja = {a.get("email", "").lower() for a in atual.get("attendees", [])}
        pedidos = validar_emails(emails)
        novos = [{"email": e} for e in pedidos if e.lower() not in ja]
        e = atual
        if novos:
            e = self._pedir(
                "PATCH",
                f"/calendars/{self._cal()}/events/{quote(evento_id, safe='')}",
                params={"sendUpdates": "all"},
                json={"attendees": atual.get("attendees", []) + novos},
            )
        return {
            "evento": resumo_evento(e),
            "enviados": [n["email"] for n in novos],
            "ja_estavam": [x for x in pedidos if x.lower() in ja],
        }


def conta_com_token(http: httpx.Client, access_token: str) -> str:
    """E-mail da conta logo depois de conectar (o nome da agenda principal é o e-mail)."""
    r = http.get(
        URL_API + "/calendars/primary/events",
        params={"maxResults": "1"},
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=20,
    )
    return r.json().get("summary", "") if r.status_code == 200 else ""
