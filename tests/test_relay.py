"""Relay, nó e cliente de ponta a ponta: relay de verdade (uvicorn), nó ligado a uma alice-api de verdade
com modelo falso, e o cliente de teste fazendo o papel do celular."""

import asyncio
import contextlib
import json
import socket
import threading
import time
from pathlib import Path

import httpx
import pytest
import uvicorn
from websockets.exceptions import ConnectionClosed

from alice.api import criar_app as criar_api
from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo
from alice_cliente.canal import Canal, parear
from alice_no.cli import RegistroFalhou, registrar_no
from alice_no.estado import Estado
from alice_no.pareamento import PareamentoFalhou
from alice_no.pareamento import parear as parear_no
from alice_no.servico import No
from alice_ponte.conexao import EntradaRecusada, Sessao
from alice_ponte.envelope import Abridor, Mensagem, selar
from alice_ponte.identidade import Identidade, assinar_registro
from alice_ponte.pareamento import Convite, PareamentoInvalido, normalizar_codigo
from alice_relay.app import criar_app
from alice_relay.banco import Banco
from alice_relay.config import Config
from alice_relay.push import PushFalso

SEGREDO = "valor-do-cofre-que-o-relay-nunca-ve-7c1e"


def _porta_livre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Relay:
    def __init__(self, pasta, **cfg):
        porta = _porta_livre()
        self.url = f"http://127.0.0.1:{porta}"
        self.cfg = Config(url_publica=self.url, porta=porta, banco=str(pasta / "relay.db"), **cfg)
        self.banco = Banco(self.cfg.banco)
        self.push = PushFalso()
        self.app = criar_app(self.cfg, self.banco, self.push)
        self.servidor = uvicorn.Server(
            uvicorn.Config(self.app, host="127.0.0.1", port=porta, log_level="warning", lifespan="on")
        )
        self.thread = threading.Thread(target=self.servidor.run, daemon=True)
        self.thread.start()
        limite = time.time() + 10
        while not self.servidor.started:
            if time.time() > limite:
                raise RuntimeError("o relay não subiu")
            time.sleep(0.02)

    def parar(self):
        self.servidor.should_exit = True
        self.thread.join(5)
        self.banco.fechar()


@pytest.fixture
def relay(tmp_path):
    r = Relay(tmp_path, cadastro="convite", tentativas_pareamento_por_ip=3)
    yield r
    r.parar()


@pytest.fixture
def nucleo(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path / "alice", ProvedorFalso("Oi! Tudo certo por aqui, anotei."))
    yield n
    n.fechar()


def _api(nucleo) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=criar_api(nucleo)), base_url="http://127.0.0.1:8766")


def _no_registrado(relay, pasta) -> Estado:
    e = Estado(pasta / "no")
    registrar_no(e, relay.url, relay.banco.criar_convite(None, 3600), "PC de teste")
    return e


async def _sem_confirmar(nome, sas):  # pragma: no cover - modo QR não confirma
    raise AssertionError("modo QR não deveria pedir confirmação")


async def _parear_qr(estado: Estado, nome="celular"):
    convite_qr: asyncio.Future = asyncio.get_running_loop().create_future()
    tarefa = asyncio.create_task(
        parear_no(estado, modo="qr", mostrar=lambda _o, t: convite_qr.set_result(t), confirmar=_sem_confirmar)
    )
    ap = await parear(Convite.de_qr(await convite_qr), nome)
    disp = await tarefa
    assert disp == ap.dispositivo_id
    return ap


@contextlib.asynccontextmanager
async def _no_rodando(estado, nucleo):
    async with _api(nucleo) as api:
        no = No(estado, api)
        parar = asyncio.Event()
        t = asyncio.create_task(no.rodar(parar=parar))
        await asyncio.wait_for(no.conectado.wait(), 5)
        try:
            yield no
        finally:
            parar.set()
            await asyncio.wait_for(t, 5)


