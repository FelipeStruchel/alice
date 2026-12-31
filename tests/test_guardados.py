"""Dados e notas, o cofre pela conversa e as rotas: o que a Alice consulta, o que ela nunca vê e o que ele clica."""

import json

import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.cofre_itens import JaExiste
from alice.guardados.dados import Dados, JaTem
from alice.guardados.ferramentas import DeGuardados, foi_dito
from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo
from alice_no import proxy
from alice_sistema import presenca

PC = "http://localhost:8766"
CEL = {"X-Alice-Aparelho": "Celular"}
CPF = "529.982.247-25"
TOKEN = "ghp_" + "aB3dE5fG7hI9jK1lM3nO5pQ7rS9tU1vW3xY5"


@pytest.fixture
def d(tmp_path):
    x = Dados(tmp_path)
    yield x
    x.fechar()


def test_dado_troca_guarda_a_versao_e_nao_troca_sem_ele_dizer(d):
    d.guardar("Carro", "Placa", "ABC1D23")
    with pytest.raises(JaTem) as e:
        d.guardar("carro", "placa", "XYZ9K88")
    assert e.value.dado["valor"] == "ABC1D23"
    novo = d.guardar("carro", "placa", "XYZ9K88", trocar=True)
    assert novo["valor"] == "XYZ9K88" and novo["versoes"][0]["valor"] == "ABC1D23"
    assert d.nome_livre("Carro", "Placa") == "Placa 2"
    assert [g["sobre"] for g in d.listar("abc 1d23")["grupos"]] == []  # a antiga não aparece na busca
    assert d.listar("xyz9k88")["grupos"][0]["itens"][0]["nome"] == "Placa"


def test_consulta_acha_pelo_assunto_e_o_indice_so_tem_nomes(d):
    d.guardar("Carro", "Pneu", "185/60 R14")
    d.criar_nota("Regras da casa", "Descanso curto leva 1 hora.")
    r = d.consultar("qual pneu vai no meu carro?")
    assert [x["valor"] for x in r["dados"]] == ["185/60 R14"]
    assert "185" not in d.indice() and "Pneu" in d.indice() and "Regras da casa" in d.indice()


def test_nota_tem_versoes_e_nao_repete_nome(d):
    n = d.criar_nota("Portão", "segura 8 segundos")
    d.completar_nota(n["id"], "e aperta 2 vezes")
    assert [v["o_que"] for v in d.nota(n["id"])["versoes"]] == ["completou", "criou"]
    with pytest.raises(JaExiste):
        d.criar_nota("portao", "outra")


def test_sugestao_dispensada_nao_volta_e_desligar_para(d):
    s = d.sugerir("nota", "Treino", [["Supino", "3 de 12"]], conversa="c")
    d.marcar_sugestao(s["id"], "dispensada")
    assert d.sugerir("nota", "Treino", [["Supino", "3 de 12"]]) is None and not d.sugestoes()
    d.marcar_sugestao(s["id"], "aberta")
    assert len(d.sugestoes()) == 1
    d.ligar_sugestoes(False)
    assert d.sugestoes() == [] and d.sugerir("nota", "Outra", [["a", "1"]]) is None


@pytest.mark.parametrize(
    ("valor", "textos", "ok"),
    [
        ("ABC1D23", ["a placa é ABC1D23"], True),
        ("12,1 kg", ["o Thor pesou 12,1 kg hoje"], True),
        ("981020012345678", ["o chip é 981 0200 1234 5678"], True),
        ("11,9 kg", ["o Thor pesou 12,1 kg hoje"], False),
        ("Branco Neve", ["pintei de branco neve"], True),
        ("Azul", ["pintei de branco"], False),
    ],
)
def test_so_entra_direto_o_que_ele_disse(valor, textos, ok):
    assert foi_dito(valor, textos) is ok


# --- a conversa inteira --------------------------------------------------------------------------------------


@pytest.fixture
def m(tmp_path, monkeypatch):
    monkeypatch.setenv("ALICE_HOME", str(tmp_path))
    monkeypatch.setenv("ALICE_CONECTORES", "nenhum")
    monkeypatch.setenv("ALICE_NAV_CONFIG", str(tmp_path / "nada"))
    monkeypatch.setenv("ALICE_PRESENCA", "desligada")

    class M:
        pass

    x = M()
    x.pasta = tmp_path
    x.llm = ProvedorFalso("ok")
    x.n = Nucleo.abrir(tmp_path, x.llm, llm_sintese=ProvedorFalso("ok"))
    x.g, x.it = x.n.guardados, x.n.cofre.itens
    x.c = TestClient(criar_app(x.n), base_url=PC)
    x.conversa = x.n.conversas.criar()["id"]

    def dizer(texto, fazer=None):
        x.llm.fazer = fazer and (
            lambda c: fazer(DeGuardados(tmp_path, conversa=c["ALICE_CONVERSA"], resposta=c["ALICE_RESPOSTA"]))
        )
        list(x.n.responder(x.conversa, texto))
        mid = x.n.conversas.mensagens(x.conversa)[-1]["id"]
        return x.n.anexos_da_mensagem(mid).get("perguntas", [])

    x.dizer = dizer
    yield x
    x.n.fechar()


