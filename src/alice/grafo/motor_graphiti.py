"""Motor de grafo com graphiti-core (Neo4j por padrão).

O que a Alice põe em volta do Graphiti:
  - embedding e rerank do serviço local da GPU (o mesmo da busca da etapa 3), nada de embedding pago;
  - o modelo de extração atrás de `ClienteComTrava`, que reserva o custo antes de cada chamada, conta
    as respostas com esquema válido e nunca deixa uma chamada passar do limite;
  - o nome do episódio é o id da janela, e uma tentativa interrompida é limpa antes de refazer;
  - esquecer com conferência: depois do `remove_episode`, nenhum fato pode continuar citando o episódio,
    e um resumo de entidade que não foi refeito é apagado em vez de ficar com o texto esquecido.
Telemetria do Graphiti desligada (GRAPHITI_TELEMETRY_ENABLED=false) antes de importar.
"""

from __future__ import annotations

import asyncio
import copy
import json
import logging
import os
import random
import re
import typing
from collections.abc import Iterable
from datetime import datetime
from typing import Any

os.environ.setdefault("GRAPHITI_TELEMETRY_ENABLED", "false")

from graphiti_core import Graphiti  # noqa: E402
from graphiti_core.cross_encoder.client import CrossEncoderClient  # noqa: E402
from graphiti_core.embedder.client import EmbedderClient  # noqa: E402
from graphiti_core.errors import NodeNotFoundError  # noqa: E402
from graphiti_core.llm_client import LLMRuntime, LLMTransport  # noqa: E402
from graphiti_core.llm_client.client import LLMClient  # noqa: E402
from graphiti_core.llm_client.config import ModelSize  # noqa: E402
from graphiti_core.llm_client.errors import RateLimitError  # noqa: E402
from graphiti_core.nodes import EpisodeType  # noqa: E402
from graphiti_core.utils.maintenance.graph_data_operations import clear_data  # noqa: E402
from pydantic import BaseModel, ValidationError  # noqa: E402

from ..vetorial import ServicoVetorial  # noqa: E402
from .custo import SAIDA_TIPICA_POR_CHAMADA, TravaCusto, estimar_tokens  # noqa: E402
from .derivador import FatoGrafo  # noqa: E402
from .janelas import Janela  # noqa: E402
from .llm_falso import CONTEXTO  # noqa: E402

GRUPO = "alice"


class _SemAvisoDePropriedadeOpcional(logging.Filter):
    """O Graphiti lê `episode_metadata` dos episódios em toda consulta, mas só grava quando há metadados (a
    Alice não usa). Enquanto nenhum episódio tiver a propriedade, o Neo4j avisa a cada consulta que ela não
    existe ("property episode_metadata does not exist"). É inofensivo: o valor volta vazio. Só esse aviso some."""

    def filter(self, registro: logging.LogRecord) -> bool:
        return "episode_metadata" not in registro.getMessage()


logging.getLogger("neo4j.notifications").addFilter(_SemAvisoDePropriedadeOpcional())

INSTRUCOES = (
    "O texto está em português do Brasil e vem de conversas pessoais, uma linha por mensagem no formato "
    "[data hora UTC] autor: texto. Escreva nomes de entidades e fatos em português, como aparecem no texto. "
    "Use a data e hora da linha de onde o fato veio para valid_at. Quando uma mensagem diz que algo mudou, "
    "o fato novo substitui o antigo. Trechos [REDIGIDO] são segredos removidos: nunca tente reconstruí-los."
)


class RuntimeComContexto(LLMRuntime):
    """Passa o nome do prompt e o contexto estruturado para o cliente (o falso usa; os reais ignoram)."""

    async def complete(self, prompt_name, context, **kw):  # type: ignore[override]
        tok = CONTEXTO.set((prompt_name, context))
        try:
            return await super().complete(prompt_name, context, **kw)
        finally:
            CONTEXTO.reset(tok)


_TRANSITORIOS = re.compile(
    r"resource_exhausted|rate.?limit|quota|unavailable|overloaded|high demand|try again later|deadline exceeded"
    r"|temporarily"
)
_RETRY_DELAY = re.compile(r"retry.?delay\W+(\d+(?:\.\d+)?)s", re.I)


