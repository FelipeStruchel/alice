"""Contas de verdade no relay: entrar com o Google ou com um código por e-mail, e os pedidos de acesso.

No beta, cada conta nova espera a aprovação de quem cuida do servidor (``administradores`` no ``relay.toml``).
Enquanto espera, a Alice funciona no PC; só o celular, que passa pelo relay, depende do sim.

Rotas:

- ``POST /v1/entrar/google``: começa a entrar com o Google; devolve o endereço que o PC abre no navegador
- ``GET /v1/entrar/google/ir/{pedido}``: manda o navegador para o Google (o PC só abre endereços do relay)
- ``GET /v1/entrar/google/volta``: o Google volta aqui; a página diz se entrou e manda fechar a aba
- ``POST /v1/entrar/email`` e ``POST /v1/entrar/email/conferir``: código de 6 números por e-mail
- ``POST /v1/entrar/{pedido}/esperar``: o PC espera o fim de um pedido do Google (até ~25 s por chamada)
- ``GET /v1/conta`` e ``POST /v1/conta/sair``: a conta da sessão
- ``GET /v1/pedidos`` e ``POST /v1/pedidos/{conta}/aprovar|recusar|tirar``: só para quem cuida do servidor
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import html
import logging
import re
import secrets
import time
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import urlencode, urlsplit

from fastapi import FastAPI, Header, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, Field

from alice_ponte.pareamento import id_valido

from .banco import Banco, hash_codigo
from .config import Config
from .email import Enviador, EnvioFalhou

log = logging.getLogger("alice_relay")

VALIDADE_GOOGLE_S = 600  # a pessoa tem 10 minutos para escolher a conta no navegador
VALIDADE_CODIGO_S = 600
REENVIAR_DEPOIS_S = 45
TENTATIVAS_CODIGO = 5
TRAVA_CODIGO_S = 300
ESPERA_MAX_S = 25

_EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s.]{2,63}$")
_CODIGO = re.compile(r"^\d{6}$")


class Google(Protocol):
    def endereco(self, pedido: str, desafio: str) -> str: ...

    async def trocar(self, codigo: str, verificador: str) -> dict: ...


class GoogleOAuth:
    """O cliente OAuth do Google ("Aplicativo da Web"), com PKCE. Pede só nome e e-mail (openid email profile)."""

    AUTORIZAR = "https://accounts.google.com/o/oauth2/v2/auth"
    TOKEN = "https://oauth2.googleapis.com/token"  # noqa: S105 (endereço, não senha)
    PERFIL = "https://openidconnect.googleapis.com/v1/userinfo"

    def __init__(self, client_id: str, segredo_arquivo: str, volta: str):
        self.client_id, self.segredo_arquivo, self.volta = client_id, segredo_arquivo, volta

    def endereco(self, pedido: str, desafio: str) -> str:
        return (
            self.AUTORIZAR
            + "?"
            + urlencode(
                {
                    "client_id": self.client_id,
                    "redirect_uri": self.volta,
                    "response_type": "code",
                    "scope": "openid email profile",
                    "state": pedido,
                    "code_challenge": desafio,
                    "code_challenge_method": "S256",
                    "prompt": "select_account",
                }
            )
        )

    async def trocar(self, codigo: str, verificador: str) -> dict:
        import httpx

        segredo = Path(self.segredo_arquivo).expanduser().read_text(encoding="utf-8").strip()
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.post(
                self.TOKEN,
                data={
                    "code": codigo,
                    "client_id": self.client_id,
                    "client_secret": segredo,
                    "redirect_uri": self.volta,
                    "grant_type": "authorization_code",
                    "code_verifier": verificador,
                },
            )
            r.raise_for_status()
            acesso = r.json()["access_token"]
            p = await c.get(self.PERFIL, headers={"Authorization": f"Bearer {acesso}"})
            p.raise_for_status()
            return p.json()


def _desafio(verificador: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verificador.encode()).digest()).rstrip(b"=").decode()


class Entrar(BaseModel):
    nome: str = Field(default="", max_length=80)
    maquina: str = Field(default="", max_length=80)
    sistema: str = Field(default="", max_length=20)


class EntrarEmail(Entrar):
    email: str = Field(min_length=3, max_length=254)
    pedido: str | None = Field(default=None, max_length=80)  # mandar de novo para o mesmo pedido
    segredo: str | None = Field(default=None, max_length=80)


class Conferir(BaseModel):
    pedido: str = Field(max_length=80)
    segredo: str = Field(max_length=80)
    codigo: str = Field(max_length=12)


class Esperar(BaseModel):
    segredo: str = Field(max_length=80)


class Recusar(BaseModel):
    mensagem: str = Field(default="", max_length=300)


def conta_publica(c: dict) -> dict:
    return {
        "id": c["id"],
        "nome": c["nome"],
        "email": c.get("email"),
        "metodo": c.get("metodo"),
        "situacao": c.get("situacao") or "aprovada",
        "admin": bool(c.get("admin")),
        "pedido_em": c.get("pedido_em"),
        "resposta_em": c.get("resposta_em"),
        "mensagem": c.get("mensagem"),
    }


_LOGO = (
    '<svg width="34" height="22" viewBox="0 0 34 22" aria-hidden="true"><path d="M2 16 C 9 2, 15 2, 17 11 S 25 20, '
    '29 8" fill="none" stroke="#3438D1" stroke-width="2" stroke-linecap="round"/><circle cx="29" cy="7" r="4" '
    'fill="#F2C94C"/></svg>'
)
_OK = '<path d="M5 12.5l4.5 4.5L19 7.5"/>'
_ALERTA = '<path d="M12 4l9 16H3zM12 10v4M12 17v.5"/>'


def _pagina_volta(entrou: str | None) -> HTMLResponse:
    """A página que o navegador mostra depois do Google (quadros ContaNavegadorEntrou e ContaNavegadorErro)."""
    if entrou:
        titulo, rotulo, icone = "Pronto, você entrou", f"Entrou como {html.escape(entrou)}", _OK
        texto = "Pode fechar esta aba e voltar para a Alice no seu computador: ela já continuou sozinha."
        fundo, cor = "#E3F4EA", "#1E7B4B"
    else:
        titulo, rotulo, icone = "Não deu para entrar", "Não entrou", _ALERTA
        texto = (
            "Você não aceitou no Google, ou este link já foi usado. Volte para a Alice no seu computador e tente "
            "de novo."
        )
        fundo, cor = "#FBE6E6", "#8A1C1C"
    corpo = f"""<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{titulo} · Alice</title>
