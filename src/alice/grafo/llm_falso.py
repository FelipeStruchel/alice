"""Modelo de extração falso e determinístico, para os testes e o CI rodarem o Graphiti de verdade sem
gastar um centavo.

Não é um modelo bom: é um conjunto de regras simples para português que gera respostas válidas para cada
prompt do Graphiti, o bastante para exercitar ingestão, deduplicação, invalidação no tempo, busca,
esquecer e reconstrução. Regras:
  - Entidades: nomes próprios (palavras com maiúscula fora de uma lista de palavras comuns, unidas por
    "da", "de", "do"...; "Dra. Renata" conta) e o autor de cada linha.
  - Fatos: para cada frase, liga a primeira entidade às outras, com uma relação tirada de palavras da
    frase (fica, mudou, mora → LOCALIZADO_EM; trabalha → TRABALHA_EM; senão RELACIONADO_A). O texto do
    fato começa com "ORIGEM RELACAO DESTINO:" para a deduplicação conseguir comparar.
  - Contradição: mesma origem e mesma relação "de valor único" (LOCALIZADO_EM, TRABALHA_EM) com destino
    diferente. É assim que "o consultório mudou" invalida o endereço antigo.
O contexto de cada prompt chega por `RuntimeComContexto` (ver `motor_graphiti`).
"""

from __future__ import annotations

import contextvars
import json
import re
import typing
from typing import Any

from graphiti_core.llm_client.client import LLMClient
from graphiti_core.llm_client.config import LLMConfig, ModelSize
from pydantic import BaseModel

CONTEXTO: contextvars.ContextVar[tuple[str, dict[str, Any]] | None] = contextvars.ContextVar(
    "alice_contexto_prompt", default=None
)

_COMUNS = set(
    """
a o as os um uma uns umas e é ele ela eles elas eu nós você vocês meu minha meus minhas seu sua
de da do das dos em no na nos nas por para com sem que se não sim já ainda hoje ontem amanhã agora
levei adotei renovei comecei plantei estou estava fui vou tenho tinha ficou fica mudou mudei combinei
lembrar lembra lembre preciso quero comprei paguei marquei voltei consegui falei esse essa este esta
isso aquilo ali aqui lá então também mas porém depois antes quando onde como qual quem quanto
segunda terça quarta quinta sexta sábado domingo janeiro fevereiro março abril maio junho julho agosto
setembro outubro novembro dezembro utc
""".split()
)
_LIGA = {"da", "das", "de", "do", "dos", "e"}
_TITULOS = {"dr.", "dra.", "sr.", "sra."}
_FUNCIONAIS = {"LOCALIZADO_EM", "TRABALHA_EM"}
_LINHA = re.compile(r"^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC\] ([^:]+): (.*)$")
_FATO = re.compile(r"^(.+?) ([A-Z_]+) (.+?): ")


def _maiuscula(p: str) -> bool:
    return bool(p) and p[0].isupper()


def entidades_da_frase(frase: str) -> list[str]:
    tokens = re.findall(r"\b(?:Dra|Dr|Sra|Sr)\.|[\wÀ-ÿ]+|[^\w\s]", frase)
    nomes: list[str] = []
    i = 0
    while i < len(tokens):
        t = tokens[i]
        if t.lower() in _TITULOS and i + 1 < len(tokens) and _maiuscula(tokens[i + 1]):
            partes, i = [t, tokens[i + 1]], i + 2
        elif _maiuscula(t) and t.lower().rstrip(".") not in _COMUNS and t.isalpha():
            partes, i = [t], i + 1
        else:
            i += 1
            continue
        while i < len(tokens):
            if tokens[i].lower() in _LIGA and i + 1 < len(tokens) and _maiuscula(tokens[i + 1]):
                partes += [tokens[i], tokens[i + 1]]
                i += 2
            elif _maiuscula(tokens[i]) and tokens[i].isalpha() and tokens[i].lower() not in _COMUNS:
                partes.append(tokens[i])
                i += 1
            else:
                break
        nome = " ".join(partes)
        if nome not in nomes:
            nomes.append(nome)
    return nomes


