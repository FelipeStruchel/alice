"""O que está no cofre sendo usado: num site, numa mensagem, num login e na chave de um conector. O valor só sai depois
do sim, só para aquele lugar, e o modelo, o histórico e a fila ficam com o nome."""

import json
from datetime import timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app
from alice.conectores import Conector
from alice.guardados import pedidos
from alice.llm.falso import ProvedorFalso
from alice.navegador import ControleNavegador
from alice.nucleo import Nucleo
from alice.portao.ligacao import Alvo
from alice.portao.portao import Contexto, Portao
from alice.portao.servidor import Limpador, Servidor
from alice.whatsapp import WorkerFalso
from conector_exemplo import LigacaoFalsa, manifesto
from test_navegador import GatewayFalso, login

PC = "http://localhost:8766"
CEL = {"X-Alice-Aparelho": "Celular"}
CARTEIRINHA = "0421 7788 1200"
SENHA = "abacate-roxo-99"
LUGAR = "{{cofre:Plano de saúde/Carteirinha|para marcar o exame}}"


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
    x.n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"), llm_sintese=ProvedorFalso("ok"))
    x.gw = GatewayFalso()
    x.nav = x.n.ligar_navegador(
        ControleNavegador("http://nav", "tok", cliente=httpx.Client(transport=httpx.MockTransport(x.gw)))
    )
    x.nav.em_segundo_plano = lambda f: f()
    x.zap = WorkerFalso()
    x.n.ligar_whatsapp(x.zap, tmp_path)
    x.it, x.fila = x.n.cofre.itens, x.n.aprovacoes
    x.c = TestClient(criar_app(x.n), base_url=PC)
    x.plano = x.it.guardar("dado", "Plano de saúde", [("Carteirinha", CARTEIRINHA), ("CPF", "529.982.247-25")])["id"]
    yield x
    x.n.fechar()


@pytest.fixture
def site(m, monkeypatch):
    """O processo do modelo falando com o navegador: `abre(url)` muda a página, `digita(texto)` é a ferramenta type."""
    monkeypatch.setattr(pedidos, "ESPERA", 0.0)
    from alice.portao import navegador

    onde = {"url": "https://www.clinica.example/exames", "dominio": "www.clinica.example"}
    lig = LigacaoFalsa({"tabs_list": lambda _a: {"status": "ok", "abas": [{"id": "t1", **onde}]},
                        "type": lambda a: {"status": "ok", "eco": a["texto"]}})  # fmt: skip
    monkeypatch.setattr(navegador, "_alvo", lambda: Alvo(url="http://127.0.0.1:1/mcp"))
    limpar = Limpador(m.pasta)
    from alice.aprovacoes import Aprovacoes

    p = Portao(
        m.pasta,
        {"navegador": navegador.conector()},
        m.n.portao.livro,
        Aprovacoes(m.pasta / "aprovacoes.db", None),
        ligar=lambda _c: lig,
    )
    p.segredos = pedidos.Segredos(limpar.cofre.itens, p.fila)

    class S:
        def abre(self, dominio, esquema="https"):
            onde.update(url=f"{esquema}://{dominio}/x", dominio=dominio)

        def digita(self, texto, ferramenta="type", **ctx):
            s = Servidor(p, "navegador", Contexto(conversa="c1", resposta="r1", **ctx), limpar)
            r = s.chamar(ferramenta, {"aba": "t1", "ref": "e1", "texto": texto})
            return "\n".join(b.text for b in r.content)

        def chegou(self):
            return [a["texto"] for n, a in lig.chamadas if n == "type"]

    return S()


def liberar(m, pid, **k):
    return m.c.post(f"/api/aprovacoes/{pid}/liberar", json=k)


def test_num_site_so_depois_do_sim_e_so_naquele_endereco(m, site):
    r = json.loads(site.digita(LUGAR))
    assert r["situacao"] == "esperando_o_sim" and site.chegou() == []
    (p,) = m.fila.listar()
    assert p["dados"]["resumo"] == (
        "O Navegador quer escrever **Plano de saúde, Carteirinha** em **clinica.example**, para marcar o exame."
    )
    site.digita(LUGAR)
    assert len(m.fila.listar()) == 1  # insistir não enche a fila
    assert liberar(m, p["id"], prazo="dias").status_code == 200
    saida = site.digita(LUGAR)
    assert site.chegou() == [CARTEIRINHA] and CARTEIRINHA not in saida and "REDIGIDO:cofre" in saida
    i = m.it.obter(m.plano)
    assert i["quem"][0]["onde"] == "clinica.example" and i["usos"][0]["texto"] == "preenchida em clinica.example"
    h = m.n.portao.livro.historico()["itens"][0]
    assert h["segredo"] == "Plano de saúde, Carteirinha" and CARTEIRINHA not in json.dumps(h)
    # outro campo, outro site, página sem https: nada disso foi liberado
    assert "esperando_o_sim" in site.digita("{{cofre:Plano de saúde/CPF}}")
    site.abre("clinica.example.golpe.net")
    assert "esperando_o_sim" in site.digita(LUGAR)
    site.abre("clinica.example", "http")
    assert "nada foi preenchido" in site.digita(LUGAR)
    assert site.chegou() == [CARTEIRINHA]


