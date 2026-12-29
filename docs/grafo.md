# Memória em grafo (etapa 6)

O log SQLite continua sendo a fonte de verdade. O grafo (Graphiti + Neo4j) é uma **derivação**: dá para
apagar e refazer a partir do log a qualquer hora, sem perder nada. Ele existe para o que o log sozinho faz
mal: saber o que vale **agora** e o que valia **antes**, porque cada fato guarda quando começou e quando
deixou de valer.

```mermaid
flowchart LR
    L[(log SQLite)] -- janelas fechadas --> D[derivador]
    D -- "add_episode (extração por API, com trava)" --> G[(Neo4j)]
    L -- tombstones --> D
    D -- remove_episode + conferência --> G
    P[pergunta] --> R{roteador}
    R -- geral --> B[busca da etapa 3]
    R -- "estado atual / histórico / relação" --> B
    R -- "estado atual / histórico / relação" --> G
    B --> S[síntese curta com fonte]
    G -- "fatos com validade (data e hora)" --> S
```

## Como funciona

- **Janelas, não mensagens.** Episódios da mesma conversa (origem + escopo) viram uma janela até um silêncio
  de 30 minutos, 6 mil caracteres ou 40 episódios. Só janela fechada vai ao grafo. Numa medição anterior o
  Graphiti gastou ~60 vezes os tokens do texto; mandar mensagem por mensagem multiplicaria isso.
- **Ordem do tempo.** As janelas vão em ordem cronológica, uma por vez. Se uma falha, a derivação para ali
  (para não pular a linha do tempo) e tenta de novo na próxima vez; a sobra da janela que quebrou é limpa.
- **Esquecer propaga.** `esquecer` grava o tombstone no log e avisa o grafo na hora. Se o grafo estiver
  fora, toda derivação começa tirando do grafo as janelas que têm episódio esquecido, então nada fica para
  trás. Depois do `remove_episode` do Graphiti, a Alice confere: nenhum fato pode continuar citando o
  episódio, fatos que só ele tinha invalidado voltam a valer, e resumo de entidade que não foi refeito é
  apagado. Os episódios que sobraram da janela viram uma janela nova.
- **Fontes continuam no log.** Cada fato do grafo aponta para as janelas que o sustentam, e cada janela para
  os episódios. A resposta cita episódios do log; fato cuja fonte foi esquecida não aparece.
- **Roteador sem modelo.** Palavras como "agora", "ainda", "atualmente" (estado atual), "antes", "mudou",
  "qual era" (histórico) e "quem ... com" (relação) fazem a pergunta consultar também o grafo. O log é
  sempre consultado. A síntese recebe os fatos com "vale desde DD/MM/AAAA HH:MM" ou "valeu de ... até ...",
  e a regra "se dois fatos que ainda valem se contradizem, vale o que começou depois".
- **Embedding e rerank locais.** O Graphiti usa o mesmo serviço da GPU da etapa 3. Nada de embedding pago.
- **Telemetria do Graphiti desligada.**

## Custo e trava

A extração vai para um modelo barato pela API (a conversa continua pela assinatura). A trava:

| Limite | Padrão | Variável |
| --- | --- | --- |
| Por execução | US$ 0,50 | `ALICE_GRAFO_LIMITE_USD` |
| Em 24 horas | US$ 1,00 | `ALICE_GRAFO_LIMITE_DIA_USD` |
| Chamadas por execução | 2000 | `ALICE_GRAFO_MAX_CHAMADAS` |

Antes de cada chamada a trava reserva o custo estimado; se não couber, a chamada não sai. Depois de cada
janela o gasto é acertado pelo que o provedor contou de verdade e vai para o livro `gasto_llm` no SQLite.
Modelo sem preço não roda: ou está na tabela (`alice.grafo.custo.PRECOS_PADRAO`, conferida em 2026-12-19)
ou o preço vem de `ALICE_GRAFO_PRECO="entrada,saida"` (US$ por milhão de tokens).

| Provedor | Modelo padrão | US$ por milhão (entrada / saída) |
| --- | --- | --- |
| `gemini` | `gemini-3.8-flash` | 0,75 / 3,75 até 31/12/2026; 1,50 / 7,50 a partir de 01/01/2027 |
| `openai` | `gpt-6-luna` | 0,10 / 0,50 |
| `deepseek` | `deepseek-flash` | 0,30 / 1,20 no pico (metade fora do pico) |
| `openai-compativel` | o que você escolher | o que você puser em `ALICE_GRAFO_PRECO` |

Outros Gemini na tabela, para comparar: `gemini-3.5-flash-lite` (0,30 / 2,50), `gemini-3.1-flash-lite`
(0,25 / 1,50) e `gemini-2.5-flash-lite` (0,10 / 0,40). No Gemini, a saída inclui os tokens de "pensamento";
a Alice pede pensamento baixo (`ALICE_GRAFO_PENSAR=low`; o `gemini-3.8-flash` recusa `minimal`) e conta esses
tokens no gasto real, porque o cliente do Graphiti não conta. A camada gratuita do Gemini usa os dados para
treinar; use a paga.

**Provedor ocupado.** Limite de uso (429) e servidor ocupado (503 e afins) não derrubam a janela: a chamada
espera e tenta de novo, com espera crescente (4, 8, 16... até 90 s, com sorteio) ou o tempo que o provedor
pedir, até `ALICE_GRAFO_TENTATIVAS` vezes (padrão 6). Tentar de novo não conta como outra chamada na trava.
Só `ALICE_GRAFO_CONCORRENCIA` chamadas saem ao mesmo tempo (padrão 2). Erro de configuração, como um nível de
pensamento que o modelo recusa, para na hora com a explicação.

