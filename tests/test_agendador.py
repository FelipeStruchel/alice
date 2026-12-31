"""Agendador das tarefas agendadas das frentes: entender o "quando", disparar na hora, rodar só leitura,
sobreviver a reinício e decidir o que fazer com o que se perdeu enquanto a Alice estava desligada."""

import json
import sqlite3
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from alice.agendador import Agendador, QuandoInvalido, Regra, entender
from alice.api import criar_app
from alice.conectores import de_manifesto
from alice.frentes import Frentes
from alice.frentes_trabalho import Trabalhador
from alice.llm.claude_cli import ClaudeCLI
from alice.llm.falso import ProvedorFalso
from alice.memoria import Memoria
from alice.nucleo import Nucleo
from alice.sqlite_repo import RepositorioSQLite

SP = ZoneInfo("America/Sao_Paulo")
DOMINGO = datetime(2026, 12, 20, 10, 0, tzinfo=SP)  # domingo, 20/12/2026, 10h

RELATORIO = {"titulo": "Quem confirmou no grupo", "o_que_fiz": "Contei 12 confirmados.", "o_que_falta": "Nada."}


# ------------------------------------------------------------------ entender o "quando"


@pytest.mark.parametrize(
    ("quando", "esperado"),
    [
        ("23/12 às 20h", {"tipo": "uma_vez", "hora": "20:00", "data": "2026-12-23"}),
        ("29/12 às 10h30", {"tipo": "uma_vez", "hora": "10:30", "data": "2026-12-29"}),
        ("15/01", {"tipo": "uma_vez", "hora": "09:00", "data": "2027-01-15"}),  # sem hora: 9h; janeiro do ano que vem
        ("1/1/2027 0:00", {"tipo": "uma_vez", "hora": "00:00", "data": "2027-01-01"}),
        ("amanhã às 9h", {"tipo": "uma_vez", "hora": "09:00", "data": "2026-12-21"}),
        ("hoje à noite", {"tipo": "uma_vez", "hora": "20:00", "data": "2026-12-20"}),
        ("às 8 da noite", {"tipo": "uma_vez", "hora": "20:00", "data": "2026-12-20"}),
        ("sexta às 10h", {"tipo": "uma_vez", "hora": "10:00", "data": "2026-12-25"}),
        ("dia 23 ao meio-dia", {"tipo": "uma_vez", "hora": "12:00", "data": "2026-12-23"}),
        ("daqui a 2 horas", {"tipo": "uma_vez", "hora": "12:00", "data": "2026-12-20"}),
        ("em 30 minutos", {"tipo": "uma_vez", "hora": "10:30", "data": "2026-12-20"}),
        ("Todo dia às 19h, até 23/12", {"tipo": "semana", "hora": "19:00", "dias": [0, 1, 2, 3, 4, 5, 6],
                                        "ate": "2026-12-23"}),
        ("toda segunda e quarta às 9h30", {"tipo": "semana", "hora": "09:30", "dias": [0, 2]}),
        ("dias úteis às 8h", {"tipo": "semana", "hora": "08:00", "dias": [0, 1, 2, 3, 4]}),
        ("todo fim de semana às 10h", {"tipo": "semana", "hora": "10:00", "dias": [5, 6]}),
        ("aos sábados às 11h", {"tipo": "semana", "hora": "11:00", "dias": [5]}),
        ("todo dia 5 às 9h", {"tipo": "mes", "hora": "09:00", "dia_mes": 5}),
        ("todo mês no dia 31", {"tipo": "mes", "hora": "09:00", "dia_mes": 31}),
    ],
)  # fmt: skip
def test_entende_o_quando_escrito(quando, esperado):
    assert entender(quando, DOMINGO, SP).para_json() == esperado


@pytest.mark.parametrize(
    ("quando", "trecho"),
    [
        ("qualquer hora", "Não entendi quando"),
        ("hoje às 8h", "já passou"),
        ("31/02 às 10h", "não existe"),
        ("25h", "não existe"),
        ("toda semana", "dia da semana"),
        ("todo mês", "dia do mês"),
    ],
)
def test_recusa_o_que_nao_entende_com_exemplo(quando, trecho):
    with pytest.raises(QuandoInvalido, match=trecho):
        entender(quando, DOMINGO, SP)