def _linhas(conteudo: str) -> list[tuple[str | None, str | None, str]]:
    """(quando ISO, autor, texto) de cada linha da janela; linhas fora do formato viram só texto."""
    out = []
    for linha in str(conteudo).splitlines():
        m = _LINHA.match(linha.strip())
        if m:
            out.append((f"{m.group(1)}T{m.group(2)}:00Z", m.group(3).strip(), m.group(4)))
        elif linha.strip():
            out.append((None, None, linha.strip()))
    return out


def _frases(texto: str) -> list[str]:
    partes = re.split(r"(?<!Dr\.)(?<!Dra\.)(?<!Sr\.)(?<!Sra\.)(?<=[.!?])\s+", texto)
    return [f.strip() for f in partes if f.strip()]


def _autor(a: str | None) -> str | None:
    return a[:1].upper() + a[1:] if a else None


def _relacao(frase: str) -> str:
    f = frase.lower()
    if re.search(r"\b(fica|ficava|mudou|mudar|mora|morar|endereço|consultório|localizad)", f):
        return "LOCALIZADO_EM"
    if re.search(r"\btrabalh", f):
        return "TRABALHA_EM"
    return "RELACIONADO_A"


def _como_lista(v: Any) -> list[Any]:
    if isinstance(v, list):
        return v
    if isinstance(v, str):
        try:
            x = json.loads(v)
            return x if isinstance(x, list) else [x]
        except ValueError:
            return []
    return [v] if v else []


def _nome(x: Any) -> str:
    return str(x.get("name", "")) if isinstance(x, dict) else str(x)


def _fato_de(x: Any) -> str:
    if isinstance(x, dict):
        return str(x.get("fact", ""))
    return str(x)


def _idx(x: Any, padrao: int) -> int:
    return int(x.get("idx", padrao)) if isinstance(x, dict) else padrao


