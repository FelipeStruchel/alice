"""O que a Alice sabe: listar, procurar, corrigir, voltar e esquecer de verdade."""

import threading
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo
from alice.whatsapp import WorkerFalso
from alice_no import proxy

RACAO = "A ração do Thor é a de cordeiro. A de frango faz mal para ele."


@pytest.fixture
def ctx(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("Anotado."), llm_sintese=ProvedorFalso("ok"))
    worker = WorkerFalso()
    n.ligar_whatsapp(worker, tmp_path)
    c = TestClient(criar_app(n, whatsapp_em_fundo=False), base_url="http://localhost:8766")
    yield c, n, worker
    n.fechar()


def contar(n, texto, cid=None):
    cid = cid or n.conversas.criar()["id"]
    list(n.responder(cid, texto))
    return cid


def chegar(n, worker, texto, *, conversa="festa", nome="Festa da Bia", autor="Marina", grupo=True, **kw):
    if n.whatsapp.conversa(conversa) is None:
        worker.chegar(conversa, "oi", nome=nome, autor=autor, grupo=grupo)
        n.whatsapp.sincronizar()
        n.whatsapp.configurar(conversa, memoria=True)
    worker.chegar(conversa, texto, nome=nome, autor=autor, grupo=grupo, **kw)
    n.whatsapp.sincronizar()


def lista(c, **f):
    return c.get("/api/sabe", params=f).json()


def unica(c, trecho):
    [x] = [x for x in lista(c)["linhas"] if trecho in x.get("texto", "")]
    return x


# ---------------------------------------------------------------- listar


def test_lista_com_origem_e_sem_o_que_nao_conta_nada(ctx):
    c, n, _ = ctx
    cid = contar(n, RACAO)
    contar(n, "Bom dia! Tudo bem?", cid)
    d = lista(c)
    assert d["total"] == d["tudo"] == 1 and d["vazias"] == 1 and d["proxima"] is None
    [x] = d["linhas"]
    assert x["texto"] == RACAO and x["quem"] == "felipe" and x["de"] == "conversas"
    assert x["conversa"]["id"] == cid and x["conversa"]["titulo"] == RACAO[:60]
    assert [v["texto"] for v in c.get("/api/sabe/vazias").json()] == ["Bom dia! Tudo bem?"]


def test_whatsapp_agrupado_por_conversa_e_dia(ctx):
    c, n, worker = ctx
    ontem = datetime.now(UTC) - timedelta(days=1)
    chegar(n, worker, "A gente leva os salgados", em=ontem)
    chegar(n, worker, "O salão está reservado das 17h às 22h")
    chegar(n, worker, "Eu levo a caixa de som", autor="Rafa")
    chegar(n, worker, "ok")
    contar(n, RACAO)
    d = lista(c)
    assert d["total"] == 4 and d["whatsapp"] == {
        "mensagens": 3,
        "conversas": 1,
        "pausado": False,
        "pausado_desde": None,
    }
    assert [x["tipo"] for x in d["linhas"]] == ["lembranca", "whatsapp", "lembranca"]
    bloco = d["linhas"][1]
    assert bloco["n"] == 2 and bloco["conversa"] == {"id": "festa", "nome": "Grupo Festa da Bia"}
    assert bloco["inicio"] <= bloco["fim"]
    assert d["linhas"][2]["whatsapp"]["nome"] == "Grupo Festa da Bia"  # uma mensagem só no dia: linha comum
    msgs = c.get("/api/sabe/dia", params={"conversa": "festa", "dia": bloco["dia"]}).json()
    assert [m["quem"] for m in msgs] == ["Marina", "Rafa"]  # na ordem em que chegaram, sem o "ok"


