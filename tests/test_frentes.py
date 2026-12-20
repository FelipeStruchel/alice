"""Frentes: regras do design aprovado em 19/12/2026 ("Alice: frentes"). Tudo com o provedor falso."""

import json

import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.frentes import Frentes, Proibido, inicial, ler_json, pedido_de_demanda
from alice.frentes_trabalho import PesoDasFrentes
from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo
from alice_no import proxy

RELATORIO = {
    "titulo": "Ideias de presente para o Pedro",
    "o_que_fiz": "Achei três ideias que chegam até 23/12.",
    "o_que_falta": "Escolher uma. Nada foi comprado.",
    "itens": [
        {"titulo": "Fone sem fio", "preco": "R$ 139", "onde": "Loja online, vista 10:35", "nota": "o dele quebrou"}
    ],
    "como_chegou": ["Buscou na memória o que o Pedro gosta."],
    "pergunta": None,
}


def roteiro(prompt: str, sistema: str) -> str:
    """O falso responde como o modelo: JSON de relatório, de resumo ou de sugestão, conforme o sistema."""
    if "trabalhando sozinha numa demanda" in sistema:
        if "PERGUNTE" in prompt and "Ele respondeu" not in prompt:
            return json.dumps({"pergunta": {"texto": "Dobro ou faço uma e meia?", "opcoes": ["Dobrar", "Uma e meia"]}})
        return "Pronto:\n```json\n" + json.dumps(RELATORIO, ensure_ascii=False) + "\n```"
    if "resume como está uma frente" in sistema:
        prop = None
        if "14 pessoas" in prompt:
            prop = {"texto": "Refazer a lista para 14 pessoas", "motivo": "A Marina confirmou 14.",
                    "opcoes": ["Aprovar, dobrando", "Aprovar, uma e meia"]}  # fmt: skip
        return json.dumps({"resumo": "Almoço na Marina dia 24, [[você leva o pavê]].", "proposta": prop})
    if "frente nova" in sistema:
        carro = {"nome": "Carro", "motivo": "Revisão apareceu 3 vezes.", "para_que_serve": "Revisão e IPVA"}
        return json.dumps({"sugestoes": [{**carro, "trechos": [1, 2, 3], "incertos": [4]}]})
    return "certo, anotei"


@pytest.fixture
def ctx(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    monkeypatch.delenv("ALICE_PESO_FRENTE_FINALIZADA", raising=False)
    falso = ProvedorFalso(roteiro)
    n = Nucleo.abrir(tmp_path, falso)
    yield TestClient(criar_app(n), base_url="http://localhost:8766"), n, falso
    n.fechar()


def falar(c, cid, texto):
    return c.post(f"/api/conversas/{cid}/mensagens", json={"texto": texto}).text


# ------------------------------------------------------------------ peças pequenas


def test_inicial_e_pedido_de_demanda():
    assert inicial("Natal 2026") == "N"
    assert inicial("IR 2026") == "IR"
    assert pedido_de_demanda("Deixa uma demanda no Natal: ideias de presente para o Pedro, até R$ 150.") == (
        "Natal",
        "ideias de presente para o Pedro, até R$ 150.",
    )
    assert pedido_de_demanda("Alice, deixe uma demanda em Thor: remarcar o retorno") == ("Thor", "remarcar o retorno")
    assert pedido_de_demanda("o que é uma demanda?") is None
    assert ler_json('lixo {"a": 1} fim') == {"a": 1}
    assert ler_json("sem json") is None


# ------------------------------------------------------------------ demandas e relatórios


def test_demanda_roda_em_segundo_plano_e_entrega_relatorio(ctx):
    c, n, _ = ctx
    f = c.post("/api/frentes", json={"nome": "Natal 2026", "para_que_serve": "Almoço de Natal e presentes"}).json()
    assert f["cor"] == "laranja" and f["inicial"] == "N" and f["status"] == "ativa"
    d = c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "Ideias de presente para o Pedro", "prazo": "23/12"})
    assert d.status_code == 201 and d.json()["status"] == "na_fila" and d.json()["origem"] == "voce"
    n.trabalhador.rodar_pendentes()
    det = c.get(f"/api/frentes/{f['id']}").json()
    rel = det["relatorios"][0]
    assert rel["titulo"] == "Ideias de presente para o Pedro" and rel["novo"] is True
    assert rel["conteudo"]["itens"][0]["preco"] == "R$ 139"
    assert det["contagens"]["relatorios_novos"] == 1
    assert [e["tipo"] for e in det["esperam_voce"]] == ["relatorio"]
    assert any("Ficou pronto" in e["texto"] for e in det["desde_visita"]["eventos"])
    # ler marca como lido; a demanda concluída sai da lista principal
    full = c.get(f"/api/frentes/relatorios/{rel['id']}").json()
    assert full["pedido"] == "Ideias de presente para o Pedro" and full["frente"]["nome"] == "Natal 2026"
    c.post(f"/api/frentes/relatorios/{rel['id']}/lido")
    det = c.get(f"/api/frentes/{f['id']}").json()
    assert det["demandas"] == [] and det["concluidas"] == 1 and det["esperam_voce"] == []
    # visita: o "desde a sua última visita" zera
    c.post(f"/api/frentes/{f['id']}/visita")
    assert c.get(f"/api/frentes/{f['id']}").json()["desde_visita"]["eventos"] == []


