"""API local (FastAPI). Só escuta em localhost; é por ela que o frontend fala com o núcleo."""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import sys
import threading
import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Any, Literal
from urllib.parse import unquote, urlsplit

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from alice_no.painel import PainelCelulares, PainelIndisponivel, modulos_do_qr

from . import primeiros_passos
from .api_arquivos import e_celular, rotas_arquivos
from .api_frentes import rotas_frentes
from .api_guardados import Liberar, rotas_guardados
from .api_lembretes import rotas_lembretes
from .api_mexer import rotas_mexer
from .api_portao import PeloPortao, rotas_portao
from .api_sabe import rotas_sabe
from .aprovacoes import ConfirmacaoNecessaria, Conflito, Origem, PedidoInexistente, arquivo_do_pedido
from .arquivos import tipos as tipos_de_arquivo
from .conversas import LETRAS_DO_NOME
from .convites import ConvitesDosConectores
from .entendi import Entendimento, LeituraInexistente, fontes_do_whatsapp, fontes_dos_conectores
from .frentes import FrenteInexistente, Proibido
from .instancia import descrever, pasta_web, telas_geradas_em
from .llm import ProvedorIndisponivel, criar_provedor
from .mexer import ID as MEXER
from .navegador import ControleNavegador, NavegadorFora
from .nomes import SemNome
from .nucleo import Nucleo
from .portao.jeito import PrecisaConectar
from .portao.ligacao import ConectorCaiu
from .portao.portao import AcaoFalhou
from .relevancia import citadas
from .whatsapp import RETENCOES, ConversaInexistente, WorkerIndisponivel, criar_worker, resumo_desligado

log = logging.getLogger("alice.api")


class ChaveLocal:
    """A chave da API local e os códigos de uso único que deixam um navegador deste PC entrar."""

    COOKIE = "alice_sessao"
    VALIDADE_S = 60

    def __init__(self, token: str):
        self.token = token
        # A sessão do navegador sai da chave: sobrevive a reiniciar a API e cai junto se a chave for trocada.
        self.sessao = hmac.new(token.encode(), b"alice:sessao-do-navegador", hashlib.sha256).hexdigest()
        self._codigos: dict[str, float] = {}
        self._trava = threading.Lock()

    def confere(self, request: Request) -> bool:
        cab = request.headers.get("authorization", "")
        if cab.startswith("Bearer ") and hmac.compare_digest(cab[7:].strip().encode(), self.token.encode()):
            return True
        cookie = request.cookies.get(self.COOKIE, "")
        return bool(cookie) and hmac.compare_digest(cookie.encode(), self.sessao.encode())

    def novo_codigo(self) -> str:
        cod = secrets.token_urlsafe(24)
        with self._trava:
            agora = time.monotonic()
            self._codigos = {c: v for c, v in self._codigos.items() if v > agora}
            self._codigos[cod] = agora + self.VALIDADE_S
        return cod

    def usar_codigo(self, cod: str) -> bool:
        with self._trava:
            vence = self._codigos.pop(cod, 0)
        return bool(cod) and vence > time.monotonic()


def ler_token(arquivo: str | None) -> str | None:
    """A chave da API, do arquivo que o lançador gera (só do seu usuário). Arquivo que outras contas leem não vale."""
    if not arquivo:
        return None
    from alice_sistema import arquivos

    token = arquivos.ler_privado(arquivo, nome="a chave da API").strip()
    if not token:
        raise SystemExit(f"a chave da API em {arquivo} está vazia")
    return token


_HOST_LOCAL = re.compile(r"^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$")


class Decisao(BaseModel):
    motivo: str = Field(default="", max_length=300)


class Conferencia(BaseModel):
    igual: bool


class MudancaDeConversa(BaseModel):
    titulo: str | None = Field(default=None, max_length=LETRAS_DO_NOME)
    nome_de: Literal["comeco", "alice", "dele"] = "dele"
    fixada: bool | None = None
    posicao: int | None = Field(default=None, ge=0, le=10_000)


class PedidoDeNome(BaseModel):
    menos: list[Annotated[str, Field(max_length=LETRAS_DO_NOME)]] = Field(default_factory=list, max_length=10)


class Mensagem(BaseModel):
    texto: str = Field(default="", max_length=20000)
    reenviar: bool = False  # tentar de novo a última mensagem sem resposta
    arquivos: list[str] = Field(default_factory=list, max_length=10)  # ids do que já foi enviado (/api/arquivos/envios)
    pastas: list[str] = Field(default_factory=list, max_length=5)  # pastas já liberadas que ele pôs na mensagem

    @model_validator(mode="after")
    def _texto_ou_reenvio(self):
        if not self.reenviar and not self.texto.strip() and not self.arquivos and not self.pastas:
            raise ValueError("texto é obrigatório")
        return self


class Aprovar(BaseModel):
    texto: str | None = Field(default=None, max_length=4000)
    mesmo_assim: bool = False
    arquivo_visto: str | None = Field(default=None, max_length=64)  # o hash do arquivo que a tela mostrou
    confirmado_com: Literal["digital", "pin"] | None = None
    # ação de ferramenta: o que ele editou, "Não perguntar mais" e a marca do que a tela mostrou
    campos: dict[Annotated[str, Field(max_length=40)], Annotated[str, Field(max_length=2000)]] | None = None
    nao_perguntar: bool = False
    visto: str | None = Field(default=None, max_length=80)


class Previa(BaseModel):
    campos: dict[Annotated[str, Field(max_length=40)], Annotated[str, Field(max_length=2000)]]


class Recusar(BaseModel):
    motivo: str = Field(default="", max_length=300)


class OutraVersao(BaseModel):
    pedido: str = Field(min_length=1, max_length=500)


class MudarPedido(BaseModel):
    texto: str | None = Field(default=None, max_length=4000)
    nome: str | None = Field(default=None, min_length=1, max_length=60)


class FrentesDoTrecho(BaseModel):
    frentes: list[str] = Field(default_factory=list, max_length=20)
    nova: str | None = Field(default=None, min_length=1, max_length=60)


