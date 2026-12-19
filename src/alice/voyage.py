"""Adaptador da Voyage AI para o protocolo `ServicoVetorial` (embedding e rerank pela nuvem).

Por enquanto só a avaliação usa (`alice-comparar-busca`): a Alice em si continua no serviço configurado em
`alice.vetorial`. Nada daqui muda a configuração dela.

Modelos (docs.voyageai.com, conferido em 2026-12-19):
  embedding        voyage-4-lite, voyage-4, voyage-4-large  -> POST /v1/embeddings
  contextualizado  voyage-context-4                          -> POST /v1/contextualizedembeddings
  rerank           rerank-3, rerank-3-lite                   -> POST /v1/rerank
A instrução de consulta é o `input_type` da própria Voyage ("query" na pergunta, "document" na lembrança),
não o formato do Qwen3. O modelo contextualizado recebe juntas as lembranças da mesma conversa (`conversa_de`);
sem essa informação, cada uma vai sozinha.

Chave, nesta ordem: ALICE_VOYAGE_CHAVE_ARQUIVO (arquivo só com a chave, modo 600); VOYAGE_API_KEY no ambiente;
VOYAGE_API_KEY em ~/.alice/segredos.env (modo 600). A chave nunca vai para log nem mensagem de erro.
ALICE_VOYAGE_URL muda o endereço da API (padrão https://api.voyageai.com; contas criadas pelo MongoDB Atlas
usam https://ai.mongodb.com).
"""

from __future__ import annotations

import contextlib
import json
import os
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass

from . import segredos
from .vetorial import ErroServico, normalizar

URL_PADRAO = "https://api.voyageai.com"

# US$ por milhão de tokens e tokens grátis por modelo por conta (docs.voyageai.com/docs/pricing, 2026-12-19).
PRECOS: dict[str, float] = {
    "voyage-4-lite": 0.02,
    "voyage-4": 0.06,
    "voyage-4-large": 0.12,
    "voyage-context-4": 0.12,
    "rerank-3": 0.05,
    "rerank-3-lite": 0.02,
}
GRATIS_POR_MODELO = 200_000_000
# Conta sem forma de pagamento cadastrada: 3 pedidos e 10 mil tokens por minuto (mongodb.com/docs/voyageai,
# 2026-12-19). Com cartão, o nível 1 é 2000 pedidos por minuto, e os tokens grátis continuam valendo.
RPM_SEM_CARTAO, TPM_SEM_CARTAO = 3, 10_000
MODELOS_EMBED = ("voyage-4-lite", "voyage-4", "voyage-4-large", "voyage-context-4")
MODELOS_RERANK = ("rerank-3", "rerank-3-lite")


class Ritmo:
    """Ritmo dos pedidos à Voyage, dividido por todos os serviços da mesma conta.

    Sem limite até a Voyage responder 429; aí passa ao limite de conta sem cartão (ou ao que foi pedido em
    `limitar`). Entre dois pedidos espera o maior de: 60/rpm segundos e o tempo que os tokens do pedido
    anterior ocupam no limite por minuto. A espera nunca volta a zero depois de um 429.
    """

    def __init__(
        self,
        rpm: float | None = None,
        tpm: float | None = None,
        *,
        relogio: Callable[[], float] = time.monotonic,
        margem: float = 1.1,
    ):
        self.rpm, self.tpm, self._relogio, self.margem = rpm, tpm, relogio, margem
        self._proximo = 0.0

    @property
    def limitado(self) -> bool:
        return bool(self.rpm or self.tpm)

    def limitar(self, rpm: float = RPM_SEM_CARTAO, tpm: float = TPM_SEM_CARTAO) -> None:
        self.rpm = min(self.rpm, rpm) if self.rpm else rpm
        self.tpm = min(self.tpm, tpm) if self.tpm else tpm

    def intervalo(self, tokens: int = 0) -> float:
        s = 60.0 / self.rpm if self.rpm else 0.0
        if self.tpm:
            s = max(s, 60.0 * tokens / self.tpm)
        return s * self.margem

    def espera(self) -> float:
        return max(0.0, self._proximo - self._relogio())

    def registrar(self, tokens: int = 0) -> None:
        """Um pedido acabou de sair (`tokens` = os que ele gastou, se a resposta disse)."""
        self._proximo = self._relogio() + self.intervalo(tokens)


