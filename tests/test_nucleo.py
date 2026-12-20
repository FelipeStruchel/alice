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
    assert [(m["papel"], m["texto"]) for m in nucleo.conversas.mensagens(c)] == [
        ("felipe", "oi"),
        ("alice", "certo, anotei"),
    ]
    assert nucleo.conversas.listar()[0]["titulo"] == "oi"
    assert nucleo.conversas.listar()[0]["ultima"] == "certo, anotei"  # a lista do celular mostra onde parou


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

    if not hasattr(time, "tzset"):
        pytest.skip("o Windows não deixa trocar o fuso do processo pelo TZ")
    monkeypatch.setenv("TZ", "America/Sao_Paulo")
    time.tzset()
    assert _data("2026-12-19T02:30:00+00:00") == "18/12/2026"


def test_reenviar_nao_duplica_memoria_nem_log(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    from alice.llm import Evento

    class Falha:
        def __init__(self):
            self.n = 0

        def conversar(self, *a, **k):
            self.n += 1
            if self.n == 1:
                yield Evento("erro", "limite")
            else:
                yield Evento("texto", "agora foi")
                yield Evento("fim", sessao_id="s")

    n = Nucleo.abrir(tmp_path, Falha())
    c = n.conversas.criar()["id"]
    list(n.responder(c, "Meu cachorro se chama Thor."))
    assert n.pode_reenviar(c)
    evs = list(n.responder(c, "", reenviar=True))
    assert "".join(e.texto for e in evs if e.tipo == "texto") == "agora foi"
    assert [m["papel"] for m in n.conversas.mensagens(c)] == ["felipe", "alice"]
    assert n.memoria.repo.contar_episodios() == 1
    assert not n.pode_reenviar(c)
    n.fechar()


def test_lembrancas_ficam_ligadas_a_resposta(nucleo):
    nucleo.llm._resposta = "O nome dele é [[Thor, o seu cachorro]]."
    c1 = nucleo.conversas.criar()["id"]
    conversar(nucleo, c1, "Meu cachorro se chama Thor.")
    c2 = nucleo.conversas.criar()["id"]
    evs = list(nucleo.responder(c2, "Qual o nome do meu cachorro?"))
    lemb = [e for e in evs if e.tipo == "lembrancas"]
    assert len(lemb) == 1 and "Thor" in lemb[0].dados[0]["texto"]
    etapas = [e.texto for e in evs if e.tipo == "etapa"]
    assert etapas[0] == "Procurando na memória" and etapas[1].startswith("Achei ") and etapas[2] == "Pensando"
    alice = [m for m in nucleo.conversas.mensagens(c2) if m["papel"] == "alice"][0]
    assert len(nucleo.conversas.lembrancas(c2)[alice["id"]]) == 1


def test_resposta_sem_marca_nao_mostra_nem_liga_lembranca(nucleo):
    conversar(nucleo, nucleo.conversas.criar()["id"], "Meu cachorro se chama Thor.")
    c2 = nucleo.conversas.criar()["id"]
    evs = list(nucleo.responder(c2, "Qual o nome do meu cachorro?"))
    assert "Thor" in nucleo.llm.chamadas[-1]["prompt"]  # chegou ao modelo como contexto
    assert not [e for e in evs if e.tipo == "lembrancas"]  # mas a resposta não usou: nada na margem
    alice = [m for m in nucleo.conversas.mensagens(c2) if m["papel"] == "alice"][0]
    assert nucleo.conversas.lembrancas(c2).get(alice["id"], []) == []


def test_pergunta_de_agenda_so_mostra_a_lembranca_citada(tmp_path, monkeypatch):
    """O caso do print: agenda vazia, a lembrança da folga citada e "qual seu nome?" ao lado."""
    from alice.vetorial import ServicoFalso

    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    resposta = (
        "Não, sua agenda está vazia. Você disse que precisa [[lembrar sua chefe no dia 30 de marcar a folga do "
        "dia 31]]. Quer que eu crie um lembrete?"
    )
    n = Nucleo.abrir(tmp_path, ProvedorFalso(resposta), servico=ServicoFalso())
    try:
        c = n.conversas.criar()["id"]
        for t in (
            "qual seu nome?",
            "Oi qual seu nome?",
            "Fim do ano agora dia 30 eu preciso lembrar minha "
            "chefe de marcar minha folga dia 31 e confirmar se ta tudo certo",
        ):
            conversar(n, c, t)
        evs = list(n.responder(c, "Tenho algum evento proximo no calendario?"))
        prompt = n.llm.chamadas[-1]["prompt"]
        assert "folga dia 31" in prompt and "qual seu nome" not in prompt  # pergunta não volta como lembrança
        lemb = [e for e in evs if e.tipo == "lembrancas"]
        assert [len(e.dados) for e in lemb] == [1] and "folga" in lemb[0].dados[0]["texto"]
        # a margem só aparece quando o trecho marcado fecha, nunca antes do texto
        assert evs.index(lemb[0]) > next(i for i, e in enumerate(evs) if e.tipo == "texto")
    finally:
        n.fechar()


def test_varias_lembrancas_citadas_na_ordem(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("O [[Thor é vira-lata]] e a [[vacina V10 foi na Dra. Camila]]."))
    try:
        conversar(n, n.conversas.criar()["id"], "Levei o Thor na Dra. Camila, tomou a vacina V10.")
        conversar(n, n.conversas.criar()["id"], "Adotei o Thor, um cachorro vira-lata.")
        c = n.conversas.criar()["id"]
        evs = list(n.responder(c, "O que você sabe do Thor?"))
        ultima = [e for e in evs if e.tipo == "lembrancas"][-1]
        assert [d["texto"][:6] for d in ultima.dados] == ["Adotei", "Levei "]
    finally:
        n.fechar()


# ---- fatia 3: busca por significado no núcleo


def test_lembra_pelo_sentido_com_o_servico(tmp_path, monkeypatch):
    from alice.vetorial import ServicoFalso

    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"), servico=ServicoFalso())
    c = n.conversas.criar()["id"]
    conversar(n, c, "Levei o Thor para a vacinação anual.")
    conversar(n, n.conversas.criar()["id"], "quando foi vacinar o cachorro?")
    prompt = n.llm.chamadas[-1]["prompt"]
    assert "vacinação anual" in prompt and "[memória:" not in prompt
    n.fechar()


def test_prompt_avisa_quando_a_busca_veio_limitada(nucleo):
    c = nucleo.conversas.criar()["id"]
    conversar(nucleo, c, "oi")
    assert "[memória: busca só por palavras" in nucleo.llm.chamadas[0]["prompt"]


def test_servico_fora_nao_derruba_a_conversa(tmp_path, monkeypatch):
    from alice.vetorial import ServicoFalso

    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    s = ServicoFalso()
    s.falhar = True
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"), servico=s)
    c = n.conversas.criar()["id"]
    conversar(n, c, "Meu cachorro se chama Thor.")
    assert conversar(n, n.conversas.criar()["id"], "nome do cachorro?") == "ok"
    prompt = n.llm.chamadas[-1]["prompt"]
    assert "Thor" in prompt and "fora do ar" in prompt
    n.fechar()


def test_perguntar_memoria_usa_modelo_sem_ferramentas(tmp_path, monkeypatch):
    from alice.vetorial import ServicoFalso

    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    sint = ProvedorFalso("Thor [1]")
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"), servico=ServicoFalso(), llm_sintese=sint)
    conversar(n, n.conversas.criar()["id"], "Meu cachorro se chama Thor.")
    r = n.perguntar_memoria("nome do cachorro")
    assert r.texto == "Thor [1]" and len(r.fontes) == 1 and len(sint.chamadas) == 1
    n.fechar()