def test_paginas_nao_repetem_nem_pulam(ctx):
    c, n, _ = ctx
    base = datetime(2026, 11, 1, 12, tzinfo=UTC)
    for i in range(25):
        n.memoria.registrar(
            f"Comprei o item número {i} da lista",
            origem="conversa",
            escopo="pessoal",
            ocorreu_em=base + timedelta(days=i),
        )
    vistos, antes = [], ""
    while True:
        d = lista(c, limite=10, antes=antes)
        vistos += [x["id"] for x in d["linhas"]]
        if not d["proxima"]:
            break
        antes = d["proxima"]
    assert len(vistos) == len(set(vistos)) == 25
    d = lista(c, limite=3, com=vistos[20])  # quem chega pela nota de uma conversa já encontra a linha na tela
    assert vistos[20] in [x["id"] for x in d["linhas"]] and d["alvo"]["id"] == vistos[20]


def test_filtros_e_contagens(ctx):
    c, n, worker = ctx
    chegar(n, worker, "O salão está reservado das 17h às 22h")
    chegar(n, worker, "Levo o som", autor="Rafa")
    cid = contar(n, RACAO)
    f = n.frentes.criar("Thor")
    eid = n.conversas.mensagens(cid)[0]["episodio_id"]
    n.frentes.ligar_trecho(f["id"], eid, conversa_id=cid, mensagem_id=1)
    o = c.get("/api/sabe/filtros").json()
    assert o["de"]["todos"] == 3 and {t["id"]: t["n"] for t in o["de"]["tipos"]} == {"conversas": 1, "whatsapp": 2}
    assert o["de"]["whatsapp"] == [{"id": "festa", "nome": "Grupo Festa da Bia", "n": 2}]
    assert o["quem"] == [{"id": "felipe", "n": 1}, {"id": "Marina", "n": 1}, {"id": "Rafa", "n": 1}]
    assert o["frentes"] == [{"id": f["id"], "nome": "Thor", "n": 1}] and o["sem_frente"] == 2
    assert lista(c, de="whatsapp:festa")["total"] == 2 and lista(c, quem="Rafa")["total"] == 1
    assert lista(c, frente=f["id"])["linhas"][0]["frentes"][0]["nome"] == "Thor"
    assert lista(c, frente="nenhuma")["total"] == 2
    # os outros filtros valem na conta: com "Rafa" ligado, De onde veio só tem o WhatsApp dele
    o = c.get("/api/sabe/filtros", params={"quem": "Rafa"}).json()
    assert o["de"]["todos"] == 1 and sum(p["n"] for p in o["quem"]) == 3
    amanha = (datetime.now().astimezone() + timedelta(days=1)).date().isoformat()
    assert lista(c, desde=amanha)["total"] == 0
    assert c.get("/api/sabe", params={"desde": "ontem"}).status_code == 422
    assert c.get(f"/api/frentes/{f['id']}").json()["memoria"] == {"lembrancas": 1}


def test_procurar_com_filtro_e_nome_curto(ctx):
    c, n, worker = ctx
    chegar(n, worker, "A Ana leva o bolo no sábado")
    contar(n, "A Ana viaja comigo em janeiro")
    r = c.get("/api/sabe/procurar", params={"q": "Ana"}).json()
    assert len(r["itens"]) == 2 and r["so_palavras"] is True and r["cortou"] is False
    r = c.get("/api/sabe/procurar", params={"q": "Ana", "de": "whatsapp"}).json()
    assert [x["quem"] for x in r["itens"]] == ["Marina"]
    assert c.get("/api/sabe/procurar", params={"q": "seguro do carro"}).json()["itens"] == []


def test_aberta_mostra_o_que_foi_dito_em_volta_e_onde_foi_usada(ctx):
    c, n, _ = ctx
    cid = contar(n, "Vou no mercado hoje mais tarde")
    contar(n, RACAO, cid)
    n.llm._resposta = "A ração é [[a de cordeiro, e a de frango faz mal ao Thor]]."
    outra = contar(n, "Qual ração eu compro para o Thor?")
    v = c.get(f"/api/sabe/lembrancas/{unica(c, 'cordeiro')['id']}").json()
    assert [(m["quem"], m["esta"]) for m in v["em_volta"]] == [("alice", False), ("felipe", True), ("alice", False)]
    assert v["usos"]["respostas"] == 1 and v["usos"]["ultima"]["conversa_id"] == outra
    assert v["antiga"] is None
    assert c.get("/api/sabe/lembrancas/ep_nada").status_code == 404


