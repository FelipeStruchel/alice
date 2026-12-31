"""O cofre completo: o que ele guarda, quem pode usar e o que nunca pode aparecer."""

import sqlite3
from datetime import UTC, datetime, timedelta

import pytest

from alice.cofre import Cofre
from alice.cofre_itens import (
    ItemInexistente,
    JaExiste,
    NaoFuncionou,
    SemLicenca,
    Vencido,
    host_de,
    parece_o_site,
    serve_no_site,
)

NAV = {"quem": "navegador", "quem_titulo": "Navegador da Alice"}


@pytest.fixture
def cofre(tmp_path):
    c = Cofre(tmp_path / "cofre.db")
    c.itens.agora = lambda: datetime(2026, 12, 30, 13, 0, tzinfo=UTC)
    yield c
    c.fechar()


def _luz(c, **k):
    return c.itens.guardar("login", "Conta de luz", [("", "Tr0vao-azul!")], site="https://www.contadeluz.com.br/entrar",
                           usuario="marina@exemplo.com", **k)  # fmt: skip


def _plano(c):
    return c.itens.guardar("dado", "Plano de saúde", [("Carteirinha", "0421 7788 1200"), ("CPF", "529.982.247-25")])


def test_o_que_a_tela_ve_nao_tem_o_valor(cofre, tmp_path):
    luz, plano = _luz(cofre), _plano(cofre)
    nota = cofre.itens.guardar("nota", "Portão", [("", "o controle fica na gaveta azul")])
    visto = repr([luz, plano, nota, cofre.itens.listar(), cofre.itens.obter(luz["id"])])
    for v in ("Tr0vao", "7788", "529.982", "gaveta"):
        assert v not in visto
        assert v.encode() not in (tmp_path / "cofre.db").read_bytes()
    assert luz["site"] == "contadeluz.com.br" and plano["campos"] == ["Carteirinha", "CPF"]


def test_senha_e_chave_nunca_voltam_a_aparecer(cofre):
    for i in (_luz(cofre), cofre.itens.guardar("chave", "Clima", [("", "abcd-1234-efgh")])):
        with pytest.raises(SemLicenca):
            cofre.itens.mostrar(i["id"])
    plano = _plano(cofre)
    assert cofre.itens.mostrar(plano["id"], "carteirinha", onde="celular") == "0421 7788 1200"
    assert cofre.itens.obter(plano["id"])["abertas"][0]["texto"] == "abriu, no celular"


def test_ninguem_usa_sem_liberacao(cofre):
    luz = _luz(cofre)
    usar = {"quem": "navegador", "onde": "contadeluz.com.br", "texto": "entrou no site"}
    with pytest.raises(SemLicenca):
        cofre.itens.entregar(luz["id"], **usar)
    cofre.itens.liberar(luz["id"], **NAV, prazo="vez")
    assert cofre.itens.entregar(luz["id"], **usar) == "Tr0vao-azul!"
    with pytest.raises(SemLicenca):  # era só desta vez
        cofre.itens.entregar(luz["id"], **usar)
    c = cofre.itens.liberar(luz["id"], **NAV, prazo="sempre")
    with pytest.raises(SemLicenca):  # outro conector não aproveita a liberação do navegador
        cofre.itens.entregar(luz["id"], **{**usar, "quem": "clima"})
    cofre.itens.tirar(c["id"])
    with pytest.raises(SemLicenca):
        cofre.itens.entregar(luz["id"], **usar)


def test_prazo_acaba_sozinho_e_a_tela_conta(cofre):
    luz = _luz(cofre)
    cofre.itens.liberar(luz["id"], **NAV, prazo="dias")
    assert cofre.itens.obter(luz["id"])["quem"][0]["ate"].startswith("2027-01-06")
    cofre.itens.agora = lambda: datetime(2027, 1, 7, 13, 0, tzinfo=UTC)
    visto = cofre.itens.obter(luz["id"])
    assert visto["quem"] == [] and len(visto["acabaram"]) == 1
    aberta = {"provas": True}
    cofre.itens.frente_aberta = lambda f: aberta[f]
    cofre.itens.liberar(luz["id"], **NAV, prazo="frente", frente={"id": "provas", "nome": "Provas"})
    assert cofre.itens.valendo(luz["id"], quem="navegador", onde="contadeluz.com.br")
    aberta["provas"] = False
    assert cofre.itens.valendo(luz["id"], quem="navegador", onde="contadeluz.com.br") is None


