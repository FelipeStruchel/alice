"""Onde o plugin guarda o que não é segredo, e as preferências do dono.

Segredos (o segredo do cliente OAuth e o refresh token) ficam no cofre da Alice; aqui só ficam o
``client_id`` (público por natureza), a conta conectada e as preferências.
"""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from . import NOME

# Menor escopo que cria e lê eventos: só nas agendas que a pessoa possui. Sem e-mail, contatos, Drive
# nem as agendas de outras pessoas que ela só acompanha.
ESCOPO = "https://www.googleapis.com/auth/calendar.events.owned"

# Nomes no cofre: o segredo do cliente OAuth ("App para computador") e o refresh token da conta.
SEGREDO_CLIENTE = "google-agenda-cliente"
SEGREDO_TOKEN = "google-agenda-token"  # noqa: S105 (nome no cofre, não o valor)


def pasta_alice() -> Path:
    return Path(os.environ.get("ALICE_HOME", "~/.alice")).expanduser()


def pasta_plugin(base: Path | None = None) -> Path:
    return (base or pasta_alice()) / "plugins" / NOME


def agora_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


@dataclass
class Preferencias:
    calendario: str = "primary"
    fuso: str = "America/Sao_Paulo"
    lembrete_minutos: int = 30  # aviso padrão quando o pedido não diz outro


@dataclass
class Estado:
    """config.json do plugin: o que não é segredo."""

    client_id: str = ""
    conta: str = ""  # e-mail da conta, só para mostrar
    conectado_em: str = ""
    precisa_reconectar: bool = False
    motivo: str = ""
    preferencias: Preferencias = field(default_factory=Preferencias)

    @classmethod
    def ler(cls, pasta: Path) -> Estado:
        arq = pasta / "config.json"
        if not arq.exists():
            return cls()
        d: dict[str, Any] = json.loads(arq.read_text(encoding="utf-8"))
        prefs = Preferencias(**d.pop("preferencias", {}))
        campos = {k: v for k, v in d.items() if k in cls.__dataclass_fields__}
        return cls(**campos, preferencias=prefs)

    def gravar(self, pasta: Path) -> None:
        pasta.mkdir(parents=True, exist_ok=True)
        tmp = pasta / "config.json.tmp"
        tmp.write_text(json.dumps(asdict(self), ensure_ascii=False, indent=2), encoding="utf-8")
        os.chmod(tmp, 0o600)
        tmp.replace(pasta / "config.json")