def test_me_avisar_quando_terminar_manda_aviso_ao_celular(ctx):
    c, n, falso = ctx
    f = c.post("/api/frentes", json={"nome": "Natal 2026"}).json()
    avisos = lambda: [a for a in n.aprovacoes.avisos() if a["caminho"] == f"frentes/{f['id']}"]  # noqa: E731
    c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "Ideias de presente", "avisar": False})
    n.trabalhador.rodar_pendentes()
    assert avisos() == []  # ele desmarcou: nada
    c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "Ideias de presente para o Pedro"})
    n.trabalhador.rodar_pendentes()
    assert [(a["titulo"], a["texto"]) for a in avisos()] == [
        ("Natal 2026: relatório pronto", "Ideias de presente para o Pedro")
    ]
    c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "Lista do pavê. PERGUNTE"})
    n.trabalhador.rodar_pendentes()
    assert avisos()[-1]["titulo"] == "Natal 2026: a Alice tem uma pergunta"
    assert avisos()[-1]["texto"] == "Dobro ou faço uma e meia?"

    def quebra(prompt, sistema):
        raise RuntimeError("claude fora do ar")

    falso._resposta = quebra
    c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "Comparar jabuticaba"})
    n.trabalhador.rodar_pendentes()
    assert avisos()[-1]["titulo"] == "Natal 2026: a demanda parou com um erro"
    # parar ele mesmo não avisa
    d = c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "Outra coisa"}).json()

    def para_no_meio(prompt, sistema):
        n.frentes.parar_demanda(d["id"])
        return roteiro(prompt, sistema)

    antes = len(avisos())
    falso._resposta = para_no_meio
    n.trabalhador.rodar_pendentes()
    assert len(avisos()) == antes


def test_ajuste_fica_por_cima_e_o_antigo_vai_para_o_historico(ctx):
    c, n, _ = ctx
    f = c.post("/api/frentes", json={"nome": "Natal 2026"}).json()
    c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "Ideias de presente"})
    n.trabalhador.rodar_pendentes()
    r1 = c.get(f"/api/frentes/{f['id']}/relatorios").json()[0]
    assert (
        c.post(f"/api/frentes/relatorios/{r1['id']}/ajuste", json={"texto": "Só até R$ 100"}).json()["status"]
        == "na_fila"
    )
    n.trabalhador.rodar_pendentes()
    rels = c.get(f"/api/frentes/{f['id']}/relatorios").json()
    assert len(rels) == 1 and rels[0]["id"] != r1["id"]
    novo = c.get(f"/api/frentes/relatorios/{rels[0]['id']}").json()
    assert [h["id"] for h in novo["historico"]] == [r1["id"]] and novo["historico"][0]["ajuste"] == "Só até R$ 100"
    assert "Só até R$ 100" in n.trabalhador.prompt_demanda(n.frentes.demanda(novo["demanda_id"]))


