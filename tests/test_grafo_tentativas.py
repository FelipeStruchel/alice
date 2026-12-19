"""Erros passageiros do provedor (429, 503) esperam e tentam de novo; erro de configuração não."""

import asyncio
from types import SimpleNamespace

import pytest

pytest.importorskip("graphiti_core")

from graphiti_core.llm_client.errors import RateLimitError  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from alice.grafo.custo import Limites, Preco, TravaCusto  # noqa: E402
from alice.grafo.llm_falso import ClienteFalsoGrafo  # noqa: E402
from alice.grafo.motor_graphiti import ClienteComTrava, espera_transitoria  # noqa: E402


class Resposta(BaseModel):
    ok: bool


class Msg:
    def __init__(self, role, content):
        self.role, self.content = role, content


class Instavel(ClienteFalsoGrafo):
    def __init__(self, erros):
        super().__init__()
        self.erros, self.vistas = list(erros), []

    async def generate_response(self, messages, response_model=None, **kw):
        messages[-1].content += " [esquema]"  # como o cliente de verdade, mexe nas mensagens
        self.vistas.append(messages[-1].content)
        if self.erros:
            raise self.erros.pop(0)
        return {"ok": True}


def cliente(erros, tentativas=4):
    esperas = []

    async def dormir(s):
        esperas.append(s)

    trava = TravaCusto(Preco(0.0, 0.0), "falso", Limites())
    c = ClienteComTrava(Instavel(erros), trava, tentativas=tentativas, dormir=dormir)
    return c, trava, esperas


def chamar(c):
    return asyncio.run(c.generate_response([Msg("user", "oi")], response_model=Resposta))


def erro_com_codigo(codigo, texto="erro"):
    e = RuntimeError(texto)
    e.code = codigo
    return e


def test_espera_e_tenta_de_novo_em_503_e_429():
    servidor = Exception("falhou")
    servidor.__cause__ = erro_com_codigo(503, "503 UNAVAILABLE. high demand")
    c, trava, esperas = cliente([servidor, RateLimitError()])
    assert chamar(c) == {"ok": True}
    assert len(esperas) == 2 and all(0 < s <= 90 for s in esperas)
    assert trava.novas_tentativas == 2 and trava.ultimo_erro_passageiro.startswith("RateLimitError")
    assert trava.chamadas == 1  # uma reserva só: tentar de novo não é outra chamada paga
    assert c.interno.vistas == ["oi [esquema]"] * 3  # cada tentativa parte das mensagens originais


def test_desiste_depois_das_tentativas():
    c, trava, esperas = cliente([RateLimitError()] * 5, tentativas=3)
    with pytest.raises(RateLimitError):
        chamar(c)
    assert len(esperas) == 2 and trava.esquema_invalido == 1


def test_erro_que_nao_passa_sozinho_nao_espera():
    c, _, esperas = cliente([ValueError("resposta sem sentido")])
    with pytest.raises(ValueError):
        chamar(c)
    assert esperas == []


def test_espera_cresce_e_respeita_o_pedido_do_provedor():
    curtas = [espera_transitoria(RateLimitError(), n) for n in (1, 2, 3)]
    assert curtas[0] <= 4 and curtas[2] >= 8 and all(x <= 90 for x in curtas)
    assert espera_transitoria(RateLimitError(), 20) <= 90
    pedido = erro_com_codigo(429, "RESOURCE_EXHAUSTED {'retryDelay': '37s'}")
    assert 37 <= espera_transitoria(pedido, 1) <= 38
    assert espera_transitoria(erro_com_codigo(400, "INVALID_ARGUMENT"), 1) is None
    assert espera_transitoria(ValueError("max_tokens 503"), 1) is None  # número no texto não basta


def test_gemini_ocupado_vira_passageiro_e_nivel_recusado_nao():
    pytest.importorskip("google.genai")
    from alice.grafo.provedores import NivelDePensamentoRecusado, criar_gemini

    class Modelos:
        def __init__(self, erro):
            self.erro, self.chamadas = erro, 0

        async def generate_content(self, **kw):
            self.chamadas += 1
            raise self.erro

    ocupado = Modelos(erro_com_codigo(503, "503 UNAVAILABLE. This model is currently experiencing high demand."))
    c = criar_gemini("x", "gemini-3.8-flash", {}, cliente_genai=SimpleNamespace(aio=SimpleNamespace(models=ocupado)))
    with pytest.raises(RateLimitError) as e:
        asyncio.run(c.generate_response([Msg("system", "s"), Msg("user", "u")], response_model=Resposta))
    assert ocupado.chamadas == 1  # sem reenviar na hora
    assert espera_transitoria(e.value, 1) is not None

    recusa = Modelos(
        erro_com_codigo(400, "400 INVALID_ARGUMENT. Thinking level MINIMAL is not supported for this model.")
    )
    c = criar_gemini("x", "gemini-3.8-flash", {}, cliente_genai=SimpleNamespace(aio=SimpleNamespace(models=recusa)))
    with pytest.raises(NivelDePensamentoRecusado, match="ALICE_GRAFO_PENSAR") as e:
        asyncio.run(c.generate_response([Msg("system", "s"), Msg("user", "u")], response_model=Resposta))
    assert recusa.chamadas == 1 and espera_transitoria(e.value, 1) is None


def test_aviso_do_neo4j_sobre_episode_metadata_some_e_os_outros_ficam():
    import logging

    import alice.grafo.motor_graphiti  # noqa: F401 (instala o filtro)

    filtros = logging.getLogger("neo4j.notifications").filters

    def passa(msg):
        reg = logging.LogRecord("neo4j.notifications", logging.WARNING, __file__, 1, msg, None, None)
        return all(f.filter(reg) for f in filtros)

    assert not passa("Received notification from DBMS server: the property `episode_metadata` does not exist")
    assert passa("Received notification from DBMS server: something else")
