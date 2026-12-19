"""API local (FastAPI). Só escuta em localhost; é por ela que o frontend fala com o núcleo."""

from __future__ import annotations

import json
import os
import re
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from alice_no.painel import PainelCelulares, PainelIndisponivel

from .api_frentes import rotas_frentes
from .cofre import TIPOS, SegredoInexistente
from .llm import ProvedorIndisponivel, criar_provedor
from .nucleo import Nucleo

_HOST_LOCAL = re.compile(r"^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$")


class NovoSegredo(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    valor: str = Field(min_length=1, max_length=20000)
    descricao: str = Field(default="", max_length=300)
    tipo: str = "outro"
    validade: str | None = None


class NovoValor(BaseModel):
    valor: str = Field(min_length=1, max_length=20000)


class EdicaoSegredo(BaseModel):
    descricao: str | None = Field(default=None, max_length=300)
    validade: str | None = None


class Conferencia(BaseModel):
    igual: bool


class Mensagem(BaseModel):
    texto: str = Field(default="", max_length=20000)
    reenviar: bool = False  # tentar de novo a última mensagem sem resposta

    @model_validator(mode="after")
    def _texto_ou_reenvio(self):
        if not self.reenviar and not self.texto.strip():
            raise ValueError("texto é obrigatório")
        return self


def _sse(evento: str, dados: dict) -> str:
    return f"event: {evento}\ndata: {json.dumps(dados, ensure_ascii=False)}\n\n"


def criar_app(nucleo: Nucleo, web_dir: str | Path | None = None, celulares: PainelCelulares | None = None) -> FastAPI:
    app = FastAPI(title="Alice", docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def so_local(request: Request, call_next):
        # Defesa contra DNS rebinding e CSRF: a API guarda memória e cofre de uma pessoa.
        if not _HOST_LOCAL.match(request.headers.get("host", "")):
            return JSONResponse({"erro": "host não permitido"}, status_code=403)
        origem = request.headers.get("origin")
        if (
            origem
            and request.method not in ("GET", "HEAD", "OPTIONS")
            and urlsplit(origem).netloc != request.headers.get("host")
        ):
            return JSONResponse({"erro": "origem não permitida"}, status_code=403)
        resp = await call_next(request)
        resp.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
        )
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "no-referrer"
        return resp

    @app.exception_handler(RequestValidationError)
    async def validacao(_: Request, exc: RequestValidationError):
        # O padrão do FastAPI devolve o "input" junto; aqui poderia ser um segredo.
        campos = [".".join(str(p) for p in e["loc"][1:]) + ": " + e["msg"] for e in exc.errors()]
        return JSONResponse({"erro": "pedido inválido", "detalhes": campos}, status_code=422)

    # --- saúde -------------------------------------------------------------------------
    @app.get("/api/saude")
    def saude():
        return {"ok": True, "episodios": nucleo.memoria.repo.contar_episodios(), "tipos_segredo": TIPOS}

    # --- conversas ---------------------------------------------------------------------
    @app.get("/api/conversas")
    def conversas():
        return nucleo.conversas.listar()

    @app.post("/api/conversas", status_code=201)
    def nova_conversa():
        return nucleo.conversas.criar()

    @app.get("/api/conversas/{cid}/mensagens")
    def mensagens(cid: str):
        if nucleo.conversas.obter(cid) is None:
            raise HTTPException(404, "conversa não existe")
        msgs = nucleo.conversas.mensagens(cid)
        vinculos = nucleo.conversas.lembrancas(cid)
        for m in msgs:
            if m["papel"] != "alice":
                continue
            m["lembrancas"] = []
            for eid in vinculos.get(m["id"], []):
                ep = nucleo.memoria.ver_fonte(eid)  # esquecido some daqui junto com a memória
                if ep:
                    m["lembrancas"].append({"episodio_id": eid, "texto": ep["texto"], "ocorreu_em": ep["ocorreu_em"]})
        return msgs

    @app.delete("/api/conversas/{cid}", status_code=204)
    def apagar_conversa(cid: str):
        if not nucleo.conversas.apagar(cid):
            raise HTTPException(404, "conversa não existe")

    @app.post("/api/conversas/{cid}/mensagens")
    def enviar(cid: str, corpo: Mensagem):
        if nucleo.conversas.obter(cid) is None:
            raise HTTPException(404, "conversa não existe")
        if corpo.reenviar and not nucleo.pode_reenviar(cid):
            raise HTTPException(409, "não há mensagem sem resposta para reenviar")

        def fluxo() -> Iterator[str]:
            try:
                for ev in nucleo.responder(cid, corpo.texto, reenviar=corpo.reenviar):
                    if ev.tipo == "lembrancas":
                        yield _sse("lembrancas", {"itens": ev.dados})
                    elif ev.tipo == "texto":
                        yield _sse("texto", {"texto": ev.texto})
                    elif ev.tipo == "erro":
                        yield _sse("erro", {"mensagem": ev.texto})
                    else:
                        yield _sse("fim", {})
            except ProvedorIndisponivel as e:
                yield _sse("erro", {"mensagem": str(e)})
            except Exception:  # o stream já começou: o erro vai como evento, sem vazar detalhes
                yield _sse("erro", {"mensagem": "algo deu errado ao responder"})

        return StreamingResponse(
            fluxo(), media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
        )

    # --- memória -----------------------------------------------------------------------
    @app.get("/api/memoria")
    def buscar_memoria(q: str = "", limite: int = 20):
        return nucleo.lembrancas(q, limite=max(1, min(limite, 50))) if q.strip() else []

    @app.get("/api/memoria/perguntar")
    def perguntar_memoria(q: str = ""):
        """Resposta curta com fonte e cobertura ("Não consta" = não está no que foi guardado)."""
        if not q.strip():
            raise HTTPException(422, "pergunta vazia")
        try:
            return nucleo.perguntar_memoria(q[:2000]).como_dict()
        except ProvedorIndisponivel as e:
            raise HTTPException(503, str(e)) from None
        except RuntimeError:
            raise HTTPException(502, "a síntese da memória falhou; tente de novo") from None

    @app.get("/api/memoria/{episodio_id}")
    def ver_fonte(episodio_id: str):
        ep = nucleo.memoria.ver_fonte(episodio_id)
        if ep is None:
            raise HTTPException(404, "episódio não existe")
        return ep

    @app.delete("/api/memoria/{episodio_id}")
    def esquecer(episodio_id: str, motivo: str = ""):
        return nucleo.memoria.esquecer([episodio_id], motivo)

    # --- frentes (ver api_frentes) ------------------------------------------------------------
    rotas_frentes(app, nucleo)

    # --- cofre: a API nunca devolve valor ------------------------------------------------
    @app.get("/api/cofre")
    def cofre_listar():
        return nucleo.cofre.listar()

    @app.get("/api/cofre/historico")
    def cofre_historico(nome: str | None = None):
        return nucleo.cofre.historico(nome)

    @app.post("/api/cofre", status_code=201)
    def cofre_cadastrar(s: NovoSegredo):
        try:
            return nucleo.cofre.cadastrar(s.nome, s.valor, descricao=s.descricao, tipo=s.tipo, validade=s.validade)
        except ValueError as e:
            raise HTTPException(400, str(e)) from e

    @app.put("/api/cofre/{nome}/valor")
    def cofre_rotacionar(nome: str, v: NovoValor):
        try:
            return nucleo.cofre.rotacionar(nome, v.valor)
        except SegredoInexistente:
            raise HTTPException(404, "segredo não existe") from None

    @app.patch("/api/cofre/{nome}")
    def cofre_editar(nome: str, e: EdicaoSegredo):
        try:
            return nucleo.cofre.editar(nome, descricao=e.descricao, validade=e.validade)
        except SegredoInexistente:
            raise HTTPException(404, "segredo não existe") from None

    @app.delete("/api/cofre/{nome}", status_code=204)
    def cofre_apagar(nome: str):
        try:
            nucleo.cofre.apagar(nome)
        except SegredoInexistente:
            raise HTTPException(404, "segredo não existe") from None

    # --- celulares (só daqui do PC: o nó não repassa estas rotas aos aparelhos) -------------
    def _indisponivel(e: PainelIndisponivel) -> JSONResponse:
        return JSONResponse({"erro": str(e)}, status_code=409)

    @app.get("/api/celulares")
    async def celulares_resumo():
        return await celulares.resumo() if celulares else {"registrado": False}

    @app.post("/api/celulares/pareamento", status_code=201)
    async def celulares_parear():
        if celulares is None:
            raise HTTPException(404, "acesso pelo celular não configurado")
        try:
            return await celulares.iniciar()
        except PainelIndisponivel as e:
            return _indisponivel(e)

    @app.get("/api/celulares/pareamento")
    def celulares_pareamento():
        p = celulares.pareamento() if celulares else None
        if p is None:
            raise HTTPException(404, "nenhum pareamento aberto")
        return p

    @app.post("/api/celulares/pareamento/{pareamento_id}/conferencia")
    def celulares_conferir(pareamento_id: str, c: Conferencia):
        if celulares is None:
            raise HTTPException(404, "nenhum pareamento aberto")
        try:
            return celulares.conferir(pareamento_id, c.igual)
        except PainelIndisponivel as e:
            return _indisponivel(e)

    @app.delete("/api/celulares/pareamento", status_code=204)
    async def celulares_cancelar():
        if celulares:
            await celulares.cancelar()

    # Depois das rotas de pareamento, para /api/celulares/pareamento não cair aqui.
    @app.delete("/api/celulares/{dispositivo_id}", status_code=204)
    async def celulares_revogar(dispositivo_id: str):
        if celulares is None:
            raise HTTPException(404, "acesso pelo celular não configurado")
        try:
            if not await celulares.revogar(dispositivo_id):
                raise HTTPException(404, "esse celular não existe")
        except PainelIndisponivel as e:
            return _indisponivel(e)

    web = Path(web_dir) if web_dir else None
    if web and web.is_dir():
        app.mount("/", StaticFiles(directory=web, html=True), name="web")
    return app


def main() -> None:
    import uvicorn

    pasta = Path(os.environ.get("ALICE_HOME", "~/.alice")).expanduser()
    os.environ.setdefault("ALICE_DB", str(pasta / "memoria.db"))  # o CLI usa o mesmo banco
    nucleo = Nucleo.abrir(pasta, criar_provedor())
    if nucleo.trabalhador and os.environ.get("ALICE_FRENTES_TRABALHO", "1") != "0":
        nucleo.trabalhador.iniciar()  # demandas e resumos das frentes, em segundo plano
    # O app (cliente/, Expo) é compilado com `npm run build:pc`; sem a pasta, a API sobe sem servir telas.
    web = Path(os.environ.get("ALICE_WEB", Path(__file__).resolve().parents[2] / "cliente" / "dist"))
    uvicorn.run(
        criar_app(nucleo, web, PainelCelulares()), host="127.0.0.1", port=int(os.environ.get("ALICE_PORTA", "8766"))
    )


if __name__ == "__main__":
    main()