class ErroVoyage(ErroServico):
    """Falha da Voyage. A mensagem nunca carrega a chave."""


def contextualizado(modelo: str) -> bool:
    return modelo.startswith("voyage-context")


def ler_chave_voyage(env: Mapping[str, str] | None = None) -> str:
    env = os.environ if env is None else env
    chave = segredos.ler_chave(("VOYAGE_API_KEY",), env, arquivo_var="ALICE_VOYAGE_CHAVE_ARQUIVO", erro=ErroVoyage)
    if not chave:
        raise ErroVoyage(
            "sem chave da Voyage: ponha VOYAGE_API_KEY=... em ~/.alice/segredos.env (chmod 600), "
            "ou defina VOYAGE_API_KEY no ambiente, ou ALICE_VOYAGE_CHAVE_ARQUIVO"
        )
    return chave


def url_voyage(env: Mapping[str, str] | None = None) -> str:
    env = os.environ if env is None else env
    url = (env.get("ALICE_VOYAGE_URL") or "").strip() or URL_PADRAO
    if not url.lower().startswith("https://"):
        raise ErroVoyage("ALICE_VOYAGE_URL precisa começar com https://")
    return url.rstrip("/")


@dataclass
class Uso:
    pedidos: int = 0
    tokens: int = 0
    esperas: int = 0  # vezes que a Voyage pediu para esperar (429) ou falhou e tentamos de novo


_DICAS = {
    400: "pedido recusado (nome do modelo ou parâmetro)",
    401: "chave recusada (confira VOYAGE_API_KEY)",
    403: "sem permissão (chave de outro endereço? veja ALICE_VOYAGE_URL)",
}


