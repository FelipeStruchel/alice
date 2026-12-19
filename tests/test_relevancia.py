import pytest

from alice.relevancia import citadas, sem_fato, trechos_marcados


@pytest.mark.parametrize(
    "texto",
    [
        "qual seu nome?",
        "Oi qual seu nome?",
        "Tenho algum evento proximo no calendario?",
        "por favor pode criar",
        "oi",
        "bom dia alice!",
        "valeu, obrigado",
        "qual seu nome",
        "e agora?",
        "Qual é o nome do meu cachorro?",
        "Ei Alice, qual o nome do meu cachorro?",
        "ok",
        "",
    ],
)
def test_sem_fato(texto):
    assert sem_fato(texto)


@pytest.mark.parametrize(
    "texto",
    [
        "Fim do ano agora dia 30 eu preciso lembrar minha chefe de marcar minha folga dia 31",
        "Tenho consulta dia 5",
        "Tem uma reunião amanhã às 10",
        "Marquei dentista dia 5, pode me lembrar?",
        "Você lembra que a Júlia mudou para Curitiba?",
        "o que eu combinei com o Bruno?",
        "Quando eu voltar de Caraguá preciso trocar o óleo",
        "E o Thor está bem",
        "Cria um lembrete pra dia 30 de lembrar a chefe",
        "Sim, a consulta é dia 5",
        "Não, a consulta é dia 6",
        "Se eu for viajar dia 22, quem cuida do Thor?",
        "Meu cachorro se chama Thor.",
        "Pode ser às 15h",
    ],
)
def test_com_fato_continua_lembranca(texto):
    assert not sem_fato(texto)


def test_nenhuma_lembranca_da_semente_e_tomada_por_pergunta():
    from alice.avaliacao import carregar_semente

    s = carregar_semente()
    fatos = [e for e in s["lembrancas"] if not e.get("ruido")]
    assert [e["id"] for e in fatos if sem_fato(e["texto"])] == []
    assert all(sem_fato(e["texto"]) for e in s["lembrancas"] if e.get("ruido"))


FOLGA = {
    "episodio_id": "a",
    "texto": "Fim do ano agora dia 30 eu preciso lembrar minha chefe de marcar minha folga dia 31 e confirmar se ta "
    "tudo certo, semana que vem preciso pagar mais 3 horas porque ja tenho 3 no banco",
}
NOME = {"episodio_id": "b", "texto": "qual seu nome?"}
THOR = {"episodio_id": "c", "texto": "Meu cachorro se chama Thor e adora correr atrás de bola."}


def test_citadas_acha_a_lembranca_reescrita():
    r = (
        "Você disse hoje que precisa [[lembrar sua chefe no dia 30 de marcar a folga do dia 31]]. Também precisa "
        "[[pagar mais 3 horas na semana que vem, porque já tem 3 no banco]]."
    )
    assert citadas(r, [NOME, FOLGA, THOR]) == [FOLGA]


def test_citadas_sem_marca_ou_marca_sem_par_nao_puxa_nada():
    assert citadas("Sua agenda está vazia.", [FOLGA, THOR]) == []
    assert citadas("O almoço é [[na casa da Marina]].", [FOLGA, THOR]) == []


def test_citadas_na_ordem_e_sem_repetir():
    r = "O [[Thor adora bola]], e a [[folga do dia 31]] com a [[chefe no dia 30]]."
    assert citadas(r, [FOLGA, THOR]) == [THOR, FOLGA]


def test_pergunta_antiga_nunca_e_fonte():
    assert citadas("Você perguntou [[qual seu nome]].", [NOME]) == []


def test_trechos_marcados_ignora_marca_aberta():
    assert trechos_marcados("a [[b]] c [[d") == ["b"]