def test_so_desta_vez_vale_uma_vez(m, site):
    site.digita(LUGAR)
    liberar(m, m.fila.listar()[0]["id"], prazo="vez")
    site.digita(LUGAR)
    assert "esperando_o_sim" in site.digita(LUGAR) and site.chegou() == [CARTEIRINHA]


def test_o_que_nao_pode_ir_para_uma_pagina(m, site):
    m.it.guardar("login", "Luz", [("", SENHA)], site="luz.example")
    m.it.guardar("nota", "Alarme", [("", "atrás do quadro da sala")])
    for lugar in ("{{cofre:Luz}}", "{{cofre:Alarme}}", "{{cofre:Não existe/X}}"):
        assert "nada foi preenchido" in site.digita(lugar)
    assert "nada foi preenchido" in site.digita(LUGAR, ferramenta="tab_open")
    assert "nada foi preenchido" in site.digita(LUGAR, sem_ninguem=True)
    assert m.fila.listar() == [] and site.chegou() == []


def test_campo_que_falta_so_agora_ou_guardado(m, site):
    lugar = "{{cofre:Plano de saúde/Validade}}"
    site.digita(lugar)
    (p,) = m.fila.listar()
    assert p["dados"]["o_que"] == "campo_falta"
    assert liberar(m, p["id"], valor="").status_code == 400
    liberar(m, p["id"], valor="12/2031", so_agora=True)
    site.digita(lugar)
    assert site.chegou() == ["12/2031"] and "Validade" not in m.it.obter(m.plano)["campos"]
    assert "12/2031" not in json.dumps(m.c.get("/api/aprovacoes?aba=aprovadas").json())
    site.digita(lugar)
    liberar(m, m.fila.listar()[0]["id"], valor="01/2032")
    site.digita(lugar)
    assert site.chegou()[-1] == "01/2032" and "Validade" in m.it.obter(m.plano)["campos"]


def test_pelo_celular_liberar_pede_a_digital(m, site):
    site.digita(LUGAR)
    pid = m.fila.listar()[0]["id"]
    assert m.c.post(f"/api/aprovacoes/{pid}/liberar", json={"prazo": "dias"}, headers=CEL).status_code == 403
    corpo = {"prazo": "dias", "confirmado_com": "digital"}
    assert m.c.post(f"/api/aprovacoes/{pid}/liberar", json=corpo, headers=CEL).status_code == 200


# --- mensagem ------------------------------------------------------------------------------------------------


def test_na_mensagem_o_valor_entra_so_ao_mandar(m):
    m.zap.conexao = "conectado"
    p = m.fila.criar("mensagem", texto="Oi! A carteirinha é {{cofre:Plano de saúde/Carteirinha}}.", destino="Clínica",
                     conversa_ext="5514@s.whatsapp.net")  # fmt: skip
    r = m.c.post(f"/api/aprovacoes/{p['id']}/como-vai-chegar", json={})
    assert r.json()["codigo"] == "sem_digital" and CARTEIRINHA not in r.text
    r = m.c.post(f"/api/aprovacoes/{p['id']}/como-vai-chegar", json={"mesmo_assim": True})
    assert r.json()["texto"] == f"Oi! A carteirinha é {CARTEIRINHA}."
    feito = m.c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={}).json()
    assert feito["estado"] == "enviada", feito["falha"]
    assert m.zap.enviados[0]["texto"] == f"Oi! A carteirinha é {CARTEIRINHA}."
    assert CARTEIRINHA not in json.dumps(feito) and CARTEIRINHA not in json.dumps(m.fila.avisos())
    assert m.it.obter(m.plano)["usos"][0]["texto"] == "na mensagem para Clínica que você aprovou"


def test_mensagem_com_item_que_sumiu_ou_venceu_nao_sai(m):
    m.zap.conexao = "conectado"
    p = m.fila.criar("mensagem", texto="{{cofre:Plano de saúde/Carteirinha}}", destino="C", conversa_ext="1@s")
    ontem = (m.it.agora() - timedelta(days=1)).date().isoformat()
    m.it.editar(m.plano, vence_em=ontem)
    assert m.c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={}).status_code == 409
    m.it.apagar(m.plano)
    assert m.c.post(f"/api/aprovacoes/{p['id']}/aprovar", json={}).status_code == 409
    assert m.zap.enviados == []


