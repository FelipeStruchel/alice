from datetime import UTC, datetime, timedelta

import pytest

from alice.busca import Busca
from alice.memoria import Memoria
from alice.sqlite_repo import RepositorioSQLite, consulta_fts_ou, radical
from alice.vetorial import ServicoFalso

T0 = datetime(2026, 12, 1, 12, tzinfo=UTC)


@pytest.fixture
def repo(tmp_path):
    r = RepositorioSQLite(tmp_path / "m.db")
    yield r
    r.fechar()


def gravar(repo, *textos, escopo="pessoal"):
    mem = Memoria(repo)
    return [
        mem.registrar(t, origem="teste", escopo=escopo, ocorreu_em=T0 + timedelta(minutes=i)).id
        for i, t in enumerate(textos)
    ]


class Relogio:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


def test_radical_tira_o_plural():
    assert radical("cachorros") == "cachorro"
    assert radical("flores") == "flor"
    assert radical("mês") == "mês"
    assert consulta_fts_ou(['nome "x"', "cachorros"]) == '"nome"* OR "x"* OR "cachorro"*'


def test_so_palavras_acha_plural_e_avisa(repo):
    (eid,) = gravar(repo, "Meu cachorro se chama Thor.")
    r = Busca(repo).buscar("Como estão os cachorros?")
    assert [i["episodio_id"] for i in r.itens] == [eid]
    assert r.cobertura.modo == "palavras" and "serviço de vetor desligado" in r.cobertura.avisos[0]


def test_vetor_acha_o_que_as_palavras_nao_acham(repo):
    s = ServicoFalso()
    _, alvo = gravar(repo, "Conta de luz veio alta.", "Levei o Thor para vacinação anual.")
    # "vacinar" não casa com "vacinação" por palavra nem por radical, mas os trigramas aproximam
    assert Busca(repo).buscar("vacinar").itens == []
    r = Busca(repo, s).buscar("vacinar")
    assert r.itens[0]["episodio_id"] == alvo and "vetor" in r.itens[0]["vias"]
    assert r.cobertura.modo == "palavras+vetor+rerank" and r.cobertura.com_vetor == 2


def test_indexa_so_o_que_falta(repo):
    s = ServicoFalso()
    gravar(repo, "um", "dois tres")
    b = Busca(repo, s)
    assert b.indexar_pendentes() == 2
    assert b.indexar_pendentes() == 0
    gravar(repo, "quatro cinco")
    assert b.indexar_pendentes() == 1


def test_trocar_de_modelo_refaz_os_vetores(repo):
    gravar(repo, "um texto qualquer")
    Busca(repo, ServicoFalso(modelo="m1")).indexar_pendentes()
    assert Busca(repo, ServicoFalso(modelo="m2")).indexar_pendentes() == 1
    assert repo.assinatura_vetores("m1")[0] == 0 and repo.assinatura_vetores("m2")[0] == 1


def test_esquecer_apaga_o_vetor(repo):
    s = ServicoFalso()
    a, b = gravar(repo, "Thor adora bola.", "Thor tem medo de fogos.")
    busca = Busca(repo, s)
    assert len(busca.buscar("Thor").itens) == 2
    Memoria(repo).esquecer([a])
    assert repo.assinatura_vetores(s.modelo)[0] == 1
    assert [i["episodio_id"] for i in busca.buscar("Thor").itens] == [b]


def test_vetor_de_episodio_esquecido_no_meio_nao_e_salvo(repo):
    assert repo.salvar_vetores("m", [("ep_que_nao_existe", 2, b"\x00" * 8)]) == 0


def test_servico_fora_cai_para_palavras_e_volta_sozinho(repo):
    s, rel = ServicoFalso(), Relogio()
    (eid,) = gravar(repo, "Meu cachorro se chama Thor.")
    s.falhar = True
    b = Busca(repo, s, relogio=rel, pausa_apos_falha=60)
    r = b.buscar("cachorro")
    assert [i["episodio_id"] for i in r.itens] == [eid]
    assert r.cobertura.modo == "palavras" and any("fora do ar" in a for a in r.cobertura.avisos)
    chamadas = len(s.chamadas)
    b.buscar("cachorro")  # em pausa: nem tenta (sem esperar timeout a cada mensagem)
    assert len(s.chamadas) == chamadas
    s.falhar = False
    rel.t = 61
    r = b.buscar("cachorro")
    assert r.cobertura.modo == "palavras+vetor+rerank" and r.cobertura.com_vetor == 1


def test_rerank_fora_mantem_a_ordem_da_fusao(repo):
    s = ServicoFalso()
    gravar(repo, "Thor adora bola.")
    s.falhar_rerank = True
    r = Busca(repo, s, pausa_apos_falha=0).buscar("Thor")
    assert len(r.itens) == 1 and r.cobertura.modo == "palavras+vetor"
    assert any("sem rerank" in a for a in r.cobertura.avisos)


def test_corte_do_rerank_apara_o_que_vem_depois_do_minimo(repo):
    gravar(repo, "Thor adora bola.", "Conta de luz veio alta.", "Pizza de calabresa.")
    r = Busca(repo, ServicoFalso(), k_minimo=1, corte_rerank=0.2).buscar("Thor bola")
    assert [i["texto"] for i in r.itens] == ["Thor adora bola."]
    assert len(r.notas_rerank) == 3


