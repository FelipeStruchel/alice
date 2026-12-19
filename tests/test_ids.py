from datetime import datetime, timezone
from alice.ids import episodio_id

T = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)


def test_deterministico():
    a = episodio_id("whatsapp", "conv:1", "ana", T, "oi")
    assert a == episodio_id("whatsapp", "conv:1", "ana", T, "oi")


def test_muda_com_conteudo_ou_origem():
    base = episodio_id("whatsapp", "conv:1", "ana", T, "oi")
    assert base != episodio_id("whatsapp", "conv:1", "ana", T, "oi!")
    assert base != episodio_id("app", "conv:1", "ana", T, "oi")
    assert base != episodio_id("whatsapp", "conv:2", "ana", T, "oi")


def test_ref_externa_domina_texto():
    a = episodio_id("whatsapp", "c", "ana", T, "texto v1", ref_externa="msg-9")
    b = episodio_id("whatsapp", "c", "ana", T, "texto v1 editado", ref_externa="msg-9")
    assert a == b


def test_fuso_irrelevante():
    from datetime import timedelta

    t2 = T.astimezone(timezone(timedelta(hours=-3)))
    assert episodio_id("a", "b", "c", T, "x") == episodio_id("a", "b", "c", t2, "x")
