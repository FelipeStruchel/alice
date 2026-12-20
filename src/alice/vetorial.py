"""Serviço de embedding e rerank: interface, cliente HTTP e um falso determinístico para testes.

O serviço roda na GPU do PC (fora deste repositório) e expõe:
  POST /embed   {"textos": [...], "tipo": "documento"}       -> {"vetores": [[...], ...]}
  POST /rerank  {"pergunta": "...", "passagens": [...]}       -> {"notas": [0..1, ...]}
  GET  /saude                                                 -> 200 quando está de pé
sempre com `Authorization: Bearer <token>`, token lido de um arquivo com modo 600.

A instrução da consulta (o que faz a busca entender que é uma pergunta sobre a vida do usuário)
é aplicada aqui, no formato do Qwen3-Embedding ("Instruct: ...\\nQuery:..."), e mandada como
"documento" para o serviço não pôr a dele por cima. Assim ela é configurável sem mexer no serviço.

Configuração (variáveis de ambiente):
  ALICE_SERVICO_URL            base do serviço (padrão: http://127.0.0.1:8765)
  ALICE_SERVICO_TOKEN_ARQUIVO  arquivo do token (modo 600; recusado se outros puderem ler)
  ALICE_EMBED_MODO             api | off   (padrão: api se houver token ou URL configurados, senão off)
  ALICE_RERANK_MODO            api | off   (mesmo padrão)
A alice-api usa a porta 8766, para não brigar com o serviço na 8765.
  ALICE_INSTRUCAO_CONSULTA     texto da instrução (padrão: INSTRUCAO_PADRAO)
  ALICE_EMBED_MODELO           rótulo do modelo; trocar refaz os vetores (são derivação do log)
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import unicodedata
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Protocol

from alice_sistema import arquivos

INSTRUCAO_PADRAO = (
    "Dada uma pergunta ou mensagem do usuário, recupere as lembranças de conversas passadas "
    "com ele que ajudam a responder"
)
MODELO_PADRAO = "Qwen3-Embedding-0.6B"
URL_PADRAO = "http://127.0.0.1:8765"


class ErroServico(RuntimeError):
    """Falha do serviço. A mensagem nunca carrega o token."""


def formatar_consulta(consulta: str, instrucao: str) -> str:
    """Formato de consulta do Qwen3-Embedding: a instrução vai só na consulta, nunca nos documentos."""
    return f"Instruct: {instrucao}\nQuery:{consulta}"


class ServicoVetorial(Protocol):
    modelo: str
    rerank_ligado: bool

    def embed_documentos(self, textos: list[str]) -> list[list[float]]: ...

    def embed_consulta(self, consulta: str) -> list[float]: ...

    def rerank(self, pergunta: str, passagens: list[str]) -> list[float]:
        """Uma nota por passagem, na mesma ordem (quanto maior, mais relevante)."""

    def saude(self) -> bool: ...


@dataclass(frozen=True)
class Config:
    url: str | None
    token_arquivo: str | None
    embed: bool
    rerank: bool
    instrucao: str
    modelo: str


def _modo(env: Mapping[str, str], var: str, configurado: bool) -> bool:
    bruto = (env.get(var) or "").strip().lower()
    if not bruto:
        return configurado
    if bruto not in ("api", "off"):
        raise ErroServico(f"{var}={bruto!r} inválido; use api ou off")
    return bruto == "api"


def ler_config(env: Mapping[str, str] | None = None) -> Config:
    env = os.environ if env is None else env
    url_explicita = (env.get("ALICE_SERVICO_URL") or "").strip() or None
    token = (env.get("ALICE_SERVICO_TOKEN_ARQUIVO") or "").strip() or None
    # Sem nada configurado, fica desligado (não fica tentando um serviço que pode nem existir).
    # Com o token ou a URL configurados, liga; a URL padrão é a do serviço local na 8765.
    configurado = bool(url_explicita or token)
    if url_explicita and not url_explicita.lower().startswith(("http://", "https://")):
        raise ErroServico("ALICE_SERVICO_URL precisa começar com http:// ou https://")
    return Config(
        url=url_explicita or URL_PADRAO,
        token_arquivo=token,
        embed=_modo(env, "ALICE_EMBED_MODO", configurado),
        rerank=_modo(env, "ALICE_RERANK_MODO", configurado),
        instrucao=(env.get("ALICE_INSTRUCAO_CONSULTA") or "").strip() or INSTRUCAO_PADRAO,
        modelo=(env.get("ALICE_EMBED_MODELO") or "").strip() or MODELO_PADRAO,
    )


def criar_servico(
    env: Mapping[str, str] | None = None, *, ler_segredo: Callable[[str], str | None] | None = None
) -> ServicoVetorial | None:
    """None quando o embedding está desligado: a busca segue só por palavras.

    ``ALICE_BUSCA`` (escrito pelo lançador a partir da escolha em ``~/.alice/pecas.json``, etapa 7b):
    ``pc`` (a peça de busca, pelo formato HTTP acima), ``voyage`` (a API da Voyage, com ``ALICE_VOYAGE_MODELO``
    e ``ALICE_VOYAGE_RERANK``; padrão voyage-4-lite e rerank-3) ou ``palavras``. Sem ela, vale o de antes.
    A chave da Voyage vem do cofre (``chave:voyage``, por ``ler_segredo``) ou dos lugares de ``alice.voyage``.
    """
    env = os.environ if env is None else env
    jeito = (env.get("ALICE_BUSCA") or "").strip().lower()
    if jeito == "palavras":
        return None
    if jeito == "voyage":
        from .voyage import ServicoVoyage, ler_chave_voyage, url_voyage

        chave = (ler_segredo("chave:voyage") if ler_segredo else None) or ler_chave_voyage(env)
        rerank = (env.get("ALICE_VOYAGE_RERANK") or "rerank-3").strip()
        return ServicoVoyage(
            (env.get("ALICE_VOYAGE_MODELO") or "voyage-4-lite").strip(),
            chave=chave,
            modelo_rerank=None if rerank in ("", "off") else rerank,
            url=url_voyage(env),
            timeout=15.0,  # numa conversa, esperar muito é pior que seguir só por palavras
            tentativas=2,
            espera_maxima=5.0,
        )
    if jeito not in ("", "pc"):
        raise ErroServico(f"ALICE_BUSCA={jeito!r} inválido; use pc, voyage ou palavras")
    cfg = ler_config(env)
    if not cfg.embed:
        return None
    return ServicoHTTP(cfg)


class ServicoHTTP:
    """Cliente do serviço na GPU. Timeout curto e uma nova tentativa; depois, ErroServico."""

    def __init__(
        self,
        cfg: Config,
        *,
        timeout_consulta: float = 5.0,
        timeout_lote: float = 60.0,
        lote_embed: int = 32,
        lote_rerank: int = 64,
    ):
        if not cfg.url:
            raise ErroServico("ALICE_SERVICO_URL não configurada")
        self.cfg = cfg
        self.modelo = cfg.modelo
        self.rerank_ligado = cfg.rerank
        self.timeout_consulta, self.timeout_lote = timeout_consulta, timeout_lote
        self.lote_embed, self.lote_rerank = lote_embed, lote_rerank

    def _token(self) -> str:
        caminho = self.cfg.token_arquivo
        if not caminho:
            raise ErroServico("falta ALICE_SERVICO_TOKEN_ARQUIVO: sem token não chamo o serviço")
        try:
            return arquivos.ler_privado(caminho, nome="arquivo de token").strip()
        except arquivos.ArquivoAberto as e:
            raise ErroServico(str(e)) from None
        except OSError:
            raise ErroServico("arquivo de token não encontrado (ALICE_SERVICO_TOKEN_ARQUIVO)") from None

    def _pedir(self, metodo: str, caminho: str, corpo: dict | None, timeout: float) -> dict:
        token = self._token()
        dados = json.dumps(corpo).encode() if corpo is not None else None
        ultimo = ""
        for _ in range(2):  # uma nova tentativa, depois desiste
            req = urllib.request.Request(  # noqa: S310 (esquema http/https checado em ler_config)
                self.cfg.url.rstrip("/") + caminho,
                data=dados,
                method=metodo,
                headers={"Content-Type": "application/json", "Authorization": "Bearer " + token},
            )
            try:
                with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310
                    bruto = r.read().decode("utf-8")
                return json.loads(bruto) if bruto.strip() else {}
            except urllib.error.HTTPError as e:
                if 400 <= e.code < 500:  # token errado, pedido inválido: repetir não ajuda
                    raise ErroServico(f"{caminho}: HTTP {e.code}") from None
                ultimo = f"HTTP {e.code}"
            except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
                ultimo = f"serviço inacessível ({type(e).__name__})"
        raise ErroServico(f"{caminho}: {ultimo}")

    def _embed(self, textos: list[str], timeout: float) -> list[list[float]]:
        saida: list[list[float]] = []
        for i in range(0, len(textos), self.lote_embed):
            parte = textos[i : i + self.lote_embed]
            v = self._pedir("POST", "/embed", {"textos": parte, "tipo": "documento"}, timeout).get("vetores")
            if not isinstance(v, list) or len(v) != len(parte):
                raise ErroServico(
                    f"/embed devolveu {len(v) if isinstance(v, list) else 0} vetores para {len(parte)} textos"
                )
            saida += [normalizar([float(x) for x in vet]) for vet in v]
        return saida

    def embed_documentos(self, textos: list[str]) -> list[list[float]]:
        return self._embed(textos, self.timeout_lote)

    def embed_consulta(self, consulta: str) -> list[float]:
        return self._embed([formatar_consulta(consulta, self.cfg.instrucao)], self.timeout_consulta)[0]

    def rerank(self, pergunta: str, passagens: list[str]) -> list[float]:
        saida: list[float] = []
        for i in range(0, len(passagens), self.lote_rerank):
            parte = passagens[i : i + self.lote_rerank]
            n = self._pedir("POST", "/rerank", {"pergunta": pergunta, "passagens": parte}, self.timeout_consulta).get(
                "notas"
            )
            if not isinstance(n, list) or len(n) != len(parte):
                raise ErroServico(
                    f"/rerank devolveu {len(n) if isinstance(n, list) else 0} notas para {len(parte)} passagens"
                )
            saida += [float(x) for x in n]
        return saida

    def saude(self) -> bool:
        try:
            self._pedir("GET", "/saude", None, self.timeout_consulta)
            return True
        except ErroServico:
            return False


def normalizar(v: list[float]) -> list[float]:
    n = math.sqrt(sum(x * x for x in v))
    return [x / n for x in v] if n else v


# ---------------------------------------------------------------- falso determinístico (testes)


def _sem_acento(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t.lower()) if unicodedata.category(c) != "Mn")


def _trigramas(texto: str) -> list[str]:
    grams: list[str] = []
    for p in re.findall(r"\w+", _sem_acento(texto)):
        if len(p) < 3:
            continue
        p = f"#{p}#"
        grams += [p[i : i + 3] for i in range(len(p) - 2)]
    return grams


def vetor_falso(texto: str, dim: int = 256) -> list[float]:
    v = [0.0] * dim
    for g in _trigramas(texto):
        h = int.from_bytes(hashlib.blake2b(g.encode(), digest_size=4).digest(), "big")
        v[h % dim] += 1.0
    return normalizar(v)


class ServicoFalso:
    """Sem rede e determinístico: vetores por trigramas de letras (pega plural, acento e parte da palavra),
    rerank pela mesma semelhança. Sabe falhar de propósito para testar a volta ao modo só por palavras."""

    def __init__(self, *, modelo: str = "falso-trigramas", rerank: bool = True, dim: int = 256):
        self.modelo, self.rerank_ligado, self.dim = modelo, rerank, dim
        self.falhar = False
        self.falhar_rerank = False
        self.chamadas: list[tuple[str, int]] = []

    def _checar(self, nome: str, n: int) -> None:
        self.chamadas.append((nome, n))
        if self.falhar:
            raise ErroServico(f"/{nome}: serviço inacessível (falso)")

    def embed_documentos(self, textos: list[str]) -> list[list[float]]:
        self._checar("embed", len(textos))
        return [vetor_falso(t, self.dim) for t in textos]

    def embed_consulta(self, consulta: str) -> list[float]:
        self._checar("embed", 1)
        return vetor_falso(consulta, self.dim)

    def rerank(self, pergunta: str, passagens: list[str]) -> list[float]:
        self._checar("rerank", len(passagens))
        if self.falhar_rerank:
            raise ErroServico("/rerank: serviço inacessível (falso)")
        q = vetor_falso(pergunta, self.dim)
        return [max(0.0, sum(a * b for a, b in zip(q, vetor_falso(p, self.dim), strict=True))) for p in passagens]

    def saude(self) -> bool:
        return not self.falhar
