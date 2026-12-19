# Alice

Assistente pessoal de IA do Felipe. Este repositório é privado.

## Fatia 1: fundação da memória

- SQLite (WAL, FTS5) é a fonte de verdade: `episodio`, `tombstone`, `fato`, `entidade`, `regra`.
- Acesso ao banco atrás de `alice.repositorio.Repositorio` (trocável por Postgres).
- Ids determinísticos: reingerir o mesmo episódio não duplica.
- Redação de segredos (regex + entropia) antes de gravar.
- `ver_fonte` e `esquecer` (apaga e grava tombstone que impede reingestão).
- Servidor MCP (`alice-memoria`) com `registrar`, `recall`, `ver_fonte`, `esquecer`.

## Uso

    python -m venv .venv && .venv/bin/pip install -e '.[dev]'
    .venv/bin/pytest
    ALICE_DB=~/.alice/memoria.db .venv/bin/alice-memoria

Nada do código ou dos dados do trabalho entra aqui.