def test_ocorrencias_respeitam_o_ate_e_o_fim_do_mes():
    diaria = entender("todo dia às 19h, até 21/12", DOMINGO, SP)
    t1 = diaria.proxima(DOMINGO, SP)
    t2 = diaria.proxima(t1, SP)
    assert (t1.day, t1.hour, t2.day) == (20, 19, 21) and diaria.proxima(t2, SP) is None
    mensal = Regra("mes", 9, 0, dia_mes=31)
    fev = mensal.proxima(datetime(2027, 2, 1, tzinfo=SP), SP)
    assert (fev.month, fev.day) == (2, 28)  # 31 em mês curto: o último dia
    assert Regra.de_json(mensal.para_json()) == mensal


# ------------------------------------------------------------------ disparo, rodada e relatório


class Relogio:
    def __init__(self, t: datetime):
        self.t = t

    def iso(self) -> str:
        return self.t.isoformat(timespec="seconds")


@pytest.fixture
def mundo(tmp_path):
    rel = Relogio(DOMINGO)
    respostas = {"tarefa": json.dumps(RELATORIO)}

    def roteiro(prompt, sistema):
        if "tarefa agendada" in sistema:
            return respostas["tarefa"]
        return "{}"

    conversa = ProvedorFalso("{}")  # o da conversa: a tarefa agendada nunca usa
    leitura = ProvedorFalso(roteiro)
    fr = Frentes(tmp_path / "frentes.db", relogio=rel.iso, fuso=SP)
    mem = Memoria(RepositorioSQLite(tmp_path / "memoria.db"))
    trab = Trabalhador(fr, mem, conversa, llm_tarefa=leitura)
    avisos: list[tuple[str, str, str]] = []
    trab.avisar = lambda *a: avisos.append(a[:3])
    ag = Agendador(fr, avisar=lambda *a: avisos.append(a[:3]), acordar=lambda: None, agora=lambda: rel.t)
    natal = fr.criar("Natal 2026")
    yield {"rel": rel, "fr": fr, "trab": trab, "ag": ag, "avisos": avisos, "natal": natal, "conversa": conversa,
           "leitura": leitura, "respostas": respostas, "pasta": tmp_path}  # fmt: skip
    fr.fechar()


def test_dispara_na_hora_avisa_so_no_fim_e_entrega_relatorio_so_de_leitura(mundo):
    rel, fr, ag, natal = mundo["rel"], mundo["fr"], mundo["ag"], mundo["natal"]
    t = fr.agendar(natal["id"], "Conferir no grupo quem confirmou", "todo dia às 19h, até 23/12")
    assert t["repete"] and t["proxima_em"] == "2026-12-20T22:00:00+00:00"
    rel.t = DOMINGO.replace(hour=18, minute=59)
    assert ag.tick() == 0 and mundo["avisos"] == []
    rel.t = DOMINGO.replace(hour=19, minute=0, second=20)
    assert ag.tick() == 1
    assert ag.tick() == 0  # a mesma vez não dispara de novo
    assert mundo["avisos"] == []  # na hora marcada ainda não há o que ver
    assert mundo["trab"].rodar_pendentes() >= 1  # a rodada (e o "Como está", que muda com o relatório)
    assert not any("tarefa agendada" in c["sistema"] for c in mundo["conversa"].chamadas)  # nunca o da conversa
    assert "sem ninguém olhando" in mundo["leitura"].chamadas[0]["sistema"]
    rels = fr.relatorios(natal["id"])
    assert len(rels) == 1 and rels[0]["tipo"] == "tarefa" and rels[0]["origem"] == "tarefa"
    assert mundo["avisos"] == [
        ("Relatório pronto: quem confirmou no grupo", "Tarefa agendada das 19:00. Frente Natal 2026.",
         f"frentes/{natal['id']}/relatorios/{rels[0]['id']}")
    ]  # fmt: skip
    assert rels[0]["tarefa_quando"] == "todo dia às 19h, até 23/12" and rels[0]["novo"]
    assert "Ficou pronto o relatório da tarefa agendada" in fr.desde_visita(natal["id"])["eventos"][0]["texto"]
    assert fr.tarefa(t["id"])["proxima_em"] == "2026-12-21T22:00:00+00:00"
    # depois do "até", acaba e sai da lista
    for dia in (21, 22, 23):
        rel.t = datetime(2026, 12, dia, 19, 1, tzinfo=SP)
        assert ag.tick() == 1
    assert fr.tarefas(natal["id"]) == [] and fr.obter(natal["id"])["contagens"]["tarefas"] == 0
    rel.t = datetime(2026, 12, 24, 19, 1, tzinfo=SP)
    assert ag.tick() == 0


