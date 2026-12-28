"""Rotas de "O que a Alice sabe" (``/api/sabe/...``): ver, procurar, corrigir e esquecer o que ela guardou. O nó repassa
todas aos celulares pareados: o que ela sabe mora no computador, e o celular mostra com ele ligado."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query
from pydantic import BaseModel, Field

from .nucleo import Nucleo
from .sabe import POR_PAGINA, Filtros, Lembranca, NaoDa

_Curto = Annotated[str, Query(max_length=200)]


def _filtros(de: _Curto = "", quem: _Curto = "", frente: _Curto = "", desde: _Curto = "", ate: _Curto = "") -> Filtros:
    try:
        return Filtros(de=de, quem=quem, frente=frente, desde=desde, ate=ate)
    except ValueError:
        raise HTTPException(422, "data inválida") from None


_F = Annotated[Filtros, Depends(_filtros)]


class Correcao(BaseModel):
    texto: str = Field(min_length=1, max_length=4000)


class Bloco(BaseModel):
    conversa: str = Field(min_length=1, max_length=200)
    dia: str = Field(min_length=10, max_length=10)


class CorpoFiltros(BaseModel):
    de: str = Field(default="", max_length=200)
    quem: str = Field(default="", max_length=200)
    frente: str = Field(default="", max_length=200)
    desde: str = Field(default="", max_length=10)
    ate: str = Field(default="", max_length=10)


class Escolha(BaseModel):
    """O que esquecer: linhas (`ids`), blocos do WhatsApp (`blocos`, com o filtro da tela), tudo o que o filtro mostra
    (`tudo`) ou as mensagens que não contam nada (`vazias`)."""

    ids: list[str] = Field(default_factory=list, max_length=5000)
    blocos: list[Bloco] = Field(default_factory=list, max_length=1000)
    filtro: CorpoFiltros = Field(default_factory=CorpoFiltros)
    tudo: bool = False
    vazias: bool = False


class Esquecer(Escolha):
    na_conversa: bool = False


def rotas_sabe(app: FastAPI, nucleo: Nucleo) -> None:
    # Sem a peça (a comparação com o frontend antigo, por exemplo), as rotas respondem que não existem.
    def ligado() -> None:
        if nucleo.sabe is None:
            raise HTTPException(404, "não encontrado")

    rotas = APIRouter(dependencies=[Depends(ligado)])

    def escolhidas(e: Escolha) -> list[Lembranca]:
        try:
            f = Filtros(**e.filtro.model_dump())
        except ValueError:
            raise HTTPException(422, "data inválida") from None
        if e.tudo and not f.algum:  # a tela só oferece "todas" com um filtro ligado
            raise HTTPException(422, "escolha um filtro antes de marcar todas")
        itens = nucleo.sabe.escolhidas(
            e.ids, [(b.conversa, b.dia) for b in e.blocos], f, do_filtro=e.tudo, vazias=e.vazias
        )
        if not itens:
            raise HTTPException(404, "nada para esquecer")
        return itens

    @rotas.get("/api/sabe")
    def listar(f: _F, antes: _Curto = "", limite: int = POR_PAGINA, com: _Curto = "") -> dict[str, Any]:
        return nucleo.sabe.listar(f, antes=antes, limite=limite, com=com)

    @rotas.get("/api/sabe/filtros")
    def filtros(f: _F) -> dict[str, Any]:
        return nucleo.sabe.opcoes(f)

    @rotas.get("/api/sabe/procurar")
    def procurar(f: _F, q: Annotated[str, Query(max_length=300)] = "") -> dict[str, Any]:
        if not q.strip():
            raise HTTPException(422, "escreva o que procurar")
        return nucleo.sabe.procurar(q.strip(), f)

    @rotas.get("/api/sabe/vazias")
    def vazias(f: _F) -> list[dict[str, Any]]:
        return nucleo.sabe.vazias(f)

    @rotas.get("/api/sabe/dia")
    def do_dia(f: _F, conversa: _Curto, dia: _Curto) -> list[dict[str, Any]]:
        return nucleo.sabe.do_dia(conversa, dia, f)

    @rotas.get("/api/sabe/lembrancas/{lid}")
    def ver(lid: str) -> dict[str, Any]:
        v = nucleo.sabe.ver(lid)
        if v is None:
            raise HTTPException(404, "essa lembrança não está mais guardada")
        return v

    @rotas.get("/api/sabe/lembrancas/{lid}/parecidas")
    def parecidas(lid: str, da_antiga: bool = False) -> list[dict[str, Any]]:
        return nucleo.sabe.parecidas_da_antiga(lid) if da_antiga else nucleo.sabe.parecidas(lid)

    @rotas.post("/api/sabe/lembrancas/{lid}/corrigir")
    def corrigir(lid: str, c: Correcao) -> dict[str, Any]:
        try:
            return nucleo.sabe.corrigir(lid, c.texto)
        except NaoDa as e:
            raise HTTPException(409, str(e)) from None

    @rotas.post("/api/sabe/lembrancas/{lid}/voltar")
    def voltar(lid: str) -> dict[str, Any]:
        try:
            return nucleo.sabe.voltar(lid)
        except NaoDa as e:
            raise HTTPException(409, str(e)) from None

    @rotas.post("/api/sabe/previa")
    def previa(e: Escolha) -> dict[str, Any]:
        return nucleo.sabe.previa(escolhidas(e))

    @rotas.post("/api/sabe/esquecer")
    def esquecer(e: Esquecer) -> dict[str, Any]:
        return nucleo.sabe.esquecer(escolhidas(e), na_conversa=e.na_conversa)

    @rotas.get("/api/sabe/esquecer/{aid}")
    def andamento(aid: str) -> dict[str, Any]:
        a = nucleo.sabe.andamento(aid)
        if a is None:
            raise HTTPException(404, "esse andamento não existe mais")
        return a

    app.include_router(rotas)