def test_conversa_apagada_deixa_a_lembranca_sem_ter_para_onde_ir(ctx):
    c, n, _ = ctx
    cid = contar(n, "O carro só pega com a chave reserva.")
    c.delete(f"/api/conversas/{cid}")
    assert unica(c, "chave reserva")["conversa"] is None


# ---------------------------------------------------------------- corrigir


def test_corrigir_vale_na_busca_e_na_resposta_e_da_para_voltar(ctx):
    c, n, _ = ctx
    contar(n, "O dentista é na quinta, às 15h.")
    velha = unica(c, "dentista")
    r = c.post(f"/api/sabe/lembrancas/{velha['id']}/corrigir", json={"texto": "O dentista mudou para sexta, às 16h."})
    nova = r.json()["lembranca"]
    assert r.json()["tirou_segredo"] is False and nova["corrigida_em"] and nova["em"] == velha["em"]
    assert nova["conversa"] == velha["conversa"]  # a origem continua sendo onde ele contou
    assert [x["texto"] for x in n.lembrancas("dentista")] == ["O dentista mudou para sexta, às 16h."]
    contar(n, "Quando é o dentista?")
    prompt = n.llm.chamadas[-1]["prompt"]
    assert "sexta, às 16h" in prompt and "corrigida em" in prompt and "às 15h" not in prompt
    v = c.get(f"/api/sabe/lembrancas/{velha['id']}").json()  # o id antigo leva à que vale
    assert v["id"] == nova["id"] and v["antiga"]["texto"] == "O dentista é na quinta, às 15h."
    # corrigir de novo parte da que vale; a antiga não aceita mais
    assert c.post(f"/api/sabe/lembrancas/{velha['id']}/corrigir", json={"texto": "x y z"}).status_code == 409
    assert c.post(f"/api/sabe/lembrancas/{nova['id']}/corrigir", json={"texto": nova["texto"]}).status_code == 409
    d = c.post(f"/api/sabe/lembrancas/{nova['id']}/voltar").json()
    assert d["id"] == velha["id"] and d["corrigida_em"] is None
    assert [x["texto"] for x in n.lembrancas("dentista")] == ["O dentista é na quinta, às 15h."]
    assert n.memoria.repo.contar_episodios() == 2  # a pergunta também fica no log


def test_corrigir_duas_vezes_e_voltar_uma_de_cada_vez(ctx):
    c, n, _ = ctx
    contar(n, "Academia na segunda, às 7h.")
    ids = [unica(c, "Academia")["id"]]
    for t in ("Academia na terça, às 7h.", "Academia na quarta, às 7h."):
        ids.append(c.post(f"/api/sabe/lembrancas/{ids[-1]}/corrigir", json={"texto": t}).json()["lembranca"]["id"])
    assert lista(c)["total"] == 1 and unica(c, "quarta")
    assert c.post(f"/api/sabe/lembrancas/{ids[2]}/voltar").json()["id"] == ids[1]
    assert c.post(f"/api/sabe/lembrancas/{ids[1]}/voltar").json()["id"] == ids[0]
    assert c.post(f"/api/sabe/lembrancas/{ids[0]}/voltar").status_code == 409


def test_corrigir_mensagem_de_outra_pessoa_nao_muda_a_dela(ctx):
    c, n, worker = ctx
    chegar(n, worker, "A gente chega no sábado lá pelas 19h e leva os salgados")
    x = unica(c, "salgados")
    r = c.post(f"/api/sabe/lembrancas/{x['id']}/corrigir", json={"texto": "a Marina chega às 18h e leva os doces"})
    nova = r.json()["lembranca"]
    assert nova["quem"] == "Marina" and nova["whatsapp"]["id"] == "festa"
    assert n.memoria.ver_fonte(nova["id"])["autor"] == "felipe"  # é a anotação dele que vale
    assert n.whatsapp.mensagens("festa")[-1]["texto"].endswith("salgados")
    assert lista(c, quem="Marina")["total"] == 1