def _cadeia(e: BaseException) -> list[BaseException]:
    vistos: list[BaseException] = []
    atual: BaseException | None = e
    while atual is not None and atual not in vistos and len(vistos) < 8:
        vistos.append(atual)
        atual = atual.__cause__ or atual.__context__
    return vistos


def espera_transitoria(e: BaseException, tentativa: int, *, base: float = 4.0, teto: float = 90.0) -> float | None:
    """Segundos a esperar antes de tentar de novo, ou None se o erro não é passageiro.

    Passageiro: limite de uso (429, cota) e servidor ocupado ou fora (500, 502, 503, 504). Espera crescente
    (4, 8, 16... até 90 s) com sorteio, ou o tempo que o provedor pediu ("retryDelay"), se ele disser."""
    transitorio = False
    pedido: float | None = None
    if any(getattr(x, "passageiro", None) is False for x in _cadeia(e)):
        return None
    for x in _cadeia(e):
        codigo = getattr(x, "code", None) or getattr(x, "status_code", None)
        codigo = codigo or getattr(getattr(x, "response", None), "status_code", None)
        texto = f"{type(x).__name__} {x}"
        if isinstance(x, RateLimitError) or codigo in (429, 500, 502, 503, 504) or _TRANSITORIOS.search(texto.lower()):
            transitorio = True
        m = _RETRY_DELAY.search(texto)
        if m:
            pedido = float(m.group(1))
    if not transitorio:
        return None
    if pedido is not None:
        return min(teto, pedido + random.uniform(0, 1))  # noqa: S311 (sorteio de espera, não segurança)
    return min(teto, base * 2 ** (tentativa - 1)) * random.uniform(0.5, 1.0)  # noqa: S311


class ClienteComTrava(LLMClient):
    """Embrulha o cliente de extração: nenhuma chamada sai sem caber na trava de custo, e erro passageiro do
    provedor (limite de uso, servidor ocupado) espera e tenta de novo em vez de derrubar a janela."""

    def __init__(
        self,
        interno: LLMClient,
        trava: TravaCusto,
        *,
        tentativas: int | None = None,
        dormir: typing.Callable[[float], typing.Awaitable[None]] = asyncio.sleep,
    ):
        super().__init__(interno.config)
        self.interno, self.trava, self._dormir = interno, trava, dormir
        self.tentativas = tentativas or int(os.environ.get("ALICE_GRAFO_TENTATIVAS", "6"))
        self.token_tracker = interno.token_tracker

    def set_tracer(self, tracer) -> None:  # type: ignore[no-untyped-def]
        super().set_tracer(tracer)
        self.interno.set_tracer(tracer)

    async def _generate_response(self, *a: Any, **kw: Any) -> dict[str, typing.Any]:  # pragma: no cover
        raise NotImplementedError

    async def generate_response(
        self,
        messages: list[Any],
        response_model: type[BaseModel] | None = None,
        max_tokens: int | None = None,
        model_size: ModelSize = ModelSize.medium,
        prompt_name: str | None = None,
        *,
        attribute_extraction: bool = False,
        model: str | None = None,
    ) -> dict[str, typing.Any]:
        tamanho = sum(len(getattr(m, "content", "")) for m in messages)
        if response_model is not None:
            tamanho += len(json.dumps(response_model.model_json_schema()))
        reserva = self.trava.reservar(estimar_tokens(tamanho), SAIDA_TIPICA_POR_CHAMADA)
        saida_tokens = 0
        esquema_ok: bool | None = False
        try:
            for tentativa in range(1, self.tentativas + 1):
                try:
                    # Cópia a cada tentativa: o cliente acrescenta o esquema e instruções às mensagens.
                    r = await self.interno.generate_response(
                        copy.deepcopy(messages),
                        response_model=response_model,
                        max_tokens=max_tokens,
                        model_size=model_size,
                        prompt_name=prompt_name,
                        attribute_extraction=attribute_extraction,
                        model=model,
                    )
                    break
                except Exception as e:
                    espera = espera_transitoria(e, tentativa)
                    if espera is None or tentativa == self.tentativas:
                        raise
                    self.trava.anotar_nova_tentativa(f"{type(e).__name__}: {str(e)[:120]}")
                    await self._dormir(espera)
            saida_tokens = estimar_tokens(json.dumps(r, ensure_ascii=False, default=str))
            esquema_ok = None
            if response_model is not None:
                try:
                    response_model.model_validate(r)
                    esquema_ok = True
                except ValidationError:
                    esquema_ok = False
            return r
        finally:
            self.trava.concluir(reserva, tokens_saida=saida_tokens, esquema_ok=esquema_ok)