class ClienteFalsoGrafo(LLMClient):
    """Responde cada prompt do Graphiti por regras fixas. Conta tokens como se fosse um modelo de verdade
    (~3,5 caracteres por token), para a trava de custo e o livro de gastos serem exercitados nos testes."""

    def __init__(self) -> None:
        super().__init__(LLMConfig(api_key="falso", model="falso", small_model="falso"))
        self.chamadas: list[str] = []

    async def _generate_response(
        self,
        messages: list[Any],
        response_model: type[BaseModel] | None = None,
        max_tokens: int = 0,
        model_size: ModelSize = ModelSize.medium,
        *,
        model: str | None,
    ) -> dict[str, typing.Any]:
        raise NotImplementedError("use generate_response")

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
        ctx_par = CONTEXTO.get()
        ctx = ctx_par[1] if ctx_par and ctx_par[0] == prompt_name else {}
        nome = prompt_name or ""
        self.chamadas.append(nome)
        fn = getattr(self, "_p_" + nome.replace(".", "__"), None)
        resposta = fn(ctx) if fn else _minimo(response_model)
        entrada = sum(len(getattr(m, "content", "")) for m in messages)
        self.token_tracker.record(prompt_name, -(-entrada // 4), -(-len(json.dumps(resposta)) // 4))
        return resposta

    # -- entidades

    def _entidades(self, conteudo: str) -> list[str]:
        nomes: list[str] = []
        for _, autor, texto in _linhas(conteudo):
            for n in ([_autor(autor)] if autor else []) + entidades_da_frase(texto):
                if n and n not in nomes:
                    nomes.append(n)
        return nomes

    def _p_extract_nodes__extract_message(self, ctx: dict[str, Any]) -> dict[str, Any]:
        nomes = self._entidades(ctx.get("episode_content", ""))
        return {"extracted_entities": [{"name": n, "entity_type_id": 0, "episode_indices": [0]} for n in nomes]}

    _p_extract_nodes__extract_text = _p_extract_nodes__extract_message
    _p_extract_nodes__extract_json = _p_extract_nodes__extract_message

    def _p_dedupe_nodes__nodes(self, ctx: dict[str, Any]) -> dict[str, Any]:
        extraidos = _como_lista(ctx.get("extracted_nodes"))
        existentes = _como_lista(ctx.get("existing_nodes"))
        res = []
        for i, e in enumerate(extraidos):
            nome = _nome(e)
            cand = next(
                (int(x.get("candidate_id", j)) for j, x in enumerate(existentes) if _nome(x).lower() == nome.lower()),
                -1,
            )
            res.append(
                {"id": int(e.get("id", i)) if isinstance(e, dict) else i, "name": nome, "duplicate_candidate_id": cand}
            )
        return {"entity_resolutions": res}

    def _resumos(self, ctx: dict[str, Any]) -> dict[str, Any]:
        texto = " ".join(t for _, _, t in _linhas(ctx.get("episode_content", "")))
        for ep in _como_lista(ctx.get("previous_episodes")):
            texto += " " + " ".join(t for _, _, t in _linhas(ep.get("content", "") if isinstance(ep, dict) else ep))
        out = []
        for e in _como_lista(ctx.get("entities")):
            nome = _nome(e)
            frases = [f for f in _frases(texto) if nome.lower() in f.lower()]
            out.append({"name": nome, "summary": " ".join(frases)[:250]})
        return {"summaries": out}

    _p_extract_nodes__extract_summaries_batch = _resumos
    _p_extract_nodes__extract_entity_summaries_from_episodes = _resumos

    # -- fatos

    def _p_extract_edges__edge(self, ctx: dict[str, Any]) -> dict[str, Any]:
        conhecidos = {_nome(n) for n in _como_lista(ctx.get("nodes"))}
        arestas = []
        for quando, autor, texto in _linhas(ctx.get("episode_content", "")):
            falante = _autor(autor)
            for frase in _frases(texto):
                nomes = [n for n in entidades_da_frase(frase) if not conhecidos or n in conhecidos]
                if len(nomes) == 1 and falante and falante != nomes[0]:
                    nomes = [falante, nomes[0]]
                rel = _relacao(frase)
                for alvo in nomes[1:]:
                    arestas.append(
                        {
                            "source_entity_name": nomes[0],
                            "target_entity_name": alvo,
                            "relation_type": rel,
                            "fact": f"{nomes[0]} {rel} {alvo}: {frase}",
                            "valid_at": quando,
                            "invalid_at": None,
                            "episode_indices": [0],
                        }
                    )
        return {"edges": arestas}

    def _p_dedupe_edges__resolve_edge(self, ctx: dict[str, Any]) -> dict[str, Any]:
        existentes = _como_lista(ctx.get("existing_edges"))
        candidatos = _como_lista(ctx.get("edge_invalidation_candidates"))
        bruto = ctx.get("new_edge")
        if isinstance(bruto, str):
            bruto = (_como_lista(bruto) or [bruto])[0]
        novo = _fato_de(bruto)
        m_novo = _FATO.match(novo)
        dup, contra = [], []
        for i, x in enumerate(existentes):
            if _fato_de(x).strip() == novo.strip():
                dup.append(_idx(x, i))
        for i, x in enumerate(existentes + candidatos):
            m = _FATO.match(_fato_de(x))
            if (
                m
                and m_novo
                and m.group(2) in _FUNCIONAIS
                and (m.group(1), m.group(2)) == (m_novo.group(1), m_novo.group(2))
                and m.group(3) != m_novo.group(3)
            ):
                contra.append(_idx(x, i))
        return {"duplicate_facts": dup, "contradicted_facts": contra}


def _minimo(modelo: type[BaseModel] | None) -> dict[str, Any]:
    """Resposta válida mínima para prompts que o falso não trata (listas vazias, textos vazios)."""
    if modelo is None:
        return {}
    out: dict[str, Any] = {}
    for nome, campo in modelo.model_fields.items():
        if not campo.is_required():
            continue
        tipo = str(campo.annotation)
        out[nome] = [] if "list" in tipo else "" if "str" in tipo else 0 if "int" in tipo else None
    return out