def test_corrigir_tira_segredo_e_avisa(ctx):
    c, n, _ = ctx
    contar(n, "O portão abre com a senha que está na geladeira")
    x = unica(c, "portão")
    r = c.post(f"/api/sabe/lembrancas/{x['id']}/corrigir", json={"texto": "A senha do portão é Portao#4471"}).json()
    assert r["tirou_segredo"] is True and "4471" not in r["lembranca"]["texto"]


def test_correcao_continua_na_frente_e_na_nota_da_conversa(ctx):
    c, n, _ = ctx
    cid = contar(n, "A vacina V10 do Thor vence em 10/01")
    f = n.frentes.criar("Thor")
    m = n.conversas.mensagens(cid)[0]
    n.frentes.ligar_trecho(f["id"], m["episodio_id"], conversa_id=cid, mensagem_id=m["id"])
    n.llm._resposta = "A V10 [[do Thor vence em 10/01]]."
    outra = contar(n, "Quando vence a vacina do Thor? Preciso marcar")
    nova = c.post(
        f"/api/sabe/lembrancas/{m['episodio_id']}/corrigir", json={"texto": "A vacina V10 do Thor vence em 20/01"}
    ).json()["lembranca"]
    assert [x["nome"] for x in nova["frentes"]] == ["Thor"]
    assert n.frentes.frentes_do_episodio([nova["id"]])[nova["id"]][0]["nome"] == "Thor"
    [nota] = c.get(f"/api/conversas/{outra}/mensagens").json()[-1]["lembrancas"]
    assert nota["episodio_id"] == nova["id"] and "20/01" in nota["texto"] and nota["corrigida_em"]
    assert c.get(f"/api/frentes/{f['id']}/memoria").json()[0]["texto"].endswith("20/01")


def test_parecidas_depois_de_corrigir_e_antes_de_esquecer(ctx):
    c, n, _ = ctx
    contar(n, "O dentista é na quinta, às 15h.")
    contar(n, "Quinta às 15h não posso, tenho dentista.")
    contar(n, RACAO)
    x = [x for x in lista(c)["linhas"] if x["texto"].startswith("O dentista")][0]
    assert [p["texto"][:6] for p in c.get(f"/api/sabe/lembrancas/{x['id']}/parecidas").json()] == ["Quinta"]
    nova = c.post(f"/api/sabe/lembrancas/{x['id']}/corrigir", json={"texto": "Consulta só em março"}).json()[
        "lembranca"
    ]
    url = f"/api/sabe/lembrancas/{nova['id']}/parecidas"
    assert [p["texto"][:6] for p in c.get(url, params={"da_antiga": True}).json()] == ["Quinta"]
    assert c.get(url).json() == []


def test_a_versao_antiga_sai_do_vetor_e_do_grafo(ctx):
    _, n, _ = ctx
    repo = n.memoria.repo
    a = n.memoria.registrar("Moro em Bauru", origem="conversa", escopo="pessoal").id
    b = n.memoria.registrar("Trabalho de casa", origem="conversa", escopo="pessoal").id
    repo.salvar_vetores("m", [(a, 1, b"\0\0\0\0"), (b, 1, b"\0\0\0\0")])
    repo.marcar_derivada(
        "g", janela_id="j", ref_motor="r", conversa="c", inicio="1", fim="2", caracteres=9, episodio_ids=[a, b]
    )
    assert repo.episodios_por_ref("g", ["r"]) == {"r": [a, b]}
    nova = n.memoria.corrigir(a, "Moro em Santos").id
    assert repo.assinatura_vetores("m")[0] == 1 and [p["id"] for p in repo.pendentes_vetor("m", 9)] == [nova]
    assert repo.salvar_vetores("m", [(a, 1, b"\0\0\0\0")]) == 0  # um cálculo atrasado não traz a antiga de volta
    assert repo.episodios_por_ref("g", ["r"]) == {}  # o fato do grafo podia ter saído da frase antiga
    assert [j["janela_id"] for j in repo.janelas_com_esquecidos("g")] == ["j"]
    assert a not in [p["id"] for p in repo.pendentes_derivacao("g")]
    n.memoria.voltar_a_antiga(nova)
    assert repo.episodios_por_ref("g", ["r"]) == {"r": [a, b]}