def test_lembrete_nao_vira_relatorio_e_a_de_uma_vez_sai_da_lista(mundo):
    rel, fr, natal = mundo["rel"], mundo["fr"], mundo["natal"]
    mundo["respostas"]["tarefa"] = '{"so_lembrete": true}'
    fr.agendar(natal["id"], "Lembrar de tirar o pavê do congelador", "23/12 às 20h")
    assert fr.obter(natal["id"])["contagens"]["tarefas"] == 1
    rel.t = datetime(2026, 12, 23, 20, 0, tzinfo=SP)
    assert mundo["ag"].tick() == 1
    mundo["trab"].rodar_pendentes()
    assert fr.relatorios(natal["id"]) == []
    assert fr.desde_visita(natal["id"])["eventos"][0]["texto"] == (
        "“Lembrar de tirar o pavê do congelador” era só para lembrar e passou para Avisos."
    )
    assert fr.tarefas(natal["id"]) == [] and mundo["avisos"] == []


def test_pergunta_vira_o_que_falta_e_falha_fica_registrada(mundo):
    rel, fr, natal = mundo["rel"], mundo["fr"], mundo["natal"]
    pergunta = {**RELATORIO, "pergunta": {"texto": "Compro o presente?", "opcoes": ["Sim", "Não"]}}
    mundo["respostas"]["tarefa"] = json.dumps(pergunta)
    fr.agendar(natal["id"], "Ver o preço do fone", "hoje às 11h")
    rel.t = DOMINGO.replace(hour=11)
    mundo["ag"].tick()
    mundo["trab"].rodar_pendentes()
    falta = fr.relatorios(natal["id"])[0]["conteudo"]["o_que_falta"]
    assert falta == "Nada. Compro o presente? (Sim ou Não)"

    def quebra(prompt, sistema):
        raise RuntimeError("claude fora do ar")

    mundo["leitura"]._resposta = quebra
    fr.agendar(natal["id"], "Ver o preço de novo", "hoje às 12h")
    rel.t = DOMINGO.replace(hour=12)
    mundo["ag"].tick()
    mundo["trab"].rodar_pendentes()
    assert "não terminou: claude fora do ar" in fr.desde_visita(natal["id"])["eventos"][0]["texto"]
    assert mundo["avisos"][1][:2] == ("Natal 2026: a tarefa agendada parou com um erro",
                                      "Ver o preço de novo. Tarefa agendada das 12:00. Frente Natal 2026.")  # fmt: skip


# ------------------------------------------------------------------ desligado, pausa e reinício


def test_de_uma_vez_perdida_roda_ao_voltar_com_o_horario_original(mundo):
    rel, fr, natal = mundo["rel"], mundo["fr"], mundo["natal"]
    fr.agendar(natal["id"], "Lembrar de tirar o pavê do congelador", "23/12 às 20h")
    rel.t = datetime(2026, 12, 26, 9, 0, tzinfo=SP)  # a Alice ficou desligada de 23 a 26
    assert mundo["ag"].tick() == 1
    mundo["trab"].rodar_pendentes()
    assert mundo["avisos"][0][1] == "Tarefa agendada para 23/12 às 20:00. Frente Natal 2026."
    assert "rodando atrasada" not in mundo["leitura"].chamadas[0]["prompt"]
    assert "Ela roda atrasada" in mundo["leitura"].chamadas[0]["prompt"]


