# Plugin google-agenda

Conector da Alice para o Google Agenda: cria e lista eventos; convites para outras pessoas viram pedido de
aprovação. Como ligar e como funciona: [docs/google-agenda.md](../../docs/google-agenda.md).

| Arquivo | Papel |
| --- | --- |
| `alice-plugin.json` | Manifesto (contrato de plugin): transporte, segredos, escopo OAuth, risco de cada ferramenta, instruções ao modelo. |
| `oauth.py` | Login do Google para app instalado: servidor em `127.0.0.1`, PKCE, troca e renovação do token, revogação. |
| `agenda.py` | Cliente fino da API v3: listar e criar eventos. |
| `pendentes.py` | Convites esperando o sim do dono (vencem em 24 h). |
| `servidor.py` | Servidor MCP (stdio) com `listar_eventos` e `criar_evento`. Nenhuma ferramenta aprova. |
| `cli.py` | `alice-agenda`: registrar o cliente, conectar, desconectar, estado, pendentes, aprovar, recusar. |
| `guarda.py` | Onde os segredos ficam: o cofre da Alice. |

Os testes (`tests/`) usam um Google falso: nenhum chama a API real.
