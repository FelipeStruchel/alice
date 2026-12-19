from datetime import datetime, timedelta, timezone

import pytest

from alice.busca import Busca
from alice.llm import Evento
from alice.llm.falso import ProvedorFalso
from alice.memoria import Memoria
from alice.sintese import NAO_CONSTA, SISTEMA_SINTESE, Sintetizador, diz_nao_consta
from alice.sqlite_repo import RepositorioSQLite
from alice.vetorial import ServicoFalso

T0 = datetime(2026, 12, 1, 12, tzinfo=timezone.utc)


@pytest.fixture
def repo(tmp_path):
    r = RepositorioSQLite(tmp_path / "m.db")
    mem = Memoria(r)
    for i, t in enumerate(["Meu cachorro se chama Thor.", "A conta de luz veio alta."]):
        mem.registrar(t, origem="teste", escopo="pessoal", ocorreu_em=T0 + timedelta(days=i))
    yield r
    r.fechar()


def test_responde_curto_citando_a_fonte(repo):
    llm = ProvedorFalso("O cachorro se chama Thor [1].")
    r = Sintetizador(Busca(repo, ServicoFalso()), llm).responder("nome do cachorro")
    assert r.texto == "O cachorro se chama Thor [1]." and not r.nao_consta
    assert r.fontes == [r.itens[0]["episodio_id"]] and "Thor" in r.itens[0]["texto"]
    chamada = llm.chamadas[0]
    assert chamada["sistema"] == SISTEMA_SINTESE and chamada["sessao_id"] is None
    assert "[1] (" in chamada["prompt"] and "Pergunta: nome do cachorro" in chamada["prompt"]


def test_nao_consta_nao_cita_fonte_e_traz_cobertura(repo):
    r = Sintetizador(Busca(repo, ServicoFalso()), ProvedorFalso("Não consta [1].")).responder("cachorro")
    assert r.nao_consta and r.fontes == []
    d = r.como_dict()
    assert d["cobertura"]["episodios"] == 2 and d["cobertura"]["modo"] == "palavras+vetor+rerank"
    assert "busquei em 2 lembranças" in d["cobertura"]["resumo"]


def test_sem_nada_encontrado_nem_chama_o_modelo(repo):
    llm = ProvedorFalso("não deveria ser chamado")
    r = Sintetizador(Busca(repo), llm).responder("bicicleta")
    assert r.texto == NAO_CONSTA and r.nao_consta and llm.chamadas == []
    assert r.cobertura.modo == "palavras"


def test_numero_de_fonte_inventado_e_ignorado(repo):
    r = Sintetizador(Busca(repo, ServicoFalso()), ProvedorFalso("Thor [9] [1]")).responder("cachorro")
    assert len(r.fontes) == 1


def test_erro_do_modelo_vira_excecao(repo):
    class Quebrado(ProvedorFalso):
        def conversar(self, prompt, *, sistema, sessao_id=None):
            yield Evento("erro", "limite do plano")

    with pytest.raises(RuntimeError, match="limite"):
        Sintetizador(Busca(repo, ServicoFalso()), Quebrado()).responder("cachorro")


def test_reconhece_nao_consta_com_ou_sem_acento():
    assert diz_nao_consta("Não consta.") and diz_nao_consta("nao consta") and not diz_nao_consta("Consta: Thor")