def test_demanda_que_para_numa_pergunta_com_botoes(ctx):
    c, n, _ = ctx
    f = c.post("/api/frentes", json={"nome": "Natal 2026"}).json()
    d = c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "Lista do pavê. PERGUNTE"}).json()
    n.trabalhador.rodar_pendentes()
    d = n.frentes.demanda(d["id"])
    assert d["status"] == "pergunta" and d["pergunta"]["opcoes"] == ["Dobrar", "Uma e meia"]
    assert c.post(f"/api/frentes/demandas/{d['id']}/responder", json={"opcao": "Outra"}).status_code == 422
    c.post(f"/api/frentes/demandas/{d['id']}/responder", json={"opcao": "Dobrar"})
    n.trabalhador.rodar_pendentes()
    assert n.frentes.demanda(d["id"])["status"] == "concluida"


def test_parar_no_meio_nao_entrega_relatorio(ctx):
    c, n, falso = ctx
    f = c.post("/api/frentes", json={"nome": "Natal 2026"}).json()
    d = c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "Comparar jabuticaba"}).json()

    def para_no_meio(prompt, sistema):
        n.frentes.parar_demanda(d["id"])
        return roteiro(prompt, sistema)

    falso._resposta = para_no_meio
    n.trabalhador.rodar_pendentes()
    assert n.frentes.demanda(d["id"])["status"] == "parada"
    assert n.frentes.relatorios(f["id"]) == []


def test_alice_so_propoe_e_nada_roda_sem_o_sim(ctx):
    c, n, falso = ctx
    f = c.post("/api/frentes", json={"nome": "Natal 2026", "para_que_serve": "almoço de Natal"}).json()
    cid = c.post("/api/conversas").json()["id"]
    c.post(f"/api/frentes/{f['id']}/chats", json={"conversa_id": cid})
    falar(c, cid, "A Marina confirmou 14 pessoas no almoço de Natal.")
    n.trabalhador.rodar_pendentes()
    det = c.get(f"/api/frentes/{f['id']}").json()
    assert det["resumo"].startswith("Almoço na Marina")
    prop = [x for x in det["demandas"] if x["status"] == "proposta"]
    assert len(prop) == 1 and prop[0]["origem"] == "alice"
    assert [o["rotulo"] for o in prop[0]["opcoes"]] == ["Aprovar, dobrando", "Aprovar, uma e meia"]
    chamadas = len(falso.chamadas)
    n.trabalhador.rodar_pendentes()
    assert len(falso.chamadas) == chamadas  # proposta parada: nada rodou
    assert {"tipo": "proposta_demanda"}.items() <= c.get("/api/frentes/pendencias").json()[0].items()
    d = c.post(f"/api/frentes/demandas/{prop[0]['id']}/aprovar", json={"opcao": "1"}).json()
    assert d["status"] == "na_fila" and d["texto"].endswith("Escolha do Felipe: Aprovar, uma e meia")
    assert c.post(f"/api/frentes/demandas/{d['id']}/recusar").status_code == 409


# ------------------------------------------------------------------ situação


def test_pausada_bloqueia_demandas_novas_mas_a_que_roda_termina(ctx):
    c, n, _ = ctx
    f = c.post("/api/frentes", json={"nome": "Natal 2026"}).json()
    rodando = n.frentes.deixar_demanda(f["id"], "Comparar jabuticaba")
    esperando = n.frentes.deixar_demanda(f["id"], "Lista de compras")
    assert n.frentes.proxima_na_fila()["id"] == rodando["id"]
    assert c.post(f"/api/frentes/{f['id']}/situacao", json={"status": "pausada"}).json()["status"] == "pausada"
    assert c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "x"}).status_code == 409
    assert n.frentes.demanda(esperando["id"])["status"] == "parada"
    n.trabalhador.executar(n.frentes.demanda(rodando["id"]))
    assert n.frentes.demanda(rodando["id"])["status"] == "concluida"
    assert c.post(f"/api/frentes/{f['id']}/situacao", json={"status": "ativa"}).json()["status"] == "ativa"