# --- login ---------------------------------------------------------------------------------------------------


def do_login(m, pid="l1", dominio="contadeluz.example", **kw):
    p = login(pid, dominio=dominio, url=f"https://{dominio}/entrar", **kw)
    m.gw.pendentes[pid] = p
    return m.nav.garantir(p)


def preencher(m, pid, **k):
    return m.c.post(f"/api/aprovacoes/{pid}/navegador/preencher", json=k)


@pytest.fixture
def luz(m):
    return m.it.guardar(
        "login", "Conta de luz", [("", SENHA)], site="contadeluz.example", usuario="marina@exemplo.com"
    )["id"]


def test_entra_com_o_login_do_cofre_e_deixa_de_perguntar(m, luz):
    item = do_login(m)
    v = m.c.get(f"/api/aprovacoes/{item['id']}").json()["pedido"]
    assert [x["nome"] for x in v["do_cofre"]] == ["Conta de luz"] and SENHA not in json.dumps(v)
    r = preencher(m, item["id"], item=luz, nao_perguntar=True)
    assert r.json()["desfecho"] == "entrou" and SENHA not in r.text
    assert m.gw.preenchidos == [{"valores": {"usuario": "marina@exemplo.com", "senha": SENHA}, "enviar": True}]
    assert m.it.obter(luz)["quem"][0]["sem_perguntar"]
    outro = do_login(m, "l2")  # da próxima vez, entra sozinha
    assert m.fila.obter(outro["id"])["estado"] == "feita" and len(m.gw.preenchidos) == 2


def test_endereco_parecido_nao_recebe_nada(m, luz):
    item = do_login(m, dominio="contadeluz-2via.example.net")
    v = m.c.get(f"/api/aprovacoes/{item['id']}").json()["pedido"]
    assert v["parece"]["site"] == "contadeluz.example" and v["do_cofre"] == []
    assert preencher(m, item["id"], item=luz).status_code == 409
    assert preencher(m, item["id"], usuario="a", senha="b").status_code == 409
    assert m.gw.preenchidos == []


def test_senha_do_cofre_recusada_e_atualizada(m, luz):
    item = do_login(m)
    proximo = login("l2", dominio="contadeluz.example", url="https://contadeluz.example/entrar")
    m.gw.resposta_preencher = {"status": "ok", "desfecho": "proximo_passo", "proximo": proximo}
    r = preencher(m, item["id"], item=luz).json()
    assert r["proximo"]["recusado"]["nome"] == "Conta de luz"
    m.gw.resposta_preencher = {"status": "ok", "desfecho": "entrou"}
    preencher(m, r["proximo"]["id"], senha="nova-senha-77", atualizar=True)
    assert m.gw.preenchidos[-1]["valores"] == {"usuario": "marina@exemplo.com", "senha": "nova-senha-77"}
    assert m.it.entregar(luz, quem="x", onde="contadeluz.example", aprovado=True) == "nova-senha-77"


def test_login_novo_so_vai_para_o_cofre_se_o_site_aceitar(m):
    item = do_login(m, dominio="internet.example")
    corpo = {"usuario": "casa@exemplo.com", "senha": SENHA, "guardar": {"nome": "Internet de casa"}}
    m.gw.resposta_preencher = {"status": "ok", "desfecho": "proximo_passo",
                               "proximo": login("l2", dominio="internet.example")}  # fmt: skip
    r = preencher(m, item["id"], **corpo).json()
    assert m.it.achar("Internet de casa") is None and r["guardou"] is None
    m.gw.resposta_preencher = {"status": "ok", "desfecho": "entrou"}
    r = preencher(m, r["proximo"]["id"], **corpo).json()
    assert r["guardou"]["nome"] == "Internet de casa"
    assert m.it.achar("Internet de casa")["usuario"] == "casa@exemplo.com"


def test_email_num_passo_e_senha_no_outro(m, luz):
    so_email = [{"chave": "usuario", "numero": 1, "rotulo": "E-mail"}]
    so_senha = login("l2", dominio="contadeluz.example", campos=[{"chave": "senha", "numero": 1, "rotulo": "Senha"}])
    item = do_login(m, campos=so_email)
    respostas = [
        {"status": "ok", "desfecho": "proximo_passo", "proximo": so_senha},
        {"status": "ok", "desfecho": "entrou"},
    ]
    type(m.gw).resposta_preencher = property(lambda _s: respostas.pop(0), lambda _s, _v: None)
    try:
        assert preencher(m, item["id"], item=luz).json()["desfecho"] == "entrou"
    finally:
        del type(m.gw).resposta_preencher
    assert [p["valores"] for p in m.gw.preenchidos] == [{"usuario": "marina@exemplo.com"}, {"senha": SENHA}]