def viu(m):
    return [c["prompt"] for c in m.llm.chamadas]


def em_disco(pasta, valor):
    """Os arquivos da pasta da Alice em que o valor aparece aberto."""
    return [p.name for p in pasta.rglob("*") if p.is_file() and valor.encode() in p.read_bytes()]


def test_o_que_parece_segredo_nao_chega_a_lugar_nenhum_e_vai_para_o_cofre(m):
    (c,) = m.dizer(f"meu token do github é {TOKEN}")
    assert c["tipo"] == "escondido" and c["nome"] == "Token do GitHub" and not c["numero"]
    assert not any(TOKEN in t for t in viu(m)) and em_disco(m.pasta, TOKEN) == []
    r = m.c.post(f"/api/guardados/{c['id']}/cofre", json={}).json()["cartao"]
    assert r["tipo"] == "cofre_guardou" and r["pasta"] == "Chaves de programas"
    assert m.it.entregar(r["item"], quem="x", aprovado=True) == TOKEN
    assert TOKEN not in json.dumps(m.c.get("/api/cofre").json()) and em_disco(m.pasta, TOKEN) == []
    m.dizer(f"de novo: {TOKEN}")  # agora ele já é do cofre: some sem perguntar
    assert "[REDIGIDO:cofre:Token do GitHub]" in viu(m)[-1] and TOKEN not in viu(m)[-1]


def test_apagar_de_vez_e_nao_era_uma_chave(m):
    (c,) = m.dizer(f"token {TOKEN}")
    m.c.post(f"/api/guardados/{c['id']}/apagar", json={})
    assert m.it.escondidos(m.conversa) == []
    assert m.c.post(f"/api/guardados/{c['id']}/cofre", json={}).status_code == 409
    codigo = "Kd83Hs7Qz1Lm4Vb9Xc2Rt6Wp5"
    (c,) = m.dizer(f"o modelo é {codigo}")
    m.c.post(f"/api/guardados/{c['id']}/nao_era", json={})
    assert codigo in m.n.conversas.mensagens(m.conversa)[-2]["texto"]


def test_cpf_pode_ficar_aberto_ou_no_cofre(m):
    (c,) = m.dizer(f"meu cpf é {CPF}")
    assert c["numero"] and c["parece"] == "um CPF" and CPF not in viu(m)[-1]
    r = m.c.post(f"/api/guardados/{c['id']}/aberto", json={}).json()["cartao"]
    assert r["tipo"] == "dado_guardado" and m.g.dados.achar("Documentos", "CPF")["valor"] == CPF


def test_guarda_protegido_com_o_valor_na_mensagem(m):
    m.dizer("a carteirinha é 0421 7788 1200 ok")  # ela já sabia
    cartoes = m.dizer(
        "guarda protegido: carteirinha do plano 0421 7788 1200",
        lambda f: f.guardar_o_escondido("Plano de saúde", "Carteirinha", "dado", ""),
    )
    assert [c["tipo"] for c in cartoes] == ["cofre_guardou", "ja_sabia"]
    assert cartoes[0]["nome"] == "Plano de saúde" and "0421" not in viu(m)[-1]
    m.c.post(f"/api/guardados/{cartoes[1]['id']}/esquecer", json={})
    assert m.n.conversas.mensagens(m.conversa)[0]["texto"] == ""
    assert em_disco(m.pasta, "0421 7788 1200") == []
    assert "0421" not in str(m.n.memoria.recall("carteirinha"))


def test_ela_guarda_o_que_ele_contou_e_ele_corrige_ou_tira(m):
    (c,) = m.dizer("a placa do carro novo é ABC1D23", lambda f: f.guardar("Carro", "Placa", "ABC1D23"))
    assert c["tipo"] == "dado_guardado" and c["valor"] == "ABC1D23"
    r = m.c.post(f"/api/guardados/{c['id']}/corrigir", json={"valor": "ABC1D24"}).json()
    assert r["cartao"]["valor"] == "ABC1D24" and m.g.dados.achar("Carro", "Placa")["valor"] == "ABC1D24"
    m.c.post(f"/api/guardados/{c['id']}/nao", json={})
    assert m.g.dados.achar("Carro", "Placa") is None


