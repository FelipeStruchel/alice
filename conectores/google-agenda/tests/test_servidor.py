import asyncio
import json
from datetime import UTC, datetime, timedelta

from alice_google_agenda import manifesto
from alice_google_agenda.cli import main
from alice_google_agenda.servidor import criar_servidor


def chama(srv, nome, args):
    res = asyncio.run(srv.call_tool(nome, args))
    assert not res.is_error, res
    return res.structured_content


def test_ferramentas_batem_com_o_manifesto_e_nenhuma_aprova(x):
    nomes = {t.name for t in asyncio.run(criar_servidor(x).list_tools())}
    alice = manifesto()["_meta"]["io.modelcontextprotocol.registry/publisher-provided"]["alice"]
    assert nomes == set(alice["ferramentas"]) | set(alice["so_o_nucleo"])
    assert not any("aprovar" in n for n in nomes)


def test_evento_so_do_dono_e_criado_na_hora(x, google):
    r = chama(criar_servidor(x), "criar_evento", {"titulo": "Dentista", "inicio": "2026-12-23T14:00"})
    assert r["situacao"] == "criado" and len(google.eventos) == 1
    assert x.atividade()[0]["texto"].startswith("Criou “Dentista”")


def _convite(x):
    srv = criar_servidor(x)
    ev = chama(srv, "criar_evento", {"titulo": "Revisão do Corsa", "inicio": "2026-12-27T09:00"})["evento"]
    return chama(srv, "convidar_pessoas", {"evento_id": ev["id"], "convidados": ["rogerio@oficina.example"]})


def test_convite_vira_pedido_e_nada_sai(x, google):
    r = _convite(x)
    assert r["situacao"] == "precisa_aprovacao" and r["pedido_id"].startswith("conv_")
    assert not any(p.method == "PATCH" for p in google.pedidos)
    assert "attendees" not in google.eventos[0]
    assert [p["id"] for p in x.pendentes()] == [r["pedido_id"]]


def test_convite_para_evento_que_nao_existe(x):
    r = chama(criar_servidor(x), "convidar_pessoas", {"evento_id": "nao-existe", "convidados": ["a@b.co"]})
    assert r["erro"] == "evento_sumiu" and x.pendentes() == []


def test_aprovar_pelo_dono_envia_convite(x, google):
    r = _convite(x)
    assert main(["aprovar", r["pedido_id"]], x) == 0
    req = google.pedidos[-1]
    assert req.method == "PATCH" and req.url.params["sendUpdates"] == "all"
    assert json.loads(req.content)["attendees"] == [{"email": "rogerio@oficina.example"}]
    assert x.pendentes_db.obter(r["pedido_id"])["situacao"] == "aprovado"
    assert main(["aprovar", r["pedido_id"]], x) == 1  # não aprova duas vezes


def test_recusar_e_vencer(x):
    a = _convite(x)
    assert main(["recusar", a["pedido_id"], "--motivo", "não precisa"], x) == 0
    antigo = datetime.now(UTC) - timedelta(hours=25)
    ev = {"id": "ev1", "titulo": "Revisão do Corsa", "inicio": "2026-12-27T09:00:00-03:00"}
    b = x.pendentes_db.pedir_convite(ev, ["a@b.co"], agora=antigo)
    assert x.pendentes() == []
    assert x.pendentes_db.obter(b["id"])["situacao"] == "vencido"


def test_erros_viram_resposta_que_o_modelo_entende(x, google):
    google.refresh_valido = "revogado"
    r = chama(criar_servidor(x), "criar_evento", {"titulo": "X", "inicio": "2026-12-23T14:00"})
    assert r["erro"] == "precisa_conectar_de_novo" and "Conectores" in r["o_que_fazer"]
    google.refresh_valido = "refresh-1"
    r = chama(criar_servidor(x), "criar_evento", {"titulo": "X", "inicio": "amanhã"})
    assert r["erro"] == "pedido_invalido"


def test_listar_marca_conteudo_de_fora(x):
    r = chama(criar_servidor(x), "listar_eventos", {"inicio": "2026-12-23", "fim": "2026-12-24"})
    assert r["nao_confiavel"] is True


def test_agenda_fora_guarda_o_pedido_e_marca_ao_voltar(x, google):
    google.refresh_valido = "revogado"
    r = chama(criar_servidor(x), "criar_evento", {"titulo": "Dentista", "inicio": "2026-12-23T14:00"})
    assert r["guardado"] is True and google.eventos == []
    google.refresh_valido = "refresh-1"
    x.ao_conectar("dono@exemplo.com")
    assert [e["summary"] for e in google.eventos] == ["Dentista"]
    assert x.pendentes_db.guardados() == []
    assert any("estava guardado" in a["texto"] for a in x.atividade())


def test_convite_guarda_nomes_choque_e_o_que_o_app_mostra(x, google):
    srv = criar_servidor(x)
    chama(srv, "criar_evento", {"titulo": "Dentista", "inicio": "2026-12-24T11:30"})
    chama(srv, "criar_evento", {"titulo": "Dia de folga", "inicio": "2026-12-24"})  # dia inteiro não conta
    ev = chama(
        srv, "criar_evento", {"titulo": "Almoço de Natal", "inicio": "2026-12-24T12:00", "fim": "2026-12-24T15:00"}
    )
    r = chama(
        srv,
        "convidar_pessoas",
        {"evento_id": ev["evento"]["id"], "convidados": ["Marina <marina@exemplo.com>", "bia@exemplo.com"]},
    )
    assert [c["titulo"] for c in r["choque"]] == ["Dentista"]
    d = x.pendentes_db.obter(r["pedido_id"])["dados"]
    assert d["pessoas"] == [{"nome": "Marina", "email": "marina@exemplo.com"}, {"nome": "", "email": "bia@exemplo.com"}]
    assert d["convidados"] == ["marina@exemplo.com", "bia@exemplo.com"]
    assert d["fim"] and d["link"] == "https://x" and d["choque"][0]["titulo"] == "Dentista"
    assert "Marina, bia@exemplo.com" in r["resumo"]


def test_quem_ja_estava_convidado_nao_recebe_de_novo(x, google):
    r = _convite(x)
    google.eventos[0]["attendees"] = [{"email": "rogerio@oficina.example"}]
    feito = x.aprovar(r["pedido_id"])["resultado"]
    assert feito["enviados"] == [] and feito["ja_estavam"] == ["rogerio@oficina.example"]
    assert not any(p.method == "PATCH" for p in google.pedidos)


def test_evento_apagado_antes_do_sim(x, google):
    r = _convite(x)
    google.eventos.clear()
    from alice_google_agenda.agenda import EventoSumiu

    try:
        x.aprovar(r["pedido_id"])
    except EventoSumiu:
        pass
    else:
        raise AssertionError("devia avisar que o evento sumiu")
    p = x.pendentes_db.obter(r["pedido_id"])
    assert p["situacao"] == "pendente" and "não existe mais" in p["motivo"]
