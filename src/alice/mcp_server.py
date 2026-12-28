"""Servidor MCP local da memória (stdio). Ferramentas: registrar, recall, ver_fonte, esquecer."""

from __future__ import annotations

import os
from datetime import datetime
from pathlib import Path
from typing import Any

from mcp.server.mcpserver import MCPServer

from .busca import Busca
from .memoria import Memoria
from .sqlite_repo import RepositorioSQLite
from .vetorial import ServicoVetorial, criar_servico


def caminho_padrao() -> Path:
    return Path(os.environ.get("ALICE_DB", "~/.alice/memoria.db")).expanduser()


def criar_servidor(db: str | Path | None = None, servico: ServicoVetorial | None = None) -> MCPServer:
    caminho = Path(db) if db else caminho_padrao()
    caminho.parent.mkdir(parents=True, exist_ok=True)
    repo = RepositorioSQLite(caminho)
    mem = Memoria(repo)
    busca = Busca(repo, servico if servico is not None else criar_servico())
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
    def recall(consulta: str, escopo: str | None = None, limite: int = 10) -> dict[str, Any]:
        """Busca nos episódios por sentido e por palavras (vetor + FTS5, rerank). Plural, sinônimo e
        frase diferente funcionam. Cada item traz episodio_id para ver_fonte; `cobertura` diz o que foi
        olhado (se o serviço de vetor estava fora, a busca foi só por palavras)."""
        r = busca.buscar(consulta, limite=max(1, min(limite, 50)), escopo=escopo)
        return {"itens": r.itens, "cobertura": r.cobertura.resumo()}

    @srv.tool()
    def ver_fonte(episodio_id: str) -> dict[str, Any] | None:
        """Devolve o episódio de origem (texto redigido, autor, origem, datas)."""
        return mem.ver_fonte(episodio_id)

    @srv.tool()
    def esquecer(episodio_ids: list[str], motivo: str = "") -> dict[str, Any]:
        """Apaga os episódios e grava tombstone que impede reingestão. Irreversível."""
        return mem.esquecer(episodio_ids, motivo)

    @srv.tool()
    def propor_mensagem_whatsapp(contato: str, texto: str, por_que: str = "") -> dict[str, Any]:
        """Deixa um rascunho de mensagem de WhatsApp para a pessoa aprovar, quando ela pedir para mandar algo a
        alguém. Nada é enviado: o rascunho vai para Aprovações e só sai com o sim dela. `contato` é o nome da
        conversa no WhatsApp; `texto` é a mensagem, em primeira pessoa, como ela escreveria."""
        return propor_rascunho(caminho.parent, contato, texto, por_que)

    return srv


def propor_rascunho(pasta: Path, contato: str, texto: str, por_que: str = "") -> dict[str, Any]:
    """Cria só o pedido pendente. Este processo nunca tem a chave que assina aprovações."""
    from .aprovacoes import Aprovacoes
    from .redacao import redigir
    from .whatsapp import conversas_por_nome

    zap = pasta / "whatsapp.db"
    if not zap.exists():
        return {"ok": False, "erro": "o WhatsApp não está configurado neste PC"}
    achadas = conversas_por_nome(zap, contato)
    if not achadas:
        return {"ok": False, "erro": f"nenhuma conversa do WhatsApp chamada {contato}"}
    if len(achadas) > 1:
        return {"ok": False, "erro": "mais de uma conversa com esse nome", "opcoes": [c["nome"] for c in achadas]}
    limpo = redigir(texto.strip()).texto
    if not limpo:
        return {"ok": False, "erro": "mensagem vazia"}
    fila = Aprovacoes(pasta / "aprovacoes.db", None)
    try:
        p = fila.criar(
            "mensagem",
            texto=limpo,
            destino=achadas[0]["nome"],
            origem="pedido",
            por_que=por_que.strip()[:300],
            conversa_ext=achadas[0]["id"],
        )
    finally:
        fila.fechar()
    return {"ok": True, "pedido": p["id"], "para": p["destino"], "situacao": "esperando a aprovação em Aprovações"}


def main() -> None:
    criar_servidor().run("stdio")


if __name__ == "__main__":
    main()
