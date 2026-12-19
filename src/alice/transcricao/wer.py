"""Taxa de erro por palavra (WER) e por caractere (CER), com a normalização usada na avaliação.

A normalização tira o que não é fala (maiúsculas, pontuação, espaços repetidos) para que a nota conte só palavras
trocadas, faltando ou sobrando. Números ficam como vierem: a referência da FLEURS e o Whisper escrevem algarismos,
e nas suas referências escreva do jeito que você quer ver no texto.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

_NAO_PALAVRA = re.compile(r"[^\w\s]|_")
_ESPACOS = re.compile(r"\s+")


def normalizar(texto: str, *, acentos: bool = True) -> str:
    t = unicodedata.normalize("NFKC", texto).lower()
    t = t.replace("%", " por cento ")
    t = _NAO_PALAVRA.sub(" ", t)
    if not acentos:
        t = "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")
    return _ESPACOS.sub(" ", t).strip()


def distancia(ref: list[str], hip: list[str]) -> int:
    """Edições (troca, falta, sobra) para virar `ref` em `hip` (Levenshtein)."""
    anterior = list(range(len(hip) + 1))
    for i, r in enumerate(ref, 1):
        atual = [i] + [0] * len(hip)
        for j, h in enumerate(hip, 1):
            atual[j] = min(anterior[j] + 1, atual[j - 1] + 1, anterior[j - 1] + (r != h))
        anterior = atual
    return anterior[-1]


@dataclass
class Erros:
    """Contagem que soma entre áudios: a nota do conjunto é o total de erros sobre o total da referência."""

    palavras: int = 0
    erros_palavra: int = 0
    erros_palavra_sem_acento: int = 0
    caracteres: int = 0
    erros_caractere: int = 0

    def __add__(self, outro: Erros) -> Erros:
        return Erros(
            self.palavras + outro.palavras,
            self.erros_palavra + outro.erros_palavra,
            self.erros_palavra_sem_acento + outro.erros_palavra_sem_acento,
            self.caracteres + outro.caracteres,
            self.erros_caractere + outro.erros_caractere,
        )

    @property
    def wer(self) -> float:
        return self.erros_palavra / self.palavras if self.palavras else 0.0

    @property
    def wer_sem_acento(self) -> float:
        return self.erros_palavra_sem_acento / self.palavras if self.palavras else 0.0

    @property
    def cer(self) -> float:
        return self.erros_caractere / self.caracteres if self.caracteres else 0.0


def contar(referencia: str, hipotese: str) -> Erros:
    ref, hip = normalizar(referencia), normalizar(hipotese)
    ref_sa, hip_sa = normalizar(referencia, acentos=False), normalizar(hipotese, acentos=False)
    return Erros(
        palavras=len(ref.split()),
        erros_palavra=distancia(ref.split(), hip.split()),
        erros_palavra_sem_acento=distancia(ref_sa.split(), hip_sa.split()),
        caracteres=len(ref),
        erros_caractere=distancia(list(ref), list(hip)),
    )
