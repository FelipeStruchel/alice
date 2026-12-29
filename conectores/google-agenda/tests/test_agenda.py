import json

import pytest

from alice_google_agenda.agenda import NovoEvento, PedidoInvalido, Preferencias, corpo_do_evento, validar_emails

P = Preferencias()


def test_hora_sem_fuso_e_de_sao_paulo_e_dura_uma_hora():
    c = corpo_do_evento(NovoEvento("Dentista", "2026-12-23T14:00"), P)
    assert c["start"]["dateTime"] == "2026-12-23T14:00:00-03:00"
    assert c["end"]["dateTime"] == "2026-12-23T15:00:00-03:00"
    assert c["reminders"] == {"useDefault": False, "overrides": [{"method": "popup", "minutes": 30}]}
    assert "attendees" not in c


def test_dia_inteiro_tem_fim_exclusivo():
    c = corpo_do_evento(NovoEvento("Aniversário da mãe", "2027-03-10"), P)
    assert c["start"] == {"date": "2027-03-10"} and c["end"] == {"date": "2027-03-11"}


@pytest.mark.parametrize(
    "ev",
    [
        NovoEvento("", "2026-12-23T14:00"),
        NovoEvento("x", "amanhã às 14h"),
        NovoEvento("x", "2026-12-23T14:00", fim="2026-12-23T13:00"),
        NovoEvento("x", "2026-12-23T14:00", lembrete_minutos=-5),
    ],
)
def test_pedidos_invalidos(ev):
    with pytest.raises(PedidoInvalido):
        corpo_do_evento(ev, P)


@pytest.mark.parametrize("emails", [[], ["não é email"], ["a@b.co"] * 21])
def test_emails_invalidos(emails):
    with pytest.raises(PedidoInvalido):
        validar_emails(emails)


def test_criar_nao_avisa_ninguem(x, google):
    r = x.agenda().criar(NovoEvento("Dentista", "2026-12-23T14:00"))
    req = google.pedidos[-1]
    assert req.url.params["sendUpdates"] == "none" and "attendees" not in json.loads(req.content)
    assert r["titulo"] == "Dentista" and r["inicio"].startswith("2026-12-23T14:00")


def test_aviso_padrao_vem_da_tela(x, google, tmp_path):
    from alice.conectores import de_manifesto
    from alice_google_agenda import manifesto

    de_manifesto(manifesto()).salvar_config({"lembrete_minutos": 1440}, tmp_path)
    x.agenda().criar(NovoEvento("Seguro do carro", "2027-03-01"))
    assert json.loads(google.pedidos[-1].content)["reminders"]["overrides"][0]["minutes"] == 1440


def test_token_vencido_renova_uma_vez(x, google):
    x.conexoes.token("google-agenda")  # at-1 em memória
    google.token_aceito = "at-2"  # o Google já não aceita o at-1
    x.agenda().criar(NovoEvento("Dentista", "2026-12-23T14:00"))
    assert google.tokens_emitidos == 2 and len(google.eventos) == 1


def test_listar(x, google):
    x.agenda().criar(NovoEvento("Dentista", "2026-12-23T14:00"))
    r = x.agenda().listar("2026-12-23", "2026-12-23")
    assert r["agenda"] == "dono@exemplo.com" and r["eventos"][0]["titulo"] == "Dentista"
    req = google.pedidos[-1]
    assert req.url.params["timeMin"] == "2026-12-23T00:00:00-03:00"
    assert req.url.params["timeMax"] == "2026-12-24T00:00:00-03:00"


def test_para_entender_le_os_proximos_dias(x, google):
    """O cartão "O que eu entendi" do primeiro dia: os eventos viram linhas para o modelo."""
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo

    # o hoje da agenda, e não o da máquina: das 21h à meia-noite daqui, em UTC já é amanhã
    hoje = datetime.now(ZoneInfo(P.fuso)).date()
    dia = (hoje + timedelta(days=3)).isoformat()
    x.agenda().criar(NovoEvento("Dentista", f"{dia}T15:00", local="Rua A"))
    assert x.PARA_ENTENDER == {"nome": "a Agenda", "origem": "Da sua Agenda"}
    [linha] = x.para_entender()["linhas"]
    assert linha.startswith(f"{dia}T15:00") and linha.endswith(": Dentista (Rua A)")
    fim = (hoje + timedelta(days=61)).isoformat()  # o dia 60 inteiro: o fim do Google é exclusivo
    assert google.pedidos[-1].url.params["timeMax"].startswith(fim)
