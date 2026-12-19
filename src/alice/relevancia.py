"""O que conta como lembrança e quais lembranças uma resposta usou de fato.

Duas perguntas que a busca sozinha não responde:

1. `sem_fato`: tudo que o Felipe escreve vai para o log (fonte de verdade), mas uma saudação ("oi") ou uma
   pergunta para a Alice ("qual seu nome?", "tenho algum evento amanhã?") não conta nada sobre a vida dele.
   Como lembrança, uma pergunta é a pior vizinha possível: ela se parece muito com a próxima pergunta igual
   e ganha das lembranças de verdade. A busca deixa essas mensagens de fora; o log continua com elas.
   A regra é conservadora: na dúvida é fato. Pergunta com fato dentro ("lembra que a Júlia mudou?",
   "o que eu combinei com o Bruno?") continua sendo lembrança.

2. `citadas`: a resposta marca com [[ ]] o que veio da memória. Só as lembranças que algum trecho marcado
   cita aparecem ao lado da resposta e ficam ligadas a ela; as outras foram só contexto.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from typing import Any


def _normalizar(t: str) -> str:
    t = unicodedata.normalize("NFD", t.lower())
    return "".join(c for c in t if unicodedata.category(c) != "Mn")


# Expressões que não carregam fato nenhum (saudação, agradecimento, confirmação, gentileza).
_VAZIAS = sorted(
    (
        "oi|ola|opa|eai|e ai|ei|hey|alo|bom dia|boa tarde|boa noite|tudo bem|tudo bom|td bem|tudo certo|"
        "obrigado|obrigada|obg|brigado|brigada|valeu|vlw|muito obrigado|muito obrigada|ok|okay|certo|beleza|"
        "blz|show|perfeito|otimo|legal|massa|entendi|entendido|combinado|fechado|sim|nao|claro|pode ser|isso|"
        "isso mesmo|exato|por favor|pfv|pf|porfavor|haha|hahaha|kkk|kkkk|rs|rsrs|alice"
    ).split("|"),
    key=len,
    reverse=True,
)
_VAZIAS_RE = re.compile(r"^(?:(?:" + "|".join(re.escape(v) for v in _VAZIAS) + r")\b[\s,;:!.]*)+")

# Começo de pergunta que dispensa o "?" (gente esquece o ponto): só as inequívocas e curtas. "Quando",
# "como", "tenho" e "tem" ficam de fora porque abrem afirmação ("Tenho consulta dia 5").
_PERGUNTA_SEM_PONTO = re.compile(r"^(?:qual|quais|quem|onde|aonde|cade|quanto|quantos|quantas)\b")
# Pedido curto ao assistente, sem fato: "pode criar", "me mostra", "faz isso".
_PEDIDO = re.compile(
    r"^(?:pode|podes|poderia|consegue|cria|crie|faz|faca|manda|mande|marca|marque|"
    r"me (?:diz|diga|fala|fale|conta|conte|mostra|mostre|lembra|lembre))\b"
)
# Pergunta que traz um fato dentro: "lembra que...", "o que eu combinei...", "a consulta que marquei...".
_FATO_DENTRO = re.compile(
    r"\b(?:lembra|lembrar|lembrando|sabia|sabe|saber|esqueci|esquece|anota|anote|guarda|guarde|registra)\s+que\b"
    r"|\bque\s+(?:eu|a gente|nos|ela|ele|elas|eles|minha|meu|minhas|meus)\b"
    r"|\b(?:eu|a gente)\s+\w+(?:ei|i|ou|amos|emos|imos|ava|ia)\b"
)


def _parte_sem_fato(parte: str, *, com_interrogacao: bool) -> bool:
    resto = _VAZIAS_RE.sub("", parte.strip()).strip(" ,;:!.?")
    if not resto:
        return True  # só saudação/gentileza
    if _FATO_DENTRO.search(resto):
        return False
    palavras = len(resto.split())
    if com_interrogacao:
        return True
    if _PERGUNTA_SEM_PONTO.match(resto) and palavras <= 8:
        return True
    return bool(_PEDIDO.match(resto)) and palavras <= 4


def sem_fato(texto: str) -> bool:
    """True quando a mensagem é só saudação, gentileza e/ou perguntas e pedidos curtos ao assistente.

    Conservadora: basta um pedaço que não seja nada disso para a mensagem continuar sendo lembrança.
    "Marquei dentista dia 5, pode me lembrar?" continua lembrança por causa da primeira parte.
    """
    t = _normalizar(texto).strip()
    if not t:
        return True
    if len(t) > 300:  # mensagem longa: quase sempre tem algum contexto; não arrisca
        return False
    for frase in (f.strip() for f in re.split(r"(?<=[?!.\n])", t)):
        if not frase:
            continue
        partes = [p for p in re.split(r"[,;]", frase) if p.strip()]
        pergunta = frase.endswith("?")
        for n, parte in enumerate(partes):
            # numa frase com "?", só a última parte é a pergunta; as de antes precisam ser vazias ou perguntas
            if not _parte_sem_fato(parte, com_interrogacao=pergunta and n == len(partes) - 1):
                return False
    return True


# --------------------------------------------------------------------------------------------- citação

_MARCADO = re.compile(r"\[\[(.+?)\]\]", re.DOTALL)
_PARADAS_CITACAO = set(
    """
a o as os um uma uns umas de do da dos das em no na nos nas por pelo pela pelos pelas para pra pro com sem
e ou mas que se ja nao sim eu voce vc ele ela eles elas nos me te lhe seu sua seus suas meu minha meus minhas
teu tua dele dela isso isto esse essa este esta aquele aquela ao aos foi era sao ser ter tem tinha
muito mais menos bem so tambem quando onde como qual quais dia
""".split()
)


def _termos(texto: str) -> set[str]:
    """Radicais leves (5 primeiras letras, sem acento) das palavras de conteúdo."""
    saida = set()
    for p in re.findall(r"\w+", _normalizar(texto)):
        if p in _PARADAS_CITACAO:
            continue
        if p.isdigit() or len(p) >= 3:
            saida.add(p[:5])
    return saida


def trechos_marcados(resposta: str) -> list[str]:
    """Os trechos fechados com [[ ]] na resposta, na ordem."""
    return [m.strip() for m in _MARCADO.findall(resposta) if m.strip()]


def citadas(resposta: str, itens: Iterable[dict[str, Any]], *, minimo: float = 0.34) -> list[dict[str, Any]]:
    """As lembranças que os trechos marcados da resposta citam, na ordem da primeira citação.

    A Alice reescreve com as palavras dela ("minha chefe" vira "sua chefe"), então a comparação é por radical
    das palavras de conteúdo: um trecho cita a lembrança que mais divide palavras com ele, se dividir pelo
    menos `minimo` do trecho. Trecho que não casa com nenhuma (veio da ferramenta recall) não puxa nenhuma.
    """
    lista = [it for it in itens if not sem_fato(it.get("texto", ""))]  # pergunta antiga nunca é fonte
    termos_itens = [_termos(it.get("texto", "")) for it in lista]
    escolhidas: list[int] = []
    for trecho in trechos_marcados(resposta):
        tt = _termos(trecho)
        if not tt:
            continue
        notas = [len(tt & ti) / len(tt) for ti in termos_itens]
        melhor = max(notas, default=0.0)
        if melhor < minimo:
            continue
        for n, nota in enumerate(notas):  # empate: as duas foram citadas
            if nota == melhor and n not in escolhidas:
                escolhidas.append(n)
    return [lista[n] for n in escolhidas]
