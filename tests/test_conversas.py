"""Buscar, renomear e fixar conversas, e o nome que a Alice dá sozinha."""

import sqlite3
import threading
import time

import pytest
from fastapi.testclient import TestClient

from alice.achar import busca_de, nas_mensagens
from alice.api import criar_app
from alice.conversas import Conversas
from alice.llm import Evento
from alice.llm.falso import ProvedorFalso
from alice.nomes import nome_que_serve, so_cumprimento
from alice.nucleo import Nucleo
from alice_no import proxy


@pytest.fixture
def nucleo(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("certo"), llm_sintese=ProvedorFalso("Vazamento na pia"))
    yield n
    n.fechar()


@pytest.fixture
def api(nucleo):
    return TestClient(criar_app(nucleo), base_url="http://localhost:8766")


def conversa(n: Nucleo, *textos: str, nome: str | None = None, em: str | None = None) -> str:
    """Uma conversa com as mensagens dadas: dele, dela, dele..."""
    cid = n.conversas.criar()["id"]
    for i, t in enumerate(textos):
        n.conversas.adicionar(cid, "alice" if i % 2 else "felipe", t)
    if nome:
        n.conversas.renomear(cid, nome)
    if em:
        n.conversas._con.execute("UPDATE conversa SET atualizada_em=? WHERE id=?", (em, cid))
    return cid


def esperar(condicao, segundos=5.0):
    fim = time.monotonic() + segundos
    while time.monotonic() < fim:
        if condicao():
            return True
        time.sleep(0.02)
    return False


# ------------------------------------------------------------------ procurar


def test_acha_pelo_texto_sem_ligar_para_acento_nem_maiuscula(nucleo, api):
    cid = conversa(nucleo, "A ração do Thor acabou", "Compro a RAÇÃO de cordeiro?", "sim, a racao de sempre")
    conversa(nucleo, "lista do mercado")
    r = api.get("/api/conversas/buscar", params={"q": "racao"}).json()
    assert (r["total"], [c["id"] for c in r["itens"]]) == (1, [cid])
    c = r["itens"][0]
    assert c["vezes"] == 3
    assert c["trecho"]["papel"] == "felipe" and c["trecho"]["texto"] == "A ração do Thor acabou"
    assert nucleo.conversas.mensagem(c["trecho"]["mensagem_id"])["conversa_id"] == cid


def test_a_palavra_vale_pelo_comeco(nucleo, api):
    conversa(nucleo, "ela pinta aquarela", nome="Presente da Marina", em="2026-12-20T10:00:00+00:00")
    conversa(nucleo, "qual o preço?", nome="Pintura da sala", em="2026-12-14T10:00:00+00:00")
    r = api.get("/api/conversas/buscar", params={"q": "pint"}).json()
    # a que tem no nome vem antes, mesmo sendo mais antiga, e não mostra um trecho que não tem a palavra
    assert [(c["titulo"], bool(c["trecho"])) for c in r["itens"]] == [
        ("Pintura da sala", False),
        ("Presente da Marina", True),
    ]
    assert api.get("/api/conversas/buscar", params={"q": "ntura"}).json()["total"] == 0


def test_todas_as_palavras_em_qualquer_lugar_da_conversa(nucleo, api):
    cid = conversa(nucleo, "o orçamento chegou", "Quanto deu?", "R$ 900, do pintor", nome="Obra")
    conversa(nucleo, "o orçamento da festa")
    achou = api.get("/api/conversas/buscar", params={"q": "obra orcamento pintor"}).json()
    assert [c["id"] for c in achou["itens"]] == [cid]


def test_o_nome_da_frente_traz_as_conversas_ligadas(nucleo, api):
    cid = conversa(nucleo, "neste mês foram R$ 212", nome="Contas da casa")
    frente = nucleo.frentes.criar("Thor")
    nucleo.frentes.ligar_chat(frente["id"], cid, "Contas da casa", [])
    (c,) = api.get("/api/conversas/buscar", params={"q": "thor"}).json()["itens"]
    assert c["trecho"] is None and c["pela_frente"] == "Thor"
    assert [f["nome"] for f in c["frentes"]] == ["Thor"]
    (c,) = api.get("/api/conversas/buscar", params={"q": "thor contas"}).json()["itens"]
    assert c["pela_frente"] is None  # "contas" já está à vista, no nome