def test_recorrente_perdida_roda_uma_vez_se_for_recente(mundo):
    rel, fr, natal = mundo["rel"], mundo["fr"], mundo["natal"]
    fr.agendar(natal["id"], "Conferir no grupo quem confirmou", "todo dia às 19h")
    rel.t = datetime(2026, 12, 23, 6, 0, tzinfo=SP)  # perdeu 20, 21 e 22 às 19h; a de 22 foi há 11 h
    assert mundo["ag"].tick() == 1
    ev = fr.desde_visita(natal["id"])["eventos"][0]["texto"]
    assert ev == "A tarefa “Conferir no grupo quem confirmou” não rodou 2 vezes, desde 20/12 às 19:00, porque a" \
                 " Alice estava desligada."  # fmt: skip
    assert fr.tarefas(natal["id"])[0]["proxima_em"] == "2026-12-23T22:00:00+00:00"


def test_recorrente_perdida_ha_muito_tempo_nao_roda_e_fica_registrada(mundo):
    rel, fr, natal = mundo["rel"], mundo["fr"], mundo["natal"]
    fr.agendar(natal["id"], "Conferir no grupo quem confirmou", "todo dia às 19h")
    rel.t = datetime(2026, 12, 21, 9, 0, tzinfo=SP)  # a de ontem às 19h foi há 14 h
    assert mundo["ag"].tick() == 0 and mundo["avisos"] == []
    ev = fr.desde_visita(natal["id"])["eventos"][0]["texto"]
    assert ev == "A tarefa “Conferir no grupo quem confirmou” não rodou ontem às 19:00 porque a Alice estava desligada."
    assert fr.tarefas(natal["id"])[0]["proxima_em"] == "2026-12-21T22:00:00+00:00"


def test_pausada_nao_roda_e_ao_reativar_segue_da_proxima(mundo):
    rel, fr, natal = mundo["rel"], mundo["fr"], mundo["natal"]
    diaria = fr.agendar(natal["id"], "Conferir no grupo quem confirmou", "todo dia às 19h")
    fr.agendar(natal["id"], "Lembrar de tirar o pavê do congelador", "hoje às 20h")
    fr.pausar(natal["id"])
    rel.t = DOMINGO.replace(hour=21)
    assert mundo["ag"].tick() == 0 and mundo["avisos"] == []
    fr.ativar(natal["id"])
    assert [t["id"] for t in fr.tarefas(natal["id"])] == [diaria["id"]]
    assert fr.tarefas(natal["id"])[0]["proxima_em"] == "2026-12-21T22:00:00+00:00"
    ev = fr.desde_visita(natal["id"])["eventos"][0]["texto"]
    assert ev == "A tarefa “Lembrar de tirar o pavê do congelador” era para hoje às 20:00 e não rodou: a frente" \
                 " estava pausada."  # fmt: skip
    assert mundo["ag"].tick() == 0


def test_pausar_com_rodada_na_fila_para_ela(mundo):
    rel, fr, natal = mundo["rel"], mundo["fr"], mundo["natal"]
    fr.agendar(natal["id"], "Conferir no grupo", "hoje às 19h")
    rel.t = DOMINGO.replace(hour=19)
    mundo["ag"].tick()
    fr.pausar(natal["id"])
    assert mundo["trab"].rodar_pendentes() == 0 and mundo["leitura"].chamadas == []


def test_reinicio_no_meio_roda_de_novo_sem_avisar_de_novo(mundo):
    rel, fr, natal, pasta = mundo["rel"], mundo["fr"], mundo["natal"], mundo["pasta"]
    fr.agendar(natal["id"], "Conferir no grupo", "hoje às 19h")
    rel.t = DOMINGO.replace(hour=19)
    mundo["ag"].tick()
    assert fr.proxima_rodada()["status"] == "rodando"  # o núcleo cai aqui, no meio da rodada
    fr.fechar()
    fr2 = Frentes(pasta / "frentes.db", relogio=rel.iso, fuso=SP)
    avisos: list = []
    ag2 = Agendador(fr2, avisar=lambda *a: avisos.append(a), agora=lambda: rel.t)
    assert ag2.tick() == 0 and avisos == []  # o aviso já tinha saído
    trab2 = Trabalhador(fr2, Memoria(RepositorioSQLite(pasta / "memoria.db")), mundo["conversa"],
                        llm_tarefa=mundo["leitura"])  # fmt: skip
    trab2.rodar_pendentes()
    assert len(fr2.relatorios(natal["id"])) == 1 and len(mundo["leitura"].chamadas) == 1
    mundo["fr"] = fr2


