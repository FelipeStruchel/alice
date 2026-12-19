"""Roteador leve: decide se uma pergunta também consulta o grafo.

Sem modelo, só por palavras, para não gastar nada a cada mensagem:
  - histórico ("antes", "mudou", "desde quando", "qual era") e estado atual ("agora", "ainda", "atual",
    "onde fica") vão ao grafo, que sabe quando cada fato começou e deixou de valer;
  - relação ("quem ... com", "relação entre") também vai, porque o grafo liga entidades;
  - o resto fica só no log (palavras + vetor + rerank, como na etapa 3).
O log é sempre consultado; o grafo só soma fatos com validade no tempo.
"""

from __future__ import annotations

import re
from typing import Literal

from ..sintese import sem_acento

Rota = Literal["historico", "estado_atual", "relacao", "geral"]

_HISTORICO = re.compile(
    r"\b(antes|antigamente|anterior(es)?|antig[oa]s?|historico|evolu\w*|costumava|qual era|onde era|quem era|"
    r"como era|primeir[oa] vez|desde quando|quando (foi|comecou|mudou|mudei|trocou|passou)|"
    r"mud(ou|ei|aram|anca|ando)|troc(ou|ei|aram|ando)|como foram|ja (foi|teve|morou|trabalhou)|"
    r"linha do tempo|ao longo|ultimas mudancas|sequencia)\b"
)
_ESTADO = re.compile(
    r"\b(agora|atual(mente)?|hoje em dia|ainda|continua|no momento|mais recente|ultim[oa]|vigente|"
    r"de novo|onde (fica|mora|trabalha|estuda)|quem (cuida|atende))\b"
)
_RELACAO = re.compile(r"\b(relacao|relaciona\w*|ligad[oa]s?|quem (mais )?(trabalha|mora|estuda|anda) com)\b")


def classificar(pergunta: str) -> Rota:
    p = sem_acento(pergunta)
    if _HISTORICO.search(p):
        return "historico"
    if _ESTADO.search(p):
        return "estado_atual"
    if _RELACAO.search(p):
        return "relacao"
    return "geral"


def usa_grafo(rota: Rota) -> bool:
    return rota != "geral"
