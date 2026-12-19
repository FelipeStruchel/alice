"""OAuth do Google para app instalado: a pessoa escolhe a conta no site do Google e aceita.

Fluxo (RFC 8252): a Alice abre um servidor só em 127.0.0.1, numa porta livre, e manda o navegador
para a página de consentimento do Google com PKCE (S256) e um ``state`` aleatório. O Google devolve
o código para esse endereço local; a troca pelo token acontece aqui, no PC. Nenhuma chave de API,
nenhuma senha passa pela Alice, e o token nunca sai do PC: o refresh token vai para o cofre.
"""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from html import escape
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx

from .config import ESCOPO, SEGREDO_CLIENTE, SEGREDO_TOKEN, Estado, agora_iso
from .guarda import Guarda

URL_AUTORIZAR = "https://accounts.google.com/o/oauth2/v2/auth"
URL_TOKEN = "https://oauth2.googleapis.com/token"  # noqa: S105 (endereço, não senha)
URL_REVOGAR = "https://oauth2.googleapis.com/revoke"


class ErroAgenda(RuntimeError):
    codigo = "erro"


class NaoConfigurado(ErroAgenda):
    codigo = "nao_configurado"


class NaoConectado(ErroAgenda):
    codigo = "nao_conectado"


class AcessoRecusado(ErroAgenda):
    """O Google não aceita mais o acesso (removido pela pessoa, senha trocada, token vencido)."""

    codigo = "precisa_conectar_de_novo"


class ConexaoFalhou(ErroAgenda):
    codigo = "conexao_falhou"


# --- cliente OAuth (registrado uma vez pelo dono do app) -----------------------------------------


@dataclass(frozen=True)
class ClienteOAuth:
    client_id: str
    client_secret: str


def ler_json_do_google(texto: str) -> ClienteOAuth:
    """Lê o JSON que o Google Cloud baixa para um cliente do tipo "App para computador"."""
    try:
        d = json.loads(texto)
    except json.JSONDecodeError as e:
        raise NaoConfigurado("o arquivo não é o JSON do cliente OAuth do Google") from e
    if "web" in d and "installed" not in d:
        raise NaoConfigurado(
            'este cliente é do tipo "Aplicativo da Web"; crie um do tipo "App para computador" '
            "(ver docs/google-agenda.md)"
        )
    c = d.get("installed") or {}
    if not c.get("client_id") or not c.get("client_secret"):
        raise NaoConfigurado("faltam client_id ou client_secret no JSON do Google")
    return ClienteOAuth(c["client_id"], c["client_secret"])


def registrar_cliente(cliente: ClienteOAuth, guarda: Guarda, pasta: Path) -> None:
    guarda.gravar(SEGREDO_CLIENTE, cliente.client_secret, "Segredo do cliente OAuth da Alice no Google Cloud")
    est = Estado.ler(pasta)
    est.client_id = cliente.client_id
    est.gravar(pasta)


def carregar_cliente(guarda: Guarda, pasta: Path) -> ClienteOAuth:
    est = Estado.ler(pasta)
    segredo = guarda.ler(SEGREDO_CLIENTE)
    if not est.client_id or not segredo:
        raise NaoConfigurado("o cliente OAuth do Google ainda não foi registrado (alice-agenda registrar-cliente)")
    return ClienteOAuth(est.client_id, segredo)


# --- PKCE -----------------------------------------------------------------------------------------


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def par_pkce() -> tuple[str, str]:
    verificador = _b64(secrets.token_bytes(48))
    desafio = _b64(hashlib.sha256(verificador.encode()).digest())
    return verificador, desafio


def url_autorizacao(cliente: ClienteOAuth, redirect_uri: str, state: str, desafio: str) -> str:
    return (
        URL_AUTORIZAR
        + "?"
        + urlencode(
            {
                "client_id": cliente.client_id,
                "redirect_uri": redirect_uri,
                "response_type": "code",
                "scope": ESCOPO,
                "state": state,
                "code_challenge": desafio,
                "code_challenge_method": "S256",
                "access_type": "offline",  # para vir o refresh token
                "prompt": "consent",  # garante um refresh token novo a cada conexão
            }
        )
    )


# --- tokens ----------------------------------------------------------------------------------------


