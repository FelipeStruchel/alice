import json

import pytest

from alice_google_agenda.agenda import NovoEvento, PedidoInvalido, corpo_do_evento
from alice_google_agenda.config import Preferencias

P = Preferencias()


def test_hora_sem_fuso_e_de_sao_paulo_e_dura_uma_hora():
    c = corpo_do_evento(NovoEvento("Dentista", "2026-12-23T14:00"), P, com_convidados=False)
    assert c["start"]["dateTime"] == "2026-12-23T14:00:00-03:00"
    assert c["end"]["dateTime"] == "2026-12-23T15:00:00-03:00"
    assert c["reminders"] == {"useDefault": False, "overrides": [{"method": "popup", "minutes": 30}]}
    assert "attendees" not in c


def test_dia_inteiro_tem_fim_exclusivo():
    c = corpo_do_evento(NovoEvento("Aniversário da mãe", "2027-03-10"), P, com_convidados=False)
    assert c["start"] == {"date": "2027-03-10"} and c["end"] == {"date": "2027-03-11"}


def test_convidados_so_entram_com_aprovacao():
    ev = NovoEvento("Revisão", "2026-12-27T09:00", convidados=["rogerio@oficina.example"])
    assert "attendees" not in corpo_do_evento(ev, P, com_convidados=False)
    assert corpo_do_evento(ev, P, com_convidados=True)["attendees"] == [{"email": "rogerio@oficina.example"}]


@pytest.mark.parametrize(
    "ev",
    [
        NovoEvento("", "2026-12-23T14:00"),
        NovoEvento("x", "amanhã às 14h"),
        NovoEvento("x", "2026-12-23T14:00", fim="2026-12-23T13:00"),
        NovoEvento("x", "2026-12-23T14:00", lembrete_minutos=-5),
        NovoEvento("x", "2026-12-23T14:00", convidados=["não é email"]),
    ],
)
def test_pedidos_invalidos(ev):
    with pytest.raises(PedidoInvalido):
        corpo_do_evento(ev, P, com_convidados=True)


def test_criar_nao_avisa_ninguem(ctx, google):
    r = ctx.agenda().criar(NovoEvento("Dentista", "2026-12-23T14:00", convidados=["x@y.com"]))
    req = google.pedidos[-1]
    assert req.url.params["sendUpdates"] == "none"
    assert "attendees" not in json.loads(req.content)
    assert r["titulo"] == "Dentista" and r["inicio"].startswith("2026-12-23T14:00")


def test_token_vencido_renova_uma_vez(ctx, google):
    ctx.tokens.access_token()  # at-1 em memória
    google.token_aceito = "at-2"  # o Google já não aceita o at-1
    ctx.agenda().criar(NovoEvento("Dentista", "2026-12-23T14:00"))
    assert google.tokens_emitidos == 2 and len(google.eventos) == 1


def test_listar(ctx, google):
    ctx.agenda().criar(NovoEvento("Dentista", "2026-12-23T14:00"))
    r = ctx.agenda().listar("2026-12-23", "2026-12-23")
    assert r["agenda"] == "dono@exemplo.com" and r["eventos"][0]["titulo"] == "Dentista"
    req = google.pedidos[-1]
    assert req.url.params["timeMin"] == "2026-12-23T00:00:00-03:00"
    assert req.url.params["timeMax"] == "2026-12-24T00:00:00-03:00"