def test_uma_conversa_vem_como_na_lista(nucleo, api):
    cid = conversa(nucleo, "neste mês foram R$ 212", nome="Contas da casa")
    frente = nucleo.frentes.criar("Casa")
    nucleo.frentes.ligar_chat(frente["id"], cid, "Contas da casa", [])
    assert api.get(f"/api/conversas/{cid}").json() == api.get("/api/conversas").json()[0]
    nova = api.post("/api/conversas").json()["id"]  # ainda sem mensagem: não está na lista
    assert "ultima" not in api.get(f"/api/conversas/{nova}").json()


def test_mostra_as_30_primeiras_e_diz_quantas_sao(nucleo, api):
    for i in range(33):
        conversa(nucleo, f"casa {i}")
    r = api.get("/api/conversas/buscar", params={"q": "casa"}).json()
    assert r["total"] == 33 and len(r["itens"]) == 30


@pytest.mark.parametrize("q", ["", "   ", '"', "* OR", "?!", "a" * 200])
def test_busca_vazia_ou_com_sinais_nao_quebra(nucleo, api, q):
    conversa(nucleo, "oi")
    assert api.get("/api/conversas/buscar", params={"q": q}).status_code == 200


def test_o_que_foi_apagado_sai_da_busca(nucleo, api, tmp_path):
    ep = nucleo.memoria.registrar("o segredo da Marina", origem="app", escopo="pessoal", autor="felipe").id
    cid = nucleo.conversas.criar()["id"]
    nucleo.conversas.adicionar(cid, "felipe", "o presente xilofone da Marina", ep)
    assert api.get("/api/conversas/buscar", params={"q": "xilofone"}).json()["total"] == 1
    nucleo.conversas.apagar_mensagens([ep])
    assert api.get("/api/conversas/buscar", params={"q": "xilofone"}).json()["total"] == 0
    assert api.get("/api/conversas").json()[0]["apagadas"] == 1
    nucleo.conversas._con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    assert b"xilofone" not in (tmp_path / "conversas.db").read_bytes()


def test_apagar_a_conversa_tira_do_indice(nucleo):
    cid = conversa(nucleo, "uma palavra rara")
    nucleo.conversas.apagar(cid)
    assert nucleo.conversas._con.execute("SELECT COUNT(*) FROM mensagem_fts").fetchone()[0] == 0


def test_conversas_de_antes_da_busca_entram_no_indice(tmp_path):
    con = sqlite3.connect(tmp_path / "c.db")
    con.executescript(
        "CREATE TABLE conversa(id TEXT PRIMARY KEY, titulo TEXT NOT NULL DEFAULT '', sessao_llm TEXT,"
        " criada_em TEXT NOT NULL, atualizada_em TEXT NOT NULL);"
        "CREATE TABLE mensagem(id INTEGER PRIMARY KEY AUTOINCREMENT, conversa_id TEXT NOT NULL REFERENCES conversa(id)"
        " ON DELETE CASCADE, papel TEXT NOT NULL, texto TEXT NOT NULL, episodio_id TEXT, em TEXT NOT NULL);"
        "INSERT INTO conversa VALUES ('a','oi','s','2026-01-01','2026-01-01');"
        "INSERT INTO mensagem(conversa_id,papel,texto,em) VALUES ('a','felipe','o **chuveiro** queimou','2026-01-01');"
    )
    con.close()
    for _ in range(2):  # abrir de novo não duplica
        c = Conversas(tmp_path / "c.db")
        assert c.procurar("chuveiro")["itens"][0]["vezes"] == 1
        assert c.listar()[0]["nome_de"] == "comeco" and c.listar()[0]["fixada"] is False
        c.fechar()


def _vezes(q, *msgs):
    a = nas_mensagens([(i, p, t) for i, (p, t) in enumerate(msgs)], busca_de(q))
    return a and (a.mensagem_id, a.vezes)


def test_o_que_conta_como_um_trecho():
    msgs = [
        ("felipe", "frango ou cordeiro?"),
        ("alice", "O **frango assado** fica pronto às 12h"),
        ("felipe", "então frango"),
    ]
    assert _vezes("frango", *msgs) == (0, 3)
    assert _vezes("frango assado", *msgs) == (1, 1)  # juntas, valem só juntas
    assert _vezes("assado frango", *msgs) == (1, 2)  # fora de ordem: as mensagens que têm as duas
    assert _vezes("assado cordeiro", *msgs) == (0, 2)  # espalhadas: qualquer uma
    assert _vezes("peixe", *msgs) is None


