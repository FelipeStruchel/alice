"""Modelo de extração do grafo: OpenAI, Gemini, DeepSeek ou o falso dos testes.

A conversa da Alice continua pela assinatura (claude-cli). A extração do Graphiti faz milhares de chamadas
pequenas, então vai para um modelo barato pela API, escolhido aqui:

  ALICE_GRAFO_PROVEDOR   gemini | openai | deepseek | openai-compativel | falso   (padrão: falso, não gasta)
  ALICE_GRAFO_MODELO     o modelo do provedor (padrão abaixo, por provedor)
  Chave da API, nesta ordem: ALICE_GRAFO_CHAVE_ARQUIVO (arquivo só com a chave, modo 600); a variável de
                         sempre do provedor no ambiente (GOOGLE_API_KEY ou GEMINI_API_KEY, OPENAI_API_KEY,
                         DEEPSEEK_API_KEY, ALICE_GRAFO_API_KEY); a mesma variável em ~/.alice/segredos.env
                         (linhas NOME=valor, modo 600; ALICE_SEGREDOS muda o caminho).
  ALICE_GRAFO_PRECO      "entrada,saida" em US$ por milhão de tokens, se o modelo não estiver na tabela.
  ALICE_GRAFO_URL_BASE   só para openai-compativel: a URL da API (por exemplo, a do OpenRouter).
  ALICE_GRAFO_JSON       só para openai-compativel: json_object (padrão) ou json_schema.
  ALICE_GRAFO_PENSAR     só para Gemini 3.x: nível de "pensamento" (low, o padrão; minimal, medium, high).
                         Nem todo modelo aceita minimal (o gemini-3.8-flash recusa). Pensar mais custa mais:
                         os tokens de pensamento são cobrados como saída.

A chave nunca vai para log, livro de gastos nem mensagem de erro.
"""

from __future__ import annotations

import contextvars
import os
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from graphiti_core.llm_client.client import LLMClient
from graphiti_core.llm_client.config import LLMConfig


@dataclass(frozen=True)
class Provedor:
    nome: str
    modelo_padrao: str
    variaveis_chave: tuple[str, ...]
    url_base: str | None = None


PROVEDORES: dict[str, Provedor] = {
    "gemini": Provedor("gemini", "gemini-3.8-flash", ("GOOGLE_API_KEY", "GEMINI_API_KEY")),
    "openai": Provedor("openai", "gpt-6-luna", ("OPENAI_API_KEY",)),
    "deepseek": Provedor("deepseek", "deepseek-flash", ("DEEPSEEK_API_KEY",), "https://api.deepseek.com"),
    # Qualquer API no formato da OpenAI (OpenRouter, vLLM, Ollama): URL, modelo e preço vêm da configuração.
    "openai-compativel": Provedor("openai-compativel", "", ("ALICE_GRAFO_API_KEY",)),
    "falso": Provedor("falso", "falso", ()),
}

# Tokens de "pensamento" da última chamada ao Gemini (o cliente do Graphiti não os conta, mas eles são cobrados).
_PENSAMENTO: contextvars.ContextVar[int] = contextvars.ContextVar("alice_pensamento_gemini", default=0)


class ErroProvedor(RuntimeError):
    pass


def _erro_de_limite() -> type[Exception]:
    from graphiti_core.llm_client.errors import RateLimitError

    return RateLimitError


class NivelDePensamentoRecusado(ErroProvedor, _erro_de_limite()):  # type: ignore[misc]
    """O modelo recusou o nível de pensamento: é configuração, não adianta tentar de novo. Herda do erro de
    limite do Graphiti só para o cliente dele não reenviar a chamada; `passageiro = False` faz a Alice não
    esperar nem tentar de novo."""

    passageiro = False


def _arquivo_privado(caminho: str, nome: str) -> str:
    try:
        modo = os.stat(caminho).st_mode
    except OSError:
        raise ErroProvedor(f"{nome} não encontrado") from None
    if os.name == "posix" and modo & 0o077:
        raise ErroProvedor(f"{nome} deve ter modo 600 (chmod 600)")
    with open(caminho, encoding="utf-8") as f:
        return f.read()


