"""Servidor MCP local da memória (stdio). Ferramentas: registrar, recall, ver_fonte, esquecer."""

from __future__ import annotations

import os
from datetime import datetime
from pathlib import Path
from typing import Any

from mcp.server.mcpserver import MCPServer

from .memoria import Memoria
from .sqlite_repo import RepositorioSQLite


def caminho_padrao() -> Path:
    return Path(os.environ.get("ALICE_DB", "~/.alice/memoria.db")).expanduser()


def criar_servidor(db: str | Path | None = None) -> MCPServer:
    caminho = Path(db) if db else caminho_padrao()
    caminho.parent.mkdir(parents=True, exist_ok=True)
    mem = Memoria(RepositorioSQLite(caminho))
    srv = MCPServer("alice-memoria")

    @srv.tool()
    def registrar(
        texto: str,
        origem: str,
        escopo: str,
        autor: str = "felipe",
        ocorreu_em: str | None = None,
        ref_externa: str | None = None,
    ) -> dict[str, Any]:
        """Grava um episódio na memória (segredos são redigidos antes). Para não duplicar ao
        reingerir, passe ref_externa (id da mensagem na origem) ou o mesmo ocorreu_em (ISO 8601)."""
        r = mem.registrar(
            texto,
            origem=origem,
            escopo=escopo,
            autor=autor,
            ocorreu_em=datetime.fromisoformat(ocorreu_em) if ocorreu_em else None,
            ref_externa=ref_externa,
        )
        return {
            "id": r.id,
            "novo": r.novo,
            "bloqueado": r.bloqueado,
            "redacoes": r.redacoes,
            "ocorreu_em": r.ocorreu_em,
        }

    @srv.tool()
    def recall(consulta: str, escopo: str | None = None, limite: int = 10) -> list[dict[str, Any]]:
        """Busca lexical (FTS5) nos episódios. Cada item traz episodio_id para ver_fonte."""
        return mem.recall(consulta, escopo=escopo, limite=limite)

    @srv.tool()
    def ver_fonte(episodio_id: str) -> dict[str, Any] | None:
        """Devolve o episódio de origem (texto redigido, autor, origem, datas)."""
        return mem.ver_fonte(episodio_id)

    @srv.tool()
    def esquecer(episodio_ids: list[str], motivo: str = "") -> dict[str, Any]:
        """Apaga os episódios e grava tombstone que impede reingestão. Irreversível."""
        return mem.esquecer(episodio_ids, motivo)

    return srv


def main() -> None:
    criar_servidor().run("stdio")


if __name__ == "__main__":
    main()
