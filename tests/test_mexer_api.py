"""O Mexer no PC pela API: o painel, liberar várias, o PC inteiro com a digital, e o celular que só tira poder."""

import pytest

from alice.api_mexer import PeloMexer, UmaPasta
from alice.mexer import ID, lugares, programas
from alice.portao.portao import Contexto
from alice_no import proxy
from alice_sistema import presenca
from arquivos_exemplo import por
from test_arquivos_api import CEL
from test_arquivos_api import Contexto as Mundo


@pytest.fixture
def m(tmp_path, monkeypatch):
    casa = (tmp_path / "casa").resolve()
    for n in ("Documentos/RPG", "Downloads", "Imagens"):
        (casa / n).mkdir(parents=True)
    monkeypatch.setattr(lugares, "casa", lambda: casa)
    monkeypatch.setattr(lugares, "do_sistema", lambda: [])
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "nada"))
    monkeypatch.setattr(lugares, "_do_registro", dict)
    respostas = [presenca.OK]
    monkeypatch.setattr(presenca, "pedir", lambda _m: respostas[-1])
    monkeypatch.setattr(PeloMexer.__init__, "__kwdefaults__", {"pedir": lambda x: presenca.pedir(x)})
    c = Mundo(tmp_path / "alice")
    c.casa, c.respostas = casa, respostas
    c.passar = lambda f, **a: c.n.portao.passar(ID, f, a, Contexto(conversa=c.cid, resposta="r1"))[1]
    return c


def liberar(m, *nomes, modo="ler", **k):
    corpo = {"pastas": [{"caminho": str(m.casa / n), "modo": modo, **k} for n in nomes]}
    r = m.c.post("/api/no-pc/mexer/pastas", json=corpo)
    assert r.status_code == 200, r.text
    return r.json()


def test_comeca_ligado_e_sem_nenhuma_pasta(m):
    p = m.c.get("/api/mexer").json()
    assert p["ligado"] and p["pastas"] == [] and not p["inteiro"]["ligado"] and p["ultimas"] == []
    s = {x["nome"]: x for x in m.c.get("/api/no-pc/mexer/sugestoes").json()}
    assert set(s) == {"Documentos", "Downloads", "Imagens"} and s["Downloads"]["arquivos"] == 0


def test_liberar_varias_e_a_que_nao_deu_nao_para_as_outras(m):
    por(m.casa, "Downloads/a.txt", b"1")
    r = liberar(m, "Documentos/RPG", "Downloads", "Sumiu", modo="escrever", criar=True)
    assert [x["nome"] for x in r["liberadas"]] == ["RPG", "Downloads"]
    assert [(x["nome"], x["codigo"]) for x in r["faltaram"]] == [("Sumiu", "sumiu")]
    rpg = r["painel"]["pastas"][0]
    assert (rpg["trilha"], rpg["modo"]) == ("Documentos › RPG", "escrever") and rpg["criar"]
    assert liberar(m, ".")["faltaram"][0]["codigo"] == "grande"
    assert liberar(m, ".", assim_mesmo=True)["liberadas"]
    v = m.c.post("/api/no-pc/pastas/olhar", json={"caminho": str(m.casa / "Imagens")}).json()
    assert v["dentro_de"] == m.casa.name and v["grande"] is False and v["onde"] == "Imagens"


def test_criar_sem_perguntar_cai_com_a_pasta(m):
    pid = liberar(m, "Downloads", modo="escrever")["liberadas"][0]["id"]
    ligar = lambda: m.c.put(f"/api/no-pc/mexer/pastas/{pid}/criar", json={"sim": True})  # noqa: E731
    assert ligar().json()["pastas"][0]["criar"]
    m.passar("criar_arquivo", pasta_id=pid, nome="a.txt", conteudo="1")
    assert (m.casa / "Downloads" / "a.txt").exists()
    m.c.put(f"/api/mexer/pastas/{pid}/modo", json={"modo": "ler"})
    assert m.c.get("/api/mexer").json()["pastas"][0]["criar"] is None and ligar().status_code != 200
    m.c.put(f"/api/mexer/pastas/{pid}/modo", json={"modo": "escrever"})
    assert m.passar("criar_arquivo", pasta_id=pid, nome="b.txt", conteudo="1")["situacao"] == "precisa_aprovacao"
    ligar()
    m.c.post(f"/api/no-pc/pastas/{pid}/tirar")
    m.c.post(f"/api/no-pc/pastas/{pid}/voltar")
    assert m.c.get("/api/mexer").json()["pastas"][0]["criar"] is None