`openai-compativel` serve para qualquer API no formato da OpenAI (OpenRouter, por exemplo):
`ALICE_GRAFO_URL_BASE`, `ALICE_GRAFO_MODELO`, `ALICE_GRAFO_PRECO` e a chave em `ALICE_GRAFO_API_KEY`.

`alice-grafo estimar` mostra o custo antes de gastar. Depois das primeiras janelas reais, a estimativa usa o
gasto medido por caractere em vez do número do spike.

## Rodar no PC

1. **Neo4j** (5.26 ou mais novo). Por exemplo, com Docker (na etapa 7b ele vira uma peça que a Alice instala):
   ```bash
   install -m 600 /dev/null ~/.alice/neo4j.senha && echo 'uma-senha-forte' > ~/.alice/neo4j.senha
   docker run -d --name alice-neo4j --restart unless-stopped -p 127.0.0.1:7687:7687 \
     -v ~/.alice/neo4j:/data -e NEO4J_AUTH="neo4j/$(cat ~/.alice/neo4j.senha)" neo4j:5.26-community
   ```
2. **Instalar o extra:** `pip install -e '.[grafo-gemini]'` (sem Gemini basta `'.[grafo]'`).
3. **Guardar a chave do Gemini** em `~/.alice/segredos.env`, que só você lê:
   ```bash
   install -m 600 /dev/null ~/.alice/segredos.env
   nano ~/.alice/segredos.env        # uma linha: GOOGLE_API_KEY=sua-chave  (GEMINI_API_KEY também vale)
   ```
   A Alice lê esse arquivo sozinha e recusa se ele não estiver em modo 600. Se a mesma variável estiver no
   ambiente do shell, vale a do shell. A chave nunca vai para log, livro de gastos nem mensagem de erro.
4. **Avaliar antes de ligar** (não toca a sua memória nem o seu grafo; usa um banco temporário e um grupo
   próprio, apagado no fim). Com o Neo4j e o serviço da GPU de pé:
   ```bash
   export ALICE_GRAFO=neo4j ALICE_NEO4J_SENHA_ARQUIVO=~/.alice/neo4j.senha
   export ALICE_SERVICO_TOKEN_ARQUIVO=<arquivo de token do seu serviço de busca>
   alice-avaliar-grafo --provedor gemini --modelo-sintese haiku          # mostra a estimativa e para
   alice-avaliar-grafo --provedor gemini --modelo-sintese haiku --sim-gastar --limite-usd 1 \
     --saida grafo-gemini.json
   ```
   Cada pergunta no JSON traz as duas respostas, o motivo de cada erro ("faltou: ...", "deu como atual o
   valor antigo: ..."), os fatos do grafo que a síntese viu (com validade e fontes) e as lembranças do log.
   A síntese também é somada (tokens e custo equivalente; pelo claude-cli não é cobrada no plano). Para
   refazer só a nota de um resultado salvo, sem chamar modelo nenhum:
   `alice-avaliar-grafo --reavaliar grafo-gemini.json`.
   Se a extração não cobrir as 18 janelas (provedor fora do ar depois de todas as tentativas, trava de custo),
   a avaliação não compara nada: mostra quantas janelas entraram, o último erro e sai com o código 4, "sem
   veredito". O conjunto tem 18 lembranças inventadas. A estimativa com `gemini-3.8-flash` fica em ~US$ 0,44 (pelo
   multiplicador do spike, que tende a exagerar); `--limite-usd 1` é a trava desta rodada, por execução e em
   24 horas. A síntese das respostas usa o claude-cli (haiku), como na etapa 3. A tabela final mostra etapa 3
   contra grafo por tipo de pergunta, chamadas, custo real e a taxa de esquema válido. Para comparar com um
   Gemini mais barato, repita com `--modelo gemini-2.5-flash-lite`.
5. **Usar de verdade:** com `ALICE_GRAFO_PROVEDOR=gemini` no ambiente (no `alice iniciar`, em
   `[api.ambiente]` do `~/.alice/config.toml`), `alice-grafo derivar --sim-gastar` (de tempos em tempos, ou
   por um agendador), `alice-grafo status`, `alice-grafo buscar "onde fica a dentista agora"`. Com
   `ALICE_GRAFO=neo4j`, a `alice-api` consulta o grafo nas perguntas de tempo e propaga o esquecer (que também
   chama o modelo, para refazer resumos de entidades).

Sem chave nenhuma dá para ver tudo funcionando com o modelo falso: `alice-avaliar-grafo --provedor falso
--sintese-falsa` (o falso é um conjunto de regras: serve para testar o encadeamento, não mede qualidade).

## O que ainda não está aqui

- Derivação automática dentro da `alice-api` (hoje é o comando `alice-grafo derivar`).
- Rótulo de sensibilidade: ainda não existe no log, então tudo que entra no log vai ao provedor de extração
  escolhido. `ALICE_GRAFO_ORIGENS` limita por origem até lá.
- A chave da API ainda vem de `segredos.env`, não do cofre (o cofre completo é a fatia 7).
- O Neo4j não apaga os bytes do disco na hora em que um nó é removido; para sumir de vez com algo
  esquecido, `alice-grafo reconstruir` sobre um banco novo.
- Passada periódica de consistência (fatos que valem e se contradizem), sugerida pelo spike.
