"""Como a Alice chama a pessoa que ela ajuda.

O nome vem da instalação (passo Começar) ou de Ajustes > Sua conta e fica em ``~/.alice/voce.json``. Nada no
código tem um nome fixo: os prompts falam de "a pessoa" e ganham uma linha dizendo como ela se chama. O arquivo é
lido a cada uso, então trocar o nome vale na hora, para as conversas novas e para as que já existem.
"""

from __future__ import annotations

import json
from pathlib import Path

from alice_sistema import arquivos, pastas

ARQUIVO = "voce.json"
MAX = 60


def _arquivo(base: Path | None) -> Path:
    return (base or pastas.base()) / ARQUIVO


def limpar(nome: str) -> str:
    """Uma linha só, sem espaços sobrando nem caracteres de controle (o nome vai para dentro dos prompts)."""
    sem_controle = "".join(c if c.isprintable() else " " for c in str(nome))
    return " ".join(sem_controle.split())[:MAX]


def nome(base: Path | None = None) -> str:
    """O nome escolhido, ou "" quando ninguém escolheu ainda."""
    try:
        dados = json.loads(_arquivo(base).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ""
    return limpar(dados.get("nome", "")) if isinstance(dados, dict) else ""


def gravar_nome(novo: str, base: Path | None = None) -> str:
    limpo = limpar(novo)
    if not limpo:
        raise ValueError("o nome não pode ficar vazio")
    caminho = _arquivo(base)
    arquivos.criar_pasta_privada(caminho.parent)
    arquivos.gravar_privado(caminho, json.dumps({"nome": limpo}, ensure_ascii=False) + "\n")
    return limpo


def apresentar(sistema: str, base: Path | None = None) -> str:
    """O prompt de sistema com uma linha no começo dizendo como a pessoa se chama, quando há um nome."""
    n = nome(base)
    if not n:
        return sistema
    return f"A pessoa que você ajuda se chama {n}; chame-a assim.\n\n{sistema}"


def rotulo(base: Path | None = None) -> str:
    """Como as mensagens da própria pessoa aparecem numa conversa copiada para o prompt."""
    return nome(base) or "A pessoa (dona do número)"