def test_ela_nao_guarda_sozinha_o_que_ele_nao_disse(m):
    (c,) = m.dizer("qual a placa?", lambda f: f.guardar("Carro", "Placa", "ZZZ9Z99"))
    assert c["tipo"] == "dado_guardar" and m.g.dados.achar("Carro", "Placa") is None
    r = m.dizer("e a senha?", lambda f: f.guardar("Banco", "Senha", "senha: abacate99"))
    assert r == [] and m.g.dados.achar("Banco", "Senha") is None


def test_valor_que_mudou_pergunta_antes(m):
    m.g.dados.guardar("Thor", "Peso", "11,4 kg")
    (c,) = m.dizer("o Thor pesou 12,1 kg hoje", lambda f: f.guardar("Thor", "Peso", "12,1 kg"))
    assert (c["tipo"], c["antes"], c["valor"]) == ("dado_trocar", "11,4 kg", "12,1 kg")
    m.c.post(f"/api/guardados/{c['id']}/trocar", json={})
    assert m.g.dados.achar("Thor", "Peso")["valor"] == "12,1 kg"


def test_nota_sugerida_uma_vez_por_conversa_com_a_parte_sensivel_no_cofre(m):
    linhas = [{"nome": "Bancada", "valor": "2,40 m"}, {"nome": "Conta", "valor": "agência 0032 conta 88812-3"}]
    fala = "a bancada tem 2,40 m e pago na agência 0032 conta 88812-3"
    (c,) = m.dizer(fala, lambda f: f.sugerir_nota("Cozinha", linhas, "", "", ["Conta"]))
    assert c["protegidos"] == ["Conta"]
    r = m.c.post(f"/api/guardados/{c['id']}/guardar", json={}).json()
    n = m.g.dados.nota_chamada("Cozinha")
    assert n["texto"] == "Bancada: 2,40 m" and m.it.achar("Cozinha")["campos"] == ["Conta"]
    assert "88812" not in json.dumps(r["cartao"]) and r["novos"][0]["tipo"] == "ja_sabia"
    assert m.dizer("e mais", lambda f: f.sugerir_nota("Outra", linhas[:1], "", "")) == []
    assert [s["nome"] for s in m.g.dados.sugestoes()] == ["Outra"]


def test_proteger_tira_o_valor_de_tudo_que_ela_le(m):
    (c,) = m.dizer("a placa é ABC1D23", lambda f: f.guardar("Carro", "Placa", "ABC1D23"))
    did = c["dado"]
    antes = m.c.get(f"/api/dados/{did}/proteger").json()
    assert antes["mensagens"] == 1
    m.c.post(f"/api/dados/{did}/proteger", json={"esquecer": True})
    linha = m.c.get("/api/dados").json()["grupos"][0]["itens"][0]
    assert linha["valor"] == "" and linha["cofre_id"] == m.it.achar("Carro")["id"]
    assert em_disco(m.pasta, "ABC1D23") == []
    vistos = []
    m.dizer("qual a placa?", lambda f: vistos.append(f.consultar("placa do carro")))
    assert vistos[0]["dados"] == [] and vistos[0]["no_cofre"][0]["nome"] == "Carro" and "ABC1D23" not in str(vistos)


def test_mostrar_pede_a_digital_e_senha_nunca_aparece(m, monkeypatch):
    iid = m.c.post(
        "/api/cofre", json={"tipo": "dado", "nome": "Plano", "campos": [{"nome": "Cartão", "valor": "0421"}]}
    )
    iid = iid.json()["id"]
    url = f"/api/cofre/itens/{iid}/mostrar"
    r = m.c.post(url, json={"campo": "Cartão"})
    assert r.status_code == 409 and r.json()["codigo"] == "sem_digital" and "0421" not in r.text
    assert m.c.post(url, json={}, headers=CEL).json()["codigo"] == "confirme"
    assert m.c.post(url, json={"mesmo_assim": True}, headers=CEL).json()["codigo"] == "confirme"
    assert m.c.post(url, json={"confirmado_com": "digital"}, headers=CEL).json() == {"valor": "0421"}
    respostas = iter([presenca.NAO, presenca.OK])
    m.g._pedir = lambda _m: next(respostas)
    r = m.c.post(url, json={"mesmo_assim": True})  # o computador perguntou e a resposta foi não
    assert r.json()["codigo"] == "nao_confirmou"
    assert m.c.post(url, json={}).json() == {"valor": "0421"}
    assert m.c.post(url, json={}).json() == {"valor": "0421"}  # na mesma folga, sem perguntar de novo
    login = m.c.post("/api/cofre", json={"tipo": "login", "nome": "Luz", "site": "luz.exemplo.com.br",
                                         "campos": [{"nome": "Senha", "valor": "abacate-99"}]}).json()  # fmt: skip
    r = m.c.post(f"/api/cofre/itens/{login['id']}/mostrar", json={"mesmo_assim": True})
    assert r.status_code == 403 and "abacate" not in r.text