async def _conversar(canal: Canal, texto: str):
    r = await canal.chamar("POST", "/api/conversas")
    cid = r["corpo"]["id"]
    eventos = [i async for i in canal.pedir("POST", f"/api/conversas/{cid}/mensagens", {"texto": texto})]
    return cid, eventos


# --- registro --------------------------------------------------------------------------------


def test_registro_exige_convite_de_uso_unico(relay, tmp_path):
    with pytest.raises(RegistroFalhou, match="convite"):
        registrar_no(Estado(tmp_path / "a"), relay.url, None, "PC")
    convite = relay.banco.criar_convite(None, 3600)
    registrar_no(Estado(tmp_path / "b"), relay.url, convite, "PC")
    with pytest.raises(RegistroFalhou, match="convite"):
        registrar_no(Estado(tmp_path / "c"), relay.url, convite, "PC")
    assert len(relay.banco.contas()) == 1


def test_cadastro_aberto_cria_conta(tmp_path):
    r = Relay(tmp_path, cadastro="aberto")
    try:
        e = Estado(tmp_path / "no")
        registrar_no(e, r.url, None, "PC")
        assert r.banco.no(e.no_id)["conta_id"] == r.banco.contas()[0]["id"]
    finally:
        r.parar()


def test_registro_sem_prova_da_chave_e_recusado(relay):
    i, outra = Identidade.nova(), Identidade.nova()
    corpo = {
        "nome": "PC",
        "assinatura": i.assinatura_pub,
        "prova": assinar_registro(outra.assinatura, relay.url, "PC"),
        "convite": relay.banco.criar_convite(None, 3600),
    }
    assert httpx.post(f"{relay.url}/v1/nos", json=corpo).status_code == 400


def test_entrada_com_chave_errada_e_recusada(relay, tmp_path):
    e = _no_registrado(relay, tmp_path)

    async def corpo():
        with pytest.raises((EntradaRecusada, ConnectionClosed)):
            async with Sessao(relay.url, "no", e.no_id, Identidade.nova()):
                pass
        async with Sessao(relay.url, "no", e.no_id, e.identidade()) as s:
            assert s.pronto["t"] == "pronto"

    asyncio.run(corpo())


# --- pareamento e conversa --------------------------------------------------------------------


def test_qr_pareia_e_conversa_com_a_alice_pelo_relay(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)

    async def corpo():
        ap = await _parear_qr(e)
        async with _no_rodando(e, nucleo), Canal(ap) as canal:
            assert canal.no_online
            assert (await canal.chamar("GET", "/api/saude"))["status"] == 200
            cid, eventos = await _conversar(canal, "Meu cachorro se chama Thor.")
        textos = [m.corpo["dados"]["texto"] for m in eventos if m.tipo == "evento" and m.corpo["evento"] == "texto"]
        assert "".join(textos) == "Oi! Tudo certo por aqui, anotei."
        assert eventos[-1].tipo == "resposta" and eventos[-1].corpo["fim"]
        return cid

    cid = asyncio.run(corpo())
    assert [m["papel"] for m in nucleo.conversas.mensagens(cid)] == ["felipe", "alice"]
    assert relay.banco.dispositivos_do_no(e.no_id)[0]["nome"] == "celular"


def test_codigo_curto_confere_os_seis_digitos(relay, tmp_path):
    e = _no_registrado(relay, tmp_path)

    async def corpo(aceitar: bool):
        codigo: asyncio.Future = asyncio.get_running_loop().create_future()
        vistos: dict[str, str] = {}

        async def confirmar(nome, sas):
            vistos["no"] = sas
            return aceitar

        tarefa = asyncio.create_task(
            parear_no(e, modo="codigo", mostrar=lambda _o, t: codigo.set_result(t), confirmar=confirmar)
        )
        convite = Convite(relay.url, normalizar_codigo(await codigo))
        try:
            await parear(convite, "celular", ao_conferir=lambda s: vistos.__setitem__("ap", s))
        finally:
            with contextlib.suppress(PareamentoFalhou):
                await tarefa
        return vistos

    with pytest.raises(PareamentoInvalido):
        vistos = asyncio.run(corpo(aceitar=False))
    assert relay.banco.dispositivos_do_no(e.no_id) == []
    vistos = asyncio.run(corpo(aceitar=True))
    assert vistos["no"] == vistos["ap"]
    assert len(relay.banco.dispositivos_do_no(e.no_id)) == 1


