"""A pasta da Alice e o que mora dentro dela.

``~/.alice`` nos três sistemas (no Windows, ``C:\\Users\\<você>\\.alice``), ou ``ALICE_HOME``. Tudo o que a Alice
instala ou guarda fica aqui dentro, para que desinstalar seja apagar uma pasta:

- ``runtimes/``: Python (pelo uv), Node e, depois, Java, portáteis. Nada é instalado no resto do sistema.
- ``nucleo/``: o ambiente Python do núcleo.
- ``modelos/``: modelos baixados, com versão e hash fixos.
- ``pecas/<id>/``: cada peça instalada (etapa 7b), com os dados dela em ``pecas/<id>/dados``.
- ``cache/``: o que pode ser apagado sem perder nada.
- ``logs/`` e ``run/``: registros e arquivos de pid do lançador.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from pathlib import Path


def base(env: Mapping[str, str] | None = None) -> Path:
    amb = os.environ if env is None else env
    return Path(amb.get("ALICE_HOME") or "~/.alice").expanduser()


def runtimes(env: Mapping[str, str] | None = None) -> Path:
    return base(env) / "runtimes"


def nucleo(env: Mapping[str, str] | None = None) -> Path:
    return base(env) / "nucleo"


def modelos(env: Mapping[str, str] | None = None) -> Path:
    return base(env) / "modelos"


def pecas(env: Mapping[str, str] | None = None) -> Path:
    return base(env) / "pecas"


def cache(env: Mapping[str, str] | None = None) -> Path:
    return base(env) / "cache"


def logs(env: Mapping[str, str] | None = None) -> Path:
    return base(env) / "logs"


def run(env: Mapping[str, str] | None = None) -> Path:
    return base(env) / "run"