def _post_token(http: httpx.Client, dados: dict[str, str]) -> dict:
    try:
        r = http.post(URL_TOKEN, data=dados, timeout=20)
    except httpx.HTTPError as e:
        raise ConexaoFalhou(f"não consegui falar com o Google ({type(e).__name__})") from e
    try:
        corpo = r.json()
    except ValueError:
        corpo = {}
    if r.status_code >= 400:
        erro = corpo.get("error", "")
        if erro == "invalid_grant":
            raise AcessoRecusado("o Google não aceitou mais o acesso; conecte de novo")
        raise ConexaoFalhou(f"o Google recusou o pedido de token ({r.status_code} {erro})".strip())
    return corpo


class Tokens:
    """Entrega um access token válido, renovando com o refresh token do cofre quando precisa.

    O access token só vive na memória deste processo; o refresh token só sai do cofre aqui.
    """

    def __init__(self, guarda: Guarda, pasta: Path, http: httpx.Client, relogio: Callable[[], float] = time.time):
        self._guarda, self._pasta, self._http, self._relogio = guarda, pasta, http, relogio
        self._token: str | None = None
        self._vence = 0.0
        self._lock = threading.Lock()

    def access_token(self, *, forcar: bool = False) -> str:
        with self._lock:
            if self._token and not forcar and self._relogio() < self._vence - 60:
                return self._token
            refresh = self._guarda.ler(SEGREDO_TOKEN)
            if not refresh:
                raise NaoConectado("o Google Agenda não está conectado")
            cliente = carregar_cliente(self._guarda, self._pasta)
            try:
                corpo = _post_token(
                    self._http,
                    {
                        "grant_type": "refresh_token",
                        "refresh_token": refresh,
                        "client_id": cliente.client_id,
                        "client_secret": cliente.client_secret,
                    },
                )
            except AcessoRecusado as e:
                est = Estado.ler(self._pasta)
                est.precisa_reconectar, est.motivo = True, str(e)
                est.gravar(self._pasta)
                raise
            self._token = corpo["access_token"]
            self._vence = self._relogio() + float(corpo.get("expires_in", 3600))
            return self._token

    def esquecer(self) -> None:
        with self._lock:
            self._token, self._vence = None, 0.0


def revogar(guarda: Guarda, pasta: Path, http: httpx.Client) -> bool:
    """Desconecta: avisa o Google (melhor esforço) e apaga o token do cofre. True se o Google confirmou."""
    refresh = guarda.ler(SEGREDO_TOKEN)
    confirmou = False
    if refresh:
        try:
            r = http.post(URL_REVOGAR, data={"token": refresh}, timeout=20)
            confirmou = r.status_code == 200
        except httpx.HTTPError:
            confirmou = False
    guarda.apagar(SEGREDO_TOKEN)
    est = Estado.ler(pasta)
    est.conta, est.conectado_em, est.precisa_reconectar, est.motivo = "", "", False, ""
    est.gravar(pasta)
    return confirmou


# --- o fluxo de conexão ---------------------------------------------------------------------------

_PAGINA = """<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Alice</title>
<body style="font-family:system-ui,sans-serif;background:#F4F4FA;color:#1B1F3B;display:grid;place-items:center;
min-height:90vh;margin:0"><main style="max-width:440px;padding:32px;text-align:center">
<h1 style="font-weight:500">{titulo}</h1><p style="font-size:17px;line-height:1.5">{texto}</p></main></body></html>"""


@dataclass
class Resultado:
    ok: bool
    conta: str = ""
    erro: str = ""