def test_finalizar_pede_destino_das_tarefas_revoga_segredos_e_reabre(ctx):
    c, n, _ = ctx
    internet = c.post("/api/frentes", json={"nome": "Troca da internet"}).json()
    rotina = c.post("/api/frentes", json={"nome": "Rotina"}).json()
    t = c.post(
        f"/api/frentes/{internet['id']}/tarefas", json={"titulo": "Cancelar o plano antigo", "quando": "29/12 às 10h"}
    ).json()
    n.frentes.conceder(internet["id"], "login-operadora")
    fin = c.get(f"/api/frentes/{internet['id']}/finalizacao").json()
    assert fin["segredos"] == ["login-operadora"] and fin["tarefas"][0]["id"] == t["id"]
    corpo = {"relatorio": {"aconteceu": "Trocou para 500 mega.", "lembrar": "Fidelidade até 12/2027.", "aberto": ""}}
    assert c.post(f"/api/frentes/{internet['id']}/finalizar", json=corpo).status_code == 409  # tarefa sem destino
    corpo["destinos"] = {t["id"]: rotina["id"]}
    f = c.post(f"/api/frentes/{internet['id']}/finalizar", json=corpo).json()
    assert f["status"] == "finalizada" and f["relatorio_final_id"]
    assert n.frentes.tarefas(rotina["id"])[0]["titulo"] == "Cancelar o plano antigo"
    assert n.frentes.concessoes(internet["id"]) == []
    assert not n.frentes.pode_usar_segredo(internet["id"], "login-operadora")
    final = c.get(f"/api/frentes/relatorios/{f['relatorio_final_id']}").json()
    assert final["tipo"] == "final" and final["conteudo"]["lembrar"] == "Fidelidade até 12/2027."
    lista = c.get("/api/frentes").json()["frentes"]
    assert [x["status"] for x in lista] == ["ativa", "finalizada"]
    assert c.post(f"/api/frentes/{internet['id']}/demandas", json={"texto": "x"}).status_code == 409
    # reabrir: tudo volta como estava
    c.post(f"/api/frentes/{internet['id']}/situacao", json={"status": "ativa"})
    assert n.frentes.concessoes(internet["id"]) == ["login-operadora"]


# ------------------------------------------------------------------ chats, trechos e conversa


def test_pedido_de_demanda_na_conversa_nao_gasta_modelo(ctx):
    c, n, falso = ctx
    f = c.post("/api/frentes", json={"nome": "Natal 2026"}).json()
    cid = c.post("/api/conversas").json()["id"]
    texto = falar(c, cid, "Deixa uma demanda no Natal: ideias de presente para o Pedro, até R$ 150. Sem pressa.")
    assert "Deixei na frente Natal 2026" in texto
    assert falso.chamadas == []
    conv = c.get(f"/api/frentes/conversa/{cid}").json()
    assert conv["alimenta"][0]["nome"] == "Natal 2026" and conv["alimenta"][0]["trechos"] == 1
    (cartao,) = conv["demandas"].values()
    assert cartao["texto"].startswith("ideias de presente") and cartao["status"] == "na_fila"
    assert [m["papel"] for m in c.get(f"/api/conversas/{cid}/mensagens").json()] == ["felipe", "alice"]
    # frente pausada: avisa e não cria
    c.post(f"/api/frentes/{f['id']}/situacao", json={"status": "pausada"})
    assert "está pausada" in falar(c, cid, "Deixa uma demanda no Natal: outra coisa")
    assert "Não achei" in falar(c, cid, "Deixa uma demanda em Viagem: algo")


def test_chat_ligado_classifica_trechos_e_sugere_trocar_de_frente(ctx):
    c, n, _ = ctx
    natal = c.post("/api/frentes", json={"nome": "Natal 2026", "para_que_serve": "almoço de Natal e pavê"}).json()
    rotina = c.post(
        "/api/frentes", json={"nome": "Rotina", "para_que_serve": "contas da casa, conta de luz, portaria"}
    ).json()
    cid = c.post("/api/conversas").json()["id"]
    falar(c, cid, "Ajusta a lista do pavê para 14 pessoas.")
    assert c.get(f"/api/frentes/conversa/{cid}").json()["alimenta"] == []  # chat solto: nada entra sozinho
    c.post(f"/api/frentes/{natal['id']}/chats", json={"conversa_id": cid})
    falar(c, cid, "Ah, e a conta de luz chegou. Vence na segunda.")
    conv = c.get(f"/api/frentes/conversa/{cid}").json()
    assert conv["alimenta"][0]["trechos"] == 2
    (sug,) = conv["sugestoes"]
    assert sug["para"] == rotina["id"] and sug["tipo"] == "mover_trecho"
    c.post(f"/api/frentes/sugestoes/{sug['id']}/aceitar", json={})
    conv = c.get(f"/api/frentes/conversa/{cid}").json()
    assert {f["nome"]: f["trechos"] for f in conv["alimenta"]} == {"Natal 2026": 1, "Rotina": 1}
    msgs = c.get(f"/api/conversas/{cid}/mensagens").json()
    # trocar ou somar: ligar a resposta da Alice liga a mensagem dele que ela respondeu
    r = c.post(f"/api/frentes/{natal['id']}/trechos", json={"conversa_id": cid, "mensagem_id": msgs[-1]["id"]}).json()
    assert {f["nome"] for f in r["trechos"][str(msgs[-2]["id"])]} == {"Natal 2026", "Rotina"}
    r = c.request(
        "DELETE", f"/api/frentes/{natal['id']}/trechos", params={"conversa_id": cid, "mensagem_id": msgs[-2]["id"]}
    )
    assert [f["nome"] for f in r.json()["trechos"][str(msgs[-2]["id"])]] == ["Rotina"]
    mem = c.get(f"/api/frentes/{natal['id']}/memoria").json()
    assert [m["texto"] for m in mem] == ["Ajusta a lista do pavê para 14 pessoas."]


