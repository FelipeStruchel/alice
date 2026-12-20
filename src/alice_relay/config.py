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
    # "convite": só entra quem recebeu um convite (alice-relay convite). "aberto": qualquer nó cria conta.
    cadastro: str = "convite"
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
    # Pasta com as páginas públicas (index.html, privacidade.html, termos.html e arquivos/). Vazio: sem páginas,
    # e "/" responde 404. Na imagem Docker as do repositório ficam em /app/site.
    site: str = ""
    # Pasta com o build das telas e o manifesto assinado (alice-telas montar). O relay confere a assinatura e os
    # hashes antes de servir, em /telas/; o app de PC confere de novo. Vazio: /telas/ responde 404.
    telas: str = ""
    # Chaves públicas a mais em que o relay confia para as telas (as oficiais vêm em alice.telas.CHAVES).
    telas_chaves: list[str] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.url_publica = normalizar_relay(self.url_publica)
        if self.cadastro not in ("convite", "aberto"):
            raise ValueError('cadastro deve ser "convite" ou "aberto"')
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
