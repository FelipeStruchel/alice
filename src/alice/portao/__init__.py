"""O portão das ferramentas: ``docs/portao.md``."""

from __future__ import annotations

from pathlib import Path
from typing import Any


def conectores_ligados(pasta: str | Path) -> list[Any]:
    """Os do catálogo mais os que ele ligou de fora. É lido a cada resposta: ligar e desligar valem na hora."""
    from ..conectores import carregar
    from . import fora

    do_catalogo = carregar()
    ja = {c.id for c in do_catalogo}
    return do_catalogo + [c for c in fora.carregar(pasta) if c.id not in ja]
