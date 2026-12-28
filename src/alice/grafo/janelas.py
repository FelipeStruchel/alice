"""Janelas de episódios: o que vira um episódio do Graphiti.

O Graphiti gasta dezenas de chamadas de LLM por episódio, então mandar cada mensagem sozinha sairia caro
(numa medição anterior foram ~60 vezes mais tokens do que o texto ingerido). Uma janela junta os episódios
de uma mesma conversa (mesma origem e escopo) até um silêncio maior que `lacuna` ou um tamanho máximo.

Uma janela só é derivada depois de fechada: o último episódio dela ficou mais velho que `lacuna`
(ou o chamador pede para fechar todas, na reconstrução e na avaliação). O id da janela é o hash dos ids
dos episódios, então a mesma janela sempre gera o mesmo id, e uma janela que perdeu um episódio por
esquecer vira outra janela.
"""

from __future__ import annotations

import hashlib
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

LACUNA_PADRAO = timedelta(minutes=30)
MAX_CARACTERES = 6000
MAX_EPISODIOS = 40


@dataclass(frozen=True)
class Janela:
    id: str
    conversa: str  # "origem/escopo"
    origem: str
    escopo: str
    episodio_ids: tuple[str, ...]
    inicio: datetime
    fim: datetime
    texto: str  # linhas "[AAAA-MM-DD HH:MM UTC] autor: texto", já redigidas (vêm do log)

    @property
    def caracteres(self) -> int:
        return len(self.texto)


def _dt(iso: str) -> datetime:
    d = datetime.fromisoformat(iso)
    if d.tzinfo is None:
        d = d.replace(tzinfo=UTC)
    return d.astimezone(UTC)


def janela_id(episodio_ids: Iterable[str]) -> str:
    h = hashlib.sha256("\x1f".join(sorted(episodio_ids)).encode()).hexdigest()
    return "jn_" + h[:32]


def _linha(ep: dict[str, Any]) -> str:
    quando = _dt(ep["ocorreu_em"]).strftime("%Y-%m-%d %H:%M UTC")
    texto = " ".join(str(ep["texto"]).split())
    return f"[{quando}] {ep['autor']}: {texto}"


def _fechar(grupo: list[dict[str, Any]], origem: str, escopo: str) -> Janela:
    ids = tuple(e["id"] for e in grupo)
    return Janela(
        id=janela_id(ids),
        conversa=f"{origem}/{escopo}",
        origem=origem,
        escopo=escopo,
        episodio_ids=ids,
        inicio=_dt(grupo[0]["ocorreu_em"]),
        fim=_dt(grupo[-1]["ocorreu_em"]),
        texto="\n".join(_linha(e) for e in grupo),
    )


def montar_janelas(
    episodios: Iterable[dict[str, Any]],
    *,
    agora: datetime | None = None,
    lacuna: timedelta = LACUNA_PADRAO,
    max_caracteres: int = MAX_CARACTERES,
    max_episodios: int = MAX_EPISODIOS,
    fechar_abertas: bool = False,
) -> list[Janela]:
    """Janelas fechadas, em ordem cronológica de início (a ordem em que o Graphiti deve recebê-las).

    `episodios` precisa de id, origem, escopo, autor, ocorreu_em e texto. A janela ainda aberta de cada
    conversa (último episódio a menos de `lacuna` de `agora`) fica de fora, a menos que `fechar_abertas`.
    """
    agora = (agora or datetime.now(UTC)).astimezone(UTC)
    por_conversa: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for ep in episodios:
        por_conversa.setdefault((ep["origem"], ep["escopo"]), []).append(ep)

    janelas: list[Janela] = []
    for (origem, escopo), eps in por_conversa.items():
        eps.sort(key=lambda e: (_dt(e["ocorreu_em"]), e["id"]))
        grupo: list[dict[str, Any]] = []
        tamanho = 0
        for ep in eps:
            linha = len(_linha(ep)) + 1
            if grupo and (
                _dt(ep["ocorreu_em"]) - _dt(grupo[-1]["ocorreu_em"]) > lacuna
                or tamanho + linha > max_caracteres
                or len(grupo) >= max_episodios
            ):
                janelas.append(_fechar(grupo, origem, escopo))
                grupo, tamanho = [], 0
            grupo.append(ep)
            tamanho += linha
        if grupo and (fechar_abertas or agora - _dt(grupo[-1]["ocorreu_em"]) > lacuna):
            janelas.append(_fechar(grupo, origem, escopo))
    janelas.sort(key=lambda j: (j.inicio, j.id))
    return janelas
