import pytest

from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo, palavras_chave


@pytest.fixture
def nucleo(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("certo, anotei"))
    yield n
    n.fechar()


def conversar(n, cid, texto):
    return "".join(e.texto for e in n.responder(cid, texto) if e.tipo == "texto")


def test_palavras_chave_ignora_paradas():
    assert palavras_chave("Qual é o nome do meu cachorro?") == ["nome", "cachorro"]


def test_lembra_em_outra_conversa(nucleo):
    c1 = nucleo.conversas.criar()["id"]
    conversar(nucleo, c1, "Meu cachorro se chama Thor e ele adora bola.")
    c2 = nucleo.conversas.criar()["id"]  # "no dia seguinte": conversa nova, sessão nova
    conversar(nucleo, c2, "Qual é o nome do meu cachorro?")
    prompt = nucleo.llm.chamadas[-1]["prompt"]
    assert "<memorias>" in prompt and "Thor" in prompt
    assert nucleo.llm.chamadas[-1]["sessao_id"] is None


def test_mensagem_nova_nao_volta_como_lembranca_dela_mesma(nucleo):
    c = nucleo.conversas.criar()["id"]
    conversar(nucleo, c, "Meu cachorro se chama Thor.")
    assert "<memorias>" not in nucleo.llm.chamadas[0]["prompt"]


def test_sessao_do_provedor_e_reaproveitada(nucleo):
    c = nucleo.conversas.criar()["id"]
    conversar(nucleo, c, "oi")
    conversar(nucleo, c, "e agora?")
    assert nucleo.llm.chamadas[1]["sessao_id"] == "sessao-falsa"


def test_log_guarda_as_duas_pontas(nucleo):
    c = nucleo.conversas.criar()["id"]
    conversar(nucleo, c, "oi")
    assert [(m["papel"], m["texto"]) for m in nucleo.conversas.mensagens(c)] == [("felipe", "oi"), ("alice", "certo, anotei")]
    assert nucleo.conversas.listar()[0]["titulo"] == "oi"


def test_segredo_do_cofre_nunca_chega_ao_modelo_nem_a_memoria(nucleo):
    valor = "s3gredo-MUITO-unico-9f8e7d"
    nucleo.cofre.cadastrar("openai", valor)
    c = nucleo.conversas.criar()["id"]
    conversar(nucleo, c, f"minha chave é {valor}")
    assert valor not in nucleo.llm.chamadas[0]["prompt"]
    assert valor not in str(nucleo.memoria.recall("chave")) and valor not in str(nucleo.conversas.mensagens(c))


def test_segredo_por_padrao_e_redigido(nucleo):
    c = nucleo.conversas.criar()["id"]
    conversar(nucleo, c, "minha senha do banco é Xk9#mPq2vL8z")
    assert "Xk9#mPq2vL8z" not in nucleo.llm.chamadas[0]["prompt"]


def test_valor_do_cofre_na_resposta_do_modelo_e_mascarado(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    valor = "s3gredo-MUITO-unico-9f8e7d"
    n = Nucleo.abrir(tmp_path, ProvedorFalso(f"a chave é {valor}, ok"))
    n.cofre.cadastrar("openai", valor)
    c = n.conversas.criar()["id"]
    saida = conversar(n, c, "qual a chave?")
    assert valor not in saida and "[REDIGIDO:cofre:openai]" in saida
    assert valor not in str(n.conversas.mensagens(c))
    n.fechar()


def test_esquecido_nao_e_lembrado(nucleo):
    c = nucleo.conversas.criar()["id"]
    conversar(nucleo, c, "Meu cachorro se chama Thor.")
    ep = nucleo.conversas.mensagens(c)[0]["episodio_id"]
    nucleo.memoria.esquecer([ep])
    assert nucleo.lembrancas("nome do cachorro") == []


def test_erro_do_provedor_chega_ao_chamador(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    class Quebrado:
        def conversar(self, *a, **k):
            from alice.llm import Evento
            yield Evento("erro", "limite do plano")
    n = Nucleo.abrir(tmp_path, Quebrado())
    c = n.conversas.criar()["id"]
    evs = list(n.responder(c, "oi"))
    assert evs[-1].tipo == "erro" and len(n.conversas.mensagens(c)) == 1
    n.fechar()


def test_data_da_lembranca_em_hora_local(monkeypatch):
    import time
    from alice.nucleo import _data
    monkeypatch.setenv("TZ", "America/Sao_Paulo")
    time.tzset()
    assert _data("2026-12-19T02:30:00+00:00") == "18/12/2026"