# ---------------------------------------------------------------- o modelo não pode continuar com a versão antiga


def test_sessao_do_modelo_recomeca_com_o_que_ainda_vale(ctx):
    c, n, _ = ctx
    apagadas = []
    n.llm.apagar_sessoes = apagadas.extend
    cid = contar(n, "O encanador bom é o Seu Nilton")
    contar(n, "A pia pinga desde domingo", cid)
    contar(n, "O portão novo é azul", cid)
    x = unica(c, "Nilton")
    c.post("/api/sabe/esquecer", json={"ids": [x["id"]]})
    y = unica(c, "domingo")
    c.post(f"/api/sabe/lembrancas/{y['id']}/corrigir", json={"texto": "A pia pinga desde sábado"})
    assert apagadas == ["sessao-falsa"]
    contar(n, "E agora, o que eu faço com ela?", cid)
    ultima = n.llm.chamadas[-1]
    assert ultima["sessao_id"] is None and "<conversa_ate_aqui>" in ultima["prompt"]
    assert "Nilton" not in ultima["prompt"] and "domingo" not in ultima["prompt"]
    assert "Pessoa: A pia pinga desde sábado" in ultima["prompt"] and "portão novo é azul" in ultima["prompt"]
    contar(n, "Certo, então chama alguém amanhã", cid)  # a sessão nova segue normalmente
    assert n.llm.chamadas[-1]["sessao_id"] == "sessao-falsa"
    assert "<conversa_ate_aqui>" not in n.llm.chamadas[-1]["prompt"]


def test_resposta_em_curso_nao_devolve_a_sessao_velha(ctx):
    c, n, _ = ctx
    contar(n, "O encanador bom é o Seu Nilton")
    cid = n.conversas.criar()["id"]
    fluxo = n.responder(cid, "Chama o encanador para amanhã cedo")
    for ev in fluxo:
        if ev.tipo == "texto":
            c.post("/api/sabe/esquecer", json={"ids": [unica(c, "Nilton")["id"]]})
            break
    list(fluxo)
    assert n.conversas.obter(cid)["sessao_llm"] is None


def test_apagar_sessoes_do_claude(tmp_path, monkeypatch):
    from alice.llm.claude_cli import ClaudeCLI

    sid = "3f0c6a52-9a0b-4c8e-8a51-0a6f4f7a1b11"
    pasta = tmp_path / "projects" / "-home-alice-cli"
    pasta.mkdir(parents=True)
    (pasta / f"{sid}.jsonl").write_text("{}")
    (pasta / "outra.jsonl").write_text("{}")
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(tmp_path))
    assert ClaudeCLI(db=tmp_path / "m.db").apagar_sessoes([sid, "../outra", "*"]) == 1
    assert [p.name for p in pasta.iterdir()] == ["outra.jsonl"]


# ---------------------------------------------------------------- esquecer


def test_esquecer_sai_de_tudo_e_a_mensagem_fica_se_ele_nao_marcar(ctx):
    c, n, _ = ctx
    cid = contar(n, RACAO)
    x = unica(c, "cordeiro")
    r = c.post("/api/sabe/esquecer", json={"ids": [x["id"]]}).json()
    assert r["terminou"] and r["feitas"] == 1 and r["faltaram"] == []
    assert lista(c)["total"] == 0 and n.lembrancas("ração do Thor") == []
    assert n.conversas.mensagens(cid)[0]["texto"] == RACAO
    assert c.post("/api/sabe/esquecer", json={"ids": [x["id"]]}).status_code == 404


