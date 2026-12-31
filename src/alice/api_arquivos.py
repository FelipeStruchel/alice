"""Rotas dos arquivos da conversa (``/api/arquivos``) e das pastas do PC que a Alice pode ler (``/api/pastas``).

O nó repassa aos celulares pareados as rotas de mandar, ver e trazer. O que mexe no computador (mostrar e liberar uma
pasta, tirar o acesso, o caminho de um arquivo, apagar tudo) fica em ``/api/no-pc`` e recusa pedido de celular.
O arquivo vai e vem em pedaços de JSON, porque é assim que cabe no envelope cifrado do celular; o PC usa o mesmo
caminho, com pedaços maiores.
"""

from __future__ import annotations

import base64
import binascii
import json
import tempfile
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .arquivos import ArquivoInexistente, Problema, leitura, montar, tipos
from .arquivos.pastas import PastaInexistente
from .nucleo import Nucleo

PEDACO_CELULAR = 192 * 1024
PEDACO_PC = 768 * 1024
CABECALHO_APARELHO = "x-alice-aparelho"
NO_PC = "no_pc"  # a pergunta continua no computador, com um aviso lá
STATUS = {"sumiu": 404, "senha": 422, "tipo": 415, "tamanho": 413, "espaco": 507}


Lado = Annotated[int, Query(ge=60, le=2000)]


class NovoEnvio(BaseModel):
    conversa: str = Field(min_length=1, max_length=64)
    nome: str = Field(min_length=1, max_length=400)
    tamanho: int = Field(ge=0)


class Pedaco(BaseModel):
    de: int = Field(ge=0)
    dados: str = Field(max_length=1_500_000)


class SenhaDoPdf(BaseModel):
    senha: str = Field(min_length=1, max_length=200)


class Caminho(BaseModel):
    caminho: str = Field(min_length=1, max_length=4096)
    conversa: str | None = Field(default=None, max_length=64)


class Liberar(Caminho):
    alcance: Literal["conversa", "sempre"] = "conversa"
    assim_mesmo: bool = False  # a pasta é muito grande, a tela avisou e ele quis mesmo assim


class DaPasta(BaseModel):
    nome: str = Field(min_length=1, max_length=2000)
    conversa: str = Field(min_length=1, max_length=64)


class Resolver(BaseModel):
    como: str = Field(min_length=1, max_length=80)


class PedirFoto(BaseModel):
    mensagem: int
    titulo: str = Field(min_length=1, max_length=200)


class TabelaDaConversa(BaseModel):
    titulo: str = Field(default="", max_length=200)
    linhas: list[list[Annotated[str, Field(max_length=5000)]]] = Field(min_length=1, max_length=5001)
    total: bool = False


class FotoPronta(BaseModel):
    arquivo: str = Field(min_length=1, max_length=64)


def e_celular(request: Request) -> bool:
    return CABECALHO_APARELHO in request.headers


def _so_no_pc(request: Request) -> None:
    if e_celular(request):
        raise HTTPException(403, "isso só dá para fazer no PC")