class EmbedderAlice(EmbedderClient):
    """Embedding pelo serviço local (Qwen3 na GPU). Fatos e consultas vão sem instrução: no grafo a busca é
    de fato contra fato, simétrica."""

    def __init__(self, servico: ServicoVetorial):
        self.servico = servico

    async def create(self, input_data: str | list[str] | Iterable[int] | Iterable[Iterable[int]]) -> list[float]:
        texto = input_data if isinstance(input_data, str) else " ".join(map(str, input_data))  # type: ignore[arg-type]
        return (await asyncio.to_thread(self.servico.embed_documentos, [texto]))[0]

    async def create_batch(self, input_data_list: list[str]) -> list[list[float]]:
        if not input_data_list:
            return []
        return await asyncio.to_thread(self.servico.embed_documentos, list(input_data_list))


class RerankAlice(CrossEncoderClient):
    def __init__(self, servico: ServicoVetorial):
        self.servico = servico

    async def rank(self, query: str, passages: list[str]) -> list[tuple[str, float]]:
        if not passages:
            return []
        if not self.servico.rerank_ligado:
            return [(p, 1.0 / (i + 1)) for i, p in enumerate(passages)]
        notas = await asyncio.to_thread(self.servico.rerank, query, passages)
        return sorted(zip(passages, (float(n) for n in notas), strict=True), key=lambda x: -x[1])


def _dt(v: Any) -> datetime | None:
    return v if isinstance(v, datetime) else None