def test_esquecer_apagando_tambem_na_conversa(ctx):
    c, n, _ = ctx
    cid = contar(n, RACAO)
    contar(n, "Compra o pão também, dois pacotes", cid)
    c.post("/api/sabe/esquecer", json={"ids": [unica(c, "cordeiro")["id"]], "na_conversa": True})
    msgs = c.get(f"/api/conversas/{cid}/mensagens").json()
    assert msgs[0]["apagada"] is True and msgs[0]["texto"] == "" and msgs[1]["texto"] == "Anotado."
    assert n.conversas.obter(cid)["titulo"] == "Compra o pão também, dois pacotes"  # o título era o texto dela
    cru = "".join(str(tuple(r)) for r in n.conversas._con.execute("SELECT * FROM mensagem").fetchall())
    assert "cordeiro" not in cru


def test_ultima_mensagem_apagada_nao_pode_ser_reenviada(ctx):
    c, n, _ = ctx
    cid = n.conversas.criar()["id"]
    reg = n.memoria.registrar("Marquei o pedreiro", origem="conversa", escopo="pessoal")
    n.conversas.adicionar(cid, "felipe", "Marquei o pedreiro", reg.id)
    c.post("/api/sabe/esquecer", json={"ids": [reg.id], "na_conversa": True})
    assert n.pode_reenviar(cid) is False
    assert c.get("/api/conversas").json()[0]["ultima"] == "Você apagou esta mensagem"


def test_esquecer_a_corrigida_leva_a_antiga_junto(ctx):
    c, n, _ = ctx
    contar(n, "O dentista é na quinta, às 15h.")
    velha = unica(c, "dentista")["id"]
    nova = c.post(f"/api/sabe/lembrancas/{velha}/corrigir", json={"texto": "O dentista é na sexta"}).json()
    c.post("/api/sabe/esquecer", json={"ids": [nova["lembranca"]["id"]]})
    assert lista(c)["total"] == 0 and n.memoria.ver_fonte(velha) is None
    assert n.memoria.repo.tem_tombstone(velha)


def test_esquecer_no_whatsapp_apaga_a_copia_e_nao_volta(ctx):
    c, n, worker = ctx
    chegar(n, worker, "O salão está reservado das 17h às 22h", id="m1")
    chegar(n, worker, "Levo o som", autor="Rafa", id="m2")
    f = n.frentes.criar("Festa")
    n.frentes.definir_trecho("m1", "festa", [f["id"]])
    [bloco] = lista(c)["linhas"]
    r = c.post("/api/sabe/previa", json={"blocos": [{"conversa": "festa", "dia": bloco["dia"]}]}).json()
    assert r["total"] == r["whatsapp"] == 2 and r["conversas"] == []
    c.post(
        "/api/sabe/esquecer",
        json={"blocos": [{"conversa": "festa", "dia": bloco["dia"]}], "filtro": {"quem": "Marina"}},
    )
    assert [m["texto"] for m in n.whatsapp.mensagens("festa")] == ["Levo o som"]
    assert n.frentes.do_trecho("m1") == []
    chegar(n, worker, "O salão está reservado das 17h às 22h", id="m1")  # o worker mandou de novo a mesma mensagem
    assert lista(c)["total"] == 1


def test_esquecer_sai_das_sugestoes_e_dos_pedidos(ctx):
    c, n, _ = ctx
    cid = contar(n, "A revisão do carro ficou em R$ 780")
    m = n.conversas.mensagens(cid)[0]
    trecho = {
        "episodio_id": m["episodio_id"],
        "conversa_id": cid,
        "mensagem_id": m["id"],
        "chat": "c",
        "texto": m["texto"],
    }
    n.frentes.sugerir_frente("Carro", motivo="você falou do carro", trechos=[trecho])
    p = n.aprovacoes.criar(
        "mensagem", texto="oi", destino="X", lembrancas=[{"episodio_id": m["episodio_id"], "texto": "a"}]
    )
    c.post("/api/sabe/esquecer", json={"ids": [m["episodio_id"]]})
    assert n.frentes.sugestoes() == [] and n.aprovacoes.obter(p["id"])["lembrancas"] == []