def test_o_que_o_navegador_digita_fica_com_o_nome_na_fila(m):
    from test_navegador import pedido

    p = m.nav.garantir(pedido("p9", valores=[CARTEIRINHA], efeito=f"Digitar {CARTEIRINHA}"))
    assert "0421" not in json.dumps(p) and "cofre:Plano de saúde, Carteirinha" in p["dados"]["valores"][0]


# --- chave de um conector --------------------------------------------------------------------------------------


@pytest.fixture
def clima(m):
    mani = manifesto()
    a = next(iter(mani["_meta"].values()))["alice"]
    a |= {
        "execucao": {"comando": ["nada"], "pasta": "."},
        "segredos": [{"nome": "Chave do clima", "variavel": "CLIMA_KEY", "ajuda": "", "link": ""}],
        "testar": "procurar_disco",
    }
    c = Conector("clima", "Clima", "Previsão", mani, fora=True)
    p = m.n.portao
    p.conectores["clima"] = c
    p._conferir_fora = lambda *_a, **_k: None
    m.ambientes = []
    m.lig = LigacaoFalsa({"procurar_disco": lambda _a: {"erro": "chave"} if m.recusa else {"ok": 1}})
    m.recusa = False

    def ligar(con):
        m.ambientes.append(dict(p._com_as_chaves(con).ambiente))
        m.lig.viva = True
        return m.lig

    p._ligar = ligar
    return c


def test_conector_pede_a_chave_guarda_e_recebe(m, clima):
    r = m.n.portao.passar("clima", "procurar_disco", {"nome": "x"}, Contexto(conversa="c1"))[1]
    assert r["situacao"] == "precisa_de_chave"
    (p,) = m.c.get("/api/aprovacoes").json()["itens"]
    assert p["dados"]["o_que"] == "falta" and p["dados"]["nome"] == "Chave do clima"
    r = liberar(m, p["id"], valor="chave-do-clima-123", vence_em=None)
    assert r.json()["estado"] == "feita" and "chave-do-clima-123" not in r.text
    r = m.n.portao.passar("clima", "procurar_disco", {"nome": "x"}, Contexto(conversa="c1"))[1]
    assert r["situacao"] == "precisa_aprovacao"  # agora é só o sim de sempre, de um conector de fora
    m.n.portao.ligacao("clima")
    assert m.ambientes[-1]["CLIMA_KEY"] == "chave-do-clima-123"


def test_chave_vencida_para_e_trocar_testa(m, clima):
    i = m.it.guardar("chave", "Chave do clima", [("", "velha-chave-1")])["id"]
    m.it.liberar(i, quem="conector:clima", quem_titulo="Clima", prazo="sempre")
    m.it.editar(i, vence_em=m.it.agora().date().isoformat())
    r = m.n.portao.passar("clima", "procurar_disco", {"nome": "x"}, Contexto(conversa="c1"))[1]
    assert r["situacao"] == "chave_vencida" and m.n.segredos.chaves("conector:clima", "Clima", clima.segredos) == {}
    m.recusa = True
    r = m.c.post(f"/api/cofre/itens/{i}/valor", json={"valor": "errada-1"})
    assert r.json()["codigo"] == "nao_funcionou" and m.it.obter(i)["situacao"] == "venceu"
    m.recusa = False
    assert m.c.post(f"/api/cofre/itens/{i}/valor", json={"valor": "nova-chave-2"}).status_code == 200
    m.n.portao.ligacao("clima")
    assert m.ambientes[-1]["CLIMA_KEY"] == "nova-chave-2" and m.fila.listar() == []  # o pedido de trocar saiu da fila


def test_avisa_sete_dias_antes_no_dia_e_amanha(m, monkeypatch):
    dia = m.it.agora() + timedelta(days=5)
    i = m.it.guardar("login", "Conta de luz", [("", SENHA)], site="luz.example", vence_em=dia.date().isoformat())["id"]
    monkeypatch.setattr("alice.nucleo.hora_de_avisar", lambda: True)
    m.n.avisar_do_cofre()
    m.n.avisar_do_cofre()
    avisos = [a for a in m.fila.avisos() if a["tipo"] == "cofre"]
    assert [a["titulo"] for a in avisos] == ["A senha de Conta de luz vence em 5 dias"]
    assert [x["id"] for x in m.c.get("/api/cofre/avisos").json()] == [i]
    m.c.post(f"/api/cofre/itens/{i}/adiar")
    assert m.c.get("/api/cofre/avisos").json() == []
