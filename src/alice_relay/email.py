"""Envio do código de entrar por e-mail, trocável pela configuração (pedido do Felipe em 21/12/2026).

Cada jeito de mandar é um :class:`Enviador` com um só método. O relay escolhe pelo ``email_jeito`` do
``relay.toml``: ``smtp`` (no beta, um Gmail normal com senha de app; serve qualquer servidor SMTP com STARTTLS ou
TLS direto), ``resend`` (a API do Resend) ou vazio, que deixa o e-mail desligado (só entra quem usa o Google).
Senhas e chaves ficam em arquivos 0600, nunca no próprio ``relay.toml``. Nada aqui é de uma conta específica.
"""

from __future__ import annotations

import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, make_msgid, parseaddr
from pathlib import Path
from typing import Protocol

ASSUNTO = "Seu código da Alice: {codigo}"
TEXTO = """Use este código para entrar na Alice:

{codigo}

Ele vale por 10 minutos e serve uma vez só.

Se não foi você que pediu, pode ignorar este e-mail: sem o código, ninguém entra na sua conta.
"""
HTML = """<!doctype html><html lang="pt-BR"><body style="margin:0;padding:24px;background:#fff;\
font-family:Arial,Helvetica,sans-serif;color:#1B1F3B">
<p style="font-family:Georgia,serif;font-style:italic;font-size:24px;margin:0 0 16px">alice</p>
<p style="font-size:16px;margin:0 0 12px">Use este código para entrar na Alice:</p>
<p style="font-size:34px;letter-spacing:.18em;font-weight:bold;margin:0 0 12px">{codigo}</p>
<p style="font-size:16px;margin:0 0 12px">Ele vale por 10 minutos e serve uma vez só.</p>
<p style="font-size:16px;margin:0;color:#565B7D">Se não foi você que pediu, pode ignorar este e-mail: sem o código, \
ninguém entra na sua conta.</p>
</body></html>"""


class EnvioFalhou(RuntimeError):
    """Não deu para mandar agora (servidor fora, senha errada, limite do provedor). A mensagem vai para o log."""


class Enviador(Protocol):
    def enviar_codigo(self, para: str, codigo: str) -> None: ...


def _ler_segredo(arquivo: str) -> str:
    if not arquivo:
        raise ValueError("falta o arquivo da senha ou da chave do envio de e-mail")
    return Path(arquivo).read_text(encoding="utf-8").strip()


def _mensagem(remetente: str, para: str, codigo: str) -> EmailMessage:
    m = EmailMessage()
    nome, endereco = parseaddr(remetente)
    m["From"] = formataddr((nome or "Alice", endereco))
    m["To"] = para
    m["Subject"] = ASSUNTO.format(codigo=codigo)
    m["Message-ID"] = make_msgid(domain=endereco.rpartition("@")[2] or None)
    m.set_content(TEXTO.format(codigo=codigo))
    m.add_alternative(HTML.format(codigo=codigo), subtype="html")
    return m


class EnviadorSmtp:
    """SMTP com STARTTLS (porta 587) ou TLS direto (465). Com o Gmail: smtp.gmail.com, a conta e uma senha de app."""

    def __init__(self, servidor: str, porta: int, usuario: str, senha_arquivo: str, remetente: str):
        self.servidor, self.porta, self.usuario = servidor, porta, usuario
        self.senha_arquivo = senha_arquivo
        self.remetente = remetente or usuario

    def enviar_codigo(self, para: str, codigo: str) -> None:
        msg = _mensagem(self.remetente, para, codigo)
        contexto = ssl.create_default_context()
        try:
            if self.porta == 465:
                with smtplib.SMTP_SSL(self.servidor, self.porta, context=contexto, timeout=20) as s:
                    s.login(self.usuario, _ler_segredo(self.senha_arquivo))
                    s.send_message(msg)
            else:
                with smtplib.SMTP(self.servidor, self.porta, timeout=20) as s:
                    s.starttls(context=contexto)
                    s.login(self.usuario, _ler_segredo(self.senha_arquivo))
                    s.send_message(msg)
        except (OSError, smtplib.SMTPException, ValueError) as e:
            raise EnvioFalhou(f"SMTP {self.servidor}: {type(e).__name__}: {e}") from e


class EnviadorResend:
    """A API do Resend (https://resend.com), com a chave num arquivo."""

    URL = "https://api.resend.com/emails"

    def __init__(self, chave_arquivo: str, remetente: str):
        self.chave_arquivo, self.remetente = chave_arquivo, remetente

    def enviar_codigo(self, para: str, codigo: str) -> None:
        import httpx

        try:
            r = httpx.post(
                self.URL,
                headers={"Authorization": f"Bearer {_ler_segredo(self.chave_arquivo)}"},
                json={
                    "from": self.remetente,
                    "to": [para],
                    "subject": ASSUNTO.format(codigo=codigo),
                    "text": TEXTO.format(codigo=codigo),
                    "html": HTML.format(codigo=codigo),
                },
                timeout=20,
            )
        except (httpx.HTTPError, ValueError, OSError) as e:
            raise EnvioFalhou(f"Resend: {type(e).__name__}: {e}") from e
        if r.status_code >= 300:
            raise EnvioFalhou(f"Resend respondeu {r.status_code}")


class EnviadorFalso:
    """Para os testes: guarda o que mandaria."""

    def __init__(self, falhar: bool = False):
        self.enviados: list[tuple[str, str]] = []
        self.falhar = falhar

    def enviar_codigo(self, para: str, codigo: str) -> None:
        if self.falhar:
            raise EnvioFalhou("teste")
        self.enviados.append((para, codigo))


def do_config(cfg) -> Enviador | None:  # noqa: ANN001 (Config do relay)
    """O enviador que o relay.toml pede, ou None quando o e-mail está desligado."""
    if cfg.email_jeito == "smtp":
        return EnviadorSmtp(
            cfg.email_smtp_servidor,
            cfg.email_smtp_porta,
            cfg.email_smtp_usuario,
            cfg.email_smtp_senha_arquivo,
            cfg.email_remetente,
        )
    if cfg.email_jeito == "resend":
        return EnviadorResend(cfg.email_resend_chave_arquivo, cfg.email_remetente)
    return None