def ler_segredos(env: Mapping[str, str]) -> dict[str, str]:
    """~/.alice/segredos.env (ou ALICE_SEGREDOS): linhas NOME=valor, # para comentário, "export " opcional.
    Arquivo ausente vale como vazio; arquivo que outros usuários podem ler é recusado."""
    base = env.get("ALICE_HOME") or "~/.alice"
    caminho = os.path.expanduser(env.get("ALICE_SEGREDOS") or os.path.join(base, "segredos.env"))
    if not os.path.exists(caminho):
        return {}
    out: dict[str, str] = {}
    for linha in _arquivo_privado(caminho, "o arquivo de segredos (segredos.env)").splitlines():
        linha = linha.strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        nome, _, valor = linha.removeprefix("export ").partition("=")
        out[nome.strip()] = valor.strip().strip("'\"")
    return out


def ler_chave(provedor: Provedor, env: Mapping[str, str] | None = None) -> str:
    env = os.environ if env is None else env
    arquivo = (env.get("ALICE_GRAFO_CHAVE_ARQUIVO") or "").strip()
    chave = ""
    if arquivo:
        chave = _arquivo_privado(os.path.expanduser(arquivo), "o arquivo de chave (ALICE_GRAFO_CHAVE_ARQUIVO)").strip()
    for fonte in (env, None):
        if chave:
            break
        valores = env if fonte is not None else ler_segredos(env)
        chave = next((valores[v].strip() for v in provedor.variaveis_chave if (valores.get(v) or "").strip()), "")
    if not chave:
        nomes = " ou ".join(provedor.variaveis_chave)
        raise ErroProvedor(
            f"sem chave para {provedor.nome}: defina {nomes} no ambiente ou em ~/.alice/segredos.env (modo 600), "
            "ou ALICE_GRAFO_CHAVE_ARQUIVO"
        )
    return chave


def escolher(
    env: Mapping[str, str] | None = None, provedor: str | None = None, modelo: str | None = None
) -> tuple[Provedor, str]:
    env = os.environ if env is None else env
    nome = (provedor or env.get("ALICE_GRAFO_PROVEDOR") or "falso").strip().lower()
    if nome not in PROVEDORES:
        raise ErroProvedor(f"provedor {nome!r} desconhecido; use {', '.join(PROVEDORES)}")
    p = PROVEDORES[nome]
    m = (modelo or env.get("ALICE_GRAFO_MODELO") or p.modelo_padrao).strip()
    if not m:
        raise ErroProvedor(f"{nome} precisa do modelo: defina ALICE_GRAFO_MODELO ou use --modelo")
    return p, m


def criar_cliente(
    provedor: str | None = None, modelo: str | None = None, env: Mapping[str, str] | None = None
) -> tuple[LLMClient, Provedor, str]:
    """Cliente do Graphiti para a extração. Ainda sem trava: quem usa embrulha em `ClienteComTrava`."""
    p, m = escolher(env, provedor, modelo)
    if p.nome == "falso":
        from .llm_falso import ClienteFalsoGrafo

        return ClienteFalsoGrafo(), p, m
    chave = ler_chave(p, env)
    if p.nome == "openai":
        from graphiti_core.llm_client.openai_client import OpenAIClient

        return OpenAIClient(config=LLMConfig(api_key=chave, model=m, small_model=m)), p, m
    if p.nome == "deepseek":
        from graphiti_core.llm_client.openai_generic_client import OpenAIGenericClient

        cfg = LLMConfig(api_key=chave, model=m, small_model=m, base_url=p.url_base)
        # A API da DeepSeek aceita JSON livre, não esquema estrito.
        return OpenAIGenericClient(config=cfg, structured_output_mode="json_object"), p, m
    if p.nome == "openai-compativel":
        from graphiti_core.llm_client.openai_generic_client import OpenAIGenericClient

        url = (env.get("ALICE_GRAFO_URL_BASE") or "").strip()
        if not url.startswith(("https://", "http://127.0.0.1", "http://localhost")):
            raise ErroProvedor("openai-compativel precisa de ALICE_GRAFO_URL_BASE em https (ou local)")
        modo = (env.get("ALICE_GRAFO_JSON") or "json_object").strip()
        if modo not in ("json_object", "json_schema"):
            raise ErroProvedor("ALICE_GRAFO_JSON deve ser json_object ou json_schema")
        cfg = LLMConfig(api_key=chave, model=m, small_model=m, base_url=url)
        return OpenAIGenericClient(config=cfg, structured_output_mode=modo), p, m  # type: ignore[arg-type]
    return criar_gemini(chave, m, env), p, m


