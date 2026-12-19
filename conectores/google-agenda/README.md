# Conector google-agenda

Conector da Alice para o Google Agenda, no formato do catálogo `alice-conectores`: cria e lista eventos; convites
para outras pessoas viram pedido de aprovação. Como ligar e como funciona: [docs/conectores.md](../../docs/conectores.md).

| Arquivo | Papel |
| --- | --- |
| `server.json` | Manifesto: o `server.json` do registro do MCP com o bloco `alice` (login, escopos, risco de cada ferramenta, config). |
| `agenda.py` | Cliente fino da API v3: listar, criar e convidar. Recebe só um access token de vida curta do núcleo. |
| `servidor.py` | Servidor MCP (stdio) com `listar_eventos`, `criar_evento` e `convidar_pessoas`. Nenhuma ferramenta aprova. |
| `pendentes.py` | Convites esperando o sim do dono (vencem em 24 h), pedidos guardados e o histórico. |
| `extras.py` | O que a tela Conectores mostra a mais: histórico, convites, a conta e a leitura de teste ao conectar. |
| `cli.py` | `alice-agenda`: ver, aprovar e recusar convites pelo terminal. |

O login e os tokens não moram aqui: são do núcleo (`alice.conexoes`). Os testes usam o Google falso do núcleo
(`alice.conexoes.falso`): nenhum chama a API real.