def test_uma_caixa_conta_uma_vez_e_os_sinais_nao_contam():
    cartao = '```cartao\n{"titulo":"Gastos","barras":[["Mercado",780],["Mercado livre",90]]}\n```'
    assert _vezes("mercado", ("alice", f"No mercado foram R$ 870.\n\n{cartao}")) == (0, 2)
    assert _vezes("barras", ("alice", cartao)) is None  # nome de campo não aparece na tela
    assert _vezes("exemplo", ("alice", "veja [o site](https://exemplo.com)")) is None
    assert _vezes("docker", ("felipe", "```bash\ndocker ps\ndocker images\n```")) == (0, 1)


def test_o_trecho_e_curto_e_nao_corta_palavra():
    texto = "palavra " * 60 + "chuveiro queimado " + "depois " * 60
    a = nas_mensagens([(1, "felipe", texto)], busca_de("chuveiro"))
    assert a and len(a.texto) < 140 and "chuveiro queimado" in a.texto
    assert a.texto.startswith("…palavra") and a.texto.endswith("depois…")


# ------------------------------------------------------------------ nome


def test_renomear(nucleo, api):
    cid = conversa(nucleo, "oi, preciso ver um negócio")
    frente = nucleo.frentes.criar("Casa")
    nucleo.frentes.ligar_chat(frente["id"], cid, "oi, preciso ver um negócio", [])
    r = api.patch(f"/api/conversas/{cid}", json={"titulo": "  Encanador \n da mãe "}).json()
    assert (r["titulo"], r["nome_de"]) == ("Encanador da mãe", "dele")
    assert nucleo.frentes.chats(frente["id"])[0]["titulo"] == "Encanador da mãe"
    # Desfazer devolve o nome e de quem ele era
    r = api.patch(f"/api/conversas/{cid}", json={"titulo": "oi, preciso ver um negócio", "nome_de": "comeco"}).json()
    assert r["nome_de"] == "comeco"


@pytest.mark.parametrize("nome", ["", "   ", "x" * 81])
def test_nome_vazio_ou_comprido_demais_nao_passa(nucleo, api, nome):
    cid = conversa(nucleo, "mercado")
    assert api.patch(f"/api/conversas/{cid}", json={"titulo": nome}).status_code == 422
    assert api.get(f"/api/conversas/{cid}").json()["titulo"] == "mercado"


def test_segredo_nao_vira_nome(nucleo, api):
    cid = conversa(nucleo, "mercado")
    r = api.patch(f"/api/conversas/{cid}", json={"titulo": "senha: hunter2-da-casa"}).json()
    assert "hunter2" not in r["titulo"]


def test_conversa_que_nao_existe(api):
    assert api.get("/api/conversas/nada").status_code == 404
    assert api.patch("/api/conversas/nada", json={"titulo": "a"}).status_code == 404
    assert api.post("/api/conversas/nada/nome", json={}).status_code == 404


def test_o_nome_novo_chega_nas_sugestoes(nucleo, api):
    cid = conversa(nucleo, "tinta para a sala")
    f = nucleo.frentes.criar("Casa")
    s = nucleo.frentes.sugerir_mover(
        de="", para=f["id"], episodio_ids=["e1"], conversa_id=cid, mensagem_ids=[1], motivo="x", chat="tinta"
    )
    api.patch(f"/api/conversas/{cid}", json={"titulo": "Pintura da sala"})
    assert nucleo.frentes.sugestao(s["id"])["chat"] == "Pintura da sala"


def test_pedir_um_nome_nao_grava(nucleo, api):
    cid = conversa(nucleo, "a pia está vazando", "Desde quando?")
    llm = nucleo._llm_sintese
    r = api.post(f"/api/conversas/{cid}/nome", json={"menos": ["Pia"]})
    assert r.json() == {"nome": "Vazamento na pia"}
    assert "a pia está vazando" in llm.chamadas[0]["prompt"] and "Pia" in llm.chamadas[0]["prompt"]
    assert api.get(f"/api/conversas/{cid}").json()["titulo"] == "a pia está vazando"


