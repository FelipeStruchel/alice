"""Integração com o graphiti-core de verdade e um banco de grafo de verdade, com o modelo de extração falso
(nada de rede nem gasto). No CI o banco é o Neo4j do service container (ALICE_TEST_NEO4J_URI); no PC dá
para usar um FalkorDB local (ALICE_TEST_FALKORDB_PORTA). Sem nenhum dos dois, pula; com
ALICE_TEST_EXIGIR_GRAFO=1 (o CI), falha em vez de pular."""

import os
import secrets
from datetime import UTC, datetime, timedelta

import pytest

pytest.importorskip("graphiti_core")

from alice.grafo.alice_grafo import GrafoAlice  # noqa: E402
from alice.grafo.avaliacao import avaliar, carregar, sintese_falsa  # noqa: E402
from alice.grafo.custo import Limites, Preco, TravaCusto  # noqa: E402
from alice.grafo.llm_falso import ClienteFalsoGrafo  # noqa: E402
from alice.grafo.motor_graphiti import ClienteComTrava  # noqa: E402
from alice.memoria import Memoria  # noqa: E402
from alice.sqlite_repo import RepositorioSQLite  # noqa: E402
from alice.vetorial import ServicoFalso  # noqa: E402

T = datetime(2026, 8, 9, 13, 0, tzinfo=UTC)


def _env_banco() -> dict[str, str]:
    if os.environ.get("ALICE_TEST_NEO4J_URI"):
        return {
            "ALICE_GRAFO": "neo4j",
            "ALICE_NEO4J_URI": os.environ["ALICE_TEST_NEO4J_URI"],
            "ALICE_NEO4J_USUARIO": os.environ.get("ALICE_TEST_NEO4J_USUARIO", "neo4j"),
            "ALICE_NEO4J_SENHA": os.environ.get("ALICE_TEST_NEO4J_SENHA", ""),
        }
    if os.environ.get("ALICE_TEST_FALKORDB_PORTA"):
        return {"ALICE_GRAFO": "falkordb", "ALICE_FALKORDB_PORTA": os.environ["ALICE_TEST_FALKORDB_PORTA"]}
    if os.environ.get("ALICE_TEST_EXIGIR_GRAFO") == "1":
        pytest.fail("ALICE_TEST_EXIGIR_GRAFO=1 mas não há banco de grafo configurado")
    pytest.skip("sem banco de grafo (defina ALICE_TEST_NEO4J_URI ou ALICE_TEST_FALKORDB_PORTA)")


@pytest.fixture
def env_banco():
    return _env_banco()


@pytest.fixture
def montar(tmp_path, env_banco):
    abertos = []

    def _montar(limites=None):
        repo = RepositorioSQLite(tmp_path / f"m{len(abertos)}.db")
        grafo = GrafoAlice(
            repo,
            ServicoFalso(dim=256),
            env=env_banco,
            grupo="alice-teste-" + secrets.token_hex(4),
            cliente=ClienteFalsoGrafo(),
            limites=limites or Limites(usd_execucao=1, usd_dia=1, chamadas_execucao=10_000),
        )
        mem = Memoria(repo, ao_esquecer=[grafo.esquecer_agora])
        abertos.append((grafo, repo))
        return mem, grafo

    yield _montar
    for grafo, repo in abertos:
        try:
            grafo.limpar()
        finally:
            grafo.fechar()
            repo.fechar()


def reg(mem, texto, quando):
    return mem.registrar(texto, origem="conversa", escopo="pessoal", autor="felipe", ocorreu_em=quando)


def tudo_que_o_grafo_guarda(grafo) -> str:
    """Todo texto do grupo no banco: conteúdo dos episódios, nomes e resumos das entidades, fatos."""
    motor = grafo.derivador.motor
    consultas = [
        "MATCH (e:Episodic {group_id: $g}) RETURN e.content AS t",
        "MATCH (e:Episodic {group_id: $g}) RETURN e.name AS t",
        "MATCH (n:Entity {group_id: $g}) RETURN n.name AS t",
        "MATCH (n:Entity {group_id: $g}) RETURN n.summary AS t",
        "MATCH ()-[f:RELATES_TO {group_id: $g}]->() RETURN f.fact AS t",
    ]
    textos = []
    for q in consultas:
        textos += [str(r["t"]) for r in grafo.laco.rodar(motor._consultar(q, g=motor.grupo))]
    return "\n".join(textos)