@pytest.mark.parametrize("onde", [
    "contadeluz-2via.exemplo.net", "contadeluz.com.br.mau.net", "xcontadeluz.com.br", "com.br", "", "javascript:1",
    "contadeluz.com.br@mau.net",
])  # fmt: skip
def test_login_so_vale_no_endereco_dele_nem_com_o_sim(cofre, onde):
    luz = _luz(cofre)
    cofre.itens.liberar(luz["id"], **NAV, prazo="sempre")
    for aprovado in (True, False):
        with pytest.raises(SemLicenca):
            cofre.itens.entregar(luz["id"], quem="navegador", onde=onde, aprovado=aprovado)


def test_enderecos():
    assert serve_no_site("contadeluz.com.br", "https://entrar.contadeluz.com.br/x")
    assert parece_o_site("contadeluz.exemplo.com.br", "contadeluz-2via.exemplo.net")
    assert not parece_o_site("contadeluz.com.br", "padaria.com.br")
    assert host_de("HTTPS://WWW.Exemplo.com/entrar?x=1") == "exemplo.com"
    for ruim in ("com.br", "vercel.app", "localhost", "192.168.0.1", "não é site", "http://", "a b.com"):
        with pytest.raises(ValueError):
            host_de(ruim)


def test_cada_campo_de_um_dado_e_liberado_separado(cofre):
    p = _plano(cofre)
    with pytest.raises(ValueError):
        cofre.itens.liberar(p["id"], **NAV, prazo="dias", onde="clinica.com.br")
    cofre.itens.liberar(p["id"], **NAV, prazo="dias", campo="Carteirinha", onde="clinica.com.br")
    usar = {"quem": "navegador", "campo": "carteirinha"}
    assert cofre.itens.entregar(p["id"], onde="clinica.com.br", **usar) == "0421 7788 1200"
    for outro in ({"campo": "CPF", "onde": "clinica.com.br"}, {"onde": "outra.com.br"}):
        with pytest.raises(SemLicenca):
            cofre.itens.entregar(p["id"], **{**usar, **outro})


def test_nota_segura_ninguem_usa(cofre):
    n = cofre.itens.guardar("nota", "Portão", [("", "código 9911 no alarme")])
    with pytest.raises(SemLicenca):
        cofre.itens.liberar(n["id"], **NAV, prazo="vez")
    with pytest.raises(SemLicenca):
        cofre.itens.entregar(n["id"], quem="navegador", aprovado=True)


def test_vencido_ninguem_usa_ate_trocar(cofre):
    k = cofre.itens.guardar("chave", "Clima", [("", "chave-antiga-1")], vence_em="2026-12-29")
    cofre.itens.liberar(k["id"], quem="clima", quem_titulo="Clima", prazo="sempre")
    with pytest.raises(Vencido):
        cofre.itens.entregar(k["id"], quem="clima", aprovado=True)
    cofre.itens.trocar(k["id"], "chave-nova-22", vence_em="2027-03-30", ciclo=90)
    assert cofre.itens.entregar(k["id"], quem="clima") == "chave-nova-22"


def test_chave_nova_que_nao_funciona_nao_perde_a_antiga(cofre):
    k = cofre.itens.guardar("chave", "Clima", [("", "chave-antiga-1")], vence_em="2027-01-03")
    cofre.itens.liberar(k["id"], quem="clima", quem_titulo="Clima", prazo="sempre")
    with pytest.raises(NaoFuncionou, match="não aceitou"):
        cofre.itens.trocar(k["id"], "errada-123", testar=lambda: "o serviço não aceitou")
    assert cofre.itens.entregar(k["id"], quem="clima") == "chave-antiga-1"
    assert cofre.itens.obter(k["id"])["vence_em"] == "2027-01-03"


def test_avisa_sete_dias_antes_e_no_dia_uma_vez_cada(cofre):
    _luz(cofre, vence_em="2027-01-04")
    assert [x["fase"] for x in cofre.itens.para_avisar()] == ["logo"]
    assert cofre.itens.para_avisar() == []
    cofre.itens.agora = lambda: datetime(2027, 1, 5, 13, 0, tzinfo=UTC)
    assert [x["fase"] for x in cofre.itens.para_avisar()] == ["venceu"]


def test_mudar_o_endereco_tira_quem_podia_usar(cofre):
    luz = _luz(cofre)
    cofre.itens.liberar(luz["id"], **NAV, prazo="sempre")
    assert cofre.itens.editar(luz["id"], site="outraluz.com.br")["quem"] == []


