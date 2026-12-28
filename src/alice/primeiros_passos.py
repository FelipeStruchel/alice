"""Primeiros passos (canvas "Alice: primeira instalação revisada", D3): a lista no topo das conversas novas.

O que a tela precisa guardar fica em ``~/.alice/primeiros-passos.json``: quando a pessoa fechou a lista (ou nada).
O PC e o celular leem o mesmo arquivo pela alice-api. Cada passo se marca sozinho pelo que já existe (celular
pareado, WhatsApp ligado, Agenda conectada, uma frente criada): isso a tela confere nas telas de cada coisa.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from alice_sistema import arquivos, pastas

from . import pessoa

ARQUIVO = "primeiros-passos.json"


def _arquivo(base: Path | None) -> Path:
    return (base or pastas.base()) / ARQUIVO


def _ler(base: Path | None) -> dict[str, Any]:
    try:
        d = json.loads(_arquivo(base).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return d if isinstance(d, dict) else {}


def _agora() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def dados(base: Path | None = None) -> dict[str, Any]:
    """``fechada_em``: quando a pessoa fechou (some a lista); ``concluida_em``: quando os quatro ficaram feitos
    (a faixa verde aparece uma vez); ``ja_fechou``: já fechou alguma vez (o aviso de onde reabrir sai só na
    primeira)."""
    d = _ler(base)
    return {
        "fechada_em": d.get("fechada_em") or None,
        "concluida_em": d.get("concluida_em") or None,
        "ja_fechou": bool(d.get("ja_fechou")),
        "nome": pessoa.nome(base),
    }


def mudar(*, fechada: bool | None = None, concluida: bool | None = None, base: Path | None = None) -> dict[str, Any]:
    """Fecha a lista ou mostra de novo (Ajustes > Sua conta, ou Desfazer); marca os quatro feitos."""
    d = _ler(base)
    if fechada is not None:
        d["fechada_em"] = _agora() if fechada else None
        if fechada:
            d["ja_fechou"] = True
        else:
            d.pop("concluida_em", None)  # mostrar de novo volta a lista inteira, com o que falta
    if concluida and not d.get("concluida_em"):
        d["concluida_em"] = _agora()
    arquivos.gravar_privado(_arquivo(base), json.dumps(d, ensure_ascii=False))
    return dados(base)


def fechar(fechada: bool, base: Path | None = None) -> dict[str, Any]:
    return mudar(fechada=fechada, base=base)
