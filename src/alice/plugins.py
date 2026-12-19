"""Plugins instalados: servidores MCP com um manifesto da Alice ao lado (ver o doc, Ferramentas plugáveis).

Versão mínima, antes do registro completo da fatia 7: o núcleo acha os plugins pelo ponto de entrada
``alice.plugins`` (cada pacote instalado declara uma função que devolve o seu ``alice-plugin.json``),
monta o comando do servidor e decide quais ferramentas o modelo pode chamar.

Sem portão de permissão ainda, o modelo só recebe ferramenta de ``leitura`` ou ``escrita_local``, ou
uma ``age_fora`` que o manifesto marca com ``liberado_sem_aprovacao`` (um caso que o dono liberou,
com a aprovação do resto feita dentro do próprio plugin). ``age_fora`` e ``gasta_dinheiro`` sem isso
ficam de fora até a fatia 7.

``ALICE_PLUGINS``: vazio ou ausente liga todos os instalados; ``nenhum`` desliga todos; uma lista
separada por vírgulas liga só esses.
"""

from __future__ import annotations

import importlib
import os
import sys
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from importlib.metadata import entry_points
from pathlib import Path
from typing import Any

GRUPO = "alice.plugins"
RISCOS_LIVRES = ("leitura", "escrita_local")


@dataclass(frozen=True)
class Plugin:
    nome: str
    manifesto: dict[str, Any]
    ferramentas: tuple[str, ...] = field(default=())  # nomes do MCP que o modelo pode chamar
    instrucoes: str = ""

    def servidor_mcp(self, pasta_alice: str | Path) -> dict[str, Any]:
        """Entrada de ``mcpServers`` (formato do Claude Code e de outros clientes MCP)."""
        t = self.manifesto.get("transporte") or {}
        if t.get("tipo") != "stdio":
            raise ValueError(f"plugin {self.nome}: só transporte stdio por enquanto")
        cmd = [sys.executable if p == "{python}" else str(p) for p in t["comando"]]
        # Só caminhos, nunca segredos: esta configuração vai na linha de comando do cliente MCP.
        return {"command": cmd[0], "args": cmd[1:], "env": {"ALICE_HOME": str(Path(pasta_alice).expanduser())}}

    def ferramentas_qualificadas(self) -> list[str]:
        return [f"mcp__{self.nome}__{f}" for f in self.ferramentas]


def ferramentas_liberadas(manifesto: dict[str, Any]) -> tuple[str, ...]:
    out = []
    for nome, regra in (manifesto.get("ferramentas") or {}).items():
        risco = (regra or {}).get("risco", "age_fora")  # na dúvida, trata como age_fora
        if risco in RISCOS_LIVRES or (risco == "age_fora" and regra.get("liberado_sem_aprovacao")):
            out.append(nome)
    return tuple(out)


def de_manifesto(m: dict[str, Any]) -> Plugin:
    nome = m["nome"]
    if not nome.replace("-", "").replace("_", "").isalnum():
        raise ValueError(f"nome de plugin inválido: {nome!r}")
    return Plugin(nome, m, ferramentas_liberadas(m), m.get("instrucoes_modelo", ""))


def _escolhidos(env: str | None) -> set[str] | None:
    env = (env or "").strip()
    if not env:
        return None  # todos
    if env == "nenhum":
        return set()
    return {n.strip() for n in env.split(",") if n.strip()}


def carregar(
    fontes: Iterable[Callable[[], dict[str, Any]]] | None = None, *, escolha: str | None = None
) -> list[Plugin]:
    """Plugins instalados e ligados. Um plugin quebrado é pulado com aviso, sem derrubar a Alice."""
    if fontes is None:
        fontes = [ep.load for ep in entry_points(group=GRUPO)]
    quero = _escolhidos(escolha if escolha is not None else os.environ.get("ALICE_PLUGINS"))
    out: list[Plugin] = []
    for fonte in fontes:
        try:
            carregado = fonte()
            m = carregado() if callable(carregado) else carregado
            p = de_manifesto(m)
        except Exception as e:  # noqa: BLE001 (um plugin com defeito não pode impedir a conversa)
            print(f"alice: plugin ignorado ({type(e).__name__}: {e})", file=sys.stderr)
            continue
        if quero is None or p.nome in quero:
            out.append(p)
    return out


def paineis(plugins: Iterable[Plugin], base: str | Path) -> list[Any]:
    """Os painéis de conexão (tela Conectores) dos plugins que declaram ``"painel": "modulo:Classe"``."""
    out = []
    for p in plugins:
        alvo = p.manifesto.get("painel")
        if not alvo:
            continue
        try:
            modulo, _, classe = alvo.partition(":")
            out.append(getattr(importlib.import_module(modulo), classe)(Path(base).expanduser()))
        except Exception as e:  # noqa: BLE001 (o painel de um plugin com defeito não derruba a API)
            print(f"alice: painel do plugin {p.nome} ignorado ({type(e).__name__}: {e})", file=sys.stderr)
    return out


def instrucoes(plugins: Iterable[Plugin]) -> str:
    return "\n\n".join(p.instrucoes for p in plugins if p.instrucoes)