def test_sugestao_de_frente_nova_trecho_a_trecho(ctx):
    c, n, _ = ctx
    trechos = [
        {"episodio_id": f"ep{i}", "conversa_id": "c1", "mensagem_id": i, "chat": "Oficina do Rogério", "origem": "app",
         "quem": "Rogério", "em": "2026-12-16T08:12:00", "texto": t}
        for i, t in enumerate(["revisão dos 60 mil", "sexta às 8h", "fechado", "mecânico bom aqui perto?"], 1)
    ]  # fmt: skip
    (s,) = n.trabalhador.sugerir(trechos)
    assert [t["marcado"] for t in s["trechos"]] == [True, True, True, False]
    lista = c.get("/api/frentes").json()
    assert lista["sugestoes"][0]["titulo"] == "Criar a frente Carro"
    f = c.post(
        f"/api/frentes/sugestoes/{s['id']}/aceitar", json={"nome": "Carro", "cor": "azul", "trechos": ["ep1", "ep2"]}
    ).json()
    assert f["nome"] == "Carro" and f["cor"] == "azul" and n.frentes.contar_lembrancas(f["id"]) == 2
    assert c.post(f"/api/frentes/sugestoes/{s['id']}/aceitar", json={}).status_code == 409
    # a frente Carro já existe: os trechos novos viram sugestão de ligar a ela, não frente nova
    outros = [{**t, "episodio_id": "x" + t["episodio_id"]} for t in trechos]
    (lig,) = n.trabalhador.sugerir(outros)
    assert (
        lig["tipo"] == "mover_trecho"
        and lig["para_nome"] == "Carro"
        and lig["episodio_ids"] == ["xep1", "xep2", "xep3"]
    )
    assert c.get("/api/frentes").json()["sugestoes"] == []
    # recusar com "não sugerir de novo": o mesmo assunto não volta
    n.frentes.editar(f["id"], nome="Carro velho")
    mais = [{**t, "episodio_id": "y" + t["episodio_id"]} for t in trechos]
    (s2,) = n.trabalhador.sugerir(mais)
    c.post(f"/api/frentes/sugestoes/{s2['id']}/recusar", json={"nao_sugerir": True})
    ainda = [{**t, "episodio_id": "z" + t["episodio_id"]} for t in trechos]
    assert n.trabalhador.sugerir(ainda) == []


def test_guardar_resumo_na_memoria_da_frente(ctx):
    c, n, _ = ctx
    f = c.post("/api/frentes", json={"nome": "Natal 2026"}).json()
    c.post(f"/api/frentes/{f['id']}/demandas", json={"texto": "Ideias de presente"})
    n.trabalhador.rodar_pendentes()
    rid = c.get(f"/api/frentes/{f['id']}/relatorios").json()[0]["id"]
    r = c.post(f"/api/frentes/relatorios/{rid}/guardar").json()
    ep = n.memoria.ver_fonte(r["guardado_episodio"])
    assert "Achei três ideias" in ep["texto"]
    assert c.get(f"/api/frentes/{f['id']}").json()["memoria"]["lembrancas"] == 1
    c.post(f"/api/frentes/relatorios/{rid}/arquivar")
    assert c.get(f"/api/frentes/{f['id']}/relatorios").json() == []
    assert len(c.get(f"/api/frentes/{f['id']}/relatorios", params={"arquivados": True}).json()) == 1