def test_deixar_ler_volta_para_os_dados(m):
    did = m.g.dados.guardar("Carro", "Renavam", "00123456789")["id"]
    item = m.c.post(f"/api/dados/{did}/proteger", json={}).json()["item"]
    m.g._pedir = lambda _m: presenca.OK
    m.c.post(f"/api/cofre/itens/{item}/deixar-ler", json={"campo": "Renavam"})
    assert m.g.dados.achar("Carro", "Renavam")["valor"] == "00123456789" and m.it.achar("Carro") is None


def test_rotas_de_dados_ja_tem_e_placa_2(m):
    corpo = {"sobre": "Carro", "campos": [{"nome": "Placa", "valor": "ABC1D23"}]}
    assert m.c.post("/api/dados", json=corpo).status_code == 201
    corpo["campos"][0]["valor"] = "XYZ1D23"
    r = m.c.post("/api/dados", json=corpo)
    assert r.status_code == 409 and r.json()["codigo"] == "ja_tem"
    m.c.post("/api/dados", json=corpo | {"com_numero": True})
    itens = m.c.get("/api/dados").json()["grupos"][0]["itens"]
    assert [i["nome"] for i in itens] == ["Placa", "Placa 2"]
    r = m.c.post("/api/dados", json={"sobre": "Eu", "quem": "eu", "campos": [{"nome": "Conta", "valor": "88812-3"}]})
    assert m.it.obter(r.json()["item"])["campos"] == ["Conta"]


def test_cofre_pelas_rotas_pastas_mover_e_apagar(m):
    p = m.c.post("/api/cofre/pastas", json={"nome": "Casa"}).json()
    assert m.c.post("/api/cofre/pastas", json={"nome": "casa"}).json()["erro"] == "Você já tem uma pasta Casa."
    i = m.c.post("/api/cofre", json={"tipo": "nota", "nome": "Alarme", "campos": [{"nome": "Nota", "valor": "atrás"}]})
    i = i.json()["id"]
    m.c.post("/api/cofre/mover", json={"ids": [i], "pasta_id": p["id"]})
    assert m.c.get(f"/api/cofre/itens/{i}").json()["pasta"]["nome"] == "Casa"
    m.c.delete(f"/api/cofre/pastas/{p['id']}")
    assert m.c.get(f"/api/cofre/itens/{i}").json()["pasta"] is None
    assert m.c.delete(f"/api/cofre/itens/{i}").status_code == 204
    assert m.c.get(f"/api/cofre/itens/{i}").status_code == 404


def test_o_no_repassa_as_rotas_novas_e_so_elas():
    for ok in ("cofre", "cofre/itens/a/mostrar", "cofre/pastas/a", "dados/a/proteger", "notas/a/versoes/3",
               "sugestoes/a/guardar", "guardados/a/cofre", "aprovacoes/a/liberar"):  # fmt: skip
        assert proxy.validar({"metodo": "POST", "caminho": f"/api/{ok}"})
    for nao in ("cofre/historico", "cofre/a/valor", "cofre/itens/a/entregar"):
        with pytest.raises(proxy.PedidoInvalido):
            proxy.validar({"metodo": "GET", "caminho": f"/api/{nao}"})


def test_sem_o_valor_exato_oferece_escrever_e_ver_onde_ele_falou(m):
    m.dizer("acho que o filtro da água é um FX")
    antiga = m.n.conversas.mensagens(m.conversa)[-2]
    outra = m.n.conversas.criar()["id"]
    m.conversa, primeira = outra, m.conversa
    (c,) = m.dizer("qual o modelo do filtro?", lambda f: f.escrever("Casa", "Modelo", antiga["episodio_id"]))
    assert c["conversa"]["id"] == primeira and c["conversa"]["mensagem"] == antiga["id"]
    (c,) = m.dizer("e o da geladeira?", lambda f: f.escrever("Casa", "Geladeira", "inventado"))
    assert "conversa" not in c
