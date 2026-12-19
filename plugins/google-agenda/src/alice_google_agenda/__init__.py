"""Conector da Alice para o Google Agenda.

Pacote isolado: o núcleo acha o plugin pelo ponto de entrada ``alice.plugins`` e lê o manifesto
(``alice-plugin.json``). Tudo que é do Google (OAuth, API, fila de convites) mora aqui.
"""

from __future__ import annotations

import json
from importlib import resources
from typing import Any

NOME = "google-agenda"


def manifesto() -> dict[str, Any]:
    """O ``alice-plugin.json`` deste plugin (ver o contrato de plugin no doc de arquitetura)."""
    texto = resources.files(__package__).joinpath("alice-plugin.json").read_text(encoding="utf-8")
    return json.loads(texto)
