"""Servidor do relay (FastAPI + WebSocket).

Rotas:

- ``GET /v1/saude``
- ``POST /v1/nos``: registra a chave de um nó (com a sessão de uma conta aprovada, com convite, ou sem nada se o
  cadastro for aberto)
- ``/v1/entrar/...``, ``/v1/conta`` e ``/v1/pedidos``: contas com Google ou código por e-mail (``entrar.py``)
- ``WS /v1/conexao``: nó ou aparelho já conhecido entra respondendo a um desafio assinado
- ``WS /v1/pareamento``: aparelho ainda sem identidade, durante o pareamento
- ``GET /``, ``/baixar``, ``/privacidade``, ``/termos`` e ``/arquivos/...``: páginas públicas, só se ``site`` estiver
  configurado
- ``GET /download/...``: os instaladores do app de PC e os ``latest*.yml``, só se ``downloads`` estiver configurado

O relay confere quem é quem e para onde cada envelope pode ir, mas não abre envelope nenhum.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import re
import sqlite3
import time
from collections import defaultdict, deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Header, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from nacl.utils import random
from pydantic import BaseModel, Field

from alice_ponte.base64url import Base64Invalido, b64d, b64e
from alice_ponte.envelope import EnvelopeInvalido, cabecalho
from alice_ponte.identidade import verificar_entrada, verificar_registro
from alice_ponte.pareamento import PareamentoInvalido, id_valido, normalizar_codigo, novo_codigo

from . import downloads, entrar
from . import email as envio_de_email
from .acessos import RegistroDeAcessos
from .banco import Banco
from .config import Config
from .push import EnviadorPush, PushExpo

log = logging.getLogger("alice_relay")

TAMANHO_QUADRO = 1024 * 1024
FAXINA_REGISTROS_S = 3600  # de quanto em quanto tempo os registros de acesso vencidos são apagados

PAGINAS = {"/": "index.html", "/privacidade": "privacidade.html", "/termos": "termos.html"}
PAGINA_BAIXAR = "baixar.html"  # opcional: uma pasta própria de páginas pode não ter
# As páginas não chamam nada de fora: as fontes, o ícone e o único script (/arquivos/baixar.js, que escolhe o botão do
# sistema de quem visita) vêm daqui, e sem conexão nenhuma depois de abrir.
CABECALHOS_PAGINA = {
    "Content-Security-Policy": (
        "default-src 'none'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self'; script-src 'self'; "
        "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    ),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "public, max-age=300",
}
MAX_PAREAMENTOS_POR_NO = 3
MAX_MENSAGENS_PAREAMENTO = 4


class Recusa(Exception):
    """Erro que volta para quem mandou o quadro, sem derrubar a conexão."""


@dataclass(eq=False)
class Conexao:
    ws: WebSocket
    papel: str  # "no" ou "dispositivo"
    id: str
    no_id: str  # do próprio nó, ou do nó dono do aparelho
    servico: bool = False
    trava: asyncio.Lock = field(default_factory=asyncio.Lock)

    async def mandar(self, dados: dict) -> bool:
        try:
            async with self.trava:
                await self.ws.send_text(json.dumps(dados, ensure_ascii=False))
            return True
        except Exception:  # conexão caiu no meio: quem chamou decide se enfileira
            return False

    async def fechar(self, codigo: int = 1000, motivo: str = "") -> None:
        with contextlib.suppress(Exception):
            await self.ws.close(code=codigo, reason=motivo)


@dataclass(eq=False)
class Pareamento:
    codigo: str
    no: Conexao
    expira_em: float
    aparelho: Conexao | None = None
    mensagens: int = 0


class Limitador:
    """Janela deslizante por chave (IP)."""

    def __init__(self, maximo: int, janela_s: float):
        self.maximo = maximo
        self.janela = janela_s
        self._eventos: dict[str, deque[float]] = defaultdict(deque)

    def bloqueado(self, chave: str) -> bool:
        fila = self._eventos[chave]
        limite = time.monotonic() - self.janela
        while fila and fila[0] < limite:
            fila.popleft()
        return len(fila) >= self.maximo

    def registrar(self, chave: str) -> None:
        self._eventos[chave].append(time.monotonic())


class Roteador:
    def __init__(self, cfg: Config, banco: Banco, push: EnviadorPush):
        self.cfg = cfg
        self.banco = banco
        self.push = push
        self.servicos: dict[str, Conexao] = {}  # no_id → conexão de serviço (a que recebe o tráfego)
        self.aparelhos: dict[str, Conexao] = {}
        self.pareamentos: dict[str, Pareamento] = {}
        self.falhas_pareamento = Limitador(cfg.tentativas_pareamento_por_ip, cfg.pareamento_segundos)
        self.registros = Limitador(20, 3600)

    # --- presença e entrega --------------------------------------------------------------
    async def avisar_presenca(self, no_id: str, online: bool) -> None:
        for disp in list(self.aparelhos.values()):
            if disp.no_id == no_id:
                await disp.mandar({"t": "no", "online": online})

    async def entregar(self, destino: str, conexao: Conexao | None, env: dict) -> int | None:
        """Manda ao vivo; se o destino está fora, guarda cifrado. Devolve None se entregou, ou quando o
        envelope guardado expira (``-1`` se a fila do destino encheu)."""
        if conexao and await conexao.mandar({"t": "env", "env": env}):
            return None
        expira = self.banco.enfileirar(destino, env, self.cfg.fila_segundos, self.cfg.fila_max_por_destino)
        return -1 if expira is None else expira

    async def esvaziar_fila(self, destino: str, conexao: Conexao) -> None:
        for env in self.banco.retirar_fila(destino):
            if not await conexao.mandar({"t": "env", "env": env}):
                self.banco.enfileirar(destino, env, self.cfg.fila_segundos, self.cfg.fila_max_por_destino)

    async def mandar_push(self, dispositivo: dict, env_push: Any) -> None:
        token = dispositivo.get("push_token")
        if not token:
            return
        try:
            _, de, para = cabecalho(env_push)
        except EnvelopeInvalido:
            return
        if de != dispositivo["no_id"] or para != dispositivo["id"]:
            return
        if not await self.push.enviar(token, env_push):
            self.banco.gravar_push_token(dispositivo["id"], None)

    # --- pareamento ----------------------------------------------------------------------
    def limpar_pareamentos(self) -> list[Pareamento]:
        agora = time.monotonic()
        vencidos = [p for p in self.pareamentos.values() if p.expira_em < agora]
        for p in vencidos:
            self.pareamentos.pop(p.codigo, None)
        return vencidos

    async def encerrar_pareamento(self, p: Pareamento, motivo: str, *, avisar_no: bool) -> None:
        if self.pareamentos.get(p.codigo) is p:
            del self.pareamentos[p.codigo]
        if p.aparelho:
            await p.aparelho.mandar({"t": "erro", "motivo": motivo})
            await p.aparelho.fechar()
        if avisar_no:
            await p.no.mandar({"t": "pareamento.fim", "codigo": p.codigo, "motivo": motivo})


def _texto(v: Any, limite: int) -> str:
    if not isinstance(v, str) or not (0 < len(v) <= limite):
        raise Recusa("campo inválido")
    return v


def _chave_publica(v: Any) -> str:
    try:
        return b64e(b64d(_texto(v, 64), 32))
    except Base64Invalido:
        raise Recusa("chave inválida") from None


_TOKEN_PUSH = re.compile(r"^[\x21-\x7e]{1,255}$")


class NovoNo(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    assinatura: str = Field(min_length=40, max_length=64)
    prova: str = Field(min_length=80, max_length=100)
    convite: str | None = Field(default=None, max_length=100)


_SEM = object()


def criar_app(
    cfg: Config,
    banco: Banco,
    push: EnviadorPush | None = None,
    *,
    google: Any = _SEM,
    email: Any = _SEM,
) -> FastAPI:
    """``google`` e ``email`` trocam o cliente do Google e o envio de e-mail (os testes passam falsos); sem eles,
    vêm do ``relay.toml``."""
    enviador = push or PushExpo(cfg.expo_url, cfg.push_titulo, cfg.push_texto, cfg.token_expo())
    if google is _SEM:
        google = (
            entrar.GoogleOAuth(
                cfg.google_client_id, cfg.google_client_secret_arquivo, f"{cfg.url_publica}/v1/entrar/google/volta"
            )
            if cfg.google_client_id
            else None
        )
    if email is _SEM:
        email = envio_de_email.do_config(cfg)

    @contextlib.asynccontextmanager
    async def ciclo(app: FastAPI):
        def apagar_vencidos() -> None:
            n = banco.apagar_acessos_antigos(cfg.registros_dias)
            if n:
                log.info("apaguei %d registros de acesso com mais de %d dias", n, cfg.registros_dias)
            banco.apagar_fila_vencida()
            banco.apagar_entradas_vencidas()

        async def faxina():
            proxima = 0.0
            while True:
                if time.monotonic() >= proxima:
                    with contextlib.suppress(Exception):
                        apagar_vencidos()
                    proxima = time.monotonic() + FAXINA_REGISTROS_S
                await asyncio.sleep(30)
                for p in r.limpar_pareamentos():
                    await r.encerrar_pareamento(p, "o código venceu", avisar_no=True)

        tarefa = asyncio.create_task(faxina())
        yield
        tarefa.cancel()
        if hasattr(enviador, "fechar"):
            await enviador.fechar()

    app = FastAPI(title="Alice relay", docs_url=None, redoc_url=None, openapi_url=None, lifespan=ciclo)
    app.add_middleware(RegistroDeAcessos, banco=banco)
    r = Roteador(cfg, banco, enviador)
    app.state.roteador = r
    pasta_downloads = Path(cfg.downloads) if cfg.downloads else None
    if cfg.site:
        _paginas(app, Path(cfg.site), pasta_downloads)
    if pasta_downloads:
        app.mount("/download", _Downloads(directory=pasta_downloads, check_dir=False), name="download")
    if cfg.telas:
        _telas(app, Path(cfg.telas), cfg.telas_chaves)

    def ip_de(origem: Request | WebSocket) -> str:
        return origem.client.host if origem.client else "?"

    @app.get("/v1/saude")
    def saude():
        return {
            "ok": True,
            "cadastro": cfg.cadastro,
            "entrar": {"google": google is not None, "email": email is not None},
        }

    async def tirar_acesso(conta_id: str) -> None:
        """Conta recusada ou com o acesso tirado: os PCs e celulares dela saem do relay na hora."""
        for n in banco.nos_da_conta(conta_id):
            for c in [r.servicos.get(n["id"]), *[a for a in r.aparelhos.values() if a.no_id == n["id"]]]:
                if c:
                    await c.fechar(4403, "acesso tirado")

    entrar.instalar(
        app,
        cfg,
        banco,
        google=google,
        email=email,
        ip_de=lambda req: ip_de(req),
        limitador=Limitador(30, 3600),
        ao_tirar=tirar_acesso,
    )

    @app.post("/v1/nos", status_code=201)
    def registrar_no(corpo: NovoNo, request: Request, authorization: str | None = Header(default=None)):
        ip = ip_de(request)
        if r.registros.bloqueado(ip):
            return JSONResponse({"erro": "muitas tentativas; espere um pouco"}, status_code=429)
        r.registros.registrar(ip)
        if not verificar_registro(corpo.assinatura, cfg.url_publica, corpo.nome, corpo.prova):
            return JSONResponse({"erro": "prova de posse da chave inválida"}, status_code=400)
        existente = banco.no_por_assinatura(corpo.assinatura)
        if authorization and authorization.startswith("Bearer ") and cfg.cadastro != "convite":
            conta = banco.conta_da_sessao(authorization[7:].strip())
            if not conta:
                return JSONResponse({"erro": "sessão inválida"}, status_code=401)
            if conta.get("situacao") != "aprovada":
                return JSONResponse({"erro": "a conta ainda não tem acesso aprovado"}, status_code=403)
            if existente:  # o PC que já estava ligado (por convite) passa para a conta de quem prova a chave
                if existente["revogado_em"]:
                    return JSONResponse({"erro": "essa chave foi revogada"}, status_code=409)
                banco.mudar_conta_do_no(existente["id"], conta["id"], corpo.nome)
                return {"no_id": existente["id"], "conta_id": conta["id"]}
            return {"no_id": banco.registrar_no(conta["id"], corpo.nome, corpo.assinatura), "conta_id": conta["id"]}
        if existente:
            return JSONResponse({"erro": "essa chave já está registrada"}, status_code=409)
        conta_id = None
        if corpo.convite:
            valido, conta_id = banco.usar_convite(corpo.convite)
            if not valido:
                return JSONResponse({"erro": "convite inválido, usado ou vencido"}, status_code=403)
        elif cfg.cadastro != "aberto":
            erro = "este relay só aceita nós de uma conta aprovada ou com convite"
            return JSONResponse({"erro": erro}, status_code=403)
        conta_id = conta_id or banco.criar_conta(corpo.nome)
        return {"no_id": banco.registrar_no(conta_id, corpo.nome, corpo.assinatura), "conta_id": conta_id}

    async def receber(ws: WebSocket, tempo: float | None = None) -> dict:
        texto = await (asyncio.wait_for(ws.receive_text(), tempo) if tempo else ws.receive_text())
        if len(texto) > TAMANHO_QUADRO:
            raise Recusa("quadro grande demais")
        try:
            dados = json.loads(texto)
        except ValueError:
            raise Recusa("quadro inválido") from None
        if not isinstance(dados, dict) or not isinstance(dados.get("t"), str):
            raise Recusa("quadro inválido")
        return dados

    # --- conexão de quem já tem identidade ----------------------------------------------
    @app.websocket("/v1/conexao")
    async def conexao(ws: WebSocket):
        await ws.accept()
        nonce = random(32)
        await ws.send_text(json.dumps({"t": "desafio", "nonce": b64e(nonce), "relay": cfg.url_publica}))
        try:
            entrar = await receber(ws, 15)
        except (TimeoutError, Recusa, WebSocketDisconnect):
            await ws.close(code=4400)
            return
        conn = await _autenticar(ws, entrar, nonce)
        if conn is None:
            return
        try:
            await _ao_entrar(conn)
            while True:
                try:
                    quadro = await receber(ws)
                    if conn.papel == "no":
                        await _quadro_do_no(conn, quadro)
                    else:
                        await _quadro_do_aparelho(conn, quadro)
                except Recusa as e:
                    await conn.mandar({"t": "erro", "ref": None, "motivo": str(e)})
        except (WebSocketDisconnect, RuntimeError):  # RuntimeError: a conexão foi fechada por outra tarefa
            pass
        finally:
            await _ao_sair(conn)

    async def _autenticar(ws: WebSocket, m: dict, nonce: bytes) -> Conexao | None:
        papel, ident = m.get("papel"), m.get("id")
        registro = None
        if m.get("t") == "entrar" and id_valido(ident):
            if papel == "no":
                registro = banco.no(ident)
                if registro and not banco.conta_aprovada(registro["conta_id"]):
                    registro = None
            elif papel == "dispositivo":
                registro = banco.dispositivo(ident)
                dono = banco.no(registro["no_id"]) if registro else None
                if not dono or not banco.conta_aprovada(dono["conta_id"]):
                    registro = None
        assinatura = m.get("assinatura")
        if (
            registro is None
            or not isinstance(assinatura, str)
            or not verificar_entrada(registro["assinatura"], cfg.url_publica, papel, ident, nonce, assinatura)
        ):
            await ws.send_text(json.dumps({"t": "erro", "motivo": "não autorizado"}))
            await ws.close(code=4401)
            return None
        no_id = ident if papel == "no" else registro["no_id"]
        if papel == "no":
            banco.no_visto(ident)
        return Conexao(ws, papel, ident, no_id, servico=bool(m.get("servico")) and papel == "no")

    async def _ao_entrar(conn: Conexao) -> None:
        if conn.papel == "no":
            if conn.servico:
                antiga = r.servicos.get(conn.id)
                r.servicos[conn.id] = conn
                if antiga:
                    await antiga.fechar(4409, "outra conexão de serviço assumiu")
                await conn.mandar({"t": "pronto"})
                await r.esvaziar_fila(conn.id, conn)
                await r.avisar_presenca(conn.id, True)
            else:
                await conn.mandar({"t": "pronto"})
            return
        antiga = r.aparelhos.get(conn.id)
        r.aparelhos[conn.id] = conn
        if antiga:
            await antiga.fechar(4409, "o aparelho conectou de novo")
        banco.visto(conn.id)
        await conn.mandar({"t": "pronto", "no_online": conn.no_id in r.servicos})
        await r.esvaziar_fila(conn.id, conn)

    async def _ao_sair(conn: Conexao) -> None:
        if conn.papel == "no":
            if r.servicos.get(conn.id) is conn:
                del r.servicos[conn.id]
                await r.avisar_presenca(conn.id, False)
            for p in [p for p in r.pareamentos.values() if p.no is conn]:
                await r.encerrar_pareamento(p, "o PC encerrou o pareamento", avisar_no=False)
        elif r.aparelhos.get(conn.id) is conn:
            del r.aparelhos[conn.id]

    def _meu_pareamento(conn: Conexao, codigo: Any) -> Pareamento:
        p = r.pareamentos.get(codigo) if isinstance(codigo, str) else None
        if p is None or p.no is not conn:
            raise Recusa("pareamento não existe ou venceu")
        return p

    async def _quadro_do_no(conn: Conexao, q: dict) -> None:
        t, ref = q["t"], q.get("ref")
        if t == "enviar":
            env = q.get("env")
            try:
                _, de, para = cabecalho(env)
            except EnvelopeInvalido as e:
                raise Recusa(str(e)) from None
            disp = banco.dispositivo(para)
            if de != conn.id or disp is None or disp["no_id"] != conn.id:
                raise Recusa("destino inválido")
            expira = await r.entregar(para, r.aparelhos.get(para), env)
            if expira is not None and q.get("push") is not None:
                await r.mandar_push(disp, q["push"])
        elif t == "parear":
            r.limpar_pareamentos()
            if sum(1 for p in r.pareamentos.values() if p.no.no_id == conn.no_id) >= MAX_PAREAMENTOS_POR_NO:
                raise Recusa("pareamentos demais abertos")
            codigo = novo_codigo()
            while codigo in r.pareamentos:
                codigo = novo_codigo()
            p = Pareamento(codigo, conn, time.monotonic() + cfg.pareamento_segundos)
            r.pareamentos[codigo] = p
            await conn.mandar(
                {"t": "pareamento.criado", "ref": ref, "codigo": codigo, "segundos": cfg.pareamento_segundos}
            )
        elif t == "parear.enviar":
            p = _meu_pareamento(conn, q.get("codigo"))
            if p.aparelho is None or not isinstance(q.get("dados"), dict):
                raise Recusa("nenhum aparelho neste pareamento")
            await p.aparelho.mandar({"t": "dados", "dados": q["dados"]})
        elif t == "parear.aceitar":
            p = _meu_pareamento(conn, q.get("codigo"))
            d = q.get("dispositivo") or {}
            if p.aparelho is None or not isinstance(q.get("dados"), dict) or not id_valido(d.get("id")):
                raise Recusa("pareamento inválido")
            try:
                banco.criar_dispositivo(
                    d["id"], conn.no_id, _texto(d.get("nome"), 80), _chave_publica(d.get("assinatura"))
                )
            except sqlite3.IntegrityError:
                raise Recusa("esse aparelho já está registrado") from None
            del r.pareamentos[p.codigo]
            await p.aparelho.mandar({"t": "dados", "dados": q["dados"]})
            await p.aparelho.mandar({"t": "fim", "dispositivo_id": d["id"]})
            await p.aparelho.fechar()
            await conn.mandar({"t": "pareamento.aceito", "ref": ref, "codigo": p.codigo, "dispositivo_id": d["id"]})
        elif t == "parear.cancelar":
            p = _meu_pareamento(conn, q.get("codigo"))
            await r.encerrar_pareamento(p, "o PC cancelou o pareamento", avisar_no=False)
        elif t == "dispositivos":
            itens = banco.dispositivos_do_no(conn.no_id)
            for d in itens:
                d["online"] = d["id"] in r.aparelhos
                d["push"] = bool(d["push"])
            await conn.mandar({"t": "dispositivos", "ref": ref, "itens": itens})
        elif t == "revogar":
            alvo = q.get("id")
            ok = id_valido(alvo) and banco.revogar_dispositivo(conn.no_id, alvo)
            if ok and (c := r.aparelhos.pop(alvo, None)):
                await c.mandar({"t": "revogado"})
                await c.fechar(4403, "aparelho revogado")
            await conn.mandar({"t": "revogado", "ref": ref, "id": alvo, "ok": bool(ok)})
        else:
            raise Recusa("tipo de quadro desconhecido")

    async def _quadro_do_aparelho(conn: Conexao, q: dict) -> None:
        if q["t"] == "enviar":
            env = q.get("env")
            try:
                mid, de, para = cabecalho(env)
            except EnvelopeInvalido as e:
                raise Recusa(str(e)) from None
            if de != conn.id or para != conn.no_id:
                raise Recusa("destino inválido")
            expira = await r.entregar(para, r.servicos.get(para), env)
            if expira == -1:
                await conn.mandar({"t": "erro", "id": mid, "motivo": "o PC está offline e a fila encheu"})
            elif expira is not None:
                await conn.mandar({"t": "guardado", "id": mid, "expira_em": expira})
        elif q["t"] == "push":
            token = q.get("token")
            if token is not None and not (isinstance(token, str) and _TOKEN_PUSH.match(token)):
                raise Recusa("token de push inválido")
            banco.gravar_push_token(conn.id, token)
        else:
            raise Recusa("tipo de quadro desconhecido")

    # --- pareamento de um aparelho novo ---------------------------------------------------
    @app.websocket("/v1/pareamento")
    async def pareamento(ws: WebSocket):
        await ws.accept()
        ip = ip_de(ws)
        try:
            oi = await receber(ws, 30)
        except (TimeoutError, Recusa, WebSocketDisconnect):
            await ws.close(code=4400)
            return
        if r.falhas_pareamento.bloqueado(ip):
            await ws.send_text(json.dumps({"t": "erro", "motivo": "muitas tentativas; espere alguns minutos"}))
            await ws.close(code=4429)
            return
        r.limpar_pareamentos()
        try:
            codigo = normalizar_codigo(oi.get("codigo", "")) if oi.get("t") == "oi" else ""
        except (PareamentoInvalido, AttributeError):
            codigo = ""
        p = r.pareamentos.get(codigo)
        if p is None or p.aparelho is not None:
            r.falhas_pareamento.registrar(ip)
            await ws.send_text(json.dumps({"t": "erro", "motivo": "código inválido ou vencido"}))
            await ws.close(code=4404)
            return
        conn = Conexao(ws, "pareando", "", p.no.no_id)
        p.aparelho = conn
        await conn.mandar({"t": "ok"})
        try:
            while r.pareamentos.get(codigo) is p:
                try:
                    q = await receber(ws)
                except Recusa:
                    break
                p.mensagens += 1
                if q["t"] != "dados" or not isinstance(q.get("dados"), dict) or p.mensagens > MAX_MENSAGENS_PAREAMENTO:
                    break
                await p.no.mandar({"t": "pareamento", "codigo": codigo, "dados": q["dados"]})
        except (WebSocketDisconnect, RuntimeError):
            pass
        if r.pareamentos.get(codigo) is p:  # saiu sem aceite: o código morre
            p.aparelho = None
            await r.encerrar_pareamento(p, "o aparelho desconectou", avisar_no=True)
            await conn.fechar()

    return app


class _Arquivos(StaticFiles):
    """CSS, script, fontes e ícone das páginas. As fontes têm cache longo; o estilo e o script, o mesmo das páginas,
    para uma versão nova do site não abrir com metade da antiga."""

    def file_response(self, *args: Any, **kwargs: Any):
        resposta = super().file_response(*args, **kwargs)
        curto = str(args[0]).endswith((".css", ".js"))
        resposta.headers["Cache-Control"] = f"public, max-age={300 if curto else 86400}"
        resposta.headers["X-Content-Type-Options"] = "nosniff"
        return resposta


class _Downloads(StaticFiles):
    """Os arquivos de um release do app de PC. O nome de cada instalador traz a versão, então ele não muda; os
    ``latest*.yml`` mudam a cada versão e nunca saem do cache sem conferir."""

    def lookup_path(self, path: str):
        return super().lookup_path(path) if downloads.PUBLICO.fullmatch(path) else ("", None)

    def file_response(self, *args: Any, **kwargs: Any):
        resposta = super().file_response(*args, **kwargs)
        nome = Path(args[0]).name
        fixo = nome.startswith("Alice-")
        resposta.headers["Cache-Control"] = "public, max-age=31536000, immutable" if fixo else "no-cache"
        resposta.headers["X-Content-Type-Options"] = "nosniff"
        if fixo:
            resposta.headers["Content-Disposition"] = f'attachment; filename="{nome}"'
        return resposta


def _paginas(app: FastAPI, pasta: Path, pasta_downloads: Path | None) -> None:
    faltando = [nome for nome in PAGINAS.values() if not (pasta / nome).is_file()]
    if faltando or not (pasta / "arquivos").is_dir():
        raise ValueError(f"site = {pasta}: faltam {', '.join(faltando) or 'arquivos/'}")

    def rota(arquivo: Path):
        def pagina():
            texto = downloads.preencher(arquivo.read_text(encoding="utf-8"), downloads.instaladores(pasta_downloads))
            return HTMLResponse(texto, headers=CABECALHOS_PAGINA)

        return pagina

    paginas = PAGINAS | ({"/baixar": PAGINA_BAIXAR} if (pasta / PAGINA_BAIXAR).is_file() else {})
    for caminho, nome in paginas.items():
        app.add_api_route(caminho, rota(pasta / nome), methods=["GET", "HEAD"], include_in_schema=False)
    app.mount("/arquivos", _Arquivos(directory=pasta / "arquivos"), name="arquivos")


class _Telas:
    """O build conferido das telas. Confere de novo quando o manifesto muda (a pasta foi trocada por uma versão
    nova); enquanto a versão nova não confere, nada é servido."""

    def __init__(self, pasta: Path, chaves: list[str]):
        self.pasta, self.chaves = pasta, chaves
        self._marca: tuple[float, int] | None = None
        self.lista: set[str] = set()
        self.erro = ""

    def atualizar(self) -> bool:
        from alice import telas

        try:
            st = (self.pasta / telas.MANIFESTO).stat()
        except OSError:
            self.lista, self.erro, self._marca = set(), "sem manifesto", None
            return False
        marca = (st.st_mtime, st.st_size)
        if marca != self._marca:
            self._marca = marca
            try:
                m = telas.conferir(self.pasta, [*telas.chaves_confiaveis(), *self.chaves])
                self.lista, self.erro = set(m.arquivos), ""
            except (telas.TelasNaoConferem, OSError) as e:
                self.lista, self.erro = set(), str(e)
                log.error("telas não conferem: %s", e)
        return bool(self.lista)


def _telas(app: FastAPI, pasta: Path, chaves: list[str]) -> None:
    from alice import telas

    t = _Telas(pasta, chaves)
    t.atualizar()

    @app.get("/telas/{caminho:path}", include_in_schema=False)
    def servir_telas(caminho: str):
        if not t.atualizar():
            return JSONResponse({"erro": "as telas deste servidor não conferem"}, status_code=503)
        if caminho not in t.lista and caminho not in (telas.MANIFESTO, telas.ASSINATURA):
            return JSONResponse({"erro": "não existe"}, status_code=404)
        fixo = caminho.startswith("_expo/static/")  # nome com hash: não muda
        cab = {
            "Cache-Control": "public, max-age=31536000, immutable" if fixo else "no-cache",
            "X-Content-Type-Options": "nosniff",
        }
        return FileResponse(pasta / caminho, headers=cab)
