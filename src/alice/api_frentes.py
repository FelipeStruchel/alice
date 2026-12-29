"""Rotas das frentes na alice-api (``/api/frentes/...``). O nó repassa todas aos celulares pareados."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .frentes import CORES, FrenteInexistente, Frentes, Proibido
from .nucleo import Nucleo
from .sabe import Filtros


class NovaFrente(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    para_que_serve: str = Field(default="", max_length=400)
    cor: str | None = None


class EdicaoFrente(BaseModel):
    nome: str | None = Field(default=None, min_length=1, max_length=80)
    para_que_serve: str | None = Field(default=None, max_length=400)
    cor: str | None = None


class Situacao(BaseModel):
    status: Literal["ativa", "pausada"]


class RelatorioFinal(BaseModel):
    aconteceu: str = Field(default="", max_length=4000)
    lembrar: str = Field(default="", max_length=4000)
    aberto: str = Field(default="", max_length=4000)


class Finalizar(BaseModel):
    relatorio: RelatorioFinal
    destinos: dict[str, str] = Field(default_factory=dict)  # tarefa_id -> frente_id ou "cancelar"


class NovaDemanda(BaseModel):
    texto: str = Field(min_length=1, max_length=4000)
    prazo: str = Field(default="sem", max_length=40)
    avisar: bool = True


class Aprovacao(BaseModel):
    opcao: str | None = None
    texto: str | None = Field(default=None, max_length=4000)


class Resposta(BaseModel):
    opcao: str = Field(min_length=1, max_length=200)


class Ajuste(BaseModel):
    texto: str = Field(min_length=1, max_length=4000)


class NovaTarefa(BaseModel):
    titulo: str = Field(min_length=1, max_length=200)
    quando: str = Field(min_length=1, max_length=80)


class LigarChat(BaseModel):
    conversa_id: str = Field(min_length=1, max_length=64)


class LigarTrecho(BaseModel):
    conversa_id: str = Field(min_length=1, max_length=64)
    mensagem_id: int


class AceitarSugestao(BaseModel):
    nome: str | None = Field(default=None, min_length=1, max_length=80)
    cor: str | None = None
    para_que_serve: str | None = Field(default=None, max_length=400)
    trechos: list[str] | None = None  # episodio_ids marcados
    com_tarefa: bool = True


class RecusarSugestao(BaseModel):
    nao_sugerir: bool = False


def _fr(nucleo: Nucleo) -> Frentes:
    if nucleo.frentes is None:
        raise HTTPException(404, "frentes desligadas")
    return nucleo.frentes


def _acordar(nucleo: Nucleo) -> None:
    if nucleo.trabalhador:
        nucleo.trabalhador.acordar()


def _erros(f):  # noqa: ANN001, ANN202
    """Traduz os erros do domínio para HTTP: inexistente 404, regra 409, dado ruim 422."""

    def envolvida(*a: Any, **k: Any) -> Any:
        try:
            return f(*a, **k)
        except (FrenteInexistente, KeyError):
            raise HTTPException(404, "não existe") from None
        except Proibido as e:
            raise HTTPException(409, str(e)) from None
        except ValueError as e:
            raise HTTPException(422, str(e)) from None

    envolvida.__name__ = f.__name__
    envolvida.__doc__ = f.__doc__
    envolvida.__annotations__ = f.__annotations__
    envolvida.__wrapped__ = f  # o FastAPI lê a assinatura da original
    return envolvida


def rotas_frentes(app: FastAPI, nucleo: Nucleo) -> None:  # noqa: C901 (uma rota por ação, de propósito)
    # --- rotas fixas antes de /{fid} -----------------------------------------------------------
    @app.get("/api/frentes")
    @_erros
    def listar():
        fr = _fr(nucleo)
        return {"frentes": fr.listar(), "sugestoes": fr.sugestoes(tipo="criar_frente"), "cores": list(CORES)}

    @app.post("/api/frentes", status_code=201)
    @_erros
    def criar(c: NovaFrente):
        return _fr(nucleo).criar(c.nome, para_que_serve=c.para_que_serve, cor=c.cor)

    @app.get("/api/frentes/pendencias")
    @_erros
    def pendencias():
        """Encaixe para a fila de aprovação única (etapa 5)."""
        return _fr(nucleo).pendencias()

    @app.get("/api/frentes/conversa/{cid}")
    @_erros
    def da_conversa(cid: str):
        if nucleo.conversas.obter(cid) is None:
            raise HTTPException(404, "conversa não existe")
        return _fr(nucleo).da_conversa(cid)

    # demandas
    @app.post("/api/frentes/demandas/{did}/aprovar")
    @_erros
    def aprovar(did: str, a: Aprovacao):
        d = _fr(nucleo).aprovar_demanda(did, opcao=a.opcao, texto=a.texto)
        _acordar(nucleo)
        return d

    @app.post("/api/frentes/demandas/{did}/recusar")
    @_erros
    def recusar(did: str):
        return _fr(nucleo).recusar_demanda(did)

    @app.post("/api/frentes/demandas/{did}/parar")
    @_erros
    def parar(did: str):
        return _fr(nucleo).parar_demanda(did)

    @app.post("/api/frentes/demandas/{did}/responder")
    @_erros
    def responder(did: str, r: Resposta):
        d = _fr(nucleo).responder_demanda(did, r.opcao)
        _acordar(nucleo)
        return d

    # relatórios
    @app.get("/api/frentes/relatorios/{rid}")
    @_erros
    def relatorio(rid: str):
        return _fr(nucleo).relatorio(rid)

    @app.post("/api/frentes/relatorios/{rid}/lido")
    @_erros
    def lido(rid: str):
        return _fr(nucleo).marcar_lido(rid)

    @app.post("/api/frentes/relatorios/{rid}/arquivar")
    @_erros
    def arquivar(rid: str):
        return _fr(nucleo).arquivar(rid)

    @app.post("/api/frentes/relatorios/{rid}/ajuste")
    @_erros
    def ajuste(rid: str, a: Ajuste):
        d = _fr(nucleo).pedir_ajuste(rid, a.texto)
        _acordar(nucleo)
        return d

    @app.post("/api/frentes/relatorios/{rid}/guardar")
    @_erros
    def guardar(rid: str):
        return nucleo.guardar_relatorio_na_memoria(rid)

    # sugestões
    @app.get("/api/frentes/sugestoes/{sid}")
    @_erros
    def sugestao(sid: str):
        return _fr(nucleo).sugestao(sid)

    @app.post("/api/frentes/sugestoes/{sid}/aceitar")
    @_erros
    def aceitar(sid: str, a: AceitarSugestao):
        return _fr(nucleo).aceitar_sugestao(
            sid, nome=a.nome, cor=a.cor, para_que_serve=a.para_que_serve, trechos=a.trechos, com_tarefa=a.com_tarefa
        )

    @app.post("/api/frentes/sugestoes/{sid}/recusar", status_code=204)
    @_erros
    def recusar_sugestao(sid: str, r: RecusarSugestao):
        _fr(nucleo).recusar_sugestao(sid, nao_sugerir=r.nao_sugerir)

    @app.post("/api/frentes/sugestoes/{sid}/adiar", status_code=204)
    @_erros
    def adiar(sid: str):
        _fr(nucleo).adiar_sugestao(sid)

    @app.get("/api/frentes/tarefas")
    @_erros
    def todas_as_tarefas():
        """A tela "Tarefas agendadas" da barra lateral: as tarefas de todas as frentes e as próximas execuções."""
        return _fr(nucleo).todas_as_tarefas()

    @app.post("/api/frentes/tarefas/{tid}/rodar")
    @_erros
    def rodar_agora(tid: str):
        r = _fr(nucleo).rodar_agora(tid)
        _acordar(nucleo)
        return r

    @app.delete("/api/frentes/tarefas/{tid}", status_code=204)
    @_erros
    def cancelar_tarefa(tid: str):
        if not _fr(nucleo).cancelar_tarefa(tid):
            raise HTTPException(404, "tarefa não existe")

    # --- uma frente ----------------------------------------------------------------------------
    @app.get("/api/frentes/{fid}")
    @_erros
    def detalhe(fid: str):
        d = _fr(nucleo).detalhe(fid)
        # O mesmo número que a tela "O que a Alice sabe" mostra com o filtro desta frente (com o WhatsApp dela).
        d["memoria"] = {"lembrancas": nucleo.sabe.contar(Filtros(frente=fid))}
        d["lembretes"] = nucleo.lembretes.da_frente(fid) if nucleo.lembretes else []
        return d

    @app.patch("/api/frentes/{fid}")
    @_erros
    def editar(fid: str, e: EdicaoFrente):
        return _fr(nucleo).editar(fid, nome=e.nome, para_que_serve=e.para_que_serve, cor=e.cor)

    @app.post("/api/frentes/{fid}/visita", status_code=204)
    @_erros
    def visita(fid: str):
        _fr(nucleo).registrar_visita(fid)

    @app.post("/api/frentes/{fid}/situacao")
    @_erros
    def situacao(fid: str, s: Situacao):
        fr = _fr(nucleo)
        return fr.pausar(fid) if s.status == "pausada" else fr.ativar(fid)

    @app.get("/api/frentes/{fid}/finalizacao")
    @_erros
    def finalizacao(fid: str):
        d = _fr(nucleo).finalizacao(fid)
        d["lembretes"] = len(nucleo.lembretes.da_frente(fid)) if nucleo.lembretes else 0
        return d

    @app.put("/api/frentes/{fid}/relatorio-final")
    @_erros
    def rascunho_final(fid: str, r: RelatorioFinal):
        return _fr(nucleo).guardar_rascunho_final(fid, r.model_dump())

    @app.post("/api/frentes/{fid}/finalizar")
    @_erros
    def finalizar(fid: str, f: Finalizar):
        return _fr(nucleo).finalizar(fid, f.relatorio.model_dump(), f.destinos)

    @app.get("/api/frentes/{fid}/demandas")
    @_erros
    def demandas(fid: str, concluidas: bool = False):
        fr = _fr(nucleo)
        fr.obter(fid)
        return fr.demandas(fid, abertas=not concluidas)

    @app.post("/api/frentes/{fid}/demandas", status_code=201)
    @_erros
    def deixar(fid: str, d: NovaDemanda):
        r = _fr(nucleo).deixar_demanda(fid, d.texto, prazo=d.prazo, avisar=d.avisar)
        _acordar(nucleo)
        return r

    @app.get("/api/frentes/{fid}/relatorios")
    @_erros
    def relatorios(fid: str, arquivados: bool = False):
        fr = _fr(nucleo)
        fr.obter(fid)
        return fr.relatorios(fid, arquivados=arquivados)

    @app.post("/api/frentes/{fid}/tarefas", status_code=201)
    @_erros
    def agendar(fid: str, t: NovaTarefa):
        return _fr(nucleo).agendar(fid, t.titulo, t.quando)

    @app.post("/api/frentes/{fid}/chats", status_code=201)
    @_erros
    def ligar_chat(fid: str, c: LigarChat):
        conv = nucleo.conversas.obter(c.conversa_id)
        if conv is None:
            raise HTTPException(404, "conversa não existe")
        trechos = [
            (m["episodio_id"], m["id"])
            for m in nucleo.conversas.mensagens(c.conversa_id)
            if m["papel"] == "felipe" and m["episodio_id"]
        ]
        n = _fr(nucleo).ligar_chat(fid, c.conversa_id, conv["titulo"], trechos)
        return {"trechos": n}

    @app.delete("/api/frentes/{fid}/chats/{cid}", status_code=204)
    @_erros
    def desligar_chat(fid: str, cid: str):
        _fr(nucleo).desligar_chat(fid, cid)

    def _trecho_da_mensagem(cid: str, mid: int) -> tuple[str, int]:
        """Uma resposta da Alice não é episódio: o trecho é a mensagem do Felipe que ela respondeu."""
        msgs = nucleo.conversas.mensagens(cid)
        anterior = None
        for m in msgs:
            if m["papel"] == "felipe":
                anterior = m
            if m["id"] == mid:
                if anterior and anterior["episodio_id"]:
                    return anterior["episodio_id"], anterior["id"]
                break
        raise HTTPException(404, "mensagem não existe")

    @app.post("/api/frentes/{fid}/trechos", status_code=201)
    @_erros
    def ligar_trecho(fid: str, t: LigarTrecho):
        conv = nucleo.conversas.obter(t.conversa_id)
        if conv is None:
            raise HTTPException(404, "conversa não existe")
        eid, mid = _trecho_da_mensagem(t.conversa_id, t.mensagem_id)
        _fr(nucleo).ligar_trecho(fid, eid, conversa_id=t.conversa_id, mensagem_id=mid, titulo_chat=conv["titulo"])
        return _fr(nucleo).da_conversa(t.conversa_id)

    @app.delete("/api/frentes/{fid}/trechos")
    @_erros
    def desligar_trecho(fid: str, conversa_id: str, mensagem_id: int):
        eid, _ = _trecho_da_mensagem(conversa_id, mensagem_id)
        if not _fr(nucleo).desligar_trecho(fid, eid):
            raise HTTPException(404, "trecho não está nessa frente")
        return _fr(nucleo).da_conversa(conversa_id)

    @app.get("/api/frentes/{fid}/memoria")
    @_erros
    def memoria(fid: str):
        """ "Ver o que a Alice lembra": os episódios ligados, mais novos primeiro (esquecidos somem)."""
        out = []
        for eid in _fr(nucleo).lembrancas(fid):
            eid = nucleo.memoria.repo.versao_que_vale(eid)
            ep = nucleo.memoria.ver_fonte(eid)
            if ep:
                out.append({"episodio_id": eid, "texto": ep["texto"], "ocorreu_em": ep["ocorreu_em"]})
        return out