def test_o_celular_so_tira_poder(m):
    pid = liberar(m, "Downloads", modo="ler")["liberadas"][0]["id"]
    for metodo, rota, corpo in (
        ("post", "/api/no-pc/mexer/pastas", {"pastas": [{"caminho": str(m.casa / "Imagens")}]}),
        ("post", "/api/no-pc/mexer/inteiro", {"prazo": "hora"}),
        ("put", "/api/no-pc/mexer/inteiro/prazo", {"prazo": "sempre"}),
        ("put", "/api/no-pc/mexer/ligado", {"sim": True}),
        ("put", f"/api/no-pc/mexer/pastas/{pid}/criar", {"sim": True}),
        ("put", f"/api/mexer/pastas/{pid}/modo", {"modo": "escrever"}),
    ):
        assert m.c.request(metodo, rota, json=corpo, headers=CEL).status_code == 403, rota
    r = m.passar("criar_arquivo", pasta_id=pid, nome="a.txt", conteudo="1")
    corpo = {"campos": {"escrever": "sempre"}, "confirmado_com": "digital"}
    assert m.c.post(f"/api/aprovacoes/{r['pedido']}/aprovar", json=corpo, headers=CEL).status_code == 403
    sem_digital = m.c.post(f"/api/aprovacoes/{r['pedido']}/aprovar", json={}, headers=CEL)
    assert sem_digital.status_code == 403 and not (m.casa / "Downloads" / "a.txt").exists()
    ok = m.c.post(f"/api/aprovacoes/{r['pedido']}/aprovar", json={"confirmado_com": "digital"}, headers=CEL)
    assert ok.status_code == 200 and (m.casa / "Downloads" / "a.txt").exists()
    m.c.post("/api/no-pc/mexer/inteiro", json={"prazo": "dia"})
    assert not m.c.post("/api/mexer/inteiro/desligar", headers=CEL).json()["inteiro"]["ligado"]
    assert m.c.post(f"/api/mexer/pastas/{pid}/tirar", headers=CEL).json()["pastas"] == []


def test_pc_inteiro_so_liga_se_o_computador_confirmar(m):
    liga = lambda **k: m.c.post("/api/no-pc/mexer/inteiro", json={"prazo": "hora", **k})  # noqa: E731
    m.respostas.append(presenca.NAO)
    assert liga().json()["codigo"] == "nao_confirmou" and liga(mesmo_assim=True).status_code != 200
    m.respostas.append(presenca.INDISPONIVEL)
    assert liga().json()["codigo"] == "sem_digital"
    assert not m.c.get("/api/mexer").json()["inteiro"]["ligado"]
    r = liga(mesmo_assim=True)
    assert r.json()["inteiro"]["ligado"] and r.json()["inteiro"]["prazo"] == "hora"
    (a,) = [x for x in m.n.aprovacoes.avisos() if x["tipo"] == "mexer"]
    assert a["titulo"] == "O PC inteiro foi ligado" and a["texto"].startswith("Por 1 hora. Se não foi você")
    assert m.c.put("/api/no-pc/mexer/inteiro/prazo", json={"prazo": "dia"}).json()["inteiro"]["prazo"] == "dia"