class GuardarLogin(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    pasta_id: str | None = Field(default=None, max_length=40)


class Preencher(BaseModel):
    """Login digitado no app. Os valores passam de passagem para o navegador; nunca são gravados."""

    usuario: str | None = Field(default=None, max_length=512)
    senha: str | None = Field(default=None, max_length=512)
    codigo: str | None = Field(default=None, max_length=64)
    enviar: bool = True
    # do cofre: o login escolhido, "não perguntar mais" neste site, guardar o que ele digitou, trocar a senha que mudou
    item: str = Field(default="", max_length=40)
    nao_perguntar: bool = False
    guardar: GuardarLogin | None = None
    atualizar: bool = False
    confirmado_com: Literal["digital", "pin"] | None = None


class ComoVaiChegar(BaseModel):
    texto: str | None = Field(default=None, max_length=8000)
    confirmado_com: Literal["digital", "pin"] | None = None
    mesmo_assim: bool = False


class EntrarNoSite(BaseModel):
    url: str = Field(min_length=3, max_length=300)


ACOES_PECA_NAVEGADOR = (
    "ligar",
    "cancelar",
    "desligar",
    "tentar",
    "atualizar",
    "ficar",
    "voltar",
    "desinstalar",
    "atualizar_sozinha",
    "usar_edge",
    "visto",
    "instalar_chrome",
    "cancelar_chrome",
    "mostrar_senha",
    "vigiar_chrome",
)


class AcaoPecaNavegador(BaseModel):
    sim: bool | None = None


class ConfigNavegador(BaseModel):
    modo: Literal["cdp", "extensao"] | None = None
    sites: dict[str, Literal["livre", "confirmar", "leitura", "bloqueado"] | None] | None = None
    extensao: dict[str, str] | None = None


class PrimeirosPassos(BaseModel):
    fechada: bool | None = None
    concluida: bool | None = None


class NovoArquivoEntendi(BaseModel):
    conversa: str | None = Field(default=None, min_length=1, max_length=64)  # sem ela, abre uma conversa nova


class ArquivoEntendi(BaseModel):
    caminho: str = Field(min_length=1, max_length=4096)


class ItemEntendi(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    texto: str | None = Field(default=None, max_length=500)


class GuardarEntendi(BaseModel):
    itens: list[ItemEntendi] = Field(max_length=100)


class Pausar(BaseModel):
    pausar: bool = True


class Vincular(BaseModel):
    modo: Literal["qr", "codigo"] = "qr"


class ConfigConversa(BaseModel):
    memoria: bool | None = None
    sugerir: bool | None = None
    retencao_dias: int | None = None


TRAZER = "Trazer o que outro assistente sabe"
ARQUIVO_MAX_ENVIO = 2 * 1024 * 1024 * 1024  # a exportação de um assistente, enviada por um navegador deste PC

# Header que o nó põe ao repassar um pedido de celular pareado (o celular não escolhe headers).
CABECALHO_APARELHO = "x-alice-aparelho"


def _sse(evento: str, dados: dict) -> str:
    return f"event: {evento}\ndata: {json.dumps(dados, ensure_ascii=False)}\n\n"


def criar_app(
    nucleo: Nucleo,
    web_dir: str | Path | None = None,
    celulares: PainelCelulares | None = None,
    conectores: list[Any] | None = None,
    instancia: dict[str, Any] | None = None,
    *,
    whatsapp_em_fundo: bool = True,
    token: str | None = None,
    supervisor_nav: Any = None,
    entendimento: Entendimento | None = None,
) -> FastAPI:
    """`token`: a chave da API local. Com ela, cada pedido a /api precisa trazer `Authorization: Bearer <token>`
    (o app de PC, o nó e o lançador) ou o cookie de sessão que `/entrar` dá a um navegador deste PC. Sem ela
    (testes, desenvolvimento), vale só a defesa de host e origem."""
    parar = threading.Event()
    chave = ChaveLocal(token) if token else None

    @asynccontextmanager
    async def ciclo(_: FastAPI):
        t = None
        if nucleo.whatsapp is not None and whatsapp_em_fundo:
            t = threading.Thread(target=_laco_whatsapp, args=(nucleo, parar), name="whatsapp", daemon=True)
            t.start()
        if nucleo.navegador is not None and whatsapp_em_fundo:
            threading.Thread(target=nucleo.navegador.laco, args=(parar,), name="navegador", daemon=True).start()
        yield
        parar.set()

    app = FastAPI(title="Alice", docs_url=None, redoc_url=None, openapi_url=None, lifespan=ciclo)
    por_nome = {c.nome: c for c in conectores or []}
    # Convites dos conectores (Google Agenda) entram na fila de aprovação como pedidos do tipo "convite".
    convites = ConvitesDosConectores(nucleo.aprovacoes, por_nome.values()) if nucleo.aprovacoes is not None else None

    def _login_do_conector(cid: str) -> str:
        painel = por_nome.get(cid)
        return painel.situacao() if painel is not None else "conectado"

    pelo_portao = (
        PeloPortao(nucleo.portao, _login_do_conector, tem_whatsapp=lambda: nucleo.whatsapp is not None)
        if nucleo.portao is not None
        else None
    )

    def _sincronizar() -> None:
        if convites is not None and convites.paineis:
            try:
                convites.sincronizar()
            except Exception as e:  # noqa: BLE001 (a fila segue sem os convites; o motivo vai para o log)
                print(f"alice: convites dos conectores ({type(e).__name__}: {e})", file=sys.stderr)

    nucleo.antes_de_associar = _sincronizar  # convite pedido numa resposta fica ligado à conversa
    nucleo.agenda_conectada = lambda: next((c for c in por_nome.values() if c.marca_compromissos()), None)

    def conector(nome: str) -> Any:
        c = por_nome.get(nome)
        if c is None:
            raise HTTPException(404, "conector não instalado")
        return c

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
        if chave is not None and request.url.path.startswith("/api/") and not chave.confere(request):
            return JSONResponse({"erro": "falta a chave da Alice neste pedido"}, status_code=401)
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

    # --- entrar de um navegador deste PC ----------------------------------------------------
    @app.post("/api/entrar")
    def entrar_codigo():
        # Quem já tem a chave (o comando `alice abrir`) pede um código de uso único para um navegador deste PC.
        if chave is None:
            raise HTTPException(404, "esta API não pede chave")
        return {"codigo": chave.novo_codigo(), "validade_s": ChaveLocal.VALIDADE_S}

    @app.get("/entrar")
    def entrar(codigo: str = ""):
        if chave is None or not chave.usar_codigo(codigo):
            return JSONResponse({"erro": "código vencido ou já usado; rode alice abrir de novo"}, status_code=403)
        resp = RedirectResponse("/", status_code=303)
        resp.set_cookie(
            ChaveLocal.COOKIE, chave.sessao, httponly=True, samesite="strict", path="/", max_age=30 * 24 * 3600
        )
        return resp

    # --- saúde -------------------------------------------------------------------------
    @app.get("/api/saude")
    def saude():
        return {"ok": True, "episodios": nucleo.memoria.repo.contar_episodios()}

    @app.get("/api/grafo/gasto")
    def grafo_gasto():
        # Para Este computador e Ajustes > Memória: o gasto da extração do grafo neste mês e nas últimas 24 h.
        from datetime import UTC, datetime, timedelta

        from .grafo.custo import Limites, inicio_do_mes

        agora = datetime.now(UTC)
        repo = nucleo.memoria.repo
        lim = Limites.do_ambiente()
        mes = repo.gasto_desde(inicio_do_mes(agora).isoformat(timespec="microseconds"), "grafo-extracao")
        dia = repo.gasto_desde((agora - timedelta(hours=24)).isoformat(timespec="microseconds"), "grafo-extracao")
        # No limite, a trava para de mandar conversas ao grafo: a última cobrança é quando ele parou.
        parou_em = None
        if mes >= lim.usd_mes or dia >= lim.usd_dia:
            ultimo = repo.gastos("grafo-extracao", limite=1)
            parou_em = ultimo[0]["quando"] if ultimo else None
        return {
            "mes_usd": round(mes, 4),
            "dia_usd": round(dia, 4),
            "limite_mes_usd": lim.usd_mes,
            "limite_dia_usd": lim.usd_dia,
            "mes": agora.month,
            "parou_em": parou_em,
            "parou_por": None if parou_em is None else ("mes" if mes >= lim.usd_mes else "dia"),
        }

    @app.get("/api/busca/cobertura")
    def busca_cobertura():
        # Ajustes > Memória, depois de trocar a busca: quantas lembranças já têm vetor do modelo de agora.
        repo = nucleo.memoria.repo
        servico = nucleo.busca.servico
        return {
            "jeito": os.environ.get("ALICE_BUSCA") or ("pc" if servico else "palavras"),
            "episodios": repo.contar_episodios(),
            "com_vetor": repo.assinatura_vetores(servico.modelo)[0] if servico else 0,
            "modelo": servico.modelo if servico else None,
        }

    @app.get("/api/instancia")
    def instancia_():
        # Só para o lançador no PC (o nó não deixa o celular chegar aqui): de onde veio esta API e as telas.
        if instancia is None:
            raise HTTPException(404, "sem informação da instância")
        geradas = telas_geradas_em(Path(instancia["web"]))
        return {**instancia, "telas_geradas_em": geradas.isoformat(timespec="seconds") if geradas else None}

    # --- conversas ---------------------------------------------------------------------
    def _nomeando(c: dict[str, Any]) -> dict[str, Any]:
        """A Alice está pensando num nome para ela: a tela volta daqui a pouco para ver."""
        return {**c, "nomeando": nucleo.nomes.pensando(c["id"])}

    def _com_frentes(cs: list[dict[str, Any]]) -> list[dict[str, Any]]:
        ligadas = nucleo.frentes.frentes_dos_chats() if nucleo.frentes is not None else {}
        return [{**_nomeando(c), "frentes": ligadas.get(c["id"], [])} for c in cs]

    @app.get("/api/conversas")
    def conversas(limite: int | None = Query(default=None, ge=1, le=5000)):
        """As fixadas primeiro, na ordem dele, e as outras da mais recente para a mais antiga (`limite`: quantas)."""
        return _com_frentes(nucleo.conversas.listar(limite))

    @app.get("/api/conversas/buscar")
    def buscar_conversas(q: str = Query(default="", max_length=200)):
        return nucleo.procurar_conversas(q)

    @app.get("/api/conversas/{cid}")
    def uma_conversa(cid: str):
        c = nucleo.conversas.obter(cid)
        if c is None:
            raise HTTPException(404, "conversa não existe")
        if na_lista := nucleo.conversas.uma(cid):  # a tela põe na lista a que é antiga demais para já ter vindo
            return _com_frentes([na_lista])[0]
        campos = ("id", "titulo", "nome_de", "criada_em", "atualizada_em")
        return _nomeando({**{k: c[k] for k in campos}, "fixada": c["fixada"] is not None})

    @app.patch("/api/conversas/{cid}")
    def mudar_conversa(cid: str, m: MudancaDeConversa):
        """O nome e o lugar entre as fixadas. `nome_de` só acompanha o Desfazer, que devolve o nome de antes."""
        if nucleo.conversas.obter(cid) is None:
            raise HTTPException(404, "conversa não existe")
        if m.titulo is not None:
            try:
                nucleo.renomear_conversa(cid, m.titulo, m.nome_de)
            except ValueError as e:
                raise HTTPException(422, str(e)) from None
        if m.fixada is not None:
            nucleo.conversas.fixar(cid, m.fixada, m.posicao)
        return uma_conversa(cid)

    @app.post("/api/conversas/{cid}/nome")
    def pedir_nome(cid: str, p: PedidoDeNome):
        """Um nome para ele ver e, se quiser, salvar. Nada é gravado aqui."""
        if nucleo.conversas.obter(cid) is None:
            raise HTTPException(404, "conversa não existe")
        try:
            nome = nucleo.nomes.pedir(cid, p.menos)
        except (ProvedorIndisponivel, SemNome):
            nome = None
        if nome is None:
            raise HTTPException(503, "não consegui pensar em um nome agora")
        return {"nome": nome}

    @app.post("/api/conversas", status_code=201)
    def nova_conversa():
        return nucleo.conversas.criar()

    def _com_origem(x: dict[str, Any]) -> dict[str, Any]:
        """A nota de uma lembrança que veio de um arquivo diz qual, e abre ele."""
        o = nucleo.origem_da_lembranca(x["episodio_id"])
        return {**x, "origem": o} if o else x

    def _com_correcao(x: dict[str, Any]) -> dict[str, Any]:
        """A nota ao lado da resposta mostra o que vale hoje: a que ele corrigiu aparece com a versão dele."""
        repo = nucleo.memoria.repo
        vale = repo.versao_que_vale(x["episodio_id"])
        ep = repo.obter_episodios([vale]).get(vale)
        if ep is None or not ep["corrigido_em"]:
            return x
        return {**x, "episodio_id": vale, "texto": ep["texto"], "corrigida_em": ep["corrigido_em"]}

    @app.get("/api/conversas/{cid}/mensagens")
    def mensagens(cid: str):
        if nucleo.conversas.obter(cid) is None:
            raise HTTPException(404, "conversa não existe")
        msgs = nucleo.conversas.mensagens(cid)
        vinculos = nucleo.conversas.lembrancas(cid)
        cartoes = nucleo.cartoes.da_conversa(cid) if nucleo.cartoes is not None else {}
        for m in msgs:
            m.update(nucleo.anexos_da_mensagem(m["id"]))
            if m["papel"] != "alice":
                continue
            ligadas = []
            for eid in vinculos.get(m["id"], []):
                ep = nucleo.memoria.ver_fonte(eid)  # esquecido some daqui junto com a memória
                if ep:
                    ligadas.append({"episodio_id": eid, "texto": ep["texto"], "ocorreu_em": ep["ocorreu_em"]})
            # respostas antigas ficaram ligadas a tudo que a busca trouxe: mostra só o que o texto citou
            m["lembrancas"] = [_com_origem(_com_correcao(x)) for x in citadas(m["texto"], ligadas)]
            m["cartoes"] = cartoes.get(m["id"], [])
        return msgs

    @app.delete("/api/conversas/{cid}", status_code=204)
    def apagar_conversa(cid: str):
        if not nucleo.conversas.apagar(cid):
            raise HTTPException(404, "conversa não existe")
        if nucleo.lembretes is not None:
            nucleo.lembretes.esquecer_conversa(cid)
        if nucleo.arquivos is not None:
            nucleo.arquivos.esquecer_conversa(cid)
        if nucleo.guardados is not None:
            nucleo.guardados.dados.conversa_apagada(cid)

    @app.post("/api/conversas/{cid}/mensagens")
    def enviar(cid: str, corpo: Mensagem, request: Request):
        if nucleo.conversas.obter(cid) is None:
            raise HTTPException(404, "conversa não existe")
        if corpo.reenviar and not nucleo.pode_reenviar(cid):
            raise HTTPException(409, "não há mensagem sem resposta para reenviar")
        if corpo.arquivos and nucleo.arquivos is not None:
            nucleo.arquivos.prontos(cid, corpo.arquivos)  # recusa aqui, antes de a resposta começar
        junto = {"arquivos": corpo.arquivos, "pastas": corpo.pastas, "celular": e_celular(request)}

        def fluxo() -> Iterator[str]:
            try:
                for ev in nucleo.responder(cid, corpo.texto, reenviar=corpo.reenviar, **junto):
                    if ev.tipo == "lembrancas":
                        yield _sse("lembrancas", {"itens": [_com_origem(x) for x in ev.dados]})
                    elif ev.tipo == "texto":
                        yield _sse("texto", {"texto": ev.texto})
                    elif ev.tipo == "etapa":
                        yield _sse("etapa", {"rotulo": ev.texto, "depois": (ev.dados or {}).get("depois")})
                    elif ev.tipo == "cartoes":
                        yield _sse("cartoes", {"itens": ev.dados})
                    elif ev.tipo == "montando":  # o cartão aparece com o nome antes de o arquivo ficar pronto
                        yield _sse("montando", {"nome": ev.texto, "tipo": ev.dados["tipo"]})
                    elif ev.tipo == "arquivos":
                        yield _sse("arquivos", ev.dados)
                    elif ev.tipo == "erro":
                        yield _sse("erro", {"mensagem": ev.texto, **(ev.dados or {})})
                    elif ev.tipo == "parada":
                        yield _sse("parada", {})
                    else:
                        yield _sse("fim", {})
            except ProvedorIndisponivel as e:
                yield _sse("erro", {"mensagem": str(e)})
            except Exception:  # o stream já começou: o erro vai como evento, sem vazar detalhes
                yield _sse("erro", {"mensagem": "algo deu errado ao responder"})

        return StreamingResponse(
            fluxo(), media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
        )

    @app.post("/api/conversas/{cid}/parar", status_code=204)
    def parar_resposta(cid: str):
        """Botão Parar: a resposta em curso termina com o evento "parada" e não é gravada."""
        if nucleo.conversas.obter(cid) is None:
            raise HTTPException(404, "conversa não existe")
        if not nucleo.parar(cid):
            raise HTTPException(409, "a Alice não está respondendo nesta conversa")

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
    rotas_lembretes(app, nucleo)
    rotas_sabe(app, nucleo)
    rotas_arquivos(app, nucleo)
    if nucleo.guardados is not None:
        rotas_guardados(app, nucleo)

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

    # --- aprovações --------------------------------------------------------------------------
    def _fila():
        if nucleo.aprovacoes is None:
            raise HTTPException(404, "fila de aprovação não configurada")
        return nucleo.aprovacoes

    def _origem(request: Request, confirmado_com: str | None = None) -> Origem:
        aparelho = request.headers.get(CABECALHO_APARELHO)
        if aparelho:
            return Origem("celular", unquote(aparelho)[:80], confirmado_com)
        return Origem("pc")

    def _enriquecer(p: dict[str, Any]) -> dict[str, Any]:
        fr = nucleo.frentes
        ids = fr.do_trecho(p["trecho"]) if fr and p["trecho"] else list((p["dados"] or {}).get("frentes", []))
        if fr and not ids and p["tipo"] in ("convite", "segredo") and p["conversa_origem"]:
            ids = [f["id"] for f in fr.frentes_do_chat(p["conversa_origem"])]  # a frente da conversa em que pediu
        p["frentes"] = [{"id": i, "nome": n} for i, n in zip(ids, fr.nomes(ids), strict=False)] if fr else []
        p["conversa_origem"] = nucleo.conversa_do_pedido(p)
        conv = nucleo.conversas.obter(p["conversa_origem"]) if p["conversa_origem"] else None
        p["conversa_origem_titulo"] = conv["titulo"] if conv else None
        if p["tipo"] == "ferramenta" and pelo_portao is not None:
            p |= pelo_portao.do_pedido(p)
            p["pediu"] = nucleo.o_que_ele_pediu(p) if conv else None
        if p["tipo"] == "navegador" and nucleo.navegador is not None:
            p |= nucleo.navegador.logins_para(p)
        if arq := arquivo_do_pedido(p):
            atual = nucleo.aprovacoes.arquivo_atual(arq["id"]) if nucleo.aprovacoes else None
            campos = ("id", "nome", "tipo", "selo", "detalhe", "tamanho", "sha256", "mudado_em", "paginas")
            p["arquivo"] = {
                **({k: atual[k] for k in campos} if atual else {**arq, "selo": tipos_de_arquivo.selo(arq["nome"])}),
                "mudou": bool(atual) and atual["sha256"] != arq["sha256"],
                "existe": atual is not None,
            }
        p.pop("aprovacao", None)  # a assinatura fica no PC; a tela não precisa dela
        return p

    def _acao(fazer):  # noqa: ANN001
        try:
            return _enriquecer(fazer())
        except PedidoInexistente:
            raise HTTPException(404, "pedido não existe") from None
        except ConfirmacaoNecessaria as e:
            raise HTTPException(403, str(e)) from None
        except Conflito as e:
            raise HTTPException(409, str(e)) from None
        except PrecisaConectar as e:
            raise HTTPException(409, str(e)) from None
        except (ConectorCaiu, AcaoFalhou) as e:
            raise HTTPException(502, str(e)) from None
        except (ValueError, KeyError) as e:
            raise HTTPException(400, str(e).strip("'")) from None

    @app.get("/api/aprovacoes/resumo")
    def aprovacoes_resumo():
        _sincronizar()
        if nucleo.aprovacoes is None:
            return {"ativo": False, "pendentes": 0, "whatsapp": resumo_desligado()}
        f = nucleo.aprovacoes
        zap = nucleo.whatsapp
        w = {"configurado": False, "conexao": "desvinculado", "pausado": False}
        if zap is not None:
            w = {"configurado": True, "conexao": zap.verificar_conexao(), "pausado": zap.pausado}
        pendentes = f.contar("pendentes")
        # A barra só ganha Aprovações quando há o que aprovar: com WhatsApp ou com algum pedido já feito.
        ativo = zap is not None or pendentes > 0 or f.contar("aprovadas") > 0 or f.contar("recusadas") > 0
        r = {"ativo": ativo, "pendentes": pendentes, "whatsapp": w}
        if nucleo.pastas is not None:  # a barra e a bandeja mostram o PC inteiro ligado o tempo todo
            r["pc_inteiro"] = nucleo.pastas.estado.inteiro()
            if nucleo.portao is not None:  # o que dá para parar pela bandeja
                r["mexendo"] = nucleo.portao.livro.fazendo(MEXER)
        return r

    @app.get("/api/aprovacoes")
    def aprovacoes_listar(aba: Literal["pendentes", "aprovadas", "recusadas"] = "pendentes"):
        f = _fila()
        _sincronizar()
        itens = f.listar(aba)
        if pelo_portao is not None and aba == "pendentes":
            pelo_portao.conferir(itens, time.monotonic())
        return {
            "itens": [_enriquecer(p) for p in itens],
            "frentes": [{"id": f["id"], "nome": f["nome"], "estado": f["status"]} for f in nucleo.frentes.listar()]
            if nucleo.frentes
            else [],
            "pendentes": f.contar("pendentes"),
            "resolvidas_hoje": f.resolvidas_hoje(),
        }

    @app.get("/api/aprovacoes/{pid}")
    def aprovacoes_obter(pid: str):
        _sincronizar()
        p = _fila().obter(pid)
        if p is None:
            raise HTTPException(404, "pedido não existe")
        zap = nucleo.whatsapp
        conversa = zap.conversa(p["conversa_ext"]) if zap and p["conversa_ext"] else None
        # As últimas mensagens só existem se a conversa está ligada (o espelho é o que foi para a memória).
        mensagens = zap.mensagens(p["conversa_ext"], 12) if zap and conversa else []
        return {"pedido": _enriquecer(p), "conversa": conversa, "mensagens": mensagens}

    @app.post("/api/aprovacoes/{pid}/aprovar")
    def aprovacoes_aprovar(pid: str, corpo: Aprovar, request: Request):
        origem = _origem(request, corpo.confirmado_com)
        p = _fila().obter(pid)
        if p is not None and p["tipo"] == "ferramenta" and nucleo.portao is not None:
            portao = nucleo.portao
            if origem.onde == "celular" and (corpo.campos or {}).get("escrever") == "sempre":
                raise HTTPException(403, "deixar escrever sempre só dá para fazer no computador")
            if origem.onde == "celular" and corpo.nao_perguntar and p["dados"].get("conector") == MEXER:
                raise HTTPException(403, "parar de perguntar sobre os seus arquivos só dá para fazer no computador")
            return _acao(
                lambda: portao.aprovar(
                    pid,
                    campos=corpo.campos,
                    nao_perguntar=corpo.nao_perguntar,
                    visto=corpo.visto,
                    origem=origem,
                )
            )
        return _acao(
            lambda: _fila().aprovar(
                pid,
                texto=corpo.texto,
                mesmo_assim=corpo.mesmo_assim,
                origem=origem,
                arquivo_visto=corpo.arquivo_visto,
            )
        )

    @app.post("/api/aprovacoes/{pid}/liberar")
    def aprovacoes_liberar(pid: str, corpo: Liberar, request: Request):
        """O sim num pedido de segredo: por quanto tempo e, se faltava, o valor (que vai direto para o cofre)."""
        if nucleo.segredos is None:
            raise HTTPException(404, "pedido não existe")
        segredos = nucleo.segredos
        return _acao(lambda: segredos.resolver(pid, corpo.model_dump(), _origem(request, corpo.confirmado_com)))

    @app.post("/api/aprovacoes/{pid}/como-vai-chegar")
    def aprovacoes_como_vai_chegar(pid: str, corpo: ComoVaiChegar, request: Request):
        """A mensagem com o valor do cofre no lugar, só para ele ver. Pede a digital ou a senha."""
        p = _fila().obter(pid)
        if p is None or p["tipo"] != "mensagem" or nucleo.guardados is None:
            raise HTTPException(404, "pedido não existe")
        nucleo.guardados.confirmar(
            "mostrar a mensagem com o que vem do cofre",
            chave=f"mensagem:{pid}",
            celular=e_celular(request),
            com=corpo.confirmado_com,
            mesmo_assim=corpo.mesmo_assim,
        )
        try:
            return {"texto": _fila().completar(corpo.texto if corpo.texto is not None else p["texto"])}
        except Conflito as e:
            raise HTTPException(409, str(e)) from None

    @app.post("/api/aprovacoes/{pid}/previa")
    def aprovacoes_previa(pid: str, corpo: Previa):
        """Como o pedido fica com o que ele está editando, sem mudar nada."""
        if nucleo.portao is None:
            raise HTTPException(404, "pedido não existe")
        try:
            return nucleo.portao.previa(pid, corpo.campos)
        except KeyError:
            raise HTTPException(404, "pedido não existe") from None
        except (ValueError, Conflito) as e:
            raise HTTPException(400, str(e)) from None
        except (PrecisaConectar, ConectorCaiu, AcaoFalhou) as e:
            raise HTTPException(409, str(e)) from None

    @app.post("/api/aprovacoes/{pid}/recusar")
    def aprovacoes_recusar(pid: str, corpo: Recusar):
        return _acao(lambda: _fila().recusar(pid, corpo.motivo))

    @app.post("/api/aprovacoes/{pid}/tirar")
    def aprovacoes_tirar(pid: str):
        # Convite cujo evento sumiu da agenda: sai da fila para Recusadas, sem nada enviado.
        if convites is None:
            raise HTTPException(404, "pedido não existe")
        return _acao(lambda: convites.tirar_da_fila(pid))

    @app.post("/api/aprovacoes/{pid}/reabrir")
    def aprovacoes_reabrir(pid: str):
        return _acao(lambda: _fila().reabrir(pid))

    @app.post("/api/aprovacoes/{pid}/tentar")
    def aprovacoes_tentar(pid: str):
        return _acao(lambda: _fila().tentar(pid))

    @app.post("/api/aprovacoes/{pid}/cancelar")
    def aprovacoes_cancelar(pid: str):
        return _acao(lambda: _fila().cancelar_envio(pid))

    @app.patch("/api/aprovacoes/{pid}")
    def aprovacoes_mudar(pid: str, corpo: MudarPedido):
        dados = {"nome": corpo.nome} if corpo.nome else None
        return _acao(lambda: _fila().mudar(pid, texto=corpo.texto, dados=dados))

    @app.post("/api/aprovacoes/{pid}/outra-versao")
    def aprovacoes_outra_versao(pid: str, corpo: OutraVersao):
        if nucleo.whatsapp is None:
            raise HTTPException(409, "o WhatsApp não está configurado neste PC")
        try:
            return _acao(lambda: nucleo.whatsapp.outra_versao(pid, corpo.pedido))
        except ProvedorIndisponivel as e:
            raise HTTPException(503, str(e)) from None
        except RuntimeError:
            raise HTTPException(502, "a Alice não conseguiu escrever outra versão; tente de novo") from None

    @app.put("/api/aprovacoes/{pid}/frentes")
    def aprovacoes_frentes(pid: str, corpo: FrentesDoTrecho):
        fila, fr = _fila(), nucleo.frentes
        p = fila.obter(pid)
        if p is None or fr is None:
            raise HTTPException(404, "pedido não existe")
        if not p["trecho"]:
            raise HTTPException(409, "este pedido não responde a um trecho de conversa")
        ids = list(corpo.frentes)
        if corpo.nova:
            ids.append(fr.criar(corpo.nova)["id"])
        try:
            fr.definir_trecho(p["trecho"], p["conversa_ext"] or "", ids)
        except KeyError:
            raise HTTPException(400, "essa frente não existe") from None
        return _enriquecer(fila.obter(pid))  # type: ignore[arg-type]

    # --- navegador (ver navegador.py): os pedidos dele estão na fila acima ------------------------
    def _nav():
        if nucleo.navegador is None:
            raise HTTPException(409, "o navegador da Alice não está instalado neste PC")
        return nucleo.navegador

    def _no_navegador(fazer):  # noqa: ANN001
        try:
            return fazer()
        except NavegadorFora as e:
            raise HTTPException(503, str(e)) from None

    @app.get("/api/navegador")
    def navegador_resumo():
        if nucleo.navegador is None:
            return {"instalado": False}
        return nucleo.navegador.resumo()

    # A peça do navegador (Conectores, ligar, versão nova, "Esta peça"): quem sabe é o supervisor deste PC.
    def _sup_nav():
        if supervisor_nav is None:
            raise HTTPException(409, "a Alice está rodando sem o supervisor; o navegador não é uma peça aqui")
        return supervisor_nav

    @app.get("/api/navegador/peca")
    def navegador_peca():
        from .peca_navegador import SemSupervisor

        if supervisor_nav is None:
            # rodando direto do código: o navegador não é uma peça aqui (as telas seguem como antes, sem erro)
            return None
        try:
            return _sup_nav().dados()
        except SemSupervisor as e:
            raise HTTPException(503, str(e)) from None

    @app.post("/api/navegador/peca/{acao}")
    def navegador_peca_acao(acao: str, corpo: AcaoPecaNavegador | None = None):
        from .peca_navegador import SemSupervisor

        if acao not in ACOES_PECA_NAVEGADOR:
            raise HTTPException(404, "ação desconhecida")
        try:
            codigo, d = _sup_nav().agir(acao, corpo.model_dump(exclude_none=True) if corpo else None)
        except SemSupervisor as e:
            raise HTTPException(503, str(e)) from None
        if codigo >= 400:
            raise HTTPException(409 if codigo == 409 else 502, d.get("erro") or "o supervisor recusou")
        return d

    @app.post("/api/navegador/parar")
    def navegador_parar():
        nav = _nav()
        _no_navegador(nav.controle.parar)
        return nav.resumo()

    @app.post("/api/navegador/retomar")
    def navegador_retomar():
        nav = _nav()
        _no_navegador(nav.controle.retomar)
        return nav.resumo()

    @app.post("/api/navegador/entrar")
    def navegador_entrar(corpo: EntrarNoSite):
        nav = _nav()
        return _no_navegador(lambda: _acao(lambda: nav.entrar(corpo.url.strip())))

    # Mudar modo e níveis por site fica no PC: o nó não repassa esta rota ao celular.
    @app.put("/api/navegador/config")
    def navegador_config(corpo: ConfigNavegador):
        nav = _nav()
        mudanca = corpo.model_dump(exclude_none=True)
        if corpo.sites is not None:
            mudanca["sites"] = corpo.sites  # None num site = tirar da lista
        try:
            _no_navegador(lambda: nav.controle.mudar_config(mudanca))
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
        return nav.resumo()

    @app.get("/api/aprovacoes/{pid}/navegador/imagem")
    def navegador_imagem(pid: str):
        nav = _nav()
        try:
            foto = _no_navegador(lambda: nav.imagem(pid))
        except PedidoInexistente:
            raise HTTPException(404, "pedido não existe") from None
        if foto is None:
            raise HTTPException(404, "sem foto para este pedido")
        return foto

    @app.post("/api/aprovacoes/{pid}/navegador/preencher")
    def navegador_preencher(pid: str, corpo: Preencher, request: Request):
        nav = _nav()
        origem = _origem(request, corpo.confirmado_com)
        valores = {k: v for k in ("usuario", "senha", "codigo") if (v := getattr(corpo, k))}
        # senha digitada no celular pede a digital, como mensagem em nome dele
        if (
            origem.onde == "celular"
            and ("senha" in valores or corpo.item)
            and origem.confirmado_com not in ("digital", "pin")
        ):
            raise HTTPException(403, "confirme com a digital ou o PIN do celular")
        try:
            r = _no_navegador(
                lambda: nav.preencher(
                    pid,
                    valores,
                    enviar=corpo.enviar,
                    onde=origem.onde,
                    item=corpo.item,
                    nao_perguntar=corpo.nao_perguntar,
                    guardar=corpo.guardar.model_dump() if corpo.guardar else None,
                    atualizar=corpo.atualizar,
                )
            )
        except PedidoInexistente:
            raise HTTPException(404, "pedido não existe") from None
        except Conflito as e:
            raise HTTPException(409, str(e)) from None
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
        finally:
            valores.clear()
        return {
            "desfecho": r["desfecho"],
            "pedido": _enriquecer(r["pedido"]),
            "proximo": _enriquecer(r["proximo"]) if r["proximo"] else None,
            "guardou": r.get("guardou"),
        }

    @app.post("/api/aprovacoes/{pid}/navegador/janela")
    def navegador_janela(pid: str, request: Request):
        nav = _nav()
        origem = _origem(request)
        try:
            ok = _no_navegador(lambda: nav.janela(pid, origem.onde))
        except PedidoInexistente:
            raise HTTPException(404, "pedido não existe") from None
        except Conflito as e:
            raise HTTPException(409, str(e)) from None
        return {"ok": ok}

    # --- WhatsApp -------------------------------------------------------------------------------
    def _zap():
        if nucleo.whatsapp is None:
            raise HTTPException(409, "o WhatsApp não está configurado neste PC")
        return nucleo.whatsapp

    def _resumo_zap() -> dict[str, Any]:
        if nucleo.whatsapp is None:
            return resumo_desligado()
        r = nucleo.whatsapp.resumo()
        v = r.get("vinculo")
        if v and v.get("qr"):
            r["vinculo"] = {**v, "qr_modulos": modulos_do_qr(v["qr"]), "qr": None}
        return r

    # --- primeiros passos (D3): a lista no topo das conversas novas, no PC e no celular ---------------------------
    @app.get("/api/primeiros-passos")
    def primeiros_passos_dados():
        return primeiros_passos.dados()

    @app.post("/api/primeiros-passos")
    def primeiros_passos_fechar(corpo: PrimeirosPassos):
        return primeiros_passos.mudar(fechada=corpo.fechada, concluida=corpo.concluida)

    # --- o que eu entendi (D2): o cartão do primeiro dia e o "Trazer o que outro assistente sabe" ----------------
    def _entendi() -> Entendimento:
        if entendimento is None:
            raise HTTPException(404, "o primeiro dia não está ligado")
        return entendimento

    def _cartao(fazer):  # noqa: ANN001
        try:
            return fazer()
        except LeituraInexistente:
            raise HTTPException(404, "esse cartão não existe") from None
        except ValueError as e:
            raise HTTPException(409, str(e)) from None

    @app.get("/api/entendi")
    def entendi_da_conversa(conversa: str):
        # sem o primeiro dia ligado (rodando só a API, nos testes e na medição), a conversa não tem cartões
        return [] if entendimento is None else entendimento.da_conversa(conversa)

    @app.post("/api/entendi/arquivo")
    def entendi_novo_arquivo(corpo: NovoArquivoEntendi, request: Request):
        if request.headers.get(CABECALHO_APARELHO):
            raise HTTPException(403, "trazer de outro assistente é só no PC")
        e = _entendi()
        conversa = corpo.conversa
        if conversa is None:  # de "O que a Alice sabe": o pedido vira a primeira mensagem, e a conversa fica na lista
            conversa = nucleo.conversas.criar()["id"]
            nucleo.conversas.adicionar(conversa, "felipe", TRAZER)
        elif nucleo.conversas.obter(conversa) is None:
            raise HTTPException(404, "conversa não existe")
        return e.novo_arquivo(conversa)

    @app.post("/api/entendi/{lid}/arquivo")
    def entendi_ler_arquivo(lid: str, corpo: ArquivoEntendi, request: Request):
        """O arquivo que a pessoa escolheu no app de PC (o caminho neste computador; ele não sai daqui)."""
        if request.headers.get(CABECALHO_APARELHO):
            raise HTTPException(403, "trazer de outro assistente é só no PC")
        caminho = Path(corpo.caminho).expanduser()
        if not caminho.is_file():
            raise HTTPException(400, "esse arquivo não existe")
        return _cartao(lambda: _entendi().ler_arquivo(lid, caminho))

    @app.post("/api/entendi/{lid}/enviar")
    async def entendi_enviar_arquivo(lid: str, nome: str, request: Request):
        """O mesmo, de um navegador deste PC: o arquivo vem no corpo e fica numa pasta da Alice até ser lido."""
        if request.headers.get(CABECALHO_APARELHO):
            raise HTTPException(403, "trazer de outro assistente é só no PC")
        e = _entendi()
        sufixo = Path(nome).suffix.lower()
        pasta_tmp = e.base / "entendi"
        pasta_tmp.mkdir(parents=True, exist_ok=True)
        destino = pasta_tmp / f"{secrets.token_hex(8)}{sufixo if sufixo in ('.zip', '.json') else '.bin'}"
        total = 0
        with destino.open("wb") as f:
            async for pedaco in request.stream():
                total += len(pedaco)
                if total > ARQUIVO_MAX_ENVIO:
                    f.close()
                    destino.unlink(missing_ok=True)
                    raise HTTPException(413, "arquivo grande demais")
                f.write(pedaco)
        return _cartao(lambda: e.ler_arquivo(lid, destino, nome=Path(nome).name[:120], temporario=True))

    @app.post("/api/entendi/{lid}/guardar")
    def entendi_guardar(lid: str, corpo: GuardarEntendi):
        return _cartao(lambda: _entendi().guardar(lid, [i.model_dump() for i in corpo.itens]))

    @app.post("/api/entendi/{lid}/{acao}")
    def entendi_acao(lid: str, acao: Literal["adiar", "reabrir", "cancelar", "tentar"]):
        e = _entendi()
        fazer = {"adiar": e.adiar, "reabrir": e.reabrir, "cancelar": e.cancelar, "tentar": e.tentar_de_novo}[acao]
        return _cartao(lambda: fazer(lid))

    @app.get("/api/whatsapp")
    def whatsapp_resumo():
        return _resumo_zap()

    @app.post("/api/whatsapp/pausar")
    def whatsapp_pausar(corpo: Pausar):
        _zap().pausar(corpo.pausar)
        return _resumo_zap()

    def _no_worker(fazer):  # noqa: ANN001
        try:
            fazer()
        except WorkerIndisponivel as e:
            raise HTTPException(503, str(e)) from None
        return _resumo_zap()

    @app.post("/api/whatsapp/desvincular")
    def whatsapp_desvincular():
        return _no_worker(_zap().desvincular)

    @app.post("/api/whatsapp/religar")
    def whatsapp_religar():
        return _no_worker(_zap().religar)

    @app.post("/api/whatsapp/vincular")
    def whatsapp_vincular(corpo: Vincular):
        return _no_worker(lambda: _zap().vincular(corpo.modo))

    @app.get("/api/whatsapp/conversas")
    def whatsapp_conversas():
        return nucleo.whatsapp.conversas() if nucleo.whatsapp else []

    @app.patch("/api/whatsapp/conversas/{cid}")
    def whatsapp_configurar(cid: str, corpo: ConfigConversa):
        if corpo.retencao_dias is not None and corpo.retencao_dias not in RETENCOES:
            raise HTTPException(422, "prazo inválido")
        try:
            return _zap().configurar(
                cid, memoria=corpo.memoria, sugerir=corpo.sugerir, retencao_dias=corpo.retencao_dias
            )
        except ConversaInexistente:
            raise HTTPException(404, "conversa não existe") from None

    @app.get("/api/whatsapp/conversas/{cid}/mensagens")
    def whatsapp_mensagens(cid: str):
        zap = _zap()
        if zap.conversa(cid) is None:
            raise HTTPException(404, "conversa não existe")
        return zap.mensagens(cid)

    # Ver trechos: o que desta conversa entra numa frente. Tirar e Desfazer são ele mesmo agindo (sem fila).
    @app.get("/api/whatsapp/conversas/{cid}/frentes/{fid}")
    def whatsapp_trechos(cid: str, fid: str, limite: int = 30):
        try:
            return _zap().trechos_na_frente(cid, fid, limite=min(max(limite, 1), 500))
        except ConversaInexistente:
            raise HTTPException(404, "conversa não existe") from None
        except FrenteInexistente:
            raise HTTPException(404, "frente não existe") from None

    def _trecho(fazer):  # noqa: ANN001
        try:
            fazer()
        except ConversaInexistente:
            raise HTTPException(404, "conversa não existe") from None
        except FrenteInexistente:
            raise HTTPException(404, "frente não existe") from None
        except Proibido as e:
            raise HTTPException(409, str(e)) from None
        except KeyError:
            raise HTTPException(404, "essa mensagem não está guardada") from None
        return {"ok": True}

    @app.delete("/api/whatsapp/conversas/{cid}/frentes/{fid}/trechos/{tid}")
    def whatsapp_tirar_trecho(cid: str, fid: str, tid: str):
        return _trecho(lambda: _zap().tirar_trecho(cid, fid, tid))

    @app.post("/api/whatsapp/conversas/{cid}/frentes/{fid}/trechos/{tid}")
    def whatsapp_religar_trecho(cid: str, fid: str, tid: str):
        return _trecho(lambda: _zap().religar_trecho(cid, fid, tid))

    @app.delete("/api/whatsapp/conversas/{cid}/memoria")
    def whatsapp_esquecer(cid: str):
        try:
            return {"esquecidas": _zap().esquecer_conversa(cid)}
        except ConversaInexistente:
            raise HTTPException(404, "conversa não existe") from None

    # --- avisos: só o nó lê (para mandar push aos celulares); ele não repassa esta rota ---------------
    @app.get("/api/avisos")
    def avisos(desde: int = 0):
        f = nucleo.aprovacoes
        if f is None:
            return {"avisos": [], "mudancas": [], "ultimo": 0}
        return {"avisos": f.avisos(desde), "mudancas": f.mudancas(desde), "ultimo": f.ultimo_aviso()}

    # --- conectores (plugins com painel, como o Google Agenda) ---------------------------------
    # O nó repassa ao celular só ver, mudar preferências e desconectar; conectar e decidir convites ficam no PC.
    def _erro_conector(e: Exception) -> JSONResponse:
        codigo = getattr(e, "codigo", "")
        status = 409 if codigo in ("nao_configurado", "nao_conectado", "precisa_conectar_de_novo") else 502
        return JSONResponse({"erro": str(e), "codigo": codigo}, status_code=status)

    def _com_queda(e: dict[str, Any]) -> dict[str, Any]:
        """Religando ou desligado por falha (ver alice.portao)."""
        return {**e, "queda": pelo_portao.queda(e["nome"]) if pelo_portao is not None else None}

    @app.get("/api/conectores")
    def conectores_lista():
        # Sem app de login (uma cópia montada do código), o conector não aparece: não há tela para isso, e quem
        # monta a Alice acha o caminho em docs/conectores.md.
        return [_com_queda(e) for e in (c.estado() for c in por_nome.values()) if e["situacao"] != "sem_cliente"]

    @app.get("/api/conectores/{nome}")
    def conector_estado(nome: str):
        return _com_queda(conector(nome).estado())

    @app.post("/api/conectores/{nome}/conexao", status_code=201)
    def conector_conectar(nome: str):
        try:
            return conector(nome).conectar()
        except RuntimeError as e:
            return _erro_conector(e)

    @app.get("/api/conectores/{nome}/conexao")
    def conector_conexao(nome: str):
        return conector(nome).conexao()

    @app.delete("/api/conectores/{nome}/conexao", status_code=204)
    def conector_cancelar(nome: str):
        conector(nome).cancelar()

    @app.delete("/api/conectores/{nome}")
    def conector_desconectar(nome: str):
        return conector(nome).desconectar()

    @app.put("/api/conectores/{nome}/preferencias")
    def conector_preferencias(nome: str, p: dict[str, Any]):
        try:
            return conector(nome).preferencias(p)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e

    @app.post("/api/conectores/{nome}/pedidos/{pid}/aprovar")
    def conector_aprovar(nome: str, pid: str):
        try:
            return conector(nome).aprovar(pid)
        except KeyError as e:
            raise HTTPException(404, "pedido não existe") from e
        except RuntimeError as e:
            if type(e).__name__ == "PedidoEncerrado":
                raise HTTPException(409, str(e)) from e
            return _erro_conector(e)

    @app.post("/api/conectores/{nome}/pedidos/{pid}/recusar")
    def conector_recusar(nome: str, pid: str, d: Decisao):
        try:
            return conector(nome).recusar(pid, d.motivo)
        except KeyError as e:
            raise HTTPException(404, "pedido não existe") from e
        except RuntimeError as e:
            raise HTTPException(409, str(e)) from e

    rotas_portao(app, pelo_portao, nucleo.aprovacoes, nucleo.conversas.obter)
    rotas_mexer(app, nucleo, pelo_portao)

    web = Path(web_dir) if web_dir else None
    if web and web.is_dir():
        app.mount("/", StaticFiles(directory=web, html=True), name="web")
    return app


def montar_entendimento(nucleo: Nucleo, conectores: list[Any], pasta: Path) -> Entendimento:
    """O "O que eu entendi" do primeiro dia, ligado ao núcleo: lê pelo modelo da síntese (sem ferramentas nem
    memória), não propõe o que a memória já tem e guarda pela mesma redação das conversas."""
    from .nucleo import ESCOPO
    from .redacao import redigir

    def registrar(texto: str, ref: str) -> str:
        seguro = redigir(nucleo.cofre.mascarar(texto)).texto
        return nucleo.memoria.registrar(seguro, origem="entendi", escopo=ESCOPO, autor="felipe", ref_externa=ref).id

    e = Entendimento(
        llm=nucleo._provedor_sintese,  # noqa: SLF001
        fontes=lambda: fontes_do_whatsapp(nucleo.whatsapp) + fontes_dos_conectores(conectores),
        ja_sabe=lambda texto: [r["texto"] for r in nucleo.memoria.recall(texto, limite=5)],
        registrar=registrar,
        base=pasta,
    )
    nucleo.ao_primeira_mensagem = e.primeiro_dia
    nucleo.fontes_de_origem["entendi"] = e.origem_da_lembranca

    def esquecer(ids: list[str]) -> None:
        eps = [nucleo.memoria.repo.obter_episodio(i) for i in ids]
        e.esquecer(ids, [ep["texto"] for ep in eps if ep])

    nucleo.memoria.limpezas.append(esquecer)
    return e


def _laco_whatsapp(nucleo: Nucleo, parar: threading.Event) -> None:
    """Fica buscando os eventos do worker (espera longa) e cuida dos prazos da fila a cada meio minuto."""
    zap = nucleo.whatsapp
    assert zap is not None  # noqa: S101
    proxima_manutencao = 0.0
    while not parar.is_set():
        try:
            if zap.verificar_conexao() == "conectado":
                zap.sincronizar(espera=20)
            else:
                parar.wait(5)
            if time.monotonic() >= proxima_manutencao:
                zap.manutencao()
                proxima_manutencao = time.monotonic() + 30
        except Exception:  # noqa: BLE001 (o laço não pode morrer; o estado aparece na tela)
            log.exception("laço do WhatsApp")
            parar.wait(5)


def main() -> None:
    import uvicorn

    pasta = Path(os.environ.get("ALICE_HOME", "~/.alice")).expanduser()
    os.environ.setdefault("ALICE_DB", str(pasta / "memoria.db"))  # o CLI usa o mesmo banco
    nucleo = Nucleo.abrir(pasta, criar_provedor())
    nucleo.nomes.sozinha = True  # a Alice dá o nome às conversas, uma vez, depois da segunda resposta
    worker = criar_worker(
        os.environ.get("ALICE_WHATSAPP"), os.environ.get("ALICE_WHATSAPP_TOKEN", str(pasta / "whatsapp.token"))
    )
    from .peca_navegador import SupervisorNavegador

    supervisor_nav = SupervisorNavegador(pasta)
    controle_nav = ControleNavegador.do_config()
    if controle_nav is not None and nucleo.aprovacoes is not None:
        nucleo.ligar_navegador(controle_nav)  # pedidos do navegador (ação, login) entram na fila
    if worker is not None:
        # Rascunhos são escritos num fio à parte, um de cada vez, para não segurar a chegada das mensagens.
        fio = ThreadPoolExecutor(max_workers=1, thread_name_prefix="redator")
        nucleo.ligar_whatsapp(worker, pasta, em_segundo_plano=fio.submit)
    from .conectores import carregar, paineis
    from .conexoes import Conexoes

    if nucleo.trabalhador and os.environ.get("ALICE_FRENTES_TRABALHO", "1") != "0":
        nucleo.trabalhador.iniciar()  # demandas, tarefas agendadas e resumos das frentes, em segundo plano
        if nucleo.agendador:
            nucleo.agendador.iniciar()  # o relógio das tarefas agendadas (ver alice.agendador)
    # O app (cliente/, Expo) é compilado com `npm run build:pc`; sem a pasta, a API sobe sem servir telas.
    web = pasta_web()
    conectores = paineis(carregar(), Conexoes(pasta))
    uvicorn.run(
        criar_app(
            nucleo,
            web,
            PainelCelulares(),
            conectores,
            descrever(web),
            token=ler_token(os.environ.get("ALICE_API_TOKEN_ARQUIVO")),
            supervisor_nav=supervisor_nav,
            entendimento=montar_entendimento(nucleo, conectores, pasta),
        ),
        host="127.0.0.1",
        port=int(os.environ.get("ALICE_PORTA", "8766")),
    )


if __name__ == "__main__":
    main()