# ------------------------------------------------------------------ peso na memória


def _itens(*ids):
    return [{"episodio_id": i} for i in ids]


def test_peso_de_finalizada_so_reordena_e_volta_quando_citada(tmp_path):
    fr = Frentes(tmp_path / "f.db")
    ir = fr.criar("Imposto de renda 2026")
    natal = fr.criar("Natal 2026")
    fr.ligar_trecho(ir["id"], "e-ir")
    fr.ligar_trecho(natal["id"], "e-natal")
    fr.finalizar(ir["id"], {"aconteceu": "Entregue."})
    desligado = PesoDasFrentes(fr)  # padrão: 1.0, desligado até medir
    assert desligado.reordenar("quando sai a restituição?", _itens("e-ir", "e-natal")) == _itens("e-ir", "e-natal")
    p = PesoDasFrentes(fr, 0.3)
    assert p.reordenar("quando sai a restituição?", _itens("e-ir", "e-natal", "e-solto")) == _itens(
        "e-natal", "e-solto", "e-ir"
    )
    # nunca esconde: os mesmos itens, só em outra ordem
    assert len(p.reordenar("x", _itens("e-ir"))) == 1
    # citou a frente: peso normal
    assert p.reordenar("e o imposto de renda 2026?", _itens("e-ir", "e-natal")) == _itens("e-ir", "e-natal")
    with pytest.raises(ValueError):
        PesoDasFrentes(fr, 0)
    fr.fechar()


def test_peso_vem_da_configuracao_e_entra_na_busca(tmp_path, monkeypatch):
    monkeypatch.setenv("ALICE_PESO_FRENTE_FINALIZADA", "0.4")
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso())
    a = n.memoria.registrar("A restituição do imposto caiu em julho.", origem="conversa", escopo="pessoal").id
    b = n.memoria.registrar("A restituição do vizinho atrasou.", origem="conversa", escopo="pessoal").id
    f = n.frentes.criar("IR")
    n.frentes.ligar_trecho(f["id"], a)
    antes = [i["episodio_id"] for i in n.busca.buscar("restituição imposto").itens]
    n.frentes.finalizar(f["id"], {"aconteceu": "ok"})
    depois = [i["episodio_id"] for i in n.busca.buscar("restituição imposto").itens]
    assert sorted(antes) == sorted(depois) == sorted([a, b])
    assert depois[-1] == a
    n.fechar()


# ------------------------------------------------------------------ API e relay


def test_erros_da_api(ctx):
    c, _, _ = ctx
    assert c.get("/api/frentes/nada").status_code == 404
    assert c.post("/api/frentes", json={"nome": ""}).status_code == 422
    assert c.post("/api/frentes", json={"nome": "X", "cor": "roxo"}).status_code == 422
    assert c.post("/api/frentes/demandas/nada/aprovar", json={}).status_code == 404
    f = c.post("/api/frentes", json={"nome": "X"}).json()
    assert c.post(f"/api/frentes/{f['id']}/situacao", json={"status": "finalizada"}).status_code == 422


def test_rotas_das_frentes_passam_pelo_relay():
    for caminho in (
        "/api/frentes",
        "/api/frentes/abc",
        "/api/frentes/abc/demandas",
        "/api/frentes/relatorios/r1/ajuste",
        "/api/frentes/conversa/c1",
    ):
        assert proxy.validar({"metodo": "GET", "caminho": caminho}).caminho == caminho
    with pytest.raises(proxy.PedidoInvalido):
        proxy.validar({"metodo": "GET", "caminho": "/api/frentes/a/b/c/d"})


def test_proibido_e_valueerror():
    assert issubclass(Proibido, ValueError)


