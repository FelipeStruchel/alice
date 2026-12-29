"""Configuração do relay: um único arquivo TOML (veja ``deploy/relay.toml``)."""

from __future__ import annotations

import tomllib
from dataclasses import dataclass, field
from pathlib import Path

from alice_ponte.identidade import normalizar_relay


@dataclass
class Config:
    # Endereço público por onde nós e aparelhos chegam (https://...). Entra no que eles assinam ao entrar.
    url_publica: str = "http://127.0.0.1:8770"
    endereco: str = "127.0.0.1"
    porta: int = 8770
    banco: str = "relay.db"
    # "conta": o PC entra com uma conta (Google ou código por e-mail) aprovada por quem cuida do servidor; um
    # convite antigo (alice-relay convite) ainda vale. "convite": só com convite. "aberto": qualquer nó cria conta.
    cadastro: str = "conta"
    # Quem cuida do servidor: as contas com estes e-mails entram aprovadas e veem os pedidos de acesso.
    administradores: list[str] = field(default_factory=list)
    # Entrar com o Google: o cliente OAuth "Aplicativo da Web" registrado no Google Cloud, com o endereço de
    # retorno <url_publica>/v1/entrar/google/volta. O segredo fica num arquivo 0600. Vazio: sem o botão do Google.
    google_client_id: str = ""
    google_client_secret_arquivo: str = ""
    # Código de entrar por e-mail (alice_relay/email.py): "smtp", "resend" ou vazio (desligado).
    email_jeito: str = ""
    email_remetente: str = ""  # "Alice <alice@exemplo.com>"; no SMTP, vazio usa o usuário
    email_smtp_servidor: str = "smtp.gmail.com"
    email_smtp_porta: int = 587
    email_smtp_usuario: str = ""
    email_smtp_senha_arquivo: str = ""  # no Gmail, uma senha de app (pede a verificação em duas etapas)
    email_resend_chave_arquivo: str = ""
    fila_segundos: int = 600  # quanto tempo um envelope espera o destino voltar
    fila_max_por_destino: int = 200
    pareamento_segundos: int = 600
    tentativas_pareamento_por_ip: int = 10  # códigos errados por IP a cada pareamento_segundos
    expo_url: str = "https://exp.host/--/api/v2/push/send"
    expo_token_arquivo: str = ""  # token de acesso da Expo (opcional), em arquivo 0600
    push_titulo: str = "Alice"
    push_texto: str = "Nova mensagem"  # o que aparece se o celular não conseguir decifrar
    # Atrás de um proxy reverso (Caddy, nginx), confie no X-Forwarded-For só vindo dele.
    ips_do_proxy: list[str] = field(default_factory=lambda: ["127.0.0.1"])
    # Por quantos dias o relay guarda os registros de acesso (IP, horário e endereço pedido). Depois são apagados.
    registros_dias: int = 90
    # Pasta com as páginas públicas (index.html, privacidade.html, termos.html, arquivos/ e, opcional, baixar.html).
    # Vazio: sem páginas, e "/" responde 404. Na imagem Docker as do repositório ficam em /app/site.
    site: str = ""
    # Pasta com os instaladores do app de PC e os latest*.yml de um release pc-vX.Y.Z (atualizar-downloads.sh), servida
    # em /download/. As páginas leem dali a versão, a data e o tamanho. Vazio: /download/ responde 404 e o site diz que
    # o instalador ainda não saiu.
    downloads: str = ""
    # Pasta com o build das telas e o manifesto assinado (alice-telas montar). O relay confere a assinatura e os
    # hashes antes de servir, em /telas/; o app de PC confere de novo. Vazio: /telas/ responde 404.
    telas: str = ""
    # Chaves públicas a mais em que o relay confia para as telas (as oficiais vêm em alice.telas.CHAVES).
    telas_chaves: list[str] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.url_publica = normalizar_relay(self.url_publica)
        if self.cadastro not in ("conta", "convite", "aberto"):
            raise ValueError('cadastro deve ser "conta", "convite" ou "aberto"')
        if self.email_jeito not in ("", "smtp", "resend"):
            raise ValueError('email_jeito deve ser "smtp", "resend" ou vazio')
        self.administradores = [e.strip().lower() for e in self.administradores if e.strip()]
        if self.registros_dias < 1:
            raise ValueError("registros_dias deve ser pelo menos 1")

    @classmethod
    def ler(cls, arquivo: str | Path) -> Config:
        dados = tomllib.loads(Path(arquivo).read_text(encoding="utf-8"))
        conhecidos = set(cls.__dataclass_fields__)
        desconhecidos = set(dados) - conhecidos
        if desconhecidos:
            raise ValueError(f"campos desconhecidos em {arquivo}: {', '.join(sorted(desconhecidos))}")
        return cls(**dados)

    def token_expo(self) -> str | None:
        if not self.expo_token_arquivo:
            return None
        return Path(self.expo_token_arquivo).expanduser().read_text(encoding="utf-8").strip() or None
