"""Serviço de memória: registrar, recall, ver_fonte, esquecer."""

from __future__ import annotations

from collections.abc import Callable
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
    def __init__(self, repo: Repositorio, *, ao_esquecer: list[Callable[[list[str]], object]] | None = None):
        self.repo = repo
        # Derivações (o grafo da etapa 6) avisadas logo depois do esquecer. Se uma falhar, o log já esqueceu
        # e a derivação tira o resto na próxima sincronização, pelos tombstones.
        self.ao_esquecer: list[Callable[[list[str]], object]] = list(ao_esquecer or [])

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
        res: dict[str, Any] = {"apagados": apagados, "tombstones": len(set(episodio_ids))}
        pendentes = 0
        for avisar in self.ao_esquecer:
            try:
                avisar(list(episodio_ids))
            except Exception:  # noqa: BLE001 (o log já esqueceu; a derivação acerta na próxima sincronização)
                pendentes += 1
        if self.ao_esquecer:
            res["derivacoes"] = "em dia" if not pendentes else "pendente: sai na próxima sincronização do grafo"
        return res