class MotorGraphiti:
    nome = "graphiti"

    def __init__(
        self,
        driver: Any,
        llm: LLMClient,
        servico: ServicoVetorial,
        *,
        modelo: str = "falso",
        grupo: str = GRUPO,
        max_coroutines: int | None = None,
    ):
        # Poucas chamadas ao mesmo tempo: provedores baratos recusam rajadas (429/503). ALICE_GRAFO_CONCORRENCIA.
        max_coroutines = max_coroutines or int(os.environ.get("ALICE_GRAFO_CONCORRENCIA", "2"))
        self.driver, self.grupo, self.llm = driver, grupo, llm
        transporte = LLMTransport(llm, models=[modelo])
        self.graphiti = Graphiti(
            driver,
            embedder=EmbedderAlice(servico),
            cross_encoder=RerankAlice(servico),
            llm_runtime=RuntimeComContexto(model=transporte.model(modelo)),
            max_coroutines=max_coroutines,
        )
        self._preparado = False

    async def remover_janela(self, janela_id: str) -> int:
        """Tira qualquer episódio desta janela (sobra de uma tentativa interrompida)."""
        achados = await self._consultar(
            "MATCH (e:Episodic {group_id: $g, name: $n}) RETURN e.uuid AS uuid", g=self.grupo, n=janela_id
        )
        for a in achados:
            await self.remover(a["uuid"])
        return len(achados)

    async def preparar(self) -> None:
        if not self._preparado:
            await self.graphiti.build_indices_and_constraints()
            self._preparado = True

    async def ingerir(self, janela: Janela) -> str:
        await self.remover_janela(janela.id)  # sobra de uma tentativa interrompida: começa limpo
        res = await self.graphiti.add_episode(
            name=janela.id,
            episode_body=janela.texto,
            source_description=f"conversa {janela.conversa}",
            reference_time=janela.inicio,
            source=EpisodeType.message,
            custom_extraction_instructions=INSTRUCOES,
            group_id=self.grupo,
        )
        ref = res.episode.uuid
        # Fatos antigos que esta janela invalidou: guardados no episódio para voltarem a valer se ela for
        # esquecida (o remove_episode do Graphiti apaga o fato novo, mas não desfaz a invalidação).
        invalidou = [e.uuid for e in res.edges if ref not in e.episodes and e.expired_at is not None]
        if invalidou:
            await self._consultar(
                "MATCH (e:Episodic {uuid: $ref}) SET e.alice_invalidou = $lista", ref=ref, lista=invalidou
            )
        return ref

    async def _consultar(self, query: str, **params: Any) -> list[dict[str, Any]]:
        res = await self.driver.execute_query(query, **params)
        registros = res[0] if isinstance(res, tuple) else res
        return [dict(r) for r in registros or []]

    async def remover(self, ref_motor: str) -> bool:
        mencionados = await self._consultar(
            "MATCH (e:Episodic {uuid: $ref})-[:MENTIONS]->(n:Entity) RETURN n.uuid AS uuid, n.summary AS resumo",
            ref=ref_motor,
        )
        inv = await self._consultar("MATCH (e:Episodic {uuid: $ref}) RETURN e.alice_invalidou AS lista", ref=ref_motor)
        invalidou = list((inv[0]["lista"] if inv else None) or [])
        try:
            await self.graphiti.remove_episode(ref_motor, group_id=self.grupo)
        except NodeNotFoundError:
            return False
        # Conferência do esquecer: fato que ainda cita o episódio perde a citação (ou some, se era a única).
        for r in await self._consultar(
            "MATCH ()-[f:RELATES_TO]->() WHERE $ref IN f.episodes RETURN f.uuid AS uuid, f.episodes AS episodes",
            ref=ref_motor,
        ):
            resto = [e for e in r["episodes"] if e != ref_motor]
            if resto:
                await self._consultar(
                    "MATCH ()-[f:RELATES_TO {uuid: $u}]->() SET f.episodes = $resto", u=r["uuid"], resto=resto
                )
            else:
                await self._consultar("MATCH ()-[f:RELATES_TO {uuid: $u}]->() DELETE f", u=r["uuid"])
        # Fatos que só esta janela tinha invalidado voltam a valer.
        for u in invalidou:
            outros = await self._consultar(
                "MATCH (e:Episodic {group_id: $g}) WHERE $u IN e.alice_invalidou RETURN count(e) AS n",
                g=self.grupo,
                u=u,
            )
            if not outros or int(outros[0]["n"]) == 0:
                await self._consultar(
                    "MATCH ()-[f:RELATES_TO {uuid: $u}]->() SET f.invalid_at = null, f.expired_at = null", u=u
                )
        # O Graphiti refaz o resumo das entidades que sobraram; se não conseguiu, o resumo velho (que pode ter
        # o texto esquecido) é apagado. Ele volta a ser escrito na próxima janela que citar a entidade.
        for m in mencionados:
            if not m.get("resumo"):
                continue
            atual = await self._consultar("MATCH (n:Entity {uuid: $u}) RETURN n.summary AS resumo", u=m["uuid"])
            if atual and atual[0]["resumo"] == m["resumo"]:
                await self._consultar("MATCH (n:Entity {uuid: $u}) SET n.summary = ''", u=m["uuid"])
        return True

    async def buscar(self, consulta: str, limite: int) -> list[FatoGrafo]:
        res = await self.graphiti.search(consulta, group_ids=[self.grupo], limit=limite)
        notas = list(res.edge_reranker_scores) + [0.0] * len(res.edges)
        return [
            FatoGrafo(
                fato=e.fact,
                relacao=e.name,
                valido_em=_dt(e.valid_at),
                invalido_em=_dt(e.invalid_at),
                criado_em=_dt(e.created_at),
                expirado_em=_dt(e.expired_at),
                refs_motor=list(e.episodes),
                nota=float(notas[i]),
            )
            for i, e in enumerate(res.edges)
        ]

    async def limpar(self) -> None:
        await clear_data(self.driver, group_ids=[self.grupo])

    def uso_real(self) -> tuple[int, int]:
        total = self.llm.token_tracker.get_total_usage()
        return int(total.input_tokens), int(total.output_tokens)

    async def contar(self) -> dict[str, int]:
        q = {
            "episodios": "MATCH (e:Episodic {group_id: $g}) RETURN count(e) AS n",
            "entidades": "MATCH (n:Entity {group_id: $g}) RETURN count(n) AS n",
            "fatos": "MATCH ()-[f:RELATES_TO {group_id: $g}]->() RETURN count(f) AS n",
            "fatos_vigentes": "MATCH ()-[f:RELATES_TO {group_id: $g}]->() WHERE f.invalid_at IS NULL"
            " AND f.expired_at IS NULL RETURN count(f) AS n",
        }
        return {k: int((await self._consultar(v, g=self.grupo))[0]["n"]) for k, v in q.items()}

    async def fechar(self) -> None:
        await self.graphiti.close()