def test_trechos_soltos_viram_sugestao_depois_de_alguns(ctx):
    c, n, _ = ctx
    n.trabalhador.soltos_para_sugerir = 3
    cid = c.post("/api/conversas").json()["id"]
    for t in ("A revisão dos 60 mil fica R$ 780.", "Marquei sexta às 8h na oficina.", "Quando vence o IPVA?"):
        falar(c, cid, t)
    n.trabalhador.rodar_pendentes()
    (s,) = c.get("/api/frentes").json()["sugestoes"]
    assert s["nome"] == "Carro" and [t["quem"] for t in s["trechos"]] == ["Você"] * 3
    n.trabalhador.rodar_pendentes()  # os mesmos trechos não pedem sugestão de novo
    assert len(c.get("/api/frentes").json()["sugestoes"]) == 1


# ------------------------------------------------------------------ sugestão repetida (1º teste pelo celular, 20/12)

FOLGA = [
    "Vou pedir a folga do dia 31 pro chefe.",
    "Compenso as horas da folga em janeiro, 1h a mais por dia.",
    "Me lembra dia 30 de confirmar a folga do dia 31.",
    "Quanto custa trocar o pneu do Corsa?",
    "Pneu aro 14 ou 15 pro Corsa 2013?",
    "Achei pneu por R$ 320 na loja do centro.",
]


def _trechos(textos, prefixo="f"):
    return [
        {"episodio_id": f"{prefixo}{i}", "conversa_id": "c1", "mensagem_id": i, "chat": "Folga", "origem": "app",
         "quem": "Você", "em": "2026-12-19T22:00:00", "texto": t}
        for i, t in enumerate(textos, 1)
    ]  # fmt: skip


def _modelo(falso, *sugestoes):
    """Troca o que o modelo responde quando pedem sugestão de frente nova."""
    falso._resposta = lambda _p, sistema: (
        json.dumps({"sugestoes": list(sugestoes)}) if "frente nova" in sistema else "certo"
    )


ANO_NOVO = {"nome": "Folga do ano novo", "motivo": "Folga do dia 31 em 3 trechos.", "trechos": [1, 2, 3]}
FIM_DE_ANO = {"nome": "Folga de fim de ano", "motivo": "Folga do dia 31 e horas.", "trechos": [1, 2], "incertos": [3]}


def test_mesma_frente_com_outro_nome_nao_vira_segunda_sugestao(ctx):
    c, n, falso = ctx
    trechos = _trechos(FOLGA[:3])
    _modelo(falso, ANO_NOVO)
    (s,) = n.trabalhador.sugerir(trechos)
    # o núcleo reinicia (ou chegam mais trechos soltos) e o modelo dá outro nome para o mesmo assunto
    _modelo(falso, FIM_DE_ANO)
    assert n.trabalhador.sugerir(trechos) == []
    assert [x["nome"] for x in c.get("/api/frentes").json()["sugestoes"]] == ["Folga do ano novo"]
    assert n.frentes.nomes_sugeridos() == ["Folga do ano novo"]
    # direto no Frentes também (o modelo pode mandar as duas na mesma resposta)
    assert n.frentes.sugerir_frente("Folga de fim de ano", motivo="", trechos=trechos[:2]) is None
    assert s["id"] == c.get("/api/frentes").json()["sugestoes"][0]["id"]


def test_duas_sugestoes_iguais_na_mesma_resposta_viram_uma(ctx):
    c, n, falso = ctx
    _modelo(falso, ANO_NOVO, FIM_DE_ANO)
    assert [s["nome"] for s in n.trabalhador.sugerir(_trechos(FOLGA[:3]))] == ["Folga do ano novo"]
    assert len(c.get("/api/frentes").json()["sugestoes"]) == 1


@pytest.mark.parametrize("acao", ["adiar", "recusar"])
def test_agora_nao_ou_recusada_nao_volta_com_outro_nome(ctx, acao):
    c, n, falso = ctx
    trechos = _trechos(FOLGA[:3])
    _modelo(falso, ANO_NOVO)
    (s,) = n.trabalhador.sugerir(trechos)
    c.post(f"/api/frentes/sugestoes/{s['id']}/{acao}", json={})
    _modelo(falso, FIM_DE_ANO)
    assert n.trabalhador.sugerir(trechos) == []
    assert c.get("/api/frentes").json()["sugestoes"] == []
    # trechos novos do mesmo assunto ficam guardados nela, que continua fora da lista
    mais = _trechos(["Confirmei a folga do 31 com o chefe."], "n")
    s = n.frentes.sugerir_frente("Folga do ano novo", motivo="", trechos=mais)
    assert s["status"] == ("adiada" if acao == "adiar" else "recusada") and len(s["trechos"]) == 4
    assert c.get("/api/frentes").json()["sugestoes"] == []