<style>body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F4F4FA;
color:#1B1F3B;font-family:"Instrument Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}}
main{{width:460px;max-width:calc(100% - 32px);box-sizing:border-box;background:#fff;border:1px solid #DCDDEA;
border-radius:16px;padding:32px 34px;display:flex;flex-direction:column;gap:14px}}
.logo{{display:flex;align-items:center;gap:10px;font-family:Newsreader,Georgia,serif;font-style:italic;font-size:26px;
line-height:1}}h1{{margin:6px 0 0;font-family:Newsreader,Georgia,serif;font-weight:400;font-size:30px;line-height:1.2}}
.rotulo{{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;background:{fundo};color:{cor};
border-radius:6px;padding:3px 10px;font-size:14px;font-weight:600}}
.rotulo svg{{fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}}
p{{margin:0;font-size:16px;line-height:1.6;color:#3A3F63}}</style></head>
<body><main><div class="logo">{_LOGO}<span>alice</span></div><h1>{titulo}</h1>
<span class="rotulo"><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">{icone}</svg>{rotulo}</span>
<p>{texto}</p></main></body></html>"""
    return HTMLResponse(
        corpo,
        headers={
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
            "Referrer-Policy": "no-referrer",
            "Cache-Control": "no-store",
        },
    )


def instalar(
    app: FastAPI,
    cfg: Config,
    banco: Banco,
    *,
    google: Google | None,
    email: Enviador | None,
    ip_de,  # noqa: ANN001
    limitador,  # noqa: ANN001 (Limitador do app: tentativas por IP)
    ao_tirar,  # noqa: ANN001 (async (conta_id) -> None: derruba as conexões da conta)
) -> None:
    def admin(email_: str | None) -> bool:
        return bool(email_) and email_.lower() in cfg.administradores

    def da_sessao(autorizacao: str | None) -> dict | None:
        if not autorizacao or not autorizacao.startswith("Bearer "):
            return None
        return banco.conta_da_sessao(autorizacao[7:].strip())

    def entrou(pedido: str, conta: dict, maquina: str | None) -> str:
        sessao = banco.criar_sessao(conta["id"], maquina)
        banco.mudar_entrada(pedido, conta_id=conta["id"], sessao=sessao, erro=None)
        return sessao

    def limitado(request: Request) -> JSONResponse | None:
        ip = ip_de(request)
        if limitador.bloqueado(ip):
            return JSONResponse({"erro": "muitas tentativas; espere um pouco"}, status_code=429)
        limitador.registrar(ip)
        return None

    # --- Google ---------------------------------------------------------------------------------------
    @app.post("/v1/entrar/google")
    def entrar_google(corpo: Entrar, request: Request):
        if not google:
            return JSONResponse({"erro": "este servidor não tem o Google ligado"}, status_code=503)
        if (r := limitado(request)) is not None:
            return r
        verificador = secrets.token_urlsafe(48)
        pedido, segredo = banco.criar_entrada(
            "google",
            VALIDADE_GOOGLE_S,
            nome=corpo.nome or None,
            maquina=corpo.maquina or None,
            sistema=corpo.sistema or None,
            verificador=verificador,
        )
        return {
            "pedido": pedido,
            "segredo": segredo,
            "endereco": f"{cfg.url_publica}/v1/entrar/google/ir/{pedido}",
            "vale_ate": int(time.time()) + VALIDADE_GOOGLE_S,
        }

    @app.get("/v1/entrar/google/ir/{pedido}", include_in_schema=False)
    def ir_ao_google(pedido: str):
        e = banco.entrada(pedido) if id_valido(pedido) else None
        if not google or not e or e["metodo"] != "google" or e["expira_em"] < time.time() or e["conta_id"]:
            return _pagina_volta(None)
        return RedirectResponse(google.endereco(pedido, _desafio(e["verificador"])), status_code=302)

    @app.get("/v1/entrar/google/volta", include_in_schema=False)
    async def volta_do_google(state: str = "", code: str = "", error: str = ""):
        e = banco.entrada(state) if id_valido(state) else None
        if not google or not e or e["metodo"] != "google" or e["conta_id"] or e["expira_em"] < time.time():
            return _pagina_volta(None)
        if error or not code:
            banco.mudar_entrada(state, erro="recusou")
            return _pagina_volta(None)
        try:
            perfil = await google.trocar(code, e["verificador"])
        except Exception as x:  # rede, código já usado, segredo errado: a página diz que não entrou
            log.warning("o Google não confirmou a entrada: %s", type(x).__name__)
            banco.mudar_entrada(state, erro="google")
            return _pagina_volta(None)
        endereco = str(perfil.get("email") or "").lower()
        if not perfil.get("sub") or not _EMAIL.match(endereco) or perfil.get("email_verified") is False:
            banco.mudar_entrada(state, erro="google")
            return _pagina_volta(None)
        conta = banco.achar_ou_criar_conta(
            email=endereco,
            nome=str(perfil.get("name") or e["nome"] or endereco.split("@")[0])[:80],
            metodo="google",
            maquina=e["maquina"],
            sistema=e["sistema"],
            admin=admin(endereco),
            google_sub=str(perfil["sub"]),
        )
        entrou(state, conta, e["maquina"])
        return _pagina_volta(endereco)

    @app.post("/v1/entrar/{pedido}/esperar")
    async def esperar(pedido: str, corpo: Esperar):
        fim = time.monotonic() + ESPERA_MAX_S
        while True:
            e = banco.entrada_do_dono(pedido, corpo.segredo) if id_valido(pedido) else None
            if not e:
                return JSONResponse({"situacao": "erro", "erro": "venceu"}, status_code=404)
            if e["sessao"]:
                banco.mudar_entrada(pedido, sessao=None)  # o token sai uma vez só
                conta = banco.conta(e["conta_id"])
                return {"situacao": "entrou", "sessao": e["sessao"], "conta": conta_publica(conta)}
            if e["conta_id"]:
                return JSONResponse({"situacao": "erro", "erro": "usado"}, status_code=410)
            if e["erro"]:
                return {"situacao": "erro", "erro": e["erro"]}
            if e["expira_em"] < time.time():
                return {"situacao": "erro", "erro": "venceu"}
            if time.monotonic() >= fim:
                return {"situacao": "esperando"}
            await asyncio.sleep(1)

    # --- código por e-mail ---------------------------------------------------------------------------
    def mandar_codigo(pedido: str, para: str) -> JSONResponse | None:
        codigo = f"{secrets.randbelow(1_000_000):06d}"
        agora = int(time.time())
        try:
            email.enviar_codigo(para, codigo)  # type: ignore[union-attr]
        except EnvioFalhou as x:
            log.warning("não mandei o código: %s", x)
            return JSONResponse({"erro": "envio", "mensagem": "não consegui mandar o e-mail agora"}, status_code=502)
        banco.mudar_entrada(
            pedido,
            codigo=hash_codigo(pedido, codigo),
            enviado_em=agora,
            codigo_expira_em=agora + VALIDADE_CODIGO_S,
            tentativas=0,
        )
        return None

    @app.post("/v1/entrar/email")
    def entrar_email(corpo: EntrarEmail, request: Request):
        if not email:
            return JSONResponse({"erro": "este servidor não manda e-mail"}, status_code=503)
        endereco = corpo.email.strip().lower()
        if not _EMAIL.match(endereco):
            return JSONResponse({"erro": "email", "mensagem": "esse e-mail não parece certo"}, status_code=400)
        if (r := limitado(request)) is not None:
            return r
        if corpo.pedido and corpo.segredo:
            e = banco.entrada_do_dono(corpo.pedido, corpo.segredo) if id_valido(corpo.pedido) else None
            if e and e["metodo"] == "email" and e["email"] == endereco and not e["conta_id"]:
                espera = (e["enviado_em"] or 0) + REENVIAR_DEPOIS_S - int(time.time())
                if espera > 0:
                    return JSONResponse({"erro": "cedo", "reenviar_em_s": espera}, status_code=429)
                if (falha := mandar_codigo(e["pedido"], endereco)) is not None:
                    return falha
                return {
                    "pedido": e["pedido"],
                    "segredo": corpo.segredo,
                    "reenviar_em_s": REENVIAR_DEPOIS_S,
                    "vale_ate": int(time.time()) + VALIDADE_CODIGO_S,
                }
        pedido, segredo = banco.criar_entrada(
            "email",
            3 * 3600,
            nome=corpo.nome or None,
            email=endereco,
            maquina=corpo.maquina or None,
            sistema=corpo.sistema or None,
        )
        if (falha := mandar_codigo(pedido, endereco)) is not None:
            return falha
        return {
            "pedido": pedido,
            "segredo": segredo,
            "reenviar_em_s": REENVIAR_DEPOIS_S,
            "vale_ate": int(time.time()) + VALIDADE_CODIGO_S,
        }

    @app.post("/v1/entrar/email/conferir")
    def conferir_codigo(corpo: Conferir):
        e = banco.entrada_do_dono(corpo.pedido, corpo.segredo) if id_valido(corpo.pedido) else None
        if not e or e["metodo"] != "email" or e["conta_id"]:
            return JSONResponse({"erro": "pedido", "mensagem": "pedido desconhecido ou já usado"}, status_code=404)
        agora = int(time.time())
        if e["travado_ate"] and e["travado_ate"] > agora:
            return JSONResponse({"erro": "travado", "travado_ate": e["travado_ate"]}, status_code=429)
        if not e["codigo"] or (e["codigo_expira_em"] or 0) < agora:
            return JSONResponse({"erro": "venceu"}, status_code=410)
        codigo = re.sub(r"\D", "", corpo.codigo)
        if not _CODIGO.match(codigo) or not secrets.compare_digest(e["codigo"], hash_codigo(e["pedido"], codigo)):
            tentativas = (e["tentativas"] or 0) + 1
            if tentativas >= TENTATIVAS_CODIGO:
                banco.mudar_entrada(e["pedido"], tentativas=0, travado_ate=agora + TRAVA_CODIGO_S)
                return JSONResponse({"erro": "travado", "travado_ate": agora + TRAVA_CODIGO_S}, status_code=429)
            banco.mudar_entrada(e["pedido"], tentativas=tentativas)
            return JSONResponse({"erro": "nao_confere", "restam": TENTATIVAS_CODIGO - tentativas}, status_code=400)
        conta = banco.achar_ou_criar_conta(
            email=e["email"],
            nome=(e["nome"] or e["email"].split("@")[0])[:80],
            metodo="email",
            maquina=e["maquina"],
            sistema=e["sistema"],
            admin=admin(e["email"]),
        )
        sessao = entrou(e["pedido"], conta, e["maquina"])
        banco.mudar_entrada(e["pedido"], sessao=None, codigo=None)
        return {"situacao": "entrou", "sessao": sessao, "conta": conta_publica(conta)}

    # --- a conta da sessão ----------------------------------------------------------------------------
    @app.get("/v1/conta")
    def minha_conta(authorization: str | None = Header(default=None)):
        conta = da_sessao(authorization)
        if not conta:
            return JSONResponse({"erro": "sessão inválida"}, status_code=401)
        return {"conta": conta_publica(conta), "servidor": urlsplit(cfg.url_publica).hostname}

    @app.post("/v1/conta/sair")
    def sair(authorization: str | None = Header(default=None)):
        if authorization and authorization.startswith("Bearer "):
            banco.encerrar_sessao(authorization[7:].strip())
        return {"ok": True}

    # --- pedidos de acesso (só quem cuida do servidor) -------------------------------------------------
    def do_admin(authorization: str | None) -> dict | JSONResponse:
        conta = da_sessao(authorization)
        if not conta:
            return JSONResponse({"erro": "sessão inválida"}, status_code=401)
        if not (conta.get("admin") and conta.get("situacao") == "aprovada" and admin(conta.get("email"))):
            return JSONResponse({"erro": "só quem cuida do servidor"}, status_code=403)
        return conta

    @app.get("/v1/pedidos")
    def pedidos(authorization: str | None = Header(default=None)):
        eu = do_admin(authorization)
        if isinstance(eu, JSONResponse):
            return eu
        lista: dict[str, list[dict]] = {"esperando": [], "aprovada": [], "recusada": []}
        for c in banco.pedidos():
            item: dict[str, Any] = {
                **conta_publica(c),
                "maquina": c["pedido_maquina"],
                "sistema": c["pedido_sistema"],
                "pcs": c["pcs"],
                "celulares": c["celulares"],
                "visto_em": c["visto_em"] or None,
                "voce": c["id"] == eu["id"],
            }
            lista.setdefault(item["situacao"], []).append(item)
        lista["esperando"].sort(key=lambda x: x["pedido_em"] or 0, reverse=True)
        return {
            "servidor": urlsplit(cfg.url_publica).hostname,
            "esperando": lista["esperando"],
            "com_acesso": lista["aprovada"],
            "nao_aprovados": lista["recusada"],
        }

    async def responder(conta_id: str, authorization: str | None, situacao: str, mensagem: str = ""):
        eu = do_admin(authorization)
        if isinstance(eu, JSONResponse):
            return eu
        if conta_id == eu["id"]:
            return JSONResponse({"erro": "a sua própria conta não muda por aqui"}, status_code=400)
        if not id_valido(conta_id) or not banco.responder_pedido(conta_id, situacao, mensagem.strip() or None):
            return JSONResponse({"erro": "conta desconhecida"}, status_code=404)
        if situacao == "recusada":
            await ao_tirar(conta_id)
        return {"conta": conta_publica(banco.conta(conta_id))}

    @app.post("/v1/pedidos/{conta_id}/aprovar")
    async def aprovar(conta_id: str, authorization: str | None = Header(default=None)):
        return await responder(conta_id, authorization, "aprovada")

    @app.post("/v1/pedidos/{conta_id}/recusar")
    async def recusar(conta_id: str, corpo: Recusar, authorization: str | None = Header(default=None)):
        return await responder(conta_id, authorization, "recusada", corpo.mensagem)

    @app.post("/v1/pedidos/{conta_id}/tirar")
    async def tirar(conta_id: str, authorization: str | None = Header(default=None)):
        return await responder(conta_id, authorization, "recusada")
