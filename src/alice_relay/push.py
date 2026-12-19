"""Push pela Expo. O relay nunca sabe o que a notificação diz: o texto vai cifrado para o aparelho, dentro de
``data.alice``, e o próprio celular decifra antes de mostrar (extensão de notificação no iPhone, mensagem de
dados no Android). ``title`` e ``body`` são o texto genérico que aparece se a decifragem falhar."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Protocol

import httpx

log = logging.getLogger("alice_relay.push")


class EnviadorPush(Protocol):
    async def enviar(self, token: str, envelope: dict) -> bool:
        """Devolve False quando o token não vale mais (aparelho desinstalou o app)."""
        ...


def mensagem_expo(token: str, envelope: dict, titulo: str, texto: str) -> dict:
    return {
        "to": token,
        "title": titulo,
        "body": texto,
        "data": {"alice": envelope},
        "mutableContent": True,  # iPhone: deixa a extensão de notificação trocar o texto pelo decifrado
        "priority": "high",
        "sound": "default",
    }


class PushExpo:
    def __init__(self, url: str, titulo: str, texto: str, token_acesso: str | None = None):
        self.url = url
        self.titulo = titulo
        self.texto = texto
        cab = {"Accept": "application/json", "Content-Type": "application/json"}
        if token_acesso:
            cab["Authorization"] = f"Bearer {token_acesso}"
        self._cliente = httpx.AsyncClient(timeout=10, headers=cab)

    async def enviar(self, token: str, envelope: dict) -> bool:
        try:
            r = await self._cliente.post(self.url, json=[mensagem_expo(token, envelope, self.titulo, self.texto)])
            dados = r.json().get("data", [{}])[0]
        except (httpx.HTTPError, ValueError, IndexError, AttributeError):
            log.warning("push: a Expo não respondeu direito")
            return True
        if dados.get("status") == "error":
            erro = (dados.get("details") or {}).get("error")
            log.info("push recusada pela Expo: %s", erro)
            return erro != "DeviceNotRegistered"
        return True

    async def fechar(self) -> None:
        await self._cliente.aclose()


@dataclass
class PushFalso:
    """Para testes: guarda o que seria enviado."""

    enviados: list[tuple[str, dict]] = field(default_factory=list)
    tokens_mortos: set[str] = field(default_factory=set)

    async def enviar(self, token: str, envelope: dict) -> bool:
        self.enviados.append((token, envelope))
        return token not in self.tokens_mortos
