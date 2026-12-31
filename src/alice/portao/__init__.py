"""O portão das ferramentas: ``docs/portao.md``."""

from __future__ import annotations

from pathlib import Path
from typing import Any


def conectores_ligados(pasta: str | Path) -> list[Any]:
    """Os do catálogo mais os que ele ligou de fora. É lido a cada resposta: ligar e desligar valem na hora."""
    from ..conectores import carregar
    from . import fora, navegador

    do_catalogo = carregar()
    if (nav := navegador.conector()) is not None and all(c.id != nav.id for c in do_catalogo):
        do_catalogo.append(nav)
    if (peca := mexer(pasta)) is not None:
        do_catalogo.append(peca)
    ja = {c.id for c in do_catalogo}
    return do_catalogo + [c for c in fora.carregar(pasta) if c.id not in ja]


def mexer(pasta: str | Path) -> Any:
    """O Mexer no PC (``alice.mexer``), se ele não desligou."""
    import contextlib

    from ..mexer.conector import conector
    from ..mexer.estado import Estado

    with contextlib.closing(Estado(pasta)) as e:
        return conector() if e.ligado else None