def test_trechos_novos_do_mesmo_assunto_entram_na_sugestao_que_ja_existe(ctx):
    c, n, falso = ctx
    _modelo(falso, ANO_NOVO)
    (s,) = n.trabalhador.sugerir(_trechos(FOLGA[:3]))
    # chegam trechos novos da folga; o modelo usa o nome da sugestão que já existe
    novos = _trechos(["Confirmei a folga do 31 com o chefe.", "A compensação começa dia 5."], "n")
    _modelo(falso, {"nome": "Folga do ano novo", "motivo": "Mais sobre a folga.", "trechos": [1, 2]})
    (cresceu,) = n.trabalhador.sugerir(novos + _trechos(["Bom dia"], "b"))
    assert cresceu["id"] == s["id"] and [t["episodio_id"] for t in cresceu["trechos"]] == ["f1", "f2", "f3", "n1", "n2"]
    assert len(c.get("/api/frentes").json()["sugestoes"]) == 1
    # outro nome, mas metade ou mais dos trechos já está nela: entra nela também
    extra = _trechos(["Falta só o chefe assinar a folga."], "x")
    t = n.frentes.sugerir_frente("Folga de fim de ano", motivo="", trechos=extra + novos)
    assert t["id"] == s["id"] and len(t["trechos"]) == 6
    # ao aceitar, a frente nasce com tudo
    f = c.post(f"/api/frentes/sugestoes/{s['id']}/aceitar", json={}).json()
    assert f["nome"] == "Folga do ano novo" and n.frentes.contar_lembrancas(f["id"]) == 6


def test_trechos_soltos_de_uma_frente_que_ja_existe_viram_sugestao_de_ligar(ctx):
    c, n, falso = ctx
    trechos = _trechos(FOLGA[:3])
    f = n.frentes.criar("Folga")
    for t in trechos[:2]:
        n.frentes.ligar_trecho(f["id"], t["episodio_id"], conversa_id="c1", mensagem_id=t["mensagem_id"])
    # outro nome, mas 2 dos 3 trechos já estão na frente Folga: o terceiro é sugerido para ela
    lig = n.frentes.sugerir_frente("Folga de fim de ano", motivo="Também é da folga.", trechos=trechos)
    assert lig["tipo"] == "mover_trecho" and lig["para"] == f["id"] and lig["episodio_ids"] == ["f3"]
    assert c.get("/api/frentes").json()["sugestoes"] == []
    assert n.frentes.sugerir_frente("Folga de fim de ano", motivo="", trechos=trechos) is None  # já sugerido
    # aparece na conversa (o cartão "Ligar à frente") e, aceito, o trecho solto entra na frente
    assert [x["id"] for x in n.frentes.sugestoes(tipo="mover_trecho", conversa_id="c1")] == [lig["id"]]
    c.post(f"/api/frentes/sugestoes/{lig['id']}/aceitar", json={})
    assert n.frentes.contar_lembrancas(f["id"]) == 3


def test_assunto_novo_com_um_trecho_repetido_segue_sem_ele(ctx):
    _, n, falso = ctx
    trechos = _trechos(FOLGA)
    _modelo(falso, ANO_NOVO)
    n.trabalhador.sugerir(trechos[:3])
    # o pneu é outro assunto; o modelo pôs junto um trecho da folga, que sai da sugestão nova
    s = n.frentes.sugerir_frente("Pneu do Corsa", motivo="", trechos=[{**t, "marcado": True} for t in trechos[2:]])
    assert s is not None and [t["episodio_id"] for t in s["trechos"]] == ["f4", "f5", "f6"]
    # e o trabalhador já nem manda ao modelo o que está numa sugestão esperando resposta
    vistos = []
    falso._resposta = lambda p, _s: vistos.append(p) or json.dumps({"sugestoes": []})
    n.trabalhador.sugerir(trechos + _trechos(["outro", "mais um", "e outro"], "g"))
    enviados = vistos[0].split("<trechos>")[1]
    assert "dia 31" not in enviados and "pneu" not in enviados.lower() and "mais um" in enviados
    assert "Folga do ano novo" in vistos[0] and "Pneu do Corsa" in vistos[0]
