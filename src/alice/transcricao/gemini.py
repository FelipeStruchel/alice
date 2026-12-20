"""Transcrição pela API do Gemini, para comparar com o Whisper local nos mesmos áudios.

Manda o áudio junto do pedido (até 20 MB por pedido, o que cobre áudio de voz do WhatsApp) e pede só a transcrição.
O custo sai dos tokens que a própria resposta informa: o Gemini conta 32 tokens por segundo de áudio, e o
"pensamento" é cobrado como saída.

Chave, nesta ordem: GEMINI_API_KEY ou GOOGLE_API_KEY no ambiente; a mesma variável em ~/.alice/segredos.env
(ou ALICE_SEGREDOS), que precisa estar em modo 600. A chave vai só no cabeçalho do pedido: nunca em log, em
mensagem de erro nem no JSON do resultado.
"""

from __future__ import annotations

import base64
import os
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from alice_sistema import arquivos

from .whisper import Opcoes, Resultado

URL = "https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent"
MODELO_PADRAO = "gemini-3.5-flash-lite"
TOKENS_POR_SEGUNDO = 32
PROMPT = (
    "Transcreva este áudio em português do Brasil, palavra por palavra, exatamente como foi falado. "
    "Responda só com a transcrição: sem comentários, sem aspas, sem marcação de tempo e sem nome de quem fala. "
    "Use a pontuação normal e escreva números como algarismos quando for o natural. "
    "Se não houver fala, responda com uma linha vazia."
)
MIME = {
    ".ogg": "audio/ogg",
    ".opus": "audio/ogg",
    ".wav": "audio/wav",
    ".mp3": "audio/mp3",
    ".m4a": "audio/mp4",
    ".flac": "audio/flac",
}
PASSAGEIROS = {429, 500, 502, 503, 504}


@dataclass(frozen=True)
class PrecoAudio:
    """US$ por milhão de tokens."""

    audio: float
    texto: float
    saida: float

    def custo(self, audio: int, texto: int, saida: int) -> float:
        return (audio * self.audio + texto * self.texto + saida * self.saida) / 1_000_000


# Conferidos em 2026-12-19. A Google ainda não lista o 3.5-flash-lite na página de preços; o valor do áudio vem de
# tabelas de terceiros, e a estimativa mostra também o pior caso com o áudio 3 vezes mais caro.
PRECOS: dict[str, PrecoAudio] = {
    "gemini-3.5-flash-lite": PrecoAudio(audio=0.30, texto=0.30, saida=2.50),
    "gemini-3.1-flash-lite": PrecoAudio(audio=0.50, texto=0.25, saida=1.50),
}


class ErroGemini(RuntimeError):
    pass


def _ler_segredos(env: Mapping[str, str]) -> dict[str, str]:
    base = env.get("ALICE_HOME") or "~/.alice"
    caminho = os.path.expanduser(env.get("ALICE_SEGREDOS") or os.path.join(base, "segredos.env"))
    if not os.path.exists(caminho):
        return {}
    try:
        texto = arquivos.ler_privado(caminho, nome="arquivo de segredos (segredos.env)")
    except arquivos.ArquivoAberto as e:
        raise ErroGemini(str(e)) from None
    out: dict[str, str] = {}
    for linha in texto.splitlines():
        linha = linha.strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        nome, _, valor = linha.removeprefix("export ").partition("=")
        out[nome.strip()] = valor.strip().strip("'\"")
    return out


def ler_chave(env: Mapping[str, str] | None = None) -> str:
    env = os.environ if env is None else env
    for fonte in (env, None):
        valores = env if fonte is not None else _ler_segredos(env)
        for nome in ("GEMINI_API_KEY", "GOOGLE_API_KEY"):
            if (valores.get(nome) or "").strip():
                return valores[nome].strip()
    raise ErroGemini("sem chave do Gemini: defina GEMINI_API_KEY no ambiente ou em ~/.alice/segredos.env (modo 600)")


def preco(modelo: str) -> PrecoAudio:
    if modelo not in PRECOS:
        raise ErroGemini(f"não sei o preço de {modelo!r}; modelos conhecidos: {', '.join(PRECOS)}")
    return PRECOS[modelo]


def estimar(segundos_audio: float, chamadas: int, modelo: str) -> tuple[float, float]:
    """(estimativa, pior caso) em US$. Saída: ~4 tokens por segundo de fala, mais o pensamento (até 300 por chamada)."""
    p = preco(modelo)
    audio = int(segundos_audio * TOKENS_POR_SEGUNDO)
    texto = chamadas * 120
    saida = int(segundos_audio * 4) + chamadas * 300
    normal = p.custo(audio, texto, saida)
    pior = PrecoAudio(p.audio * 3, p.texto, p.saida).custo(audio, texto, saida * 2)
    return normal, pior