def test_a_acao_por_dentro_desfazer_e_refazer(m, monkeypatch):
    for n in ("a.txt", "b.txt"):
        por(m.casa, f"Documentos/RPG/{n}", b"x")
    (m.casa / "Documentos" / ".obsidian").mkdir()
    pid = liberar(m, "Documentos/RPG", modo="escrever")["liberadas"][0]["id"]
    r = m.passar("arrumar", titulo="Arrumar", pasta_id=pid, itens=[
        {"fazer": "mover", "arquivo": "a.txt", "para": "N/a.txt"},
        {"fazer": "copiar", "arquivo": "b.txt", "para": "N/b.txt"},
    ])  # fmt: skip
    p = m.c.get(f"/api/aprovacoes/{r['pedido']}").json()["pedido"]
    assert p["situacao"] == "conectado" and p["dados"]["tela"]["total"] == 2
    p = m.c.post(f"/api/aprovacoes/{r['pedido']}/aprovar", json={}).json()
    aid = p["acao"]["id"]
    a = m.c.get(f"/api/mexer/acoes/{aid}").json()
    assert [(g["op"], g["destino"], g["nomes"], g["abre"]) for g in a["grupos"]] == [
        ("mover", "Documentos › RPG › N", ["a.txt"], True), ("copiar", "Documentos › RPG › N", ["b.txt"], True),
    ]  # fmt: skip
    assert str(m.casa) not in str(a) and a["voltam"] == 2
    c = m.c.get(f"/api/no-pc/mexer/acoes/{aid}/caminho").json()["caminho"]
    assert c == str(m.casa / "Documentos" / "RPG" / "N")
    assert m.c.post(f"/api/portao/acoes/{aid}/desfazer").status_code == 200
    a = m.c.get(f"/api/mexer/acoes/{aid}").json()
    assert a["estado"] == "desfeito" and a["grupos"] == [] and len(a["voltaram"]) == 2
    assert m.c.post(f"/api/mexer/acoes/{aid}/refazer").json()["estado"] == "feito"
    assert m.c.post(f"/api/mexer/acoes/{aid}/refazer").status_code == 409
    assert m.c.get("/api/mexer/acoes/nao-existe").status_code == 404
    # uma nota num cofre do Obsidian abre lá
    r = m.passar("criar_arquivo", pasta_id=pid, nome="Sessão.md", conteudo="# x")
    aid = m.c.post(f"/api/aprovacoes/{r['pedido']}/aprovar", json={}).json()["acao"]["id"]
    abertas = []
    monkeypatch.setattr(programas, "abrir_nota", lambda x: abertas.append(x.name))
    assert m.c.get(f"/api/mexer/acoes/{aid}").json()["obsidian"] is True
    assert m.c.post(f"/api/no-pc/mexer/acoes/{aid}/obsidian").status_code == 204 and abertas == ["Sessão.md"]
    assert [x["texto"] for x in m.c.get("/api/mexer").json()["ultimas"]][0] == "Criou Sessão.md em RPG"


def test_desligar_para_tudo_e_guarda_as_pastas(m):
    pid = liberar(m, "Downloads", modo="escrever")["liberadas"][0]["id"]
    m.c.post("/api/no-pc/mexer/inteiro", json={"prazo": "sempre"})
    r = m.passar("criar_arquivo", pasta_id=pid, nome="a.txt", conteudo="1")
    p = m.c.put("/api/no-pc/mexer/ligado", json={"sim": False}).json()
    assert not p["ligado"] and not p["inteiro"]["ligado"] and len(p["pastas"]) == 1
    assert ID not in m.n.portao.conectores and m.n.pastas.podem(m.cid) == []
    assert m.c.get(f"/api/aprovacoes/{r['pedido']}").json()["pedido"]["situacao"] == "sumiu"
    assert m.c.post(f"/api/aprovacoes/{r['pedido']}/aprovar", json={}).status_code == 409
    m.c.put("/api/no-pc/mexer/ligado", json={"sim": True})
    assert m.c.post(f"/api/aprovacoes/{r['pedido']}/aprovar", json={}).status_code == 200


def test_o_que_ela_sabe_das_pastas_e_a_leitura_no_historico(m):
    por(m.casa, "Documentos/RPG/n1.txt", b"nota um")
    pid = liberar(m, "Documentos/RPG", modo="escrever")["liberadas"][0]["id"]
    liberar(m, "Downloads")
    m.dizer("o que tem nas notas?", fazer=lambda f: (f.listar_pasta(pid), f.ler_da_pasta(pid, ["n1.txt"])))
    assert f"- id {pid}: RPG (em qualquer conversa; ler e escrever)" in m.falso.chamadas[-1]["prompt"]
    assert "Downloads (em qualquer conversa; só ler)" in m.falso.chamadas[-1]["prompt"]
    (a,) = m.c.get("/api/portao/historico").json()["itens"]
    assert (a["texto"], a["titulo"], a["mudou"]) == ("Leu 1 arquivo de RPG", "Mexer no PC", False)


