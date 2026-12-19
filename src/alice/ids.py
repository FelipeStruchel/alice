"""Ids determinísticos: o mesmo episódio sempre gera o mesmo id."""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone


def _utc_iso(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat(timespec="microseconds")


def episodio_id(
    origem: str,
    escopo: str,
    autor: str,
    ocorreu_em: datetime,
    texto: str,
    ref_externa: str | None = None,
) -> str:
    """Id de episódio. `texto` deve ser o texto JÁ redigido.

    Com `ref_externa` (ex.: id da mensagem no WhatsApp) o conteúdo não entra no
    hash, então uma edição da mesma mensagem continua sendo o mesmo episódio.
    """
    if ref_externa:
        partes = ["ep1", origem, escopo, "ref", ref_externa]
    else:
        partes = ["ep1", origem, escopo, autor, _utc_iso(ocorreu_em), texto]
    # \x1f separa campos sem ambiguidade ("a","bc" != "ab","c").
    h = hashlib.sha256("\x1f".join(partes).encode("utf-8")).hexdigest()
    return "ep_" + h[:32]