def ler_resposta(dados: dict[str, Any]) -> tuple[str, dict[str, int]]:
    """Texto (sem as partes de pensamento) e tokens: audio, texto, saida (resposta + pensamento)."""
    candidatos = dados.get("candidates") or []
    partes = ((candidatos[0].get("content") or {}).get("parts") or []) if candidatos else []
    texto = "".join(p.get("text", "") for p in partes if not p.get("thought"))
    uso = dados.get("usageMetadata") or {}
    por_tipo = {d.get("modality"): d.get("tokenCount", 0) for d in uso.get("promptTokensDetails") or []}
    entrada = uso.get("promptTokenCount", 0)
    audio = por_tipo.get("AUDIO", 0)
    tokens = {
        "audio": audio,
        "texto": por_tipo.get("TEXT", entrada - audio),
        "saida": uso.get("candidatesTokenCount", 0) + uso.get("thoughtsTokenCount", 0),
    }
    return texto.strip(), tokens


class TranscritorGemini:
    aquecer = False  # na API, a primeira chamada não paga inicialização: não gastar com aquecimento
    segundos_carga = 0.0

    def __init__(
        self,
        modelo: str = MODELO_PADRAO,
        chave: str | None = None,
        pensar: str | None = "low",
        cliente: httpx.Client | None = None,
        esperar: Callable[[float], None] = time.sleep,
        tentativas: int = 6,
        duracao: Callable[[Path], float] | None = None,
    ):
        self.nome = modelo
        self.preco = preco(modelo)
        self._chave = chave or ler_chave()
        self._cliente = cliente or httpx.Client(timeout=120)
        self._esperar = esperar
        self._tentativas = tentativas
        self._pensar = pensar
        self._duracao = duracao or duracao_audio
        self.novas_tentativas = 0
        self.usd = 0.0

    def __repr__(self) -> str:  # nada de chave em repr
        return f"TranscritorGemini({self.nome!r})"

    def _corpo(self, audio: Path) -> dict[str, Any]:
        mime = MIME.get(audio.suffix.lower())
        if not mime:
            raise ErroGemini(f"formato sem tipo conhecido: {audio.suffix}")
        dados = base64.b64encode(audio.read_bytes()).decode("ascii")
        partes = [{"text": PROMPT}, {"inline_data": {"mime_type": mime, "data": dados}}]
        corpo: dict[str, Any] = {"contents": [{"role": "user", "parts": partes}]}
        if self._pensar:
            corpo["generationConfig"] = {"thinkingConfig": {"thinkingLevel": self._pensar}}
        return corpo

    def _postar(self, corpo: dict[str, Any]) -> dict[str, Any]:
        url = URL.format(modelo=self.nome)
        for tentativa in range(self._tentativas):
            try:
                r = self._cliente.post(url, json=corpo, headers={"x-goog-api-key": self._chave})
            except httpx.TransportError as e:
                motivo = f"rede: {type(e).__name__}"
            else:
                if r.status_code == 200:
                    return r.json()
                motivo = f"HTTP {r.status_code}: {_mensagem(r)}"
                if r.status_code not in PASSAGEIROS:
                    raise ErroGemini(motivo)
            if tentativa == self._tentativas - 1:
                raise ErroGemini(f"desisti depois de {self._tentativas} tentativas ({motivo})")
            self.novas_tentativas += 1
            self._esperar(min(60.0, 2.0 * 2**tentativa))
        raise AssertionError("inalcançável")

    def transcrever(self, audio: Path | str, opcoes: Opcoes | None = None) -> Resultado:
        audio = Path(audio)
        inicio = time.perf_counter()
        texto, tokens = ler_resposta(self._postar(self._corpo(audio)))
        segundos = time.perf_counter() - inicio
        usd = self.preco.custo(tokens["audio"], tokens["texto"], tokens["saida"])
        self.usd += usd
        return Resultado(
            texto=texto,
            duracao=self._duracao(audio),
            segundos=segundos,
            idioma="pt",
            prob_idioma=1.0,
            tokens=tokens,
            usd=usd,
        )


def _mensagem(r: httpx.Response) -> str:
    try:
        return str((r.json().get("error") or {}).get("message", ""))[:300]
    except ValueError:
        return r.text[:300]


def duracao_audio(caminho: Path) -> float:
    import av

    with av.open(str(caminho)) as f:
        if f.duration is not None:
            return float(f.duration / av.time_base)
        s = f.streams.audio[0]
        return float(s.duration * s.time_base) if s.duration else 0.0