def test_editar_campos_sem_ver_o_valor(cofre):
    p = _plano(cofre)
    campos = [{"nome": "Número", "antes": "Carteirinha"}, {"nome": "Validade", "valor": "12/2028"}]
    novo = cofre.itens.editar(p["id"], campos=campos)
    assert novo["campos"] == ["Número", "Validade"]
    assert cofre.itens.mostrar(p["id"], "Número") == "0421 7788 1200"
    with pytest.raises(ItemInexistente):
        cofre.itens.mostrar(p["id"], "CPF")
    with pytest.raises(ValueError, match="Escreva o valor de Plano"):
        cofre.itens.editar(p["id"], campos=[{"nome": "Plano"}])


def test_pastas(cofre):
    casa = cofre.itens.criar_pasta("Casa")
    with pytest.raises(JaExiste, match="Você já tem uma pasta Casa"):
        cofre.itens.criar_pasta(" casa ")
    luz = _luz(cofre, pasta_id=casa["id"])
    with pytest.raises(JaExiste):
        cofre.itens.guardar("chave", "CONTA DE LUZ", [("", "xxxx")])
    cofre.itens.liberar(luz["id"], **NAV, prazo="sempre")
    cofre.itens.apagar_pasta(casa["id"])
    visto = cofre.itens.obter(luz["id"])
    assert visto["pasta"] is None and visto["quem"]
    cofre.itens.apagar(luz["id"])
    assert cofre.itens.listar() == []


def test_mascara_o_valor_com_e_sem_separador_e_em_pedacos(cofre):
    _plano(cofre)
    _luz(cofre)
    cofre.itens.guardar("nota", "Portão", [("", "controle na gaveta\nalarme com a Marina")])
    t = cofre.mascarar("a carteirinha é 042177881200, ou 0421.7788.1200; senha Tr0vao-azul! e alarme com a Marina")
    for v in ("7788", "Tr0vao", "alarme com"):
        assert v not in t
    assert "[REDIGIDO:cofre:Plano de saúde, Carteirinha]" in t
    assert cofre.mascarar("pedido 10421778812009") == "pedido 10421778812009"
    m = cofre.mascarador()
    saiu = "".join(m.alimentar(x) for x in ("o número é 04", "21 77", "88", " 1200", " e pronto")) + m.terminar()
    assert saiu == "o número é [REDIGIDO:cofre:Plano de saúde, Carteirinha] e pronto"


def test_a_mascara_ve_o_que_outro_processo_guardou(tmp_path, cofre):
    assert cofre.mascarar("abcd-9999-zz") == "abcd-9999-zz"
    outro = Cofre(tmp_path / "cofre.db")
    outro.itens.guardar("chave", "Clima", [("", "abcd-9999-zz")])
    assert "9999" not in cofre.mascarar("abcd-9999-zz")
    outro.fechar()


def test_escondido_dura_um_dia_e_nao_aparece(cofre, tmp_path):
    e = cofre.itens.esconder("c1", "github", "ghp_abcdefabcdefabcdef")
    assert b"ghp_abc" not in (tmp_path / "cofre.db").read_bytes()
    assert "ghp_" not in cofre.mascarar("token ghp_abcdefabcdefabcdef")
    assert cofre.itens.abrir_escondido(e) == "ghp_abcdefabcdefabcdef"
    base = cofre.itens.agora()
    cofre.itens.agora = lambda: base + timedelta(days=2)
    with pytest.raises(ItemInexistente):
        cofre.itens.abrir_escondido(e)


def test_os_segredos_da_tela_antiga_viram_itens_e_os_da_alice_ficam(tmp_path):
    c = Cofre(tmp_path / "cofre.db")
    c.cadastrar("clima", "valor-do-clima", descricao="previsão", tipo="chave_api")
    c.cadastrar("chave:voyage", "valor-da-voyage", tipo="chave_api")
    c.trazer_os_antigos()
    c.trazer_os_antigos()
    assert [i["nome"] for i in c.itens.listar()] == ["clima"]
    assert [s["nome"] for s in c.listar()] == ["chave:voyage"]
    assert "valor-do-clima" not in c.mascarar("valor-do-clima valor-da-voyage")
    c.fechar()
    assert sqlite3.connect(tmp_path / "cofre.db").execute("SELECT COUNT(*) FROM segredo").fetchone()[0] == 1