def criar_gemini(chave: str, modelo: str, env: Mapping[str, str], cliente_genai: Any = None) -> LLMClient:
    try:
        from google.genai import types
        from graphiti_core.llm_client.gemini_client import GeminiClient
    except ImportError as e:
        raise ErroProvedor("para o Gemini, instale o extra: pip install -e '.[grafo-gemini]'") from e

    nivel = (env.get("ALICE_GRAFO_PENSAR") or "").strip().upper()
    if modelo.startswith("gemini-2.5"):
        pensar = types.ThinkingConfig(thinking_budget=0)  # sem gastar com "pensar"
    elif nivel in ("", "MINIMAL", "LOW", "MEDIUM", "HIGH"):
        pensar = types.ThinkingConfig(thinking_level=types.ThinkingLevel(nivel or "LOW"))
    else:
        raise ErroProvedor("ALICE_GRAFO_PENSAR deve ser minimal, low, medium ou high")

    from graphiti_core.llm_client.errors import RateLimitError

    class GeminiContandoPensamento(GeminiClient):
        """Duas correções sobre o cliente do Graphiti:
        - conta o pensamento, que o Gemini cobra como saída, mas o cliente do Graphiti não soma;
        - servidor ocupado (503) e afins sobem como erro passageiro, em vez de o cliente reenviar na hora três
          vezes com uma mensagem de "resposta inválida". Quem espera e tenta de novo é o `ClienteComTrava`."""

        async def _generate_response(self, *a: Any, **kw: Any) -> Any:
            tok = _PENSAMENTO.set(0)
            try:
                resposta, entrada, saida = await super()._generate_response(*a, **kw)
                return resposta, entrada, saida + _PENSAMENTO.get()
            except RateLimitError:
                raise
            except Exception as e:
                for x in (e, e.__cause__):
                    codigo = getattr(x, "code", None)
                    texto = str(x).lower()
                    if "thinking level" in texto and "not supported" in texto:
                        raise NivelDePensamentoRecusado(
                            f"o modelo {modelo} não aceita o nível de pensamento pedido; "
                            "defina ALICE_GRAFO_PENSAR=low (ou medium)"
                        ) from e
                    if codigo in (500, 502, 503, 504) or "unavailable" in texto or "overloaded" in texto:
                        raise RateLimitError(f"Gemini ocupado: {str(x)[:200]}") from e
                raise
            finally:
                _PENSAMENTO.reset(tok)

    cfg = LLMConfig(api_key=chave, model=modelo, small_model=modelo)
    c = GeminiContandoPensamento(config=cfg, thinking_config=pensar, client=cliente_genai)
    c.client = _ClienteGenai(c.client)
    return c


class _Modelos:
    def __init__(self, modelos: Any):
        self._m = modelos

    async def generate_content(self, **kw: Any) -> Any:
        r = await self._m.generate_content(**kw)
        uso = getattr(r, "usage_metadata", None)
        _PENSAMENTO.set(int(getattr(uso, "thoughts_token_count", 0) or 0) if uso else 0)
        return r

    def __getattr__(self, nome: str) -> Any:
        return getattr(self._m, nome)


class _Aio:
    def __init__(self, aio: Any):
        self._aio, self.models = aio, _Modelos(aio.models)

    def __getattr__(self, nome: str) -> Any:
        return getattr(self._aio, nome)


class _ClienteGenai:
    def __init__(self, cliente: Any):
        self._c, self.aio = cliente, _Aio(cliente.aio)

    def __getattr__(self, nome: str) -> Any:
        return getattr(self._c, nome)