def test_codigo_errado_conta_tentativas_por_ip(relay):
    async def tentar():
        with pytest.raises(PareamentoInvalido) as exc:
            await parear(Convite(relay.url, "00000000"), "x")
        return str(exc.value)

    motivos = [asyncio.run(tentar()) for _ in range(4)]
    assert motivos[:3] == ["código inválido ou vencido"] * 3
    assert "muitas tentativas" in motivos[3]


# --- offline, push e revogação ----------------------------------------------------------------


def test_pc_offline_guarda_cifrado_e_entrega_quando_volta(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)

    async def corpo():
        ap = await _parear_qr(e)
        async with Canal(ap) as canal:
            assert not canal.no_online
            pedido = canal.pedir(
                "POST",
                "/api/cofre",
                {"tipo": "chave", "nome": "banco", "campos": [{"nome": "Chave", "valor": SEGREDO}]},
            )
            primeiro = await anext(pedido)
            assert primeiro["t"] == "guardado"
            # o relay só tem o envelope fechado
            for arq in (Path(relay.cfg.banco), Path(relay.cfg.banco + "-wal")):
                assert not arq.exists() or SEGREDO.encode() not in arq.read_bytes()
            assert all(SEGREDO not in json.dumps(x) for x in relay.banco._todos("SELECT * FROM fila"))
            async with _no_rodando(e, nucleo):
                resposta = await anext(pedido)
            assert isinstance(resposta, Mensagem) and resposta.corpo["status"] == 201
            await pedido.aclose()

    asyncio.run(corpo())
    assert [s["nome"] for s in nucleo.cofre.itens.listar()] == ["banco"]


def test_push_vai_cifrada_quando_o_celular_esta_fora(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)

    async def corpo():
        ap = await _parear_qr(e)
        async with Canal(ap) as canal:
            await canal.registrar_push("ExponentPushToken[teste]")
            await asyncio.sleep(0.1)
        async with _no_rodando(e, nucleo) as no:
            aparelho = e.aparelhos()[ap.dispositivo_id]
            ok = await no.enviar(aparelho, "resposta", {"ref": "x"}, push={"titulo": "Alice", "texto": "Aprovar?"})
            assert ok
            await asyncio.sleep(0.2)
        return ap

    ap = asyncio.run(corpo())
    (token, env), *_ = relay.push.enviados
    assert token == "ExponentPushToken[teste]" and "Aprovar" not in json.dumps(env)
    m = Abridor(ap.ident, ap.dispositivo_id).abrir(env, ap.no.no_id, ap.no.troca)
    assert (m.tipo, m.corpo["texto"]) == ("notificacao", "Aprovar?")


