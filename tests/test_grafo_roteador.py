import pytest

from alice.grafo.roteador import classificar, usa_grafo


@pytest.mark.parametrize(
    "pergunta,rota",
    [
        ("Onde fica o consultório da minha dentista agora?", "estado_atual"),
        ("Em que cidade a Júlia mora atualmente?", "estado_atual"),
        ("Ainda faço aulas de violão?", "estado_atual"),
        ("Qual carro eu tinha antes do atual?", "historico"),
        ("Como foram mudando as minhas aulas de violão?", "historico"),
        ("Desde quando o Bruno trabalha lá?", "historico"),
        ("Quem mais trabalha com o Bruno?", "relacao"),
        ("Qual é o nome do meu cachorro?", "geral"),
        ("Do que a minha mãe gosta?", "geral"),
    ],
)
def test_classifica(pergunta, rota):
    assert classificar(pergunta) == rota
    assert usa_grafo(rota) == (rota != "geral")
