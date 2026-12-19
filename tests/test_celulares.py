"""Celulares e acesso pelas telas do PC: as rotas /api/celulares da alice-api, contra o relay de verdade."""

import asyncio
import contextlib
import json
import os

import httpx
import pytest

from alice.api import criar_app
from alice_cliente.canal import parear
from alice_no import proxy
from alice_no.estado import Estado
from alice_no.painel import PainelCelulares, impressao
from alice_ponte.pareamento import Convite, PareamentoInvalido, normalizar_codigo
from test_relay import Relay, _no_registrado


@pytest.fixture
def relay(tmp_path):
    r = Relay(tmp_path, cadastro="convite")
    yield r
    r.parar()


@pytest.fixture
def nucleo(tmp_path, monkeypatch):
    from alice.llm.falso import ProvedorFalso
    from alice.nucleo import Nucleo

    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path / "alice", ProvedorFalso("ok"))
    yield n
    n.fechar()


def _cliente(nucleo, painel) -> httpx.AsyncClient:
    app = criar_app(nucleo, celulares=painel)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:8766")


async def _esperar_fase(api: httpx.AsyncClient, fase: str) -> dict:
    for _ in range(500):
        p = (await api.get("/api/celulares/pareamento")).json()
        if p["fase"] == fase:
            return p
        assert p["fase"] in ("abrindo", "aguardando", "conferir"), p
        await asyncio.sleep(0.02)
    raise AssertionError(f"o pareamento não chegou a {fase}")


def test_sem_registro_a_tela_sabe_que_nao_ha_relay(nucleo, tmp_path):
    async def corpo():
        async with _cliente(nucleo, PainelCelulares(tmp_path / "no")) as api:
            assert (await api.get("/api/celulares")).json() == {"registrado": False}
            r = await api.post("/api/celulares/pareamento")
            assert r.status_code == 409 and "servidor de passagem" in r.json()["erro"]

    asyncio.run(corpo())


def test_qr_pareia_depois_que_o_pc_confere_os_numeros(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)
    painel = PainelCelulares(e.pasta)

    async def corpo():
        async with _cliente(nucleo, painel) as api:
            p = (await api.post("/api/celulares/pareamento")).json()
            assert p["fase"] == "aguardando" and p["qr"].startswith("alice://parear?")
            assert len(normalizar_codigo(p["codigo"])) == 8 and p["expira_em"] > 0
            m = p["qr_modulos"]
            assert len(m) == len(m[0]) >= 25 and set("".join(m)) == {"0", "1"} and m[0] == "0" * len(m)
            visto: dict[str, str] = {}
            celular = asyncio.create_task(
                parear(Convite.de_qr(p["qr"]), "Pixel 8", ao_conferir=lambda s: visto.setdefault("sas", s))
            )
            conf = await _esperar_fase(api, "conferir")
            assert conf["aparelho"] == "Pixel 8" and conf["sas"] == visto["sas"]
            assert not celular.done()  # o celular espera o PC confirmar
            r = await api.post(f"/api/celulares/pareamento/{p['id']}/conferencia", json={"igual": True})
            assert r.status_code == 200
            ap = await asyncio.wait_for(celular, 10)
            fim = await _esperar_fase(api, "pareado")
            assert fim["dispositivo_id"] == ap.dispositivo_id and fim["qr"] is None and fim["sas"] is None
            resumo = (await api.get("/api/celulares")).json()
            return ap, resumo

    ap, resumo = asyncio.run(corpo())
    assert resumo["registrado"] and resumo["relay"] == relay.url and resumo["nome"] == "PC de teste"
    assert resumo["impressao"] == impressao(e.identidade().assinatura_pub)
    assert resumo["relay_respondeu"] is True and resumo["ligado"] is False  # o serviço do nó não está rodando
    [d] = resumo["aparelhos"]
    assert d["id"] == ap.dispositivo_id and d["nome"] == "Pixel 8" and d["chaves_aqui"] and d["online"] is False
    # o código digitado foi cancelado no relay quando o QR foi usado
    assert len(Estado(e.pasta).aparelhos()) == 1 and len(relay.banco.dispositivos_do_no(e.no_id)) == 1