@pytest.mark.parametrize(
    ("metodo", "caminho", "passa"),
    [
        ("GET", "/api/mexer", True), ("GET", "/api/mexer/acoes/a1", True),
        ("POST", "/api/mexer/acoes/a1/refazer", True), ("POST", "/api/mexer/acoes/a1/continuar", True),
        ("PUT", "/api/mexer/pastas/p1/modo", True), ("POST", "/api/mexer/pastas/p1/tirar", True),
        ("POST", "/api/mexer/inteiro/desligar", True), ("POST", "/api/no-pc/mexer/inteiro", False),
        ("PUT", "/api/no-pc/mexer/ligado", False), ("GET", "/api/no-pc/mexer/acoes/a1/caminho", False),
        ("POST", "/api/mexer/inteiro/ligar", False), ("POST", "/api/mexer/../no-pc/mexer/inteiro", False),
    ],
)  # fmt: skip
def test_o_que_o_no_repassa_ao_celular(metodo, caminho, passa):
    if passa:
        assert proxy.validar({"metodo": metodo, "caminho": caminho, "corpo": {}}).caminho == caminho
        return
    with pytest.raises(proxy.PedidoInvalido):
        proxy.validar({"metodo": metodo, "caminho": caminho, "corpo": {}})


def test_uma_pasta_padrao():
    assert UmaPasta(caminho="/x").modo == "ler" and UmaPasta(caminho="/x").criar is False


def test_o_celular_deixa_a_pergunta_esperando_no_pc(m):
    videos = {"o_que": "inteiro", "para": "diminuir os vídeos."}
    m.dizer("roda", fazer=lambda f: (f.pedir_pasta("Fotos 2024"), f._perguntar("mexer_aviso", **videos)))
    pasta, inteiro = m.mensagens()[1]["perguntas"]
    antes = m.c.get("/api/avisos").json()["ultimo"]
    como = lambda p, x: m.c.post(f"/api/perguntas/{p['id']}", json={"como": x}, headers=CEL)  # noqa: E731
    assert como(pasta, "no_pc").json()["resolvida"] == "no_pc"
    como(pasta, "no_pc")  # tocar de novo não repete o aviso
    como(inteiro, "no_pc")
    vieram = m.c.get("/api/avisos", params={"desde": antes}).json()["avisos"]
    assert [(a["titulo"], a["texto"], a["caminho"], a["tipo"]) for a in vieram] == [
        ("Liberar a pasta Fotos 2024?", "Você pediu pelo celular.", f"c/{m.cid}", "no_pc"),
        ("Ligar o PC inteiro?", "Você pediu pelo celular, para diminuir os vídeos.", f"c/{m.cid}", "no_pc"),
    ]
    # no computador ela ainda responde
    assert m.c.post(f"/api/perguntas/{inteiro['id']}", json={"como": "ligou"}).json()["resolvida"] == "ligou"
    assert como(inteiro, "no_pc").json()["resolvida"] == "ligou"
    assert not m.c.get("/api/mexer").json()["inteiro"]["ligado"]


def test_o_celular_nao_libera_de_vez(m):
    """Aprovar uma ação ele pode; deixar escrever sempre ou parar de perguntar, só no computador."""
    pid = liberar(m, "Downloads", modo="escrever")["liberadas"][0]["id"]
    r = m.passar("criar_arquivo", pasta_id=pid, nome="a.txt", conteudo="1")
    sim = lambda **k: m.c.post(f"/api/aprovacoes/{r['pedido']}/aprovar", json=k, headers=CEL)  # noqa: E731
    assert sim(nao_perguntar=True).status_code == 403 and sim(campos={"escrever": "sempre"}).status_code == 403
    assert not (m.casa / "Downloads" / "a.txt").exists()
    assert m.c.get("/api/mexer").json()["pastas"][0]["criar"] is None