def test_lembrete_nao_vira_push_e_o_celular_sabe_que_mudou(relay, nucleo, tmp_path, monkeypatch):
    """O celular avisa sozinho na hora (mesmo com o PC desligado): daqui só vai o sinal para buscar a lista."""
    monkeypatch.setattr("alice_no.servico.INTERVALO_AVISOS", 0.05)
    e = _no_registrado(relay, tmp_path)

    async def corpo():
        ap = await _parear_qr(e)
        async with Canal(ap) as canal:
            await canal.registrar_push("ExponentPushToken[ok]")
        async with _no_rodando(e, nucleo) as no:
            mandados = []
            de_verdade = no.enviar

            async def enviar(ap_, tipo, corpo_, *, push=None):
                mandados.append((tipo, corpo_.get("titulo"), push is not None))
                return await de_verdade(ap_, tipo, corpo_, push=push)

            no.enviar = enviar
            await asyncio.sleep(0.3)
            nucleo.aprovacoes.avisar("Pagar o boleto", "Lembrete das 9:00.", "avisos/x", "lembrete")
            nucleo.aprovacoes.lembrete_mudou("x")
            nucleo.aprovacoes.avisar("Relatório pronto: preços", "Frente Natal.", "frentes/1", "relatorio")
            nucleo.aprovacoes.lembrete_mudou("y")
            await asyncio.sleep(0.6)
        return mandados

    mandados = asyncio.run(corpo())
    assert ("aviso", "Relatório pronto: preços", True) in mandados
    assert not any(t == "Pagar o boleto" for _, t, _ in mandados)
    assert mandados.count(("lembretes", None, False)) in (1, 2)  # avisou, e não fica repetindo


def test_token_morto_e_apagado(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)
    relay.push.tokens_mortos.add("ExponentPushToken[morto]")

    async def corpo():
        ap = await _parear_qr(e)
        async with Canal(ap) as canal:
            await canal.registrar_push("ExponentPushToken[morto]")
            await asyncio.sleep(0.1)
        async with _no_rodando(e, nucleo) as no:
            await no.enviar(e.aparelhos()[ap.dispositivo_id], "x", {}, push={"texto": "oi"})
            await asyncio.sleep(0.2)
        return ap

    ap = asyncio.run(corpo())
    assert relay.banco.dispositivo(ap.dispositivo_id)["push_token"] is None


def test_aparelho_revogado_cai_e_nao_volta(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)

    async def corpo():
        ap = await _parear_qr(e)
        async with Canal(ap) as canal:
            async with Sessao(e.relay, "no", e.no_id, e.identidade()) as admin:
                await admin.mandar({"t": "revogar", "ref": "r", "id": ap.dispositivo_id})
                assert (await admin.receber())["ok"] is True
            tipo, _ = await asyncio.wait_for(canal.avisos.get(), 5)
            assert tipo == "revogado"
        with pytest.raises((EntradaRecusada, ConnectionClosed)):
            async with Canal(ap):
                pass

    asyncio.run(corpo())


def test_aparelho_so_fala_com_o_proprio_no(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)
    outro = Estado(tmp_path / "outro")
    registrar_no(outro, relay.url, relay.banco.criar_convite(None, 3600), "PC de outra pessoa")

    async def corpo():
        ap = await _parear_qr(e)
        async with Canal(ap) as canal:
            env = selar(ap.ident, ap.dispositivo_id, outro.no_id, outro.identidade().troca_pub, "pedido", {})
            await canal.sessao.mandar({"t": "enviar", "env": env})
            tipo, q = await asyncio.wait_for(canal.avisos.get(), 5)
            assert (tipo, q["motivo"]) == ("erro", "destino inválido")

    asyncio.run(corpo())


def test_rotas_fora_da_api_nao_passam(relay, nucleo, tmp_path):
    e = _no_registrado(relay, tmp_path)

    async def corpo():
        ap = await _parear_qr(e)
        async with _no_rodando(e, nucleo), Canal(ap) as canal:
            for caminho in ("/", "/app.js", "/api/../web", "/api/cofre/%2e%2e/x", "http://outro/api/saude"):
                assert (await canal.chamar("GET", caminho))["status"] == 400
            assert (await canal.chamar("GET", "/api/conversas"))["status"] == 200

    asyncio.run(corpo())


def test_demo_avisa_quando_a_alice_api_nao_esta_no_ar():
    from alice_cliente.demo import main

    with pytest.raises(SystemExit, match="alice-api"):
        main(["--api", f"http://127.0.0.1:{_porta_livre()}"])