class FluxoConexao:
    """Uma tentativa de conectar. ``iniciar()`` devolve a URL do Google; ``esperar()`` bloqueia até a volta.

    Serve ao CLI e, depois, à tela do app (o PC abre o navegador local; a volta é sempre em 127.0.0.1).
    """

    def __init__(
        self,
        guarda: Guarda,
        pasta: Path,
        http: httpx.Client,
        *,
        descobrir_conta: Callable[[str], str] | None = None,
        validade_s: float = 600,
    ):
        self._guarda, self._pasta, self._http = guarda, pasta, http
        self._descobrir_conta = descobrir_conta
        self._validade = validade_s
        self._state = secrets.token_urlsafe(24)
        self._verificador, self._desafio = par_pkce()
        self._fim = threading.Event()
        self.resultado: Resultado | None = None
        self._srv: HTTPServer | None = None
        self.redirect_uri = ""

    def iniciar(self, porta: int = 0) -> str:
        cliente = carregar_cliente(self._guarda, self._pasta)
        fluxo = self

        class Retorno(BaseHTTPRequestHandler):
            def do_GET(self) -> None:  # noqa: N802 (nome exigido pelo http.server)
                partes = urlsplit(self.path)
                if partes.path != "/":
                    self.send_response(404)
                    self.end_headers()
                    return
                titulo, texto = fluxo._receber(cliente, parse_qs(partes.query))
                corpo = _PAGINA.format(titulo=escape(titulo), texto=escape(texto)).encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(corpo)))
                self.end_headers()
                self.wfile.write(corpo)

            def log_message(self, *args: object) -> None:  # o código nunca vai para o log
                return

        # Só a interface local: nada de fora do PC alcança este servidor.
        self._srv = HTTPServer(("127.0.0.1", porta), Retorno)
        self.redirect_uri = f"http://127.0.0.1:{self._srv.server_address[1]}/"
        threading.Thread(target=self._servir, daemon=True).start()
        return url_autorizacao(cliente, self.redirect_uri, self._state, self._desafio)

    def _servir(self) -> None:
        assert self._srv is not None  # noqa: S101 (só estreita o tipo)
        limite = time.monotonic() + self._validade
        self._srv.timeout = 0.5
        while not self._fim.is_set() and time.monotonic() < limite:
            self._srv.handle_request()
        if not self._fim.is_set():
            self._concluir(Resultado(False, erro="o pedido venceu antes de você aceitar no Google"))
        self._srv.server_close()

    def _concluir(self, r: Resultado) -> None:
        if not self._fim.is_set():
            self.resultado = r
            self._fim.set()

    def cancelar(self) -> None:
        self._concluir(Resultado(False, erro="cancelado"))

    def esperar(self, timeout: float | None = None) -> Resultado:
        self._fim.wait(timeout)
        return self.resultado or Resultado(False, erro="ainda esperando")

    def _receber(self, cliente: ClienteOAuth, q: dict[str, list[str]]) -> tuple[str, str]:
        if self._fim.is_set():
            return "Este pedido já terminou", "Volte para a Alice e tente de novo se precisar."
        if q.get("state", [""])[0] != self._state:  # protege contra uma volta que não é deste pedido
            return "Pedido não reconhecido", "Esta página não veio do pedido que a Alice abriu. Nada foi conectado."
        if "error" in q:
            erro = q["error"][0]
            msg = "você não aceitou no Google" if erro == "access_denied" else f"o Google devolveu {erro}"
            self._concluir(Resultado(False, erro=msg))
            return "Não conectado", "Nada foi conectado. Você pode tentar de novo pela Alice."
        codigo = q.get("code", [""])[0]
        try:
            corpo = _post_token(
                self._http,
                {
                    "grant_type": "authorization_code",
                    "code": codigo,
                    "code_verifier": self._verificador,
                    "redirect_uri": self.redirect_uri,
                    "client_id": cliente.client_id,
                    "client_secret": cliente.client_secret,
                },
            )
            if ESCOPO not in corpo.get("scope", "").split():
                raise ConexaoFalhou("a permissão da agenda não foi marcada na tela do Google")
            if not corpo.get("refresh_token"):
                raise ConexaoFalhou("o Google não devolveu um token de renovação")
        except ErroAgenda as e:
            self._concluir(Resultado(False, erro=str(e)))
            return "Não conectado", f"Não deu certo: {e}. Tente de novo pela Alice."
        self._guarda.gravar(SEGREDO_TOKEN, corpo["refresh_token"], "Acesso da Alice ao seu Google Agenda")
        conta = ""
        if self._descobrir_conta:
            try:
                conta = self._descobrir_conta(corpo["access_token"])
            except Exception:  # a conta só serve para mostrar; não derruba a conexão
                conta = ""
        est = Estado.ler(self._pasta)
        est.conta, est.conectado_em, est.precisa_reconectar, est.motivo = conta, agora_iso(), False, ""
        est.gravar(self._pasta)
        self._concluir(Resultado(True, conta=conta))
        return "Google Agenda conectado", "Pronto. Pode fechar esta aba e voltar para a Alice."
