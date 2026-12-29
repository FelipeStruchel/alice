"""Serviço de memória: registrar, recall, ver_fonte, esquecer."""

from __future__ import annotations

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from .ids import episodio_id as ids_episodio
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
        # As outras cópias neste computador (a do WhatsApp, a das frentes, a da fila), que saem na hora.
        self.limpezas: list[Callable[[list[str]], object]] = []
        # Chamados com a data da gravação mais velha do que saiu ou mudou: o modelo larga as sessões desde ali.
        self.ao_mudar: list[Callable[[str], object]] = []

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
        eid = ids_episodio(origem, escopo, autor, quando, limpo.texto, ref_externa)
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

    def _mudou(self, episodios: list[dict[str, Any]]) -> None:
        datas = [datetime.fromisoformat(e["ingerido_em"]) for e in episodios]
        if datas:
            # as conversas guardam a hora em segundos, então desce um pouco
            desde = (min(datas).astimezone(UTC) - timedelta(seconds=2)).isoformat(timespec="seconds")
            for avisar in self.ao_mudar:
                avisar(desde)

    def corrigir(self, episodio_id: str, texto: str) -> Registro | None:
        """A versão dele passa a valer no lugar da antiga, com a mesma origem e a mesma data. Uma mensagem de outra
        pessoa não muda: o que ele escreve vira uma anotação dele, e é ela que vale. None se não dá mais."""
        ep = self.repo.obter_episodio(episodio_id)
        if ep is None:
            return None
        limpo = redigir(texto)
        agora = datetime.now(UTC).isoformat(timespec="microseconds")
        ref = f"correcao:{uuid.uuid4().hex}"  # cada correção é uma, mesmo que ele volte ao mesmo texto
        nova = EpisodioNovo(
            id=ids_episodio(ep["origem"], ep["escopo"], "felipe", _utc(datetime.now(UTC)), limpo.texto, ref),
            origem=ep["origem"],
            escopo=ep["escopo"],
            autor="felipe",
            ocorreu_em=ep["ocorreu_em"],
            ingerido_em=agora,
            texto=limpo.texto,
            ref_externa=ref,
            redacoes=limpo.contagem,
        )
        if not self.repo.corrigir(episodio_id, nova, agora):
            return None
        self._mudou([ep])
        return Registro(id=nova.id, novo=True, bloqueado=False, redacoes=limpo.contagem, ocorreu_em=nova.ocorreu_em)

    def voltar_a_antiga(self, episodio_id: str) -> str | None:
        nova = self.repo.obter_episodio(episodio_id)
        antiga = self.repo.desfazer_correcao(episodio_id, datetime.now(UTC).isoformat(timespec="microseconds"))
        if nova is not None and antiga is not None:
            self._mudou([nova])
        return antiga

    def esquecer(self, episodio_ids: list[str], motivo: str = "", *, propagar: bool = True) -> dict[str, Any]:
        """`propagar=False`: em lote, quem chama avisa as derivações uma vez só, no fim (`avisar_derivacoes`)."""
        agora = datetime.now(UTC).isoformat(timespec="microseconds")
        episodio_ids = self.repo.versoes(episodio_ids)
        saem = [e for i in episodio_ids if (e := self.repo.obter_episodio(i))]
        for limpar in self.limpezas:  # as cópias primeiro: se uma falhar, a lembrança continua na lista
            limpar(list(episodio_ids))
        apagados = self.repo.esquecer(episodio_ids, motivo, agora)
        self._mudou(saem)
        res: dict[str, Any] = {"apagados": apagados, "tombstones": len(set(episodio_ids))}
        return {**res, **self.avisar_derivacoes(episodio_ids)} if propagar else res

    def avisar_derivacoes(self, episodio_ids: list[str]) -> dict[str, Any]:
        res: dict[str, Any] = {}
        pendentes = 0
        for avisar in self.ao_esquecer:
            try:
                avisar(list(episodio_ids))
            except Exception:  # noqa: BLE001 (o log já esqueceu; a derivação acerta na próxima sincronização)
                pendentes += 1
        if self.ao_esquecer:
            res["derivacoes"] = "em dia" if not pendentes else "pendente: sai na próxima sincronização do grafo"
        return res