def test_minimo_passa_mesmo_com_nota_baixa(repo):
    # Na primeira rodada real, positivas com a lembrança certa em 1º tinham nota < 0,02 e sumiam.
    gravar(repo, "Thor adora bola.", "Conta de luz veio alta.")
    r = Busca(repo, ServicoFalso(), k_minimo=2, corte_rerank=0.99).buscar("Thor bola")
    assert len(r.itens) == 2 and r.itens[0]["texto"] == "Thor adora bola."


def test_rrf_premia_quem_aparece_nas_duas_listas(repo):
    a, b = gravar(repo, "Thor adora bola de tênis.", "bola")
    s = ServicoFalso(rerank=False)
    r = Busca(repo, s).buscar("Thor adora bola")
    assert r.itens[0]["episodio_id"] == a and set(r.itens[0]["vias"]) == {"palavras", "vetor"}


def test_peso_por_item_reordena_sem_filtrar(repo):
    # gancho do status da frente (ativa/pausada/finalizada): finalizada pesa menos, não some
    a, b = gravar(repo, "Thor adora bola.", "Thor adora bola!", escopo="frente:velha")

    def peso(ep):
        return 0.1 if ep["episodio_id"] == a else 1.0

    r = Busca(repo, ServicoFalso(rerank=False), peso_item=peso).buscar("Thor adora bola")
    assert [i["episodio_id"] for i in r.itens] == [b, a]


def test_excluir_e_escopo(repo):
    (a,) = gravar(repo, "Thor adora bola.")
    (b,) = gravar(repo, "Thor dorme muito.", escopo="rotina")
    busca = Busca(repo, ServicoFalso())
    assert [i["episodio_id"] for i in busca.buscar("Thor", escopo="rotina").itens] == [b]
    assert a not in [i["episodio_id"] for i in busca.buscar("Thor", excluir=frozenset([a])).itens]


def test_cobertura_conta_o_que_falta_vetorizar(repo):
    s = ServicoFalso()
    gravar(repo, *[f"lembrança número {i}" for i in range(5)])
    b = Busca(repo, s)
    b.indexar_pendentes = lambda *a, **k: 0  # simula a indexação atrasada
    r = b.buscar("lembrança")
    assert r.cobertura.com_vetor == 0 and any("5 lembranças ainda sem vetor" in a for a in r.cobertura.avisos)


def test_matriz_cresce_com_vetores_novos_e_reler_apos_esquecer(repo):
    s = ServicoFalso()
    (a,) = gravar(repo, "Thor adora bola.")
    b = Busca(repo, s)
    b.buscar("Thor")
    ids0 = b._cache[1]
    gravar(repo, "Thor dorme no sofá.")
    b.buscar("Thor")
    assert len(b._cache[1]) == 2 and b._cache[1][0] == ids0[0]
    Memoria(repo).esquecer([a])
    assert a not in [i["episodio_id"] for i in b.buscar("Thor").itens]
    assert a not in b._cache[1]


class RerankFixo(ServicoFalso):
    """Notas de rerank escolhidas pelo teste, pela primeira palavra de cada passagem."""

    def __init__(self, notas):
        super().__init__()
        self.notas = notas

    def rerank(self, pergunta, passagens):
        return [self.notas.get(p.split()[0], 0.0) for p in passagens]


def test_corte_relativo_tira_do_minimo_o_que_fica_muito_abaixo_do_primeiro(repo):
    gravar(repo, "Alfa Thor bola.", "Beta Thor bola.", "Gama Thor bola.")
    s = RerankFixo({"Alfa": 0.80, "Beta": 0.40, "Gama": 0.01})
    assert len(Busca(repo, s).buscar("Thor bola").itens) == 3  # desligado: o mínimo de 3 passa inteiro
    r = Busca(repo, s, corte_relativo=0.1).buscar("Thor bola")
    assert [i["texto"].split()[0] for i in r.itens] == ["Alfa", "Beta"]


def test_corte_relativo_nunca_tira_o_primeiro(repo):
    gravar(repo, "Alfa Thor bola.", "Beta Thor bola.")
    s = RerankFixo({"Alfa": 0.0004, "Beta": 0.0})
    r = Busca(repo, s, corte_relativo=0.5).buscar("Thor bola")
    assert [i["texto"].split()[0] for i in r.itens] == ["Alfa"]


def test_pergunta_e_saudacao_ficam_no_log_mas_nao_voltam_como_lembranca(repo):
    pergunta, oi, fato = gravar(repo, "qual o nome do meu cachorro?", "oi, bom dia", "Meu cachorro se chama Thor.")
    for servico in (None, ServicoFalso()):
        r = Busca(repo, servico).buscar("Qual é o nome do meu cachorro?")
        assert [i["episodio_id"] for i in r.itens] == [fato]
    assert repo.obter_episodio(pergunta) and repo.obter_episodio(oi)  # o log continua inteiro


def test_corte_relativo_do_ambiente(monkeypatch):
    from alice.busca import corte_relativo_do_ambiente

    for valor, esperado in (("0.2", 0.2), ("abc", 0.0), ("1.5", 0.0), ("-1", 0.0)):
        monkeypatch.setenv("ALICE_CORTE_RELATIVO", valor)
        assert corte_relativo_do_ambiente() == esperado
    monkeypatch.delenv("ALICE_CORTE_RELATIVO")
    assert corte_relativo_do_ambiente() == 0.0
