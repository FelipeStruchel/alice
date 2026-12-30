"""Redação de segredos antes de gravar: regex + entropia.

A Alice guarda o nome e onde fica, nunca o valor. Tudo que casar é trocado
por [REDIGIDO:tipo]. A função é determinística e idempotente.
"""

from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Redacao:
    texto: str
    contagem: int
    tipos: tuple[str, ...]
    # (tipo, valor tirado), para oferecer o cofre. Nunca grave nem mostre; fora do repr para não cair num log.
    valores: tuple[tuple[str, str], ...] = field(default=(), repr=False)


def _marca(tipo: str) -> str:
    return f"[REDIGIDO:{tipo}]"


# (tipo, regex, grupo a redigir; 0 = casamento inteiro)
_PADROES: list[tuple[str, re.Pattern[str], int]] = [
    (
        "chave_privada",
        re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S),
        0,
    ),
    ("url_credencial", re.compile(r"\b[a-z][a-z0-9+.\-]*://[^\s:/@]+:([^\s@/]+)@"), 1),
    ("aws", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"), 0),
    ("github", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})"), 0),
    ("anthropic", re.compile(r"\bsk-ant-[A-Za-z0-9_\-]{20,}"), 0),
    ("openai", re.compile(r"\bsk-[A-Za-z0-9_\-]{24,}"), 0),
    ("slack", re.compile(r"\bxox[abprs]-[A-Za-z0-9\-]{20,}"), 0),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_\-]{8,}\.eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}"), 0),
    ("bearer", re.compile(r"(?i)\bbearer\s+([A-Za-z0-9._~+/\-]{12,}=*)"), 1),
    # senha/token/chave/código seguido de ":", "=", "é", "is"... e o valor.
    (
        "credencial",
        re.compile(
            r"(?i)\b(?:senha|password|passwd|pwd|pass|token|secret|segredo|api[_ -]?key|chave(?: de api)?)"
            r"(?:\s+d[oa]\s+\w+)?\s*(?:[:=]|\bé\b|\bis\b)\s*[\"']?([^\s\"',;]{4,})"
        ),
        1,
    ),
    (
        "codigo_verificacao",
        re.compile(r"(?i)\b(?:c[óo]digo|code|otp|pin)(?:\s+de\s+\w+|\s+\w+)?\s*(?:[:=]|\bé\b|\bis\b)?\s*(\d{4,8})\b"),
        1,
    ),
]

_CARTAO = re.compile(r"(?<![\d.\-])(?:\d[ \-]?){12,18}\d(?![\d])")
_CPF = re.compile(r"(?<!\d)(\d{3})\.?(\d{3})\.?(\d{3})-?(\d{2})(?!\d)")
_TOKEN_ENTROPIA = re.compile(r"(?<![A-Za-z0-9+/=_\-])[A-Za-z0-9+/=_\-]{24,}(?![A-Za-z0-9+/=_\-])")


def _luhn(digitos: str) -> bool:
    soma = 0
    for i, c in enumerate(reversed(digitos)):
        n = int(c)
        if i % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        soma += n
    return soma % 10 == 0


def _cpf_valido(d: str) -> bool:
    if len(set(d)) == 1:
        return False
    for i in (9, 10):
        s = sum(int(d[j]) * (i + 1 - j) for j in range(i))
        if (s * 10 % 11) % 10 != int(d[i]):
            return False
    return True


def _entropia(s: str) -> float:
    n = len(s)
    return -sum(c / n * math.log2(c / n) for c in Counter(s).values())


def _parece_segredo(tok: str) -> bool:
    if tok.startswith("[REDIGIDO"):
        return False
    classes = sum(bool(re.search(p, tok)) for p in (r"[a-z]", r"[A-Z]", r"\d"))
    # Exige mistura de classes e entropia alta; evita slugs, caminhos e palavras longas.
    return classes >= 3 and _entropia(tok) >= 4.0


def redigir(texto: str, *, entropia: bool = True) -> Redacao:
    """`entropia=False`: só os formatos conhecidos. Serve ao que volta de uma ferramenta, em que um código comprido
    costuma ser o id de um evento ou de um arquivo, que a próxima chamada precisa."""
    tipos: list[str] = []
    valores: list[tuple[str, str]] = []

    def tirar(tipo: str, valor: str) -> str:
        tipos.append(tipo)
        valores.append((tipo, valor))
        return _marca(tipo)

    def sub_grupo(regex: re.Pattern[str], tipo: str, grupo: int, s: str) -> str:
        def troca(m: re.Match[str]) -> str:
            if grupo == 0:
                return tirar(tipo, m.group(0))
            if m.group(grupo).startswith("[REDIGIDO"):
                return m.group(0)
            ini, fim = m.span(grupo)
            base = m.start()
            return m.group(0)[: ini - base] + tirar(tipo, m.group(grupo)) + m.group(0)[fim - base :]

        return regex.sub(troca, s)

    for tipo, regex, grupo in _PADROES:
        texto = sub_grupo(regex, tipo, grupo, texto)

    def cartao(m: re.Match[str]) -> str:
        d = re.sub(r"\D", "", m.group(0))
        if 13 <= len(d) <= 19 and _luhn(d):
            return tirar("cartao", m.group(0))
        return m.group(0)

    texto = _CARTAO.sub(cartao, texto)

    def cpf(m: re.Match[str]) -> str:
        if _cpf_valido("".join(m.groups())):
            return tirar("cpf", m.group(0))
        return m.group(0)

    texto = _CPF.sub(cpf, texto)

    def alta_entropia(m: re.Match[str]) -> str:
        if _parece_segredo(m.group(0)):
            return tirar("alta_entropia", m.group(0))
        return m.group(0)

    if entropia:
        texto = _TOKEN_ENTROPIA.sub(alta_entropia, texto)
    return Redacao(texto=texto, contagem=len(tipos), tipos=tuple(tipos), valores=tuple(valores))