def test_pedir_um_nome_e_nao_conseguir(nucleo, api):
    cid = conversa(nucleo, "a pia está vazando")

    class Fora(ProvedorFalso):
        def conversar(self, *a, **k):
            yield Evento("erro", "limite do Claude")

    nucleo._llm_sintese = Fora()
    assert api.post(f"/api/conversas/{cid}/nome", json={}).status_code == 503


@pytest.mark.parametrize(
    ("veio", "fica"),
    [
        ("Vazamento na pia", "Vazamento na pia"),
        ('Nome: "vazamento na pia".', "Vazamento na pia"),
        ("**Lista do mercado**\nPorque você falou de compras", "Lista do mercado"),
        ("Conta de R$ 212", None),
        ("CPF 123.456.789-09", None),
        ("Protocolo 20261228", None),
        ("Claro! Aqui está um nome curto e bom para a sua conversa de hoje", None),
        ("", None),
    ],
)
def test_so_passa_o_que_serve_de_nome(veio, fica):
    assert nome_que_serve(veio) == fica


def test_so_cumprimento():
    assert so_cumprimento(["oi, tudo bem?", "Bom dia!"])
    assert not so_cumprimento(["oi", "a pia está vazando"])


# ------------------------------------------------------------------ o nome que ela dá sozinha


def falar(n: Nucleo, cid: str, texto: str):
    return list(n.responder(cid, texto))


def quieta(n: Nucleo, cid: str) -> bool:
    return esperar(lambda: not n.nomes.pensando(cid))


def test_ela_da_o_nome_uma_vez_depois_da_segunda_resposta(nucleo, api):
    nucleo.nomes.sozinha = True
    cid = nucleo.conversas.criar()["id"]
    falar(nucleo, cid, "oi, preciso ver um negócio do vazamento que apareceu")
    assert quieta(nucleo, cid)
    assert api.get(f"/api/conversas/{cid}").json()["nome_de"] == "comeco"
    falar(nucleo, cid, "é na pia")
    assert quieta(nucleo, cid)
    assert api.get("/api/conversas").json()[0]["titulo"] == "Vazamento na pia"
    assert api.get("/api/conversas").json()[0]["nome_de"] == "alice"
    falar(nucleo, cid, "chamei o encanador")
    assert quieta(nucleo, cid) and len(nucleo._llm_sintese.chamadas) == 1


def test_desligada_por_padrao(nucleo):
    cid = nucleo.conversas.criar()["id"]
    for t in ("a pia vaza", "muito"):
        falar(nucleo, cid, t)
    assert not nucleo.nomes.pensando(cid) and nucleo._llm_sintese.chamadas == []


def test_nunca_por_cima_do_nome_dele(nucleo, api):
    """Nem quando ele dá o nome enquanto ela pensa."""
    pensando, solta = threading.Event(), threading.Event()

    def devagar(_p, _s):
        pensando.set()
        solta.wait(5)
        return "Vazamento na pia"

    nucleo._llm_sintese = ProvedorFalso(devagar)
    nucleo.nomes.sozinha = True
    cid = conversa(nucleo, "a pia vaza", "Desde quando?")
    falar(nucleo, cid, "ontem")
    assert pensando.wait(5)
    assert api.get("/api/conversas").json()[0]["nomeando"] is True
    api.patch(f"/api/conversas/{cid}", json={"titulo": "Encanador da mãe"})
    solta.set()
    assert quieta(nucleo, cid)
    assert api.get(f"/api/conversas/{cid}").json()["titulo"] == "Encanador da mãe"


def test_espera_ter_assunto(nucleo):
    nucleo.nomes.sozinha = True
    cid = conversa(nucleo, "oi", "Oi!")
    falar(nucleo, cid, "tudo bem?")
    assert nucleo._llm_sintese.chamadas == []
    nucleo._llm_sintese = ProvedorFalso("SEM ASSUNTO")
    falar(nucleo, cid, "hm")
    assert quieta(nucleo, cid)
    assert nucleo.conversas.obter(cid)["nome_tentativas"] == 0 and nucleo.conversas.precisa_de_nome(cid)


