from datetime import UTC, datetime

from alice.busca import Busca
from alice.grafo.consulta import SintetizadorComGrafo, validade
from alice.grafo.derivador import FatoGrafo
from alice.llm.falso import ProvedorFalso
from alice.memoria import Memoria
from alice.sqlite_repo import RepositorioSQLite


def fato(texto, inicio, fim=None, eps=("ep_x",)):
    return FatoGrafo(
        fato=texto,
        relacao="LOCALIZADO_EM",
        valido_em=inicio,
        invalido_em=fim,
        criado_em=inicio,
        expirado_em=fim,
        refs_motor=["r"],
        episodio_ids=list(eps),
    )


class GrafoFixo:
    def __init__(self, fatos, quebrar=False):
        self.fatos, self.quebrar, self.perguntas = fatos, quebrar, []

    def buscar(self, consulta, limite):
        self.perguntas.append(consulta)
        if self.quebrar:
            raise ConnectionError("neo4j fora")
        return self.fatos[:limite]


def montar(tmp_path, grafo, resposta):
    repo = RepositorioSQLite(tmp_path / "m.db")
    mem = Memoria(repo)
    r = mem.registrar(
        "A dentista fica na Rua das Acácias", origem="c", escopo="p", ocorreu_em=datetime(2026, 8, 9, 13, tzinfo=UTC)
    )
    llm = ProvedorFalso(resposta)
    return repo, r.id, llm, SintetizadorComGrafo(Busca(repo), llm, grafo)


def test_validade_em_data_e_hora():
    a = datetime(2026, 8, 9, 13, 0, tzinfo=UTC)
    b = datetime(2026, 11, 3, 19, 20, tzinfo=UTC)
    assert validade(fato("x", a)).startswith("vale desde ")
    v = validade(fato("x", a, b))
    assert v.startswith("valeu de ") and " até " in v and ":" in v  # tem a hora


def test_pergunta_de_estado_atual_leva_os_fatos_e_cita_o_log(tmp_path):
    novo = fato("Dentista fica na Avenida Brasil", datetime(2026, 11, 3, 19, 20, tzinfo=UTC), eps=("ep_novo",))
    velho = fato(
        "Dentista fica na Rua das Acácias",
        datetime(2026, 8, 9, 13, tzinfo=UTC),
        datetime(2026, 11, 3, 19, 20, tzinfo=UTC),
        eps=("ep_velho",),
    )
    grafo = GrafoFixo([novo, velho])  # o grafo devolve por relevância; o prompt mostra em ordem do tempo
    repo, ep, llm, s = montar(tmp_path, grafo, "Agora fica na Avenida Brasil [3]; antes era na Acácias [1].")
    resp = s.responder("Onde fica a dentista agora?")
    prompt = llm.chamadas[-1]["prompt"]
    assert "<fatos_do_grafo>" in prompt and "[2] (valeu de" in prompt and "[3] (vale desde" in prompt
    assert prompt.index("Rua das Acácias\n") < prompt.index("Avenida Brasil")
    assert "vale o que começou depois" in llm.chamadas[-1]["sistema"]
    assert "lembrança mais recente" in llm.chamadas[-1]["sistema"]
    assert resp.fontes == [ep, "ep_novo"]
    assert resp.cobertura.modo.endswith("+grafo") and s.ultima_rota == "estado_atual"
    repo.fechar()


def test_pergunta_geral_nao_consulta_o_grafo(tmp_path):
    grafo = GrafoFixo([fato("x", datetime(2026, 1, 1, tzinfo=UTC))])
    repo, ep, llm, s = montar(tmp_path, grafo, "Na Rua das Acácias [1].")
    resp = s.responder("Qual é o endereço da dentista?")
    assert grafo.perguntas == [] and "<fatos_do_grafo>" not in llm.chamadas[-1]["prompt"]
    assert resp.fontes == [ep]
    repo.fechar()


def test_grafo_fora_do_ar_responde_com_o_log_e_avisa(tmp_path):
    repo, ep, llm, s = montar(tmp_path, GrafoFixo([], quebrar=True), "Na Rua das Acácias [1].")
    resp = s.responder("Onde fica a dentista agora?")
    assert resp.fontes == [ep]
    assert any("grafo fora do ar" in a for a in resp.cobertura.avisos)
    repo.fechar()


def test_so_o_grafo_sabe_e_o_log_nao_tem_nada(tmp_path):
    repo = RepositorioSQLite(tmp_path / "m.db")
    llm = ProvedorFalso("Na Avenida Brasil [1].")
    s = SintetizadorComGrafo(
        Busca(repo),
        llm,
        GrafoFixo([fato("Dentista na Avenida Brasil", datetime(2026, 11, 3, tzinfo=UTC), eps=("e1",))]),
    )
    resp = s.responder("Onde fica a dentista agora?")
    assert resp.fontes == ["e1"] and not resp.nao_consta
    vazio = SintetizadorComGrafo(Busca(repo), llm, GrafoFixo([]))
    assert vazio.responder("Onde fica a dentista agora?").nao_consta
    repo.fechar()


def test_nucleo_mostra_fatos_com_data_so_em_pergunta_de_tempo(tmp_path, monkeypatch):
    from alice.nucleo import Nucleo

    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    n.grafo = GrafoFixo([fato("Dentista na Avenida Brasil", datetime(2026, 11, 3, 19, 20, tzinfo=UTC))])
    c = n.conversas.criar()["id"]
    "".join(e.texto for e in n.responder(c, "Onde fica a dentista agora?") if e.tipo == "texto")
    assert "<fatos_com_data>" in n.llm.chamadas[-1]["prompt"] and "vale desde" in n.llm.chamadas[-1]["prompt"]
    "".join(e.texto for e in n.responder(c, "Do que a minha mãe gosta?") if e.tipo == "texto")
    assert "<fatos_com_data>" not in n.llm.chamadas[-1]["prompt"]
    n.grafo = GrafoFixo([], quebrar=True)  # grafo fora do ar não derruba a conversa
    assert "".join(e.texto for e in n.responder(c, "Onde fica a dentista agora?") if e.tipo == "texto") == "ok"
    n.fechar()


def test_nucleo_sem_servico_nao_liga_o_grafo(tmp_path, monkeypatch):
    import pytest

    from alice.nucleo import Nucleo

    monkeypatch.setenv("ALICE_GRAFO", "neo4j")
    with pytest.raises(RuntimeError, match="serviço de embedding"):
        Nucleo.abrir(tmp_path, ProvedorFalso("ok"))


def test_custo_da_sintese_vem_no_fim(tmp_path):
    grafo = GrafoFixo([fato("Dentista na Avenida Brasil", datetime(2026, 11, 3, tzinfo=UTC), eps=("e1",))])
    repo = RepositorioSQLite(tmp_path / "m.db")
    uso = {"tokens_entrada": 900, "tokens_saida": 30, "usd_equivalente": 0.001, "cobrado": False}
    s = SintetizadorComGrafo(Busca(repo), ProvedorFalso("Avenida Brasil [1].", uso=uso), grafo)
    assert s.responder("Onde fica a dentista agora?").uso == uso
    repo.fechar()
