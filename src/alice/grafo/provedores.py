"""Modelo de extração do grafo: OpenAI, Gemini, DeepSeek ou o falso dos testes.

A conversa da Alice continua pela assinatura (claude-cli). A extração do Graphiti faz milhares de chamadas
pequenas, então vai para um modelo barato pela API, escolhido aqui:

  ALICE_GRAFO_PROVEDOR   openai | gemini | deepseek | falso   (padrão: falso, que não gasta nada)
  ALICE_GRAFO_MODELO     o modelo do provedor (padrão abaixo, por provedor)
  ALICE_GRAFO_CHAVE_ARQUIVO  arquivo com a chave da API (modo 600). Sem ele, a variável de sempre do
                         provedor: OPENAI_API_KEY, GEMINI_API_KEY ou DEEPSEEK_API_KEY.
  ALICE_GRAFO_PRECO      "entrada,saida" em US$ por milhão de tokens, se o modelo não estiver na tabela.

A chave nunca vai para log, livro de gastos nem mensagem de erro.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass

from graphiti_core.llm_client.client import LLMClient
from graphiti_core.llm_client.config import LLMConfig


@dataclass(frozen=True)
class Provedor:
    nome: str
    modelo_padrao: str
    variavel_chave: str | None
    url_base: str | None = None


PROVEDORES: dict[str, Provedor] = {
    "openai": Provedor("openai", "gpt-6-luna", "OPENAI_API_KEY"),
    "gemini": Provedor("gemini", "gemini-2.5-flash-lite", "GEMINI_API_KEY"),
    "deepseek": Provedor("deepseek", "deepseek-flash", "DEEPSEEK_API_KEY", "https://api.deepseek.com"),
    "falso": Provedor("falso", "falso", None),
}


class ErroProvedor(RuntimeError):
    pass


def ler_chave(provedor: Provedor, env: Mapping[str, str] | None = None) -> str:
    env = os.environ if env is None else env
    arquivo = (env.get("ALICE_GRAFO_CHAVE_ARQUIVO") or "").strip()
    if arquivo:
        caminho = os.path.expanduser(arquivo)
        try:
            modo = os.stat(caminho).st_mode
        except OSError:
            raise ErroProvedor("arquivo de chave não encontrado (ALICE_GRAFO_CHAVE_ARQUIVO)") from None
        if os.name == "posix" and modo & 0o077:
            raise ErroProvedor("o arquivo de chave deve ter modo 600 (chmod 600)")
        with open(caminho, encoding="utf-8") as f:
            chave = f.read().strip()
    else:
        chave = (env.get(provedor.variavel_chave or "") or "").strip()
    if not chave:
        raise ErroProvedor(
            f"sem chave para {provedor.nome}: defina ALICE_GRAFO_CHAVE_ARQUIVO (arquivo modo 600) "
            f"ou {provedor.variavel_chave}"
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
    return p, (modelo or env.get("ALICE_GRAFO_MODELO") or p.modelo_padrao).strip()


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
    try:
        from google.genai import types
        from graphiti_core.llm_client.gemini_client import GeminiClient
    except ImportError as e:
        raise ErroProvedor("para o Gemini, instale o extra: pip install -e '.[grafo-gemini]'") from e
    pensar = types.ThinkingConfig(thinking_budget=0) if m.startswith("gemini-2.5") else None  # sem gastar com "pensar"
    return GeminiClient(config=LLMConfig(api_key=chave, model=m, small_model=m), thinking_config=pensar), p, m