def test_tarefa_de_antes_do_agendador_ganha_regra_ou_fica_registrada(tmp_path):
    rel = Relogio(DOMINGO)
    fr = Frentes(tmp_path / "frentes.db", relogio=rel.iso, fuso=SP)
    f = fr.criar("Internet")
    fr.fechar()
    con = sqlite3.connect(tmp_path / "frentes.db")
    for tid, quando in (("t1", "29/12 às 10h"), ("t2", "quando der")):
        con.execute(
            "INSERT INTO tarefa(id,frente_id,titulo,quando,criada_em) VALUES (?,?,?,?,?)",
            (tid, f["id"], f"Tarefa {tid}", quando, rel.iso()),
        )
    con.commit()
    con.close()
    fr = Frentes(tmp_path / "frentes.db", relogio=rel.iso, fuso=SP)
    assert [t["id"] for t in fr.tarefas(f["id"])] == ["t1"]
    assert fr.tarefa("t1")["proxima_em"] == "2026-12-29T13:00:00+00:00"
    ev = fr.desde_visita(f["id"])["eventos"][0]["texto"]
    assert ev.startswith("A tarefa “Tarefa t2” não vai rodar: Não entendi quando.")
    fr.fechar()


def test_sugestao_com_quando_que_nao_da_para_entender_cria_a_frente_sem_a_tarefa(mundo):
    fr = mundo["fr"]
    t = {"episodio_id": "e1", "texto": "revisão do carro", "marcado": True}
    s = fr.sugerir_frente("Carro", motivo="revisão", trechos=[t], tarefa={"titulo": "Ligar", "quando": "um dia"})
    f = fr.aceitar_sugestao(s["id"])
    assert fr.tarefas(f["id"]) == []
    assert "não foi agendada" in fr.desde_visita(f["id"])["eventos"][-1]["texto"]
    assert not fr.quando_valido("um dia") and fr.quando_valido("amanhã às 9h")


def test_o_fio_do_relogio_dispara_sozinho(mundo):
    rel, fr, natal = mundo["rel"], mundo["fr"], mundo["natal"]
    acordou: list = []
    ag = Agendador(fr, avisar=lambda *a: None, acordar=lambda: acordou.append(1), agora=lambda: rel.t,
                   intervalo=0.05, espera_inicial=0)  # fmt: skip
    fr.agendar(natal["id"], "Conferir no grupo", "hoje às 19h")
    assert ag.segundos_ate_a_proxima() == 0.05
    assert Agendador(fr, agora=lambda: rel.t).segundos_ate_a_proxima() == 30.0  # faltam 9 h: olha de novo em 30 s
    ag.iniciar()
    rel.t = DOMINGO.replace(hour=19, minute=1)
    fim = time.monotonic() + 5
    while not acordou and time.monotonic() < fim:
        time.sleep(0.02)
    ag.parar()
    assert acordou and fr.ha_rodada_na_fila()


# ------------------------------------------------------------------ núcleo, API e provedor só de leitura


def test_api_recusa_quando_que_nao_entende_e_guarda_a_proxima(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("{}"), llm_leitura=ProvedorFalso('{"so_lembrete": true}'))
    c = TestClient(criar_app(n), base_url="http://localhost:8766")
    f = c.post("/api/frentes", json={"nome": "Natal"}).json()
    r = c.post(f"/api/frentes/{f['id']}/tarefas", json={"titulo": "Ligar", "quando": "quando der"})
    assert r.status_code == 422 and "Não entendi quando" in r.json()["detail"]
    r = c.post(f"/api/frentes/{f['id']}/tarefas", json={"titulo": "Ligar", "quando": "todo dia às 19h"})
    assert r.status_code == 201 and r.json()["proxima_em"] and r.json()["repete"]
    assert c.get(f"/api/frentes/{f['id']}").json()["tarefas"][0]["quando"] == "todo dia às 19h"
    assert n.agendador is not None and n.trabalhador.llm_tarefa is not n.llm
    n.fechar()


