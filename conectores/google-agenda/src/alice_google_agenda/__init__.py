"""Conector da Alice para o Google Agenda (formato do catálogo alice-conectores).

O manifesto é o ``server.json`` do registro do MCP com o bloco ``alice`` em ``_meta``. O login e os tokens
são do núcleo (``alice.conexoes``): este pacote só recebe um access token de vida curta.
"""

from __future__ import annotations

import json
from importlib import resources
from typing import Any

ID = "google-agenda"


def manifesto() -> dict[str, Any]:
    """O ``server.json`` deste conector."""
    return json.loads(resources.files(__package__).joinpath("server.json").read_text(encoding="utf-8"))


def config() -> dict[str, Any]:
    """A configuração em vigor (padrões do manifesto + o que o dono mudou na tela)."""
    from alice.conectores import de_manifesto

    return de_manifesto(manifesto()).config()