def test_codigo_digitado_e_numeros_diferentes_recusam(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)

    async def corpo():
        async with _cliente(nucleo, PainelCelulares(e.pasta)) as api:
            p = (await api.post("/api/celulares/pareamento")).json()
            celular = asyncio.create_task(parear(Convite(relay.url, normalizar_codigo(p["codigo"])), "Moto G"))
            conf = await _esperar_fase(api, "conferir")
            assert conf["aparelho"] == "Moto G"
            r = await api.post(f"/api/celulares/pareamento/{p['id']}/conferencia", json={"igual": False})
            assert r.json()["fase"] == "recusado"
            with pytest.raises(PareamentoInvalido):
                await asyncio.wait_for(celular, 10)
            # conferir de novo não vale
            r = await api.post(f"/api/celulares/pareamento/{p['id']}/conferencia", json={"igual": True})
            assert r.status_code == 409

    asyncio.run(corpo())
    assert relay.banco.dispositivos_do_no(e.no_id) == [] and Estado(e.pasta).aparelhos() == {}


def test_qr_e_codigo_vencem_juntos(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)

    async def corpo():
        async with _cliente(nucleo, PainelCelulares(e.pasta, validade=1)) as api:
            await api.post("/api/celulares/pareamento")
            fim = await _esperar_fase(api, "vencido")
            assert fim["qr"] is None and fim["codigo"] is None and fim["qr_modulos"] is None
            # gerar outro abre códigos novos
            novo = (await api.post("/api/celulares/pareamento")).json()
            assert novo["fase"] == "aguardando"
            assert (await api.delete("/api/celulares/pareamento")).status_code == 204
            assert (await api.get("/api/celulares/pareamento")).status_code == 404

    asyncio.run(corpo())


def test_revogar_pela_tela_corta_o_celular(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)

    async def corpo():
        async with _cliente(nucleo, PainelCelulares(e.pasta)) as api:
            p = (await api.post("/api/celulares/pareamento")).json()
            celular = asyncio.create_task(parear(Convite.de_qr(p["qr"]), "Pixel 8"))
            await _esperar_fase(api, "conferir")
            await api.post(f"/api/celulares/pareamento/{p['id']}/conferencia", json={"igual": True})
            ap = await asyncio.wait_for(celular, 10)
            assert (await api.delete(f"/api/celulares/{ap.dispositivo_id}")).status_code == 204
            assert (await api.get("/api/celulares")).json()["aparelhos"] == []
            assert (await api.delete(f"/api/celulares/{ap.dispositivo_id}")).status_code == 404

    asyncio.run(corpo())
    assert relay.banco.dispositivos_do_no(e.no_id) == [] and Estado(e.pasta).aparelhos() == {}


def test_relay_fora_do_ar_mostra_os_celulares_deste_pc(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)
    e.adicionar_aparelho("ap_x", "Pixel 8", e.identidade().assinatura_pub, e.identidade().troca_pub)
    (e.pasta / "status.json").write_text(
        json.dumps({"conectado": True, "relay": relay.url, "desde": 1766000000, "pid": os.getpid()})
    )
    relay.parar()

    async def corpo():
        async with _cliente(nucleo, PainelCelulares(e.pasta)) as api:
            return (await api.get("/api/celulares")).json()

    resumo = asyncio.run(corpo())
    assert resumo["relay_respondeu"] is False and resumo["ligado"] is True and resumo["desde"] == 1766000000000
    assert [(d["nome"], d["online"]) for d in resumo["aparelhos"]] == [("Pixel 8", None)]


def test_celulares_nao_passam_pelo_relay():
    for caminho in ("/api/celulares", "/api/celulares/pareamento", "/api/celulares/ap_x"):
        with pytest.raises(proxy.PedidoInvalido):
            proxy.validar({"metodo": "GET", "caminho": caminho})


def test_parear_pelo_terminal_continua_sem_conferir_no_qr(relay, tmp_path):
    # O alice-no parear (terminal) segue como antes: QR não pede os números.
    from alice_no.pareamento import parear as parear_no

    e = _no_registrado(relay, tmp_path)

    async def corpo():
        qr: asyncio.Future = asyncio.get_running_loop().create_future()

        async def nao_pergunte(_n, _s):  # pragma: no cover
            raise AssertionError

        t = asyncio.create_task(parear_no(e, modo="qr", mostrar=lambda _o, x: qr.set_result(x), confirmar=nao_pergunte))
        vistos = []
        ap = await parear(Convite.de_qr(await qr), "celular", ao_conferir=vistos.append)
        assert await t == ap.dispositivo_id and len(vistos) == 1

    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(corpo())


def test_parar_resposta_passa_pelo_relay():
    pedido = proxy.validar({"metodo": "POST", "caminho": "/api/conversas/abc/parar"})
    assert pedido.caminho == "/api/conversas/abc/parar" and not pedido.em_fluxo
