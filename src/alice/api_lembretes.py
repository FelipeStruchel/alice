"""Rotas dos lembretes (``/api/lembretes/...``): a visão Avisos e os cartões da conversa. O nó repassa todas aos
celulares pareados: criar e editar pelo celular precisam do PC ligado; feito, adiar e apagar chegam quando ele volta."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from pydantic import AwareDatetime, BaseModel, Field

from .agendador import QuandoInvalido
from .cartoes import Cartoes
from .lembretes import LembreteInexistente, Lembretes, NaoVale
from .nucleo import Nucleo


class NovoLembrete(BaseModel):
    titulo: str = Field(min_length=1, max_length=200)
    quando: str = Field(min_length=1, max_length=80)
    frente_id: str | None = Field(default=None, max_length=64)


class EdicaoLembrete(BaseModel):
    titulo: str | None = Field(default=None, min_length=1, max_length=200)
    quando: str | None = Field(default=None, min_length=1, max_length=80)
    frente_id: str | None = Field(default=None, max_length=64)  # ausente: não muda; null: sem frente


class Feito(BaseModel):
    # A vez que o aparelho mostrou, e a hora do toque: o celular pode mandar bem depois, quando a conexão volta.
    ocorrencia: str | None = Field(default=None, max_length=40)
    em: AwareDatetime | None = None


class Adiar(Feito):
    opcao: Literal["10min", "1h", "amanha"] | None = None
    quando: str | None = Field(default=None, min_length=1, max_length=80)


class AceitarCartao(BaseModel):
    titulo: str | None = Field(default=None, min_length=1, max_length=200)
    quando: str | None = Field(default=None, min_length=1, max_length=80)
    frente_id: str | None = Field(default=None, max_length=64)
    quais: list[int] | None = Field(default=None, max_length=50)
    na_agenda: bool = False
    so_lembrar: bool = False


def _lb(nucleo: Nucleo) -> Lembretes:
    if nucleo.lembretes is None:
        raise HTTPException(404, "lembretes desligados")
    return nucleo.lembretes


def _cartoes(nucleo: Nucleo) -> Cartoes:
    if nucleo.cartoes is None:
        raise HTTPException(404, "lembretes desligados")
    return nucleo.cartoes


def _erros(f):  # noqa: ANN001, ANN202
    """Erros do domínio para HTTP: inexistente 404, não vale mais 409, "quando" ou texto ruim 422."""

    def envolvida(*a: Any, **k: Any) -> Any:
        try:
            return f(*a, **k)
        except LembreteInexistente:
            raise HTTPException(404, "Esse lembrete não existe mais.") from None
        except NaoVale as e:
            raise HTTPException(409, str(e)) from None
        except (QuandoInvalido, ValueError) as e:
            raise HTTPException(422, str(e)) from None

    envolvida.__name__ = f.__name__
    envolvida.__doc__ = f.__doc__
    envolvida.__annotations__ = f.__annotations__
    envolvida.__wrapped__ = f  # o FastAPI lê a assinatura da original
    return envolvida


def rotas_lembretes(app: FastAPI, nucleo: Nucleo) -> None:
    @app.get("/api/lembretes")
    @_erros
    def lembretes():
        return _lb(nucleo).listar()

    @app.post("/api/lembretes", status_code=201)
    @_erros
    def criar_lembrete(n: NovoLembrete):
        return _lb(nucleo).criar(n.titulo, n.quando, frente_id=n.frente_id)

    @app.get("/api/lembretes/entender")
    @_erros
    def entender_quando(quando: str = ""):
        """Enquanto ele digita: {em, repete, texto}, ou 422 com a frase que diz como escrever."""
        return _lb(nucleo).interpretar(quando[:80])

    @app.post("/api/lembretes/acoes/{aid}/desfazer")
    @_erros
    def desfazer_acao(aid: str):
        return _lb(nucleo).desfazer(aid)

    @app.post("/api/lembretes/cartoes/{cid}/aceitar")
    @_erros
    def aceitar_cartao(cid: str, a: AceitarCartao):
        return _cartoes(nucleo).aceitar(
            cid,
            titulo=a.titulo,
            quando=a.quando,
            frente_id=a.frente_id,
            mudou_frente="frente_id" in a.model_fields_set,
            quais=a.quais,
            na_agenda=a.na_agenda,
            so_lembrar=a.so_lembrar,
        )

    @app.post("/api/lembretes/cartoes/{cid}/recusar")
    @_erros
    def recusar_cartao(cid: str):
        return _cartoes(nucleo).recusar(cid)

    @app.post("/api/lembretes/cartoes/{cid}/desfazer")
    @_erros
    def desfazer_cartao(cid: str):
        return _cartoes(nucleo).desfazer(cid)

    @app.get("/api/lembretes/{lid}")
    @_erros
    def lembrete(lid: str):
        return _lb(nucleo).obter(lid)

    @app.patch("/api/lembretes/{lid}")
    @_erros
    def editar_lembrete(lid: str, e: EdicaoLembrete):
        tirar = "frente_id" in e.model_fields_set and e.frente_id is None
        return _lb(nucleo).editar(lid, titulo=e.titulo, quando=e.quando, frente_id=e.frente_id, tirar_frente=tirar)

    @app.post("/api/lembretes/{lid}/feito")
    @_erros
    def lembrete_feito(lid: str, f: Feito):
        return _lb(nucleo).feito(lid, ocorrencia=f.ocorrencia, em=f.em)

    @app.post("/api/lembretes/{lid}/adiar")
    @_erros
    def adiar_lembrete(lid: str, a: Adiar):
        return _lb(nucleo).adiar(lid, opcao=a.opcao, quando=a.quando, ocorrencia=a.ocorrencia, em=a.em)

    @app.delete("/api/lembretes/{lid}")
    @_erros
    def apagar_lembrete(lid: str):
        return _lb(nucleo).apagar(lid)