def test_tenta_no_maximo_tres_vezes(nucleo):
    nucleo._llm_sintese = ProvedorFalso("Conta de R$ 90")
    nucleo.nomes.sozinha = True
    cid = conversa(nucleo, "a pia vaza", "Desde quando?")
    for i in range(5):
        falar(nucleo, cid, f"faz {i} dias")
        assert quieta(nucleo, cid)
    assert len(nucleo._llm_sintese.chamadas) == 3
    assert nucleo.conversas.obter(cid)["titulo"] == "a pia vaza"


def test_apaga_a_copia_que_o_modelo_guarda(nucleo):
    apagadas = []

    class ComSessao(ProvedorFalso):
        def apagar_sessoes(self, ids):
            apagadas.extend(ids)

    nucleo._llm_sintese = ComSessao("Pia")
    nucleo.nomes.pedir(conversa(nucleo, "a pia vaza"))
    assert apagadas == ["sessao-falsa"]


def test_apagar_a_mensagem_leva_o_nome_que_saiu_dela(nucleo):
    def com(nome, de):
        ep = nucleo.memoria.registrar(f"a pia vaza {nome}", origem="app", escopo="pessoal", autor="felipe").id
        cid = nucleo.conversas.criar()["id"]
        nucleo.conversas.adicionar(cid, "felipe", "o vazamento apareceu na cozinha", ep)
        nucleo.conversas.adicionar(cid, "felipe", "me lembra do pão")
        nucleo.conversas.renomear(cid, nome, de)
        nucleo.conversas.apagar_mensagens([ep])
        c = nucleo.conversas.obter(cid)
        return c["titulo"], c["nome_de"]

    assert com("Vazamento na pia", "alice") == ("me lembra do pão", "comeco")
    assert com("Lista de compras", "alice") == ("Lista de compras", "alice")
    assert com("Vazamento", "dele") == ("Vazamento", "dele")


# ------------------------------------------------------------------ fixar


def titulos(api, **p):
    return [c["titulo"] for c in api.get("/api/conversas", params=p).json()]


def test_fixar_e_ordenar(nucleo, api):
    ids = {n: conversa(nucleo, n, em=f"2026-12-0{i}T10:00:00+00:00") for i, n in enumerate("abcd", 1)}
    assert titulos(api) == ["d", "c", "b", "a"]
    for n in "ab":
        assert api.patch(f"/api/conversas/{ids[n]}", json={"fixada": True}).json()["fixada"] is True
    assert titulos(api) == ["a", "b", "d", "c"]
    api.patch(f"/api/conversas/{ids['c']}", json={"fixada": True})
    api.patch(f"/api/conversas/{ids['c']}", json={"fixada": True, "posicao": 0})
    assert titulos(api) == ["c", "a", "b", "d"]
    api.patch(f"/api/conversas/{ids['c']}", json={"fixada": True})  # já está: não sai do lugar
    assert titulos(api) == ["c", "a", "b", "d"]
    api.patch(f"/api/conversas/{ids['a']}", json={"fixada": False})
    assert titulos(api) == ["c", "b", "d", "a"]
    assert api.get("/api/conversas").json()[0]["titulo"] == "c"  # fixar não muda a data da conversa
    assert api.get("/api/conversas").json()[3]["atualizada_em"].startswith("2026-12-01")


def test_a_lista_vem_aos_poucos_com_todas_as_fixadas(nucleo, api):
    ids = [conversa(nucleo, f"c{i}", em=f"2026-12-{i + 1:02}T10:00:00+00:00") for i in range(5)]
    api.patch(f"/api/conversas/{ids[0]}", json={"fixada": True})
    assert titulos(api, limite=2) == ["c0", "c4", "c3"]
    assert len(titulos(api)) == 5
    assert api.get("/api/conversas", params={"limite": 0}).status_code == 422


# ------------------------------------------------------------------ do celular


@pytest.mark.parametrize(
    ("metodo", "caminho"),
    [
        ("GET", "/api/conversas/buscar"),
        ("GET", "/api/conversas/abc"),
        ("PATCH", "/api/conversas/abc"),
        ("POST", "/api/conversas/abc/nome"),
    ],
)
def test_o_celular_chega_nas_rotas(metodo, caminho):
    assert proxy.validar({"metodo": metodo, "caminho": caminho}).caminho == caminho
