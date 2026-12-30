"""ProvedorLLM: o núcleo nunca chama um modelo direto, só esta interface.

Trocar de modelo = escrever outro adaptador que cumpre o Protocol e mudar
`ALICE_LLM` (ver `criar_provedor`).
"""

from __future__ import annotations

import os
import threading
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any, Literal, Protocol

TipoEvento = Literal["texto", "fim", "erro", "lembrancas", "etapa", "parada", "cartoes", "montando", "arquivos"]


@dataclass(frozen=True)
class Evento:
    tipo: TipoEvento
    texto: str = ""  # pedaço de texto ("texto"), mensagem de erro ("erro") ou o que ela está fazendo ("etapa")
    sessao_id: str | None = None  # só no "fim": id para retomar a sessão, se o provedor tiver
    # carga estruturada ("lembrancas": o que a memória trouxe; "etapa": {"depois": frase no passado}; "cartoes": o que
    # espera um clique dele, ver alice.cartoes; "montando": {"tipo"}, com o nome do arquivo no texto; "arquivos": o que
    # ela fez, leu e perguntou nesta resposta, ver Nucleo.anexos_da_resposta)
    dados: Any = None


class ProvedorLLM(Protocol):
    def conversar(
        self,
        prompt: str,
        *,
        sistema: str,
        sessao_id: str | None = None,
        cancelar: threading.Event | None = None,
        imagens: list[bytes] | None = None,
        contexto: dict[str, str] | None = None,
    ) -> Iterator[Evento]:
        """Responde em streaming. `sessao_id` retoma uma sessão do provedor, se ele suportar.

        `imagens`: fotos (JPEG) que vão junto da mensagem, só quando há alguma. `contexto`: o que as ferramentas
        precisam saber desta resposta (a conversa, de onde veio), só na conversa.

        Além de "texto", pode mandar "etapa" (o que está fazendo, por exemplo usando uma ferramenta).
        Quando `cancelar` é ligado, para o quanto antes e termina com "parada" no lugar de "fim"."""

    def completar_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        """Saída estruturada (extração e classificação). Fatia 3 em diante."""


class ProvedorIndisponivel(RuntimeError):
    pass


def _ligados() -> list:
    from ..conexoes import pasta_alice
    from ..portao import conectores_ligados

    return conectores_ligados(pasta_alice())


def criar_provedor(nome: str | None = None) -> ProvedorLLM:
    """Escolhe o adaptador por configuração: ALICE_LLM (padrão: claude-cli)."""
    nome = nome or os.environ.get("ALICE_LLM", "claude-cli")
    if nome == "claude-cli":
        from .claude_cli import ClaudeCLI

        return ClaudeCLI(conectores=_ligados)
    if nome == "falso":  # só para testes (máquina limpa no CI): responde um texto fixo, sem rede nem custo
        from .falso import ProvedorFalso

        return ProvedorFalso("Anotado.")
    raise ProvedorIndisponivel(
        f"provedor '{nome}' não existe ainda (disponível: claude-cli; anthropic-api e "
        "openai-compativel entram quando forem precisos)"
    )


def criar_provedor_sintese(nome: str | None = None, modelo: str | None = None) -> ProvedorLLM:
    """Provedor da síntese do recall: sem ferramentas nem memória (só lê o que recebe no prompt).
    ALICE_LLM_SINTESE escolhe o adaptador (padrão: o mesmo de ALICE_LLM) e ALICE_MODELO_SINTESE o modelo,
    por exemplo haiku, que basta para responder em 60 palavras."""
    nome = nome or os.environ.get("ALICE_LLM_SINTESE") or os.environ.get("ALICE_LLM", "claude-cli")
    modelo = modelo or os.environ.get("ALICE_MODELO_SINTESE") or None
    if nome == "claude-cli":
        from .claude_cli import ClaudeCLI

        return ClaudeCLI(memoria=False, modelo=modelo, timeout=120)
    if nome == "falso":
        from .falso import ProvedorFalso

        return ProvedorFalso("Não consta.")
    raise ProvedorIndisponivel(f"provedor de síntese '{nome}' não existe ainda (disponível: claude-cli)")


def criar_provedor_leitura(nome: str | None = None) -> ProvedorLLM:
    """Provedor das tarefas agendadas, que rodam sem ninguém olhando: memória e conectores só para ler (nem
    rascunho na fila de aprovação). Mesmo adaptador de ALICE_LLM."""
    nome = nome or os.environ.get("ALICE_LLM", "claude-cli")
    if nome == "claude-cli":
        from .claude_cli import ClaudeCLI

        return ClaudeCLI(conectores=_ligados, so_leitura=True)
    if nome == "falso":
        from .falso import ProvedorFalso

        return ProvedorFalso('{"so_lembrete": true}')
    raise ProvedorIndisponivel(f"provedor '{nome}' não existe ainda (disponível: claude-cli)")
