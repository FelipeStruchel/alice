"""Serviço de memória: registrar, recall, ver_fonte, esquecer."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from .ids import episodio_id
from .redacao import redigir
from .repositorio import EpisodioNovo, Repositorio


@dataclass(frozen=True)
class Registro:
    id: str
    novo: bool
    bloqueado: bool
    redacoes: int
    ocorreu_em: str


def _utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


class Memoria:
    def __init__(self, repo: Repositorio):
        self.repo = repo

    def registrar(
        self,
        texto: str,
        *,
        origem: str,
        escopo: str,
        autor: str = "felipe",
        ocorreu_em: datetime | None = None,
        ref_externa: str | None = None,
    ) -> Registro:
        quando = _utc(ocorreu_em or datetime.now(UTC))
        limpo = redigir(texto)  # nada sem redação chega ao banco
        eid = episodio_id(origem, escopo, autor, quando, limpo.texto, ref_externa)
        res = self.repo.inserir_episodio(
            EpisodioNovo(
                id=eid,
                origem=origem,
                escopo=escopo,
                autor=autor,
                ocorreu_em=quando.isoformat(timespec="microseconds"),
                ingerido_em=datetime.now(UTC).isoformat(timespec="microseconds"),
                texto=limpo.texto,
                ref_externa=ref_externa,
                redacoes=limpo.contagem,
            )
        )
        return Registro(
            id=eid,
            novo=res == "inserido",
            bloqueado=res == "bloqueado",
            redacoes=limpo.contagem,
            ocorreu_em=quando.isoformat(timespec="microseconds"),
        )

    def recall(self, consulta: str, *, escopo: str | None = None, limite: int = 10) -> list[dict[str, Any]]:
        return self.repo.buscar(consulta, escopo, max(1, min(limite, 100)))

    def ver_fonte(self, episodio_id: str) -> dict[str, Any] | None:
        return self.repo.obter_episodio(episodio_id)

    def esquecer(self, episodio_ids: list[str], motivo: str = "") -> dict[str, Any]:
        agora = datetime.now(UTC).isoformat(timespec="microseconds")
        apagados = self.repo.esquecer(episodio_ids, motivo, agora)
        return {"apagados": apagados, "tombstones": len(set(episodio_ids))}