class ServicoVoyage:
    """Embedding de `modelo` e, se `modelo_rerank` vier, rerank por ele. Um dos dois pode ficar de fora.

    Quando a Voyage pede para esperar (429) ou falha do lado dela (5xx, rede), espera o maior de: o que ela
    pediu (Retry-After), 2, 4, 8... segundos e o ritmo; até `tentativas` vezes; depois, ErroVoyage. O
    primeiro 429 põe o `ritmo` (dividido entre os serviços da mesma conta) no limite de conta sem cartão.
    """

    def __init__(
        self,
        modelo: str | None,
        *,
        chave: str,
        modelo_rerank: str | None = None,
        url: str = URL_PADRAO,
        dimensao: int | None = None,
        timeout: float = 60.0,
        tentativas: int = 8,
        espera_maxima: float = 90.0,
        ritmo: Ritmo | None = None,
        lote: int = 128,
        dormir: Callable[[float], None] = time.sleep,
        avisar: Callable[[str], None] | None = None,
    ):
        if not chave:
            raise ErroVoyage("sem chave da Voyage")
        self._chave = chave
        self.modelo_embed = modelo
        self.modelo_rerank = modelo_rerank
        # O rótulo vira o nome da coluna de vetores na Busca: dimensão diferente é outro conjunto de vetores.
        self.modelo = (modelo or "") + (f"@{dimensao}" if dimensao else "")
        self.rerank_ligado = modelo_rerank is not None
        self.url, self.dimensao, self.timeout = url.rstrip("/"), dimensao, timeout
        self.tentativas, self.espera_maxima, self.lote = tentativas, espera_maxima, lote
        self._dormir, self._avisar = dormir, avisar
        self.ritmo = ritmo if ritmo is not None else Ritmo()
        self.uso: dict[str, Uso] = {}
        self.ultimo_tempo: float | None = None  # duração do último pedido que deu certo, sem as esperas
        # texto -> conversa: o modelo contextualizado recebe juntas as mensagens da mesma conversa, para que
        # "ele cobrou 8 mil" saiba quem é "ele". Sem isso, cada texto vai sozinho.
        self.conversa_de: Mapping[str, str] | None = None

    # ------------------------------------------------------------------ HTTP

    def _sem_chave(self, texto: str) -> str:
        return texto.replace(self._chave, "***")

    def _aguardar_ritmo(self) -> None:
        s = self.ritmo.espera()
        if s > 0:
            self._dormir(s)

    def _pedir(self, caminho: str, corpo: dict, modelo: str) -> dict:
        uso = self.uso.setdefault(modelo, Uso())
        dados = json.dumps(corpo).encode()
        ultimo = ""
        for tentativa in range(self.tentativas):
            self._aguardar_ritmo()
            req = urllib.request.Request(  # noqa: S310 (https checado em url_voyage)
                self.url + caminho,
                data=dados,
                method="POST",
                headers={"Content-Type": "application/json", "Authorization": "Bearer " + self._chave},
            )
            espera: float | None = None
            t0 = time.perf_counter()
            try:
                uso.pedidos += 1
                with urllib.request.urlopen(req, timeout=self.timeout) as r:  # noqa: S310
                    resposta = json.loads(r.read().decode("utf-8"))
                self.ultimo_tempo = time.perf_counter() - t0
                tokens = int((resposta.get("usage") or {}).get("total_tokens") or 0)
                uso.tokens += tokens
                self.ritmo.registrar(tokens)
                return resposta
            except urllib.error.HTTPError as e:
                self.ritmo.registrar()
                if e.code == 429 or e.code >= 500:
                    ultimo = f"HTTP {e.code}"
                    try:
                        espera = float(e.headers.get("Retry-After") or "")
                    except (TypeError, ValueError):
                        espera = None
                    if e.code == 429 and not self.ritmo.limitado:
                        self.ritmo.limitar()
                        if self._avisar:
                            self._avisar(
                                f"a Voyage limitou os pedidos (conta sem cartão: {RPM_SEM_CARTAO} por minuto); "
                                f"daqui em diante, 1 pedido a cada {self.ritmo.intervalo():.0f}s ou mais"
                            )
                        self.ritmo.registrar()
                else:
                    detalhe = ""
                    with contextlib.suppress(ValueError, OSError, AttributeError):
                        detalhe = str(json.loads(e.read().decode("utf-8")).get("detail") or "")[:200]
                    msg = f"{caminho} ({modelo}): HTTP {e.code}, {_DICAS.get(e.code, 'pedido recusado')}"
                    raise ErroVoyage(self._sem_chave(msg + (f": {detalhe}" if detalhe else ""))) from None
            except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
                self.ritmo.registrar()
                ultimo = f"Voyage inacessível ({type(e).__name__})"
            if tentativa + 1 < self.tentativas:
                uso.esperas += 1
                s = max(espera or 0.0, 2.0 ** (tentativa + 1), self.ritmo.espera())
                s = min(self.espera_maxima, s)
                if self._avisar:
                    self._avisar(f"Voyage ({modelo}): {ultimo}; tento de novo em {s:.0f}s")
                self._dormir(s)
        raise ErroVoyage(f"{caminho} ({modelo}): {ultimo} depois de {self.tentativas} tentativas")

    # ------------------------------------------------------------------ embedding

    def _corpo(self, tipo: str) -> dict:
        corpo: dict = {"model": self.modelo_embed, "input_type": tipo}
        if self.dimensao:
            corpo["output_dimension"] = self.dimensao
        return corpo

    def _embed(self, textos: list[str], tipo: str) -> list[list[float]]:
        if not self.modelo_embed:
            raise ErroVoyage("este serviço da Voyage não tem modelo de embedding")
        if contextualizado(self.modelo_embed):
            return self._embed_contexto(textos, tipo)
        saida: list[list[float]] = []
        for i in range(0, len(textos), self.lote):
            parte = textos[i : i + self.lote]
            r = self._pedir(
                "/v1/embeddings", {**self._corpo(tipo), "input": parte, "truncation": True}, self.modelo_embed
            )
            vetores = [d.get("embedding") for d in sorted(r.get("data") or [], key=lambda d: d.get("index", 0))]
            saida += self._conferir(vetores, len(parte))
        return saida

    def _grupos(self, textos: list[str], tipo: str) -> list[list[int]]:
        """Posições dos textos agrupadas por conversa (na ordem em que chegaram); sem conversa, cada um sozinho.
        Pergunta vai sempre sozinha."""
        if tipo != "document" or not self.conversa_de:
            return [[i] for i in range(len(textos))]
        grupos: dict[tuple[str, object], list[int]] = {}
        for i, t in enumerate(textos):
            c = self.conversa_de.get(t)
            grupos.setdefault(("c", c) if c else ("i", i), []).append(i)
        return list(grupos.values())

    def _embed_contexto(self, textos: list[str], tipo: str) -> list[list[float]]:
        saida: list[list[float] | None] = [None] * len(textos)
        grupos = self._grupos(textos, tipo)
        lote: list[list[int]] = []
        for g in [*grupos, None]:
            if lote and (g is None or sum(map(len, lote)) + len(g) > self.lote):
                corpo = {**self._corpo(tipo), "inputs": [[textos[i] for i in grupo] for grupo in lote]}
                r = self._pedir("/v1/contextualizedembeddings", corpo, self.modelo_embed)
                itens = sorted(r.get("data") or [], key=lambda d: d.get("index", 0))
                if len(itens) != len(lote):
                    raise ErroVoyage(f"a Voyage devolveu {len(itens)} grupos para {len(lote)}")
                for grupo, item in zip(lote, itens, strict=True):
                    trechos = sorted(item.get("data") or [], key=lambda d: d.get("index", 0))
                    vetores = self._conferir([d.get("embedding") for d in trechos], len(grupo))
                    for i, v in zip(grupo, vetores, strict=True):
                        saida[i] = v
                lote = []
            if g is not None:
                lote.append(g)
        return saida  # type: ignore[return-value]

    @staticmethod
    def _conferir(vetores: list, n: int) -> list[list[float]]:
        if len(vetores) != n or any(not isinstance(v, list) for v in vetores):
            raise ErroVoyage(f"a Voyage devolveu {len(vetores)} vetores para {n} textos")
        return [normalizar([float(x) for x in v]) for v in vetores]

    def embed_documentos(self, textos: list[str]) -> list[list[float]]:
        return self._embed(textos, "document")

    def embed_consultas(self, consultas: list[str]) -> list[list[float]]:
        """Várias perguntas num pedido só (a avaliação usa para não gastar um pedido por pergunta)."""
        return self._embed(consultas, "query")

    def embed_consulta(self, consulta: str) -> list[float]:
        return self._embed([consulta], "query")[0]

    # ------------------------------------------------------------------ rerank

    def rerank(self, pergunta: str, passagens: list[str]) -> list[float]:
        if not self.modelo_rerank:
            raise ErroVoyage("este serviço da Voyage não tem modelo de rerank")
        if not passagens:
            return []
        notas: list[float | None] = [None] * len(passagens)
        for i in range(0, len(passagens), 1000):  # a Voyage aceita até 1000 documentos por pedido
            parte = passagens[i : i + 1000]
            r = self._pedir(
                "/v1/rerank",
                {"model": self.modelo_rerank, "query": pergunta, "documents": parte, "truncation": True},
                self.modelo_rerank,
            )
            for d in r.get("data") or []:
                j = d.get("index")
                if isinstance(j, int) and 0 <= j < len(parte):
                    notas[i + j] = float(d.get("relevance_score") or 0.0)
        if any(n is None for n in notas):
            raise ErroVoyage("a Voyage não devolveu nota para todas as passagens")
        return [float(n) for n in notas]  # type: ignore[arg-type]

    def saude(self) -> bool:
        """Sem chamada de rede (chamar custaria tokens): só diz se há chave e modelo."""
        return bool(self._chave and (self.modelo_embed or self.modelo_rerank))
