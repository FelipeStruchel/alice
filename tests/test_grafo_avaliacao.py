"""Nota da avaliação do grafo: motivo do erro, palavras de mudança, reavaliar sem modelo e custo da síntese."""

from alice.grafo.avaliacao import carregar, certo, custo_da_sintese, motivo_do_erro, reavaliar

SEMENTE = carregar()
P = {p["id"]: p for p in SEMENTE["perguntas"]}


def test_valor_antigo_citado_como_mudanca_nao_e_erro():
    t07 = P["t07"]
    assert certo(t07, "Sua internet está em 600 mega.", False)
    assert certo(t07, "600 mega; você subiu do plano de 300 mega em novembro.", False)
    assert certo(t07, "Agora são 600 mega, antes eram 300.", False)
    assert motivo_do_erro(t07, "Você tem 300 mega e 600 mega.", False) == "deu como atual o valor antigo: 300"
    assert motivo_do_erro(t07, "Você tem 300 mega.", False) == "faltou: 600"
    assert motivo_do_erro(t07, "Não consta", True) == "disse Não consta"
    assert motivo_do_erro(P["n01"], "Fica na Avenida Brasil", False) == "devia dizer Não consta"


def test_reavaliar_refaz_a_nota_sem_chamar_modelo():
    salvo = {
        "extracao": {"modelo": "x"},
        "perguntas": [
            {
                "id": "t07",
                "tipo": "estado_atual",
                "etapa3": {"resposta": "600 mega [2]", "certo": True},
                "grafo": {"resposta": "600 mega; você subiu de 300 mega [3]", "certo": False},
            },
            {
                "id": "n01",
                "tipo": "negativa",
                "etapa3": {"resposta": "Não consta", "certo": True},
                "grafo": {"resposta": "Não consta", "certo": True},
            },
        ],
    }
    r = reavaliar(salvo, SEMENTE)
    assert r["perguntas"][0]["grafo"]["certo"] is True and r["perguntas"][0]["grafo"]["motivo"] is None
    assert r["resumo"]["grafo"]["estado_atual"] == 1.0


def test_custo_da_sintese_soma_por_condicao():
    uso = {"tokens_entrada": 1000, "tokens_saida": 40, "usd_equivalente": 0.0012, "cobrado": False}
    linhas = [
        {"etapa3": {"uso": uso}, "grafo": {"uso": uso}},
        {"etapa3": {"uso": None}, "grafo": {"uso": uso}},
    ]
    c = custo_da_sintese(linhas)
    assert c["etapa3"] == {
        "chamadas": 1,
        "tokens_entrada": 1000,
        "tokens_saida": 40,
        "usd_equivalente": 0.0012,
        "cobrado": False,
    }
    assert c["grafo"]["chamadas"] == 2 and c["grafo"]["usd_equivalente"] == 0.0024
