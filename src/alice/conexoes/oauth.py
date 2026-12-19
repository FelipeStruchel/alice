"""Login OAuth para app instalado: a pessoa escolhe a conta no site do serviço e aceita.

Fluxo (RFC 8252): a Alice abre um servidor só em 127.0.0.1, numa porta livre, e manda o navegador para a
página de consentimento do provedor com PKCE (S256) e um ``state`` aleatório. O provedor devolve o código
para esse endereço local e a troca pelo token acontece no PC. Nenhuma chave de API, nenhuma senha passa pela
Alice, e o refresh token só sai do PC para o próprio provedor.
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
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx

from .erros import AcessoRecusado, ConexaoFalhou, ErroConexao, NaoConfigurado
from .provedores import Provedor


@dataclass(frozen=True)
class ClienteOAuth:
    """O app da Alice registrado no provedor (uma vez, pelo dono). Identifica o app, não a pessoa."""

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
            'este cliente é do tipo "Aplicativo da Web"; crie um do tipo "App para computador" (ver docs/conectores.md)'
        )
    c = d.get("installed") or {}
    if not c.get("client_id") or not c.get("client_secret"):
        raise NaoConfigurado("faltam client_id ou client_secret no JSON do Google")
    return ClienteOAuth(c["client_id"], c["client_secret"])


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def par_pkce() -> tuple[str, str]:
    verificador = _b64(secrets.token_bytes(48))
    return verificador, _b64(hashlib.sha256(verificador.encode()).digest())


def url_autorizacao(
    p: Provedor, cliente: ClienteOAuth, redirect_uri: str, escopos: list[str], state: str, desafio: str
) -> str:
    q = {
        "client_id": cliente.client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": " ".join(escopos),
        "state": state,
        "code_challenge": desafio,
        "code_challenge_method": "S256",
        **p.extras_autorizar,
    }
    return p.url_autorizar + "?" + urlencode(q)


def post_token(http: httpx.Client, p: Provedor, dados: dict[str, str]) -> dict:
    try:
        r = http.post(p.url_token, data=dados, timeout=20)
    except httpx.HTTPError as e:
        raise ConexaoFalhou(f"não consegui falar com o {p.titulo} ({type(e).__name__})") from e
    try:
        corpo = r.json()
    except ValueError:
        corpo = {}
    if r.status_code >= 400:
        erro = corpo.get("error", "")
        if erro == "invalid_grant":
            raise AcessoRecusado(f"o {p.titulo} não aceitou mais o acesso; conecte de novo")
        raise ConexaoFalhou(f"o {p.titulo} recusou o pedido de token ({r.status_code} {erro})".strip())
    return corpo


_PAGINA = """<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Alice</title>
<body style="font-family:system-ui,sans-serif;background:#F4F4FA;color:#1B1F3B;display:grid;place-items:center;
min-height:90vh;margin:0"><main style="max-width:440px;padding:32px;text-align:center">
<h1 style="font-weight:500">{titulo}</h1><p style="font-size:17px;line-height:1.5">{texto}</p></main></body></html>"""


@dataclass
class Resultado:
    ok: bool
    conta: str = ""
    erro: str = ""
    escopos: tuple[str, ...] = ()


# Ao voltar bem: recebe (refresh_token, access_token, escopos concedidos) e devolve a conta para mostrar.
AoConectar = Callable[[str, str, list[str]], str]


class FluxoConexao:
    """Uma tentativa de conectar. ``iniciar()`` devolve a URL do provedor; ``esperar()`` bloqueia até a volta.

    Serve ao CLI e à tela do PC: o PC abre o navegador local e a volta é sempre em 127.0.0.1.
    """

    def __init__(
        self,
        provedor: Provedor,
        cliente: ClienteOAuth,
        escopos: list[str],
        http: httpx.Client,
        ao_conectar: AoConectar,
        *,
        validade_s: float = 600,
    ):
        self.provedor, self._cliente, self.escopos, self._http = provedor, cliente, escopos, http
        self._ao_conectar = ao_conectar
        self._validade = validade_s
        self._state = secrets.token_urlsafe(24)
        self._verificador, self._desafio = par_pkce()
        self._fim = threading.Event()
        self.resultado: Resultado | None = None
        self._srv: HTTPServer | None = None
        self.redirect_uri = ""

    def iniciar(self, porta: int = 0) -> str:
        fluxo = self

        class Retorno(BaseHTTPRequestHandler):
            def do_GET(self) -> None:  # noqa: N802 (nome exigido pelo http.server)
                partes = urlsplit(self.path)
                if partes.path != "/":
                    self.send_response(404)
                    self.end_headers()
                    return
                titulo, texto = fluxo._receber(parse_qs(partes.query))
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
        return url_autorizacao(
            self.provedor, self._cliente, self.redirect_uri, self.escopos, self._state, self._desafio
        )

    def _servir(self) -> None:
        assert self._srv is not None  # noqa: S101 (só estreita o tipo)
        limite = time.monotonic() + self._validade
        self._srv.timeout = 0.5
        while not self._fim.is_set() and time.monotonic() < limite:
            self._srv.handle_request()
        if not self._fim.is_set():
            self._concluir(Resultado(False, erro=f"o pedido venceu antes de você aceitar no {self.provedor.titulo}"))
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

    def _receber(self, q: dict[str, list[str]]) -> tuple[str, str]:
        titulo_servico = self.provedor.titulo
        if self._fim.is_set():
            return "Este pedido já terminou", "Volte para a Alice e tente de novo se precisar."
        if q.get("state", [""])[0] != self._state:  # protege contra uma volta que não é deste pedido
            return "Pedido não reconhecido", "Esta página não veio do pedido que a Alice abriu. Nada foi conectado."
        if "error" in q:
            erro = q["error"][0]
            msg = f"você não aceitou no {titulo_servico}" if erro == "access_denied" else f"o serviço devolveu {erro}"
            self._concluir(Resultado(False, erro=msg))
            return "Não conectado", "Nada foi conectado. Você pode tentar de novo pela Alice."
        try:
            corpo = post_token(
                self._http,
                self.provedor,
                {
                    "grant_type": "authorization_code",
                    "code": q.get("code", [""])[0],
                    "code_verifier": self._verificador,
                    "redirect_uri": self.redirect_uri,
                    "client_id": self._cliente.client_id,
                    "client_secret": self._cliente.client_secret,
                },
            )
            concedidos = corpo.get("scope", "").split()
            faltam = [e for e in self.escopos if e not in concedidos]
            if faltam:
                raise ConexaoFalhou("uma permissão pedida não foi marcada na tela de consentimento")
            if not corpo.get("refresh_token"):
                raise ConexaoFalhou(f"o {titulo_servico} não devolveu um token de renovação")
            conta = self._ao_conectar(corpo["refresh_token"], corpo["access_token"], concedidos)
        except ErroConexao as e:
            self._concluir(Resultado(False, erro=str(e)))
            return "Não conectado", f"Não deu certo: {e}. Tente de novo pela Alice."
        self._concluir(Resultado(True, conta=conta, escopos=tuple(concedidos)))
        return "Conectado", "Pronto. Pode fechar esta aba e voltar para a Alice."
