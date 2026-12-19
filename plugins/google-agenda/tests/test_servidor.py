import asyncio
import json

from alice_google_agenda import manifesto
from alice_google_agenda.cli import main
from alice_google_agenda.servidor import criar_servidor


def chama(srv, nome, args):
    res = asyncio.run(srv.call_tool(nome, args))
    assert not res.is_error, res
    return res.structured_content


def test_so_duas_ferramentas_e_nenhuma_aprova(ctx):
    nomes = {t.name for t in asyncio.run(criar_servidor(ctx).list_tools())}
    assert nomes == {"listar_eventos", "criar_evento"}
    assert set(manifesto()["ferramentas"]) == nomes


def test_evento_so_do_dono_e_criado_na_hora(ctx, google):
    r = chama(criar_servidor(ctx), "criar_evento", {"titulo": "Dentista", "inicio": "2026-12-23T14:00"})
    assert r["situacao"] == "criado" and len(google.eventos) == 1


def test_convite_vira_pedido_e_nada_sai(ctx, google):
    srv = criar_servidor(ctx)
    r = chama(
        srv,
        "criar_evento",
        {"titulo": "Revisão do Corsa", "inicio": "2026-12-27T09:00", "convidados": ["rogerio@oficina.example"]},
    )
    assert r["situacao"] == "precisa_aprovacao" and r["pedido_id"].startswith("conv_")
    assert google.pedidos == []  # nem token foi pedido
    assert [p["id"] for p in ctx.pendentes.listar()] == [r["pedido_id"]]


def test_aprovar_pelo_dono_envia_convite(ctx, google, capsys):
    r = chama(
        criar_servidor(ctx),
        "criar_evento",
        {"titulo": "Revisão", "inicio": "2026-12-27T09:00", "convidados": ["rogerio@oficina.example"]},
    )
    assert main(["aprovar", r["pedido_id"]], ctx) == 0
    req = google.pedidos[-1]
    assert req.url.params["sendUpdates"] == "all"
    assert json.loads(req.content)["attendees"] == [{"email": "rogerio@oficina.example"}]
    assert ctx.pendentes.obter(r["pedido_id"])["situacao"] == "aprovado"
    assert main(["aprovar", r["pedido_id"]], ctx) == 1  # não aprova duas vezes


def test_so_para_mim_cria_sem_convidados(ctx, google):
    r = chama(
        criar_servidor(ctx),
        "criar_evento",
        {"titulo": "Revisão", "inicio": "2026-12-27T09:00", "convidados": ["rogerio@oficina.example"]},
    )
    assert main(["aprovar", r["pedido_id"], "--so-para-mim"], ctx) == 0
    req = google.pedidos[-1]
    assert req.url.params["sendUpdates"] == "none" and "attendees" not in json.loads(req.content)


def test_recusar_e_vencer(ctx):
    from datetime import UTC, datetime, timedelta

    from alice_google_agenda.agenda import NovoEvento
    from alice_google_agenda.config import Preferencias

    a = ctx.pendentes.pedir_convite(NovoEvento("A", "2026-12-27T09:00", convidados=["a@b.co"]), Preferencias())
    assert main(["recusar", a["id"], "--motivo", "não precisa"], ctx) == 0
    antigo = datetime.now(UTC) - timedelta(hours=25)
    b = ctx.pendentes.pedir_convite(
        NovoEvento("B", "2026-12-27T09:00", convidados=["a@b.co"]), Preferencias(), agora=antigo
    )
    assert ctx.pendentes.listar() == []
    assert ctx.pendentes.obter(b["id"])["situacao"] == "vencido"


def test_erros_viram_resposta_que_o_modelo_entende(ctx, google):
    google.refresh_valido = "revogado"
    r = chama(criar_servidor(ctx), "criar_evento", {"titulo": "X", "inicio": "2026-12-23T14:00"})
    assert r["erro"] == "precisa_conectar_de_novo" and "conectar" in r["o_que_fazer"]
    r = chama(criar_servidor(ctx), "criar_evento", {"titulo": "X", "inicio": "amanhã"})
    assert r["erro"] == "pedido_invalido"


def test_listar_marca_conteudo_de_fora(ctx):
    r = chama(criar_servidor(ctx), "listar_eventos", {"inicio": "2026-12-23", "fim": "2026-12-24"})
    assert r["nao_confiavel"] is True
