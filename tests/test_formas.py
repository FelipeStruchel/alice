"""As marcas de formatação fora da conversa: título, aviso, lembrança e WhatsApp."""

import json
import re

import pytest

from alice.formas import FORMAS, limpar, para_whatsapp, titulo_de


@pytest.mark.parametrize(
    ("texto", "limpo"),
    [
        ("o `config.json` é o arquivo certo?", "o config.json é o arquivo certo?"),
        ("**Achei três**, a mais *barata* por R$ 64,90.", "Achei três, a mais barata por R$ 64,90."),
        ("- [[bolo]]\n- [x] balões", "bolo balões"),
        ("# Viagem\n\nsão **4 horas**", "Viagem são 4 horas"),
        ("veja o [calendário](https://gov.br/x)", "veja o calendário"),
        ("| A | B |\n|---|---|\n| x | 1 |", "A B x 1"),
        ('Olhe:\n```grafico\n{"titulo":"Gastos","valores":[1]}\n```\nfim', "Olhe: Gastos fim"),
        ('```desenho titulo="Planta" palavras="bolo na parede"\n<svg></svg>\n```', "bolo na parede"),
        ("2 * 3 * 4 e meu_arquivo_novo", "2 * 3 * 4 e meu_arquivo_novo"),
        ("sem marca\nnenhuma", "sem marca nenhuma"),
    ],
)
def test_limpar(texto, limpo):
    assert limpar(texto) == limpo


def test_titulo_cabe_em_60_letras():
    assert titulo_de("**" + "a" * 80 + "**") == "a" * 60


@pytest.mark.parametrize(
    ("texto", "zap"),
    [
        (
            "Oi, Marina! Falta:\n- **Bolo**, até quarta\n- *Balões*",
            "Oi, Marina! Falta:\n• *Bolo*, até quarta\n• *Balões*",
        ),
        ("## Lista\n1. a\n2. b", "*Lista*\n1. a\n2. b"),
        (
            "| Gasto | Nov | Dez |\n|---|---|---|\n| Luz | R$ 1 | R$ 2 |\n| Água | R$ 3 | |",
            "• Luz: Nov R$ 1, Dez R$ 2\n• Água: Nov R$ 3",
        ),
        ("veja [aqui](https://gov.br/x) o `a*b*c`", "veja aqui: https://gov.br/x o `a*b*c`"),
        ("já *assim* fica", "já *assim* fica"),
        ("Bom dia!", "Bom dia!"),
    ],
)
def test_para_whatsapp(texto, zap):
    assert para_whatsapp(texto) == zap


def test_os_exemplos_do_contrato_sao_json_de_verdade():
    exemplos = re.findall(r"```(cartao|grafico|comparacao|linha-do-tempo).*?(\{\"titulo\".*?\})\.", FORMAS)
    assert [e[0] for e in exemplos] == ["cartao", "grafico", "comparacao", "linha-do-tempo"]
    for _, j in exemplos:
        json.loads(j)