def rotas_arquivos(app: FastAPI, nucleo: Nucleo) -> None:
    def ligado() -> None:
        if nucleo.arquivos is None or nucleo.pastas is None:
            raise HTTPException(404, "não encontrado")

    rotas = APIRouter(dependencies=[Depends(ligado)])
    no_pc = APIRouter(prefix="/api/no-pc", dependencies=[Depends(ligado), Depends(_so_no_pc)])
    a, ps = nucleo.arquivos, nucleo.pastas

    @app.exception_handler(Problema)
    async def _problema(_: Request, e: Problema) -> JSONResponse:
        return JSONResponse({"erro": str(e), "codigo": e.codigo, **e.mais}, status_code=STATUS.get(e.codigo, 409))

    @app.exception_handler(ArquivoInexistente)
    async def _sem_arquivo(_: Request, __: ArquivoInexistente) -> JSONResponse:
        return JSONResponse({"erro": "esse arquivo não existe mais", "codigo": "inexistente"}, status_code=404)

    @app.exception_handler(PastaInexistente)
    async def _sem_pasta(_: Request, __: PastaInexistente) -> JSONResponse:
        return JSONResponse({"erro": "essa pasta não está mais na lista", "codigo": "inexistente"}, status_code=404)

    def do_lembrete(x: dict[str, Any]) -> tuple[str, str]:
        """Liberar pasta e ligar o PC inteiro são só no computador: o celular deixa o aviso esperando lá."""
        d = json.loads(x["dados"])
        if x["tipo"] == "pasta":
            return f"Liberar a pasta {d.get('nome') or 'que você pediu'}?", "Você pediu pelo celular."
        if x["tipo"] == "mexer_aviso" and d.get("o_que") == "inteiro":
            para = str(d.get("para") or "").strip().rstrip(".")
            return "Ligar o PC inteiro?", f"Você pediu pelo celular{f', para {para}' if para else ''}."
        raise HTTPException(422, "isso não espera o computador")

    # --- mandar ------------------------------------------------------------------------------------
    @rotas.get("/api/arquivos")
    def resumo(request: Request) -> dict[str, Any]:
        """`primeiro`: ele ainda não mandou nenhum, e a caixa explica para onde o arquivo vai."""
        cel = e_celular(request)
        return {
            **a.totais(),
            "primeiro": not a.q("SELECT 1 FROM arquivo WHERE autor='felipe' AND mensagem_id IS NOT NULL LIMIT 1"),
            "por_vez": tipos.POR_VEZ,
            "limite": tipos.LIMITE_CELULAR if cel else tipos.LIMITE_PC,
            "pedaco": PEDACO_CELULAR if cel else PEDACO_PC,
        }

    @rotas.post("/api/arquivos/envios", status_code=201)
    def comecar(e: NovoEnvio, request: Request) -> dict[str, Any]:
        if nucleo.conversas.obter(e.conversa) is None:
            raise HTTPException(404, "conversa não existe")
        return a.publico(a.comecar(e.conversa, e.nome, e.tamanho, celular=e_celular(request)))

    @rotas.put("/api/arquivos/envios/{aid}")
    def mandar_pedaco(aid: str, p: Pedaco) -> dict[str, Any]:
        try:
            dados = base64.b64decode(p.dados, validate=True)
        except (binascii.Error, ValueError):
            raise HTTPException(422, "pedaço inválido") from None
        return a.publico(a.pedaco(aid, p.de, dados))

    @rotas.delete("/api/arquivos/envios/{aid}", status_code=204)
    def descartar(aid: str) -> None:
        a.descartar(aid)

    @rotas.post("/api/arquivos/{aid}/senha")
    def senha(aid: str, s: SenhaDoPdf) -> dict[str, Any]:
        return a.publico(a.senha(aid, s.senha))

    # --- ver e trazer ---------------------------------------------------------------------------------
    @rotas.get("/api/arquivos/{aid}")
    def ver(aid: str) -> dict[str, Any]:
        v = a.publico(a.obter(aid))
        # as fotos da mesma mensagem, para as setas da prévia
        mid = a.obter(aid)["mensagem_id"]
        fotos = (
            [x["id"] for x in a.da_mensagem(mid) if x["tipo"] == tipos.FOTO and x["estado"] == "pronto"] if mid else []
        )
        return {**v, "fotos": fotos if v["tipo"] == tipos.FOTO else []}

    @rotas.get("/api/arquivos/{aid}/previa")
    def previa(
        aid: str, pagina: int = 1, lado: Lado = 1400, resumo: bool = False, original: bool = False
    ) -> dict[str, Any]:
        return a.previa(aid, pagina=pagina, lado=lado, resumo=resumo, original=original)

    @rotas.get("/api/arquivos/{aid}/mudou")
    def mudou(aid: str) -> dict[str, Any]:
        """O que mudou num arquivo de texto em relação à versão de antes, linha por linha."""
        return a.o_que_mudou(aid)

    @rotas.post("/api/arquivos/{aid}/voltar")
    def voltar_versao(aid: str) -> dict[str, Any]:
        return a.publico(a.voltar(aid))

    @rotas.post("/api/planilha")
    def planilha(t: TabelaDaConversa) -> dict[str, Any]:
        """ "Salvar como planilha" numa tabela da conversa. Só devolve o arquivo: quem guarda é a pessoa."""
        titulo = tipos.nome_seguro(t.titulo or "Tabela").rsplit(".", 1)[0] or "Tabela"
        with tempfile.TemporaryDirectory() as pasta:
            destino = Path(pasta) / "tabela.xlsx"
            try:
                montar.montar_planilha(destino, montar.abas_da_tabela(titulo, t.linhas, t.total), titulo)
            except montar.NaoMontou as e:
                raise HTTPException(422, str(e)) from None
            return {"nome": f"{titulo}.xlsx", "dados": base64.b64encode(destino.read_bytes()).decode()}

    # --- foto de um cartão, gráfico, tabela ou desenho -----------------------------------------------------
    @rotas.get("/api/fotos")
    def fotos() -> dict[str, Any]:
        """As que esperam uma tela para fazer: o núcleo não desenha."""
        return {"fotos": nucleo.fotos_esperando()}

    @rotas.post("/api/fotos", status_code=201)
    def pedir_foto(p: PedirFoto) -> dict[str, Any]:
        """ "Deixar pronta no PC": o celular não deu conta, e o PC faz quando estiver aberto."""
        m = nucleo.conversas.mensagem(p.mensagem)
        if m is None:
            raise HTTPException(404, "essa mensagem não existe mais")
        return a.pedir_foto(m["conversa_id"], p.titulo, "pc", mensagem_id=p.mensagem)

    @rotas.post("/api/fotos/{fid}/pegar")
    def pegar_foto(fid: str) -> dict[str, Any]:
        return {"pegou": a.pegar_foto(a.foto(fid)["id"])}

    @rotas.post("/api/fotos/{fid}/pronta")
    def foto_pronta(fid: str, f: FotoPronta) -> dict[str, Any]:
        return nucleo.foto_pronta(fid, f.arquivo)

    @rotas.post("/api/fotos/{fid}/falhou")
    def foto_falhou(fid: str) -> dict[str, Any]:
        return a.fechar_foto(a.foto(fid)["id"], "falhou")

    @rotas.get("/api/arquivos/{aid}/pedaco")
    def pedaco(aid: str, request: Request, de: Annotated[int, Query(ge=0)] = 0) -> dict[str, Any]:
        cel = e_celular(request)
        if cel and a.obter(aid)["tamanho"] > tipos.LIMITE_CELULAR:
            raise Problema("tamanho", "Pelo celular, abro até 25 MB.")
        return a.ler_pedaco(aid, de, PEDACO_CELULAR if cel else PEDACO_PC)

    @rotas.post("/api/arquivos/{aid}/tentar")
    def tentar(aid: str) -> dict[str, Any]:
        return a.publico(a.tentar(aid))

    @rotas.get("/api/arquivos/{aid}/apagar")
    def antes_de_apagar(aid: str) -> dict[str, Any]:
        """O que a pergunta mostra: quantas versões e o que ela aprendeu com ele."""
        x = a.obter(aid)
        aprendi = nucleo.o_que_aprendi_com(arquivo=aid)
        versoes = sum(1 for v in a.versoes(x["familia"]) if v["estado"] == "pronto")
        return {"nome": x["nome"], "autor": x["autor"], "versoes": versoes, "lembrancas": len(aprendi["ids"]),
                "assuntos": aprendi["assuntos"]}  # fmt: skip

    @rotas.delete("/api/arquivos/{aid}")
    def apagar(aid: str, esquecer: bool = False) -> dict[str, Any]:
        return nucleo.apagar_arquivo(aid, esquecer=esquecer)

    # --- pastas: ver daqui e do celular ------------------------------------------------------------------
    @rotas.get("/api/pastas")
    def pastas(conversa: str | None = None) -> dict[str, Any]:
        def titulo(cid: str) -> str | None:
            c = nucleo.conversas.obter(cid)
            return (c["titulo"] or "Conversa") if c else None

        todas = ps.em_ajustes(titulo)
        if conversa is not None:
            podem = {p["id"] for p in ps.podem(conversa)}
            todas = [p for p in todas if p["id"] in podem]
        return {"pastas": todas}

    def _da_pasta(pid: str, nome: str) -> Path:
        p = ps.obter(pid)
        return ps.dentro(pid, p["conversa_id"] or "", nome)

    @rotas.get("/api/pastas/{pid}/arquivo")
    def arquivo_da_pasta(pid: str, nome: str) -> dict[str, Any]:
        c = _da_pasta(pid, nome)
        tipo = tipos.tipo_de(c.name) or tipos.TEXTO
        try:
            info = leitura.examinar(c, tipo)
        except (leitura.NaoAbriu, leitura.PedeSenha):
            info = {}
        return {"nome": c.name, "tipo": tipo, "selo": tipos.selo(c.name), "detalhe": tipos.detalhe(tipo, info),
                "tamanho": c.stat().st_size, "paginas": info.get("paginas")}  # fmt: skip

    @rotas.get("/api/pastas/{pid}/previa")
    def previa_da_pasta(
        pid: str, nome: str, pagina: int = 1, lado: Lado = 1400, original: bool = False
    ) -> dict[str, Any]:
        c = _da_pasta(pid, nome)
        try:
            tipo = tipos.tipo_de(c.name) or tipos.TEXTO
            return leitura.previa(c, tipo, pagina=pagina, lado=lado, original=original)
        except (leitura.NaoAbriu, leitura.PedeSenha, OSError):
            raise Problema("previa", "Não consegui mostrar este arquivo aqui.") from None

    @rotas.post("/api/pastas/{pid}/trazer")
    def trazer(pid: str, d: DaPasta) -> dict[str, Any]:
        """Põe na caixa de escrever uma cópia de um arquivo da pasta (o PDF com senha, para ele digitar)."""
        if nucleo.conversas.obter(d.conversa) is None:
            raise HTTPException(404, "conversa não existe")
        c = ps.dentro(pid, d.conversa, d.nome)
        return a.publico(a.guardar(d.conversa, c.name, c, pasta_id=pid))

    @rotas.post("/api/perguntas/{qid}")
    def resolver(qid: str, r: Resolver) -> dict[str, Any]:
        """O que ele respondeu nos botões embaixo de uma resposta. Só tira os botões: quem manda mensagem é a tela."""
        x = next((dict(x) for x in a.q("SELECT * FROM pergunta WHERE id=?", (qid,))), None)
        if x is None:
            raise HTTPException(404, "não existe mais")
        lembrete = do_lembrete(x) if r.como == NO_PC else None
        # "no_pc" não resolve de vez: a pergunta fica esperando no computador, que ainda responde a ela
        mudou = a.x("UPDATE pergunta SET resolvida=? WHERE id=? AND (resolvida IS NULL OR resolvida=?)",
                    (r.como, qid, "" if r.como == NO_PC else NO_PC))  # fmt: skip
        x["resolvida"] = r.como if mudou else x["resolvida"]
        if mudou and lembrete and nucleo.aprovacoes is not None:
            nucleo.aprovacoes.avisar(*lembrete, f"c/{x['conversa_id']}", NO_PC)
        return {"id": x["id"], "tipo": x["tipo"], "resolvida": x["resolvida"], **json.loads(x["dados"])}

    # --- só no PC ------------------------------------------------------------------------------------------
    @no_pc.get("/arquivos/pasta")
    def onde_ficam() -> dict[str, str]:
        return {"caminho": str(a.raiz)}

    @no_pc.get("/arquivos/{aid}/caminho")
    def caminho(aid: str) -> dict[str, str]:
        """Para o app de PC abrir no programa padrão, mostrar na pasta e copiar a imagem."""
        x = a.conferir_no_disco(a.obter(aid))
        if x["estado"] != "pronto" or x["sumiu"]:
            raise Problema("sumiu", "Não está mais na pasta da Alice")
        return {"caminho": str(a.caminho(x)), "nome": x["nome"]}

    @no_pc.post("/arquivos/apagar-tudo")
    def apagar_tudo() -> dict[str, Any]:
        r = a.apagar_todos()
        nucleo.largar_sessoes("")  # todas: o modelo pode ter lido qualquer um deles
        return r

    @no_pc.get("/pastas/{pid}/caminho")
    def caminho_na_pasta(pid: str, nome: str = "") -> dict[str, str]:
        c = _da_pasta(pid, nome) if nome else Path(ps.obter(pid)["caminho"])
        return {"caminho": str(c), "nome": c.name}

    @no_pc.post("/pastas/olhar")
    def olhar(c: Caminho) -> dict[str, Any]:
        v = ps.olhar(c.caminho, c.conversa)
        return {k: v[k] for k in ("nome", "onde", "arquivos", "mais", "grande", "ja_pode", "alcance", "modo",
                                  "dentro_de")}  # fmt: skip

    @no_pc.post("/pastas", status_code=201)
    def liberar(c: Liberar) -> dict[str, Any]:
        if c.alcance == "conversa" and (not c.conversa or nucleo.conversas.obter(c.conversa) is None):
            raise HTTPException(422, "falta a conversa")
        ja = ps.olhar(c.caminho, c.conversa)  # numa pasta em que ela já escreve, deixar ler não tira nada
        p = ps.liberar(c.caminho, c.alcance, c.conversa, modo=ja["modo"] or "ler", assim_mesmo=c.assim_mesmo)
        return {"id": p["id"], "nome": p["nome"], "alcance": p["alcance"]}

    @no_pc.get("/pastas/{pid}/tirar")
    def antes_de_tirar(pid: str) -> dict[str, Any]:
        x = nucleo.o_que_aprendi_com(pasta=ps.obter(pid)["id"])
        return {"lembrancas": len(x["ids"]), "assuntos": x["assuntos"]}

    @no_pc.post("/pastas/{pid}/tirar")
    def tirar(pid: str, esquecer: bool = False) -> dict[str, Any]:
        p = ps.tirar(pid)
        ids = nucleo.o_que_aprendi_com(pasta=pid)["ids"]
        if esquecer and ids:
            nucleo.memoria.esquecer(ids, "tirou o acesso à pasta de onde veio")
        nucleo.largar_sessoes(p["criada_em"])  # o que ela leu na pasta sai da sessão do modelo
        return {"id": pid, "nome": p["nome"], "esquecidas": len(ids) if esquecer else 0}

    @no_pc.post("/pastas/{pid}/voltar")
    def voltar(pid: str) -> dict[str, Any]:
        p = ps.voltar(pid)
        return {"id": pid, "nome": p["nome"]}

    @no_pc.post("/pastas/{pid}/achar")
    def achar(pid: str, c: Caminho) -> dict[str, Any]:
        p = ps.achar(pid, c.caminho)
        return {"id": pid, "nome": p["nome"]}

    app.include_router(rotas)
    app.include_router(no_pc)
