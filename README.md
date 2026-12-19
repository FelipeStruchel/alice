# Alice

Assistente pessoal de IA do Felipe. Este repositório é privado.

## Fatia 1: fundação da memória

- SQLite (WAL, FTS5) é a fonte de verdade: `episodio`, `tombstone`, `fato`, `entidade`, `regra`.
- Acesso ao banco atrás de `alice.repositorio.Repositorio` (trocável por Postgres).
- Ids determinísticos: reingerir o mesmo episódio não duplica.
- Redação de segredos (regex + entropia) antes de gravar.
- `ver_fonte` e `esquecer` (apaga e grava tombstone que impede reingestão).
- Servidor MCP (`alice-memoria`) com `registrar`, `recall`, `ver_fonte`, `esquecer`.

## Fatia 2: conversa (backend pronto, frontend aguardando design)

- `alice.llm`: interface `ProvedorLLM` + adaptador `claude-cli` (Claude Code com o login do Felipe, isolado:
  sem config de usuário, sem ferramentas nativas, só `recall` e `ver_fonte` da memória). Troca por `ALICE_LLM`.
- `alice.nucleo`: junta memória, cofre, conversas e LLM. Recall por palavras-chave antes de cada resposta;
  cada mensagem do Felipe vira episódio. Segredos e valores do cofre são redigidos antes do modelo.
- `alice.cofre`: valor cifrado (Fernet), chave mestra em arquivo 0600 fora do banco, só metadados fora do núcleo.
- `alice.api` (`alice-api`): FastAPI em 127.0.0.1:8765, com checagem de Host/Origin. Serve `web/` se existir.
- O frontend (`web/`) só começa depois da aprovação do design.

## Uso

    python -m venv .venv && .venv/bin/pip install -e '.[dev]'
    .venv/bin/pytest
    ALICE_DB=~/.alice/memoria.db .venv/bin/alice-memoria
    .venv/bin/alice-api   # API local; dados em ~/.alice (ALICE_HOME)
    ALICE_TEST_CLI=1 .venv/bin/pytest tests/test_llm.py   # inclui o claude-cli real

Nada do código ou dos dados do trabalho entra aqui.
