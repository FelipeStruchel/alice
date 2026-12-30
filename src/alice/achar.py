"""Procurar uma conversa pelas palavras que foram escritas nela (e pelo nome). Sem modelo e sem custo: é o índice do
próprio SQLite. Procurar pelo sentido é outra coisa, a tela "O que a Alice sabe" (`alice.sabe`).

Uma palavra vale pelo começo ("pint" acha "Pintura"), sem ligar para acento nem maiúscula. O que conta como um trecho
tem três degraus, do mais certo para o mais solto: as palavras juntas e na ordem; as mensagens que têm todas elas; e
qualquer uma delas. O cliente marca na tela com a mesma regra (``cliente/src/nucleo/achar.ts``)."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from .formas import partes_do_texto

PALAVRAS = 8  # mais do que isso numa busca só atrapalha
_PALAVRA = re.compile(r"[^\W_]+")
_MIUDAS = {
    "a", "o", "as", "os", "e", "de", "da", "do", "das", "dos", "em", "na", "no", "nas", "nos", "um", "uma", "que",
    "com", "por", "para", "pra", "ao", "aos",
}  # fmt: skip


def simples(texto: str) -> str:
    """Sem acento e sem maiúscula."""
    return "".join(c for c in unicodedata.normalize("NFKD", texto) if not unicodedata.combining(c)).casefold()


@dataclass(frozen=True)
class Busca:
    todas: tuple[str, ...]  # na ordem em que ele escreveu, para achar a frase
    fortes: tuple[str, ...]  # sem "de", "do", "a"..., a não ser que só haja essas

    def __bool__(self) -> bool:
        return bool(self.todas)


def busca_de(q: str) -> Busca:
    todas = tuple(simples(p) for p in _PALAVRA.findall(unicodedata.normalize("NFC", q)))[:PALAVRAS]
    fortes = tuple(dict.fromkeys(p for p in todas if p not in _MIUDAS))
    return Busca(todas, fortes or tuple(dict.fromkeys(todas)))


def para_indice(papel: str, texto: str) -> str:
    """O que de uma mensagem entra no índice: as palavras que aparecem na tela, sem os sinais da formatação."""
    return "\n".join(p for _, p in partes_do_texto(texto, dele=papel == "felipe"))


@dataclass(frozen=True)
class _Palavra:
    simples: str
    ini: int
    fim: int


def _palavras(texto: str) -> list[_Palavra]:
    return [_Palavra(simples(m[0]), m.start(), m.end()) for m in _PALAVRA.finditer(texto)]


def _ate_onde(texto: str, p: _Palavra, comeco: str) -> int:
    """O fim, no texto original, do pedaço da palavra que casa com `comeco`."""
    feito = ""
    for i in range(p.ini, p.fim):
        feito += simples(texto[i])
        if len(feito) >= len(comeco):
            return i + 1
    return p.fim


def frases(texto: str, b: Busca) -> list[tuple[int, int]]:
    """Onde as palavras aparecem juntas, na ordem."""
    ps, n = _palavras(texto), len(b.todas)
    out, i = [], 0
    while n and i + n <= len(ps):
        if all(ps[i + k].simples.startswith(b.todas[k]) for k in range(n)):
            out.append((ps[i].ini, _ate_onde(texto, ps[i + n - 1], b.todas[-1])))
            i += n
        else:
            i += 1
    return out


def soltas(texto: str, b: Busca) -> list[tuple[int, int]]:
    """Onde aparece qualquer uma das palavras."""
    out = []
    for p in _palavras(texto):
        casam = [f for f in b.fortes if p.simples.startswith(f)]
        if casam:
            out.append((p.ini, _ate_onde(texto, p, max(casam, key=len))))
    return out


def quantas(texto: str, b: Busca) -> int:
    """Quantas das palavras diferentes da busca o texto tem."""
    ps = {p.simples for p in _palavras(texto)}
    return sum(any(p.startswith(f) for p in ps) for f in b.fortes)


def tem_todas(texto: str, b: Busca) -> bool:
    return bool(b) and quantas(texto, b) == len(b.fortes)


@dataclass(frozen=True)
class Achado:
    mensagem_id: int
    papel: str
    texto: str  # o pedaço em volta da primeira palavra
    vezes: int  # na conversa toda


def _em_volta(texto: str, ini: int, fim: int, antes: int = 40, total: int = 130) -> str:
    """Um pedaço curto do texto em volta do que casou, cortado entre palavras."""
    de = max(0, ini - antes)
    if de and (espaco := texto.find(" ", de, ini)) != -1:
        de = espaco + 1
    ate = min(len(texto), max(de + total, fim))
    if ate < len(texto) and (espaco := texto.rfind(" ", fim, ate)) != -1:
        ate = espaco
    return ("…" if de else "") + texto[de:ate].strip() + ("…" if ate < len(texto) else "")


def nas_mensagens(mensagens: list[tuple[int, str, str]], b: Busca) -> Achado | None:
    """`mensagens`: (id, papel, texto), na ordem da conversa. Uma caixa (código, cartão, desenho) conta uma vez."""
    lidas = [(mid, papel, partes_do_texto(texto, dele=papel == "felipe")) for mid, papel, texto in mensagens]
    inteiro = {mid: " ".join(p for _, p in partes) for mid, _, partes in lidas}
    juntas = [m for m in lidas if any(frases(p, b) for _, p in m[2])] if len(b.todas) > 1 else []
    todas = [] if juntas else [m for m in lidas if tem_todas(inteiro[m[0]], b)]
    acha, onde = (frases, juntas) if juntas else (soltas, todas or lidas)
    vezes, melhor, pontos = 0, None, 0
    for mid, papel, partes in onde:
        n = sum(min(len(acha(p, b)), 1) if caixa else len(acha(p, b)) for caixa, p in partes)
        vezes += n
        # quando nenhuma mensagem tem todas as palavras, mostra a que tem mais delas
        if n and (melhor is None or (acha is soltas and quantas(inteiro[mid], b) > pontos)):
            melhor, pontos = (mid, papel), quantas(inteiro[mid], b)
    if melhor is None:
        return None
    plano = " ".join(inteiro[melhor[0]].split())
    casou = acha(plano, b)
    return Achado(*melhor, _em_volta(plano, *(casou[0] if casou else (0, 0))), vezes)