def test_nucleo_sem_provedor_de_leitura_nunca_usa_o_da_conversa(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    monkeypatch.setenv("ALICE_LLM", "falso")
    conversa = ProvedorFalso("{}")
    n = Nucleo.abrir(tmp_path, conversa)
    assert n.trabalhador.llm_tarefa is not conversa
    f = n.frentes.criar("Natal")
    n.frentes.agendar(f["id"], "Lembrar do pavê", "em 1 minuto")
    n.agendador.agora = lambda: datetime.now(SP) + timedelta(minutes=2)
    assert n.agendador.tick() == 1
    n.trabalhador.rodar_pendentes()
    assert not any("tarefa agendada" in c["sistema"] for c in conversa.chamadas)
    assert n.frentes.desde_visita(f["id"])["eventos"][0]["texto"].startswith("“Lembrar do pavê” era só para lembrar")
    n.lembretes.agora = n.agendador.agora
    n.agendador.tick()  # a tarefa virou lembrete, e o aviso é o do lembrete
    aviso = n.aprovacoes.avisos()[-1]
    assert (aviso["titulo"], aviso["tipo"]) == ("Lembrar do pavê", "lembrete")
    assert aviso["texto"].startswith("Lembrete da") and aviso["texto"].endswith("Frente Natal.")
    n.fechar()


def _manifesto():
    return {
        "name": "io.github.alguem/agenda",
        "title": "Agenda",
        "_meta": {
            "io.modelcontextprotocol.registry/publisher-provided": {
                "alice": {
                    "ferramentas": {"listar": "leitura", "criar": "escrita_conta", "convidar": "age_fora"},
                    "confirmacao_no_conector": ["convidar"],
                    "execucao": {"modulo": "conector_teste"},
                }
            }
        },
    }


def test_tarefa_agendada_nem_deixa_rascunho_e_o_portao_sabe_que_nao_ha_ninguem(tmp_path):
    c = de_manifesto(_manifesto())
    cli = ClaudeCLI(pasta=tmp_path, conectores=[c], so_leitura=True)
    cmd = cli.montar_comando("s", None, tmp_path, contexto={"ALICE_TAREFA": "Resumo da manhã"})
    i, j = cmd.index("--allowedTools"), cmd.index("--disallowedTools")
    # criar chega ao portão, que transforma em pedido; convidar é um pedido dela mesma, e fica de fora
    memoria = [f"mcp__alice-memoria__{f}" for f in ("recall", "ver_fonte", "listar_pasta")]
    assert cmd[i + 1 : j] == [*memoria, "mcp__agenda__listar", "mcp__agenda__criar"]
    negadas = cmd[j + 1 : cmd.index("--permission-mode")]
    assert "mcp__alice-memoria__propor_mensagem_whatsapp" in negadas
    cfg = json.loads((tmp_path / "mcp.json").read_text(encoding="utf-8"))["mcpServers"]["agenda"]
    assert cfg["env"]["ALICE_SEM_NINGUEM"] == "1" and cfg["env"]["ALICE_TAREFA"] == "Resumo da manhã"
    # numa conversa, tudo o que o manifesto lista, menos gravar e esquecer
    normal = ClaudeCLI(pasta=tmp_path, conectores=[c]).montar_comando("s", None, tmp_path)
    k = normal.index("--disallowedTools")
    assert "mcp__agenda__convidar" in normal[:k]
    assert set(normal[k + 1 : normal.index("--permission-mode")]) == {
        "mcp__alice-memoria__registrar",
        "mcp__alice-memoria__esquecer",
    }


# ------------------------------------------------------------------ tela "Tarefas agendadas" e Rodar agora


def test_todas_as_tarefas_junta_as_frentes_com_a_ultima_rodada_e_as_proximas(mundo):
    rel, fr, ag, natal = mundo["rel"], mundo["fr"], mundo["ag"], mundo["natal"]
    carro = fr.criar("Carro")
    net = fr.criar("Troca da internet")
    diaria = fr.agendar(natal["id"], "Conferir no grupo quem confirmou", "todo dia às 19h, até 23/12")
    pave = fr.agendar(natal["id"], "Lembrar de tirar o pavê do congelador", "23/12 às 20h")
    oficina = fr.agendar(carro["id"], "Ver se a oficina confirmou a revisão", "toda segunda às 9h")
    planos = fr.agendar(net["id"], "Comparar os planos de internet", "dias úteis às 8h")
    fim = fr.criar("Fim")
    fr.agendar(fim["id"], "Some", "todo dia às 7h")
    fr.finalizar(fim["id"], {"aconteceu": "Fim."}, destinos={fr.tarefas(fim["id"])[0]["id"]: "cancelar"})
    rel.t = DOMINGO.replace(hour=19, minute=1)
    ag.tick()
    mundo["trab"].rodar_pendentes()
    fr.pausar(net["id"])
    tudo = fr.todas_as_tarefas()
    por_id = {t["id"]: t for t in tudo["tarefas"]}
    assert set(por_id) == {diaria["id"], pave["id"], oficina["id"], planos["id"]}  # a da finalizada não entra
    d = por_id[diaria["id"]]
    assert d["frente"] == {"id": natal["id"], "nome": "Natal 2026", "inicial": "N", "cor": natal["cor"],
                           "status": "ativa"}  # fmt: skip
    assert d["ultima"]["status"] == "concluida" and d["ultima"]["relatorio_id"]
    assert por_id[pave["id"]]["ultima"] is None and por_id[planos["id"]]["frente"]["status"] == "pausada"
    # próximas: só de frentes ativas, em ordem, com as repetições da diária
    assert [(p["em"], p["titulo"]) for p in tudo["proximas"]] == [
        ("2026-12-21T12:00:00+00:00", "Ver se a oficina confirmou a revisão"),
        ("2026-12-21T22:00:00+00:00", "Conferir no grupo quem confirmou"),
        ("2026-12-22T22:00:00+00:00", "Conferir no grupo quem confirmou"),
        ("2026-12-23T22:00:00+00:00", "Conferir no grupo quem confirmou"),
        ("2026-12-23T23:00:00+00:00", "Lembrar de tirar o pavê do congelador"),
    ]


def test_rodar_agora_faz_a_rodada_sem_mudar_a_proxima_vez(mundo):
    fr, ag, natal = mundo["fr"], mundo["ag"], mundo["natal"]
    t = fr.agendar(natal["id"], "Conferir no grupo quem confirmou", "todo dia às 19h")
    r = fr.rodar_agora(t["id"])
    assert r["status"] == "na_fila" and fr.rodar_agora(t["id"])["id"] == r["id"]  # não empilha
    assert fr.todas_as_tarefas()["tarefas"][0]["ultima"]["status"] == "na_fila"
    assert ag.tick() == 0 and mundo["avisos"] == []  # nada venceu
    mundo["trab"].rodar_pendentes()
    assert mundo["avisos"][0][:2] == ("Relatório pronto: quem confirmou no grupo",
                                      "Você pediu para rodar agora. Frente Natal 2026.")  # fmt: skip
    assert fr.rodada(r["id"])["status"] == "concluida"
    assert fr.tarefa(t["id"])["proxima_em"] == "2026-12-20T22:00:00+00:00"
    assert len(fr.relatorios(natal["id"])) == 1
    fr.pausar(natal["id"])
    with pytest.raises(ValueError, match="pausada"):
        fr.rodar_agora(t["id"])


def test_api_das_tarefas_agendadas_e_do_rodar_agora(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("{}"), llm_leitura=ProvedorFalso('{"so_lembrete": true}'))
    c = TestClient(criar_app(n), base_url="http://localhost:8766")
    assert c.get("/api/frentes/tarefas").json() == {"tarefas": [], "proximas": []}
    f = c.post("/api/frentes", json={"nome": "Natal"}).json()
    t = c.post(f"/api/frentes/{f['id']}/tarefas", json={"titulo": "Ligar", "quando": "todo dia às 19h"}).json()
    lista = c.get("/api/frentes/tarefas").json()
    assert lista["tarefas"][0]["id"] == t["id"] and lista["tarefas"][0]["frente"]["nome"] == "Natal"
    assert len(lista["proximas"]) == 5
    r = c.post(f"/api/frentes/tarefas/{t['id']}/rodar")
    assert r.status_code == 200 and r.json()["tarefa_id"] == t["id"]
    assert c.post("/api/frentes/tarefas/nao-existe/rodar").status_code == 404
    assert c.post(f"/api/frentes/{f['id']}/situacao", json={"status": "pausada"}).status_code == 200
    r = c.post(f"/api/frentes/tarefas/{t['id']}/rodar")
    assert r.status_code == 409 and "pausada" in r.json()["detail"]
    n.fechar()