def test_linha_do_tempo_e_esquecer_de_verdade(montar):
    mem, grafo = montar()
    reg(mem, "Minha dentista é a Dra. Renata; o consultório fica na Rua das Acácias, 120.", T)
    reg(mem, "Levei o Thor na veterinária, a Dra. Camila.", T + timedelta(days=30))
    novo = reg(
        mem, "A Dra. Renata mudou o consultório para a Avenida Brasil, perto do shopping.", T + timedelta(days=86)
    )
    rel = grafo.derivar(fechar_abertas=True)
    assert rel.janelas == 3 and rel.parou_por is None and rel.esquema_valido == 1.0

    fatos = grafo.buscar("consultório da Dra. Renata", 10)
    acacias = next(f for f in fatos if "Acácias" in f.fato)
    brasil = next(f for f in fatos if "Avenida Brasil" in f.fato)
    assert brasil.vigente and not acacias.vigente
    assert acacias.invalido_em == brasil.valido_em  # a mudança fechou a validade do endereço velho
    assert brasil.episodio_ids == [novo.id]

    res = mem.esquecer([novo.id])
    assert res["derivacoes"] == "em dia"
    guardado = tudo_que_o_grafo_guarda(grafo)
    assert "Avenida Brasil" not in guardado and "shopping" not in guardado
    fatos = grafo.buscar("consultório da Dra. Renata", 10)
    assert [f.vigente for f in fatos if "Acácias" in f.fato] == [True]  # voltou a valer
    assert grafo.contar()["episodios"] == 2


def test_trava_para_sem_deixar_janela_pela_metade(montar):
    mem, grafo = montar(Limites(usd_execucao=1, usd_dia=1, chamadas_execucao=5))
    for i in range(4):
        reg(mem, f"O Bruno {i} trabalha na Empresa Numero{i}.", T + timedelta(days=i))
    rel = grafo.derivar(fechar_abertas=True)
    assert rel.parou_por and "chamadas" in rel.parou_por
    assert 0 < rel.janelas < 4
    assert grafo.contar()["episodios"] == rel.janelas  # nada pela metade no grafo
    gastos = grafo.repo.gastos("grafo-extracao")
    assert gastos and all(g["chamadas"] > 0 for g in gastos)


def test_reconstruir_da_o_mesmo_grafo(montar):
    mem, grafo = montar()
    reg(mem, "O Bruno trabalha na Moeda Azul.", T)
    reg(mem, "A Júlia mora em Curitiba.", T + timedelta(days=1))
    grafo.derivar(fechar_abertas=True)
    antes = grafo.contar()
    rel = grafo.reconstruir()
    assert rel.janelas == 2 and grafo.contar() == antes


def test_cliente_com_trava_conta_esquema_invalido(montar):
    import asyncio

    from graphiti_core.prompts.extract_nodes import ExtractedEntities

    class Ruim(ClienteFalsoGrafo):
        async def generate_response(self, messages, response_model=None, **kw):
            return {"outra_coisa": 1}

    trava = TravaCusto(Preco(0.0, 0.0), "falso", Limites())
    c = ClienteComTrava(Ruim(), trava)

    class Msg:
        content = "texto"

    asyncio.run(c.generate_response([Msg()], response_model=ExtractedEntities))
    assert trava.esquema_invalido == 1 and trava.chamadas == 1


def test_avaliacao_roda_ponta_a_ponta_e_limpa(tmp_path, env_banco):
    r = avaliar(
        carregar(),
        ServicoFalso(dim=256),
        sintese_falsa(),
        pasta=tmp_path,
        env=env_banco,
        cliente=ClienteFalsoGrafo(),
    )
    assert set(r["resumo"]["grafo"]) == {"estado_atual", "historico", "negativas"}
    assert r["extracao"]["janelas"] == 18 and r["extracao"]["esquema_valido"] == 1.0
    assert all(x["rota"] != "geral" for x in r["perguntas"])
    assert any(x["fatos_vigentes"] for x in r["perguntas"])


def test_avaliacao_sem_veredito_quando_a_extracao_nao_cobre_tudo(tmp_path, env_banco):
    from alice.grafo.avaliacao import texto_resumo

    class QuebraNoViolao(ClienteFalsoGrafo):
        async def generate_response(self, messages, response_model=None, prompt_name=None, **kw):
            if any("violão" in getattr(m, "content", "") for m in messages):
                raise ValueError("modelo devolveu lixo")
            return await super().generate_response(messages, response_model, prompt_name=prompt_name, **kw)

    r = avaliar(
        carregar(), ServicoFalso(dim=256), sintese_falsa(), pasta=tmp_path, env=env_banco, cliente=QuebraNoViolao()
    )
    assert r["incompleta"] and "perguntas" not in r and "resumo" not in r
    assert r["extracao"]["janelas"] < r["extracao"]["janelas_total"] == 18
    texto = texto_resumo(r)
    assert "SEM VEREDITO" in texto and "empata" not in texto
