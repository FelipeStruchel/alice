# Alice

Uma assistente pessoal de IA com memória de verdade: lembra do que você contou, mostra de onde tirou cada
lembrança, esquece quando você pede e nunca vê as suas senhas. Roda no seu computador, com os seus dados
num SQLite local, e o modelo de linguagem é uma peça trocável.

> Em construção, em etapas. Hoje funcionam a memória, a conversa no navegador e o cofre de segredos.

## O que a torna diferente

- **Memória auditável.** Cada coisa que você diz vira um episódio com id determinístico. As lembranças usadas
  numa resposta aparecem na margem, e dá para abrir a fonte original de cada uma.
- **Esquecer é de verdade.** `esquecer` apaga o episódio e grava um tombstone, que impede que a mesma
  informação volte numa reingestão.
- **Segredos nunca chegam ao modelo.** Senhas, tokens, cartões e códigos são redigidos (regex + entropia)
  antes de gravar ou enviar qualquer coisa ao modelo. O cofre guarda valores cifrados, com a chave fora do
  banco, e o modelo só enxerga que um segredo existe, nunca o valor.
- **Modelo trocável.** O núcleo fala com uma interface `ProvedorLLM`. O primeiro adaptador usa o Claude Code
  CLI isolado (sem configuração do usuário, sem ferramentas nativas, só a memória); outros modelos entram
  como novos adaptadores.
- **Local e fechado por padrão.** A API escuta só em `127.0.0.1`, confere `Host` e `Origin` e envia CSP.

## Arquitetura

```mermaid
flowchart LR
    W[Frontend web] -- "HTTP + SSE (127.0.0.1)" --> A[API FastAPI]
    A --> N[Núcleo]
    N --> R[Redação de segredos]
    N --> C[Cofre cifrado]
    N --> M[Memória]
    N --> L[ProvedorLLM]
    L --> CLI[claude-cli isolado]
    CLI -- "MCP: recall, ver_fonte" --> MCP[Servidor MCP da memória]
    MCP --> M
    M --> DB[(SQLite WAL + FTS5)]
```

| Módulo | Papel |
| --- | --- |
| `alice.memoria` / `alice.sqlite_repo` | Episódios, fatos, entidades, regras e tombstones. SQLite (WAL, FTS5) é a fonte de verdade, atrás da interface `Repositorio`, trocável por Postgres. |
| `alice.ids` | Ids determinísticos: reingerir o mesmo episódio não duplica. |
| `alice.redacao` | Redação de segredos por padrões conhecidos e por entropia. |
| `alice.cofre` | Valores cifrados com Fernet, chave mestra em arquivo 0600 fora do banco, só metadados fora do núcleo, máscara também no streaming. |
| `alice.nucleo` | Junta memória, cofre, conversas e LLM. Busca lembranças antes de cada resposta e grava cada mensagem como episódio. |
| `alice.llm` | Interface `ProvedorLLM`, adaptador `claude-cli` (com limite de tempo que encerra o grupo de processos) e um provedor falso para testes. Escolha por `ALICE_LLM`. |
| `alice.mcp_server` | Servidor MCP `alice-memoria` com `registrar`, `recall`, `ver_fonte` e `esquecer`. |
| `alice.api` | FastAPI em `127.0.0.1:8765`: conversa por SSE, memória e cofre (sem rota que leia o valor de um segredo). Serve o `web/`. |
| `web/` | HTML, CSS e JS puros, sem build e com fontes locais: conversa com lembranças na margem, ver fonte, esquecer, tentar de novo, e o cofre. |

## Rodar

Requer Python 3.11 ou mais novo. Para conversar com o adaptador padrão, o [Claude Code](https://claude.com/claude-code)
precisa estar instalado e logado.

```bash
python -m venv .venv && .venv/bin/pip install -e '.[dev]'
.venv/bin/alice-api                     # abre http://localhost:8765 ; dados em ~/.alice (ALICE_HOME)
ALICE_DB=~/.alice/memoria.db .venv/bin/alice-memoria   # só o servidor MCP da memória
```

## Testes

```bash
.venv/bin/pytest                                         # 91 testes, sem rede e sem modelo
ALICE_TEST_CLI=1 .venv/bin/pytest tests/test_llm.py      # inclui o claude-cli real
```

Os testes cobrem ids, redação (com segredos plantados que não podem sobreviver), memória e esquecimento,
cofre, núcleo, servidor MCP e API.

No GitHub Actions, todo pull request roda os testes em Python 3.11 e 3.13 e confere as mensagens de
commit no padrão Conventional Commits. Veja [CONTRIBUTING.md](CONTRIBUTING.md).

## Roteiro

1. Fundação da memória: feito.
2. Conversa no navegador e cofre: feito.
3. Recall por vetor e rerank no lugar da busca por palavras-chave.
4. Frentes: temas que juntam várias conversas, com estado próprio e trabalho assíncrono.
5. Ferramentas plugáveis, como o navegador ([alice-navegador](https://github.com/FelipeStruchel/alice-navegador)),
   app no celular e aprovações.

## Licença

[PolyForm Noncommercial 1.0.0](LICENSE.md). O código é aberto para ler, estudar, modificar e usar sem fins comerciais. Uso comercial, inclusive vender o projeto ou um produto feito a partir dele, não é permitido sem autorização do autor.