def test_esquecer_muitas_roda_sozinho_com_andamento(ctx):
    c, n, worker = ctx
    for i in range(60):
        chegar(n, worker, f"Combinamos o item {i} da festa", id=f"m{i}")
    contar(n, RACAO)
    esperando = []
    n.sabe.em_segundo_plano = esperando.append
    a = c.post("/api/sabe/esquecer", json={"tudo": True, "filtro": {"de": "whatsapp:festa"}}).json()
    assert a["total"] == 60 and a["terminou"] is False and a["feitas"] == 0
    t = threading.Thread(target=esperando[0])
    t.start()
    t.join()
    a = c.get(f"/api/sabe/esquecer/{a['id']}").json()
    assert a["terminou"] and a["feitas"] == 60 and lista(c)["total"] == 1
    assert c.get("/api/sabe/esquecer/nada").status_code == 404
    assert c.post("/api/sabe/esquecer", json={"tudo": True}).status_code == 422  # sem filtro, "todas" não existe


def test_parte_que_falha_continua_guardada(ctx, monkeypatch):
    c, n, worker = ctx
    for i in range(30):
        chegar(n, worker, f"Combinamos o item {i} da festa", id=f"m{i}")
    de_verdade, vezes = n.memoria.repo.esquecer, []

    def falha_na_segunda(ids, motivo, agora):
        vezes.append(1)
        if len(vezes) == 2:
            raise RuntimeError("banco ocupado")
        return de_verdade(ids, motivo, agora)

    monkeypatch.setattr(n.memoria.repo, "esquecer", falha_na_segunda)
    a = c.post("/api/sabe/esquecer", json={"tudo": True, "filtro": {"de": "whatsapp"}}).json()
    assert a["feitas"] == 25 and len(a["faltaram"]) == 5 and lista(c)["total"] == 5
    a = c.post("/api/sabe/esquecer", json={"ids": a["faltaram"]}).json()
    assert a["feitas"] == 5 and lista(c)["total"] == 0


def test_esquecer_as_que_nao_contam_nada(ctx):
    c, n, _ = ctx
    cid = contar(n, "oi")
    contar(n, "tudo bem?", cid)
    contar(n, RACAO, cid)
    assert c.post("/api/sabe/esquecer", json={"vazias": True}).json()["feitas"] == 2
    d = lista(c)
    assert d["vazias"] == 0 and d["total"] == 1


# ---------------------------------------------------------------- o celular


def test_o_celular_alcanca_as_mesmas_rotas():
    for metodo, alvo in (
        ("GET", "/api/sabe?de=whatsapp&antes=x"),
        ("GET", "/api/sabe/filtros"),
        ("GET", "/api/sabe/procurar?q=thor"),
        ("GET", "/api/sabe/vazias"),
        ("GET", "/api/sabe/dia?conversa=a&dia=2026-12-28"),
        ("GET", "/api/sabe/lembrancas/ep_1"),
        ("GET", "/api/sabe/lembrancas/ep_1/parecidas"),
        ("POST", "/api/sabe/lembrancas/ep_1/corrigir"),
        ("POST", "/api/sabe/lembrancas/ep_1/voltar"),
        ("POST", "/api/sabe/previa"),
        ("POST", "/api/sabe/esquecer"),
        ("GET", "/api/sabe/esquecer/abc"),
    ):
        assert proxy.validar({"metodo": metodo, "caminho": alvo}).metodo == metodo
    with pytest.raises(proxy.PedidoInvalido):
        proxy.validar({"metodo": "GET", "caminho": "/api/sabe/outra"})
