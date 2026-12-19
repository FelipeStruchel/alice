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
  de 30 minutos, 6 mil caracteres ou 40 episódios. Só janela fechada vai ao grafo. No spike da Ariadne o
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
| `openai` | `gpt-6-luna` | 0,10 / 0,50 |
| `gemini` | `gemini-2.5-flash-lite` | 0,10 / 0,40 (camada paga; a gratuita usa os dados para treinar) |
| `deepseek` | `deepseek-flash` | 0,30 / 1,20 no pico (metade fora do pico) |

`alice-grafo estimar` mostra o custo antes de gastar. Depois das primeiras janelas reais, a estimativa usa o
gasto medido por caractere em vez do número do spike.

## Rodar no PC

1. **Neo4j** (5.26 ou mais novo). Por exemplo, no WSL com Docker:
   ```bash
   install -m 600 /dev/null ~/.alice/neo4j.senha && echo 'uma-senha-forte' > ~/.alice/neo4j.senha
   docker run -d --name alice-neo4j --restart unless-stopped -p 127.0.0.1:7687:7687 \
     -v ~/.alice/neo4j:/data -e NEO4J_AUTH="neo4j/$(cat ~/.alice/neo4j.senha)" neo4j:5.26-community
   ```
2. **Instalar o extra:** `pip install -e '.[grafo]'` (Gemini: `'.[grafo-gemini]'`).
3. **Configurar:**
   ```bash
   export ALICE_GRAFO=neo4j ALICE_NEO4J_SENHA_ARQUIVO=~/.alice/neo4j.senha
   export ALICE_SERVICO_TOKEN_ARQUIVO=~/projetos/exportia/token      # serviço da GPU, como na etapa 3
   export ALICE_GRAFO_PROVEDOR=openai ALICE_GRAFO_CHAVE_ARQUIVO=~/.alice/openai.key   # chave em modo 600
   ```
4. **Avaliar antes de ligar** (não toca a sua memória nem o seu grafo; usa um banco temporário e um grupo
   próprio, apagado no fim):
   ```bash
   alice-avaliar-grafo --modelo-sintese haiku                 # mostra a estimativa e para (sai com 3)
   alice-avaliar-grafo --modelo-sintese haiku --sim-gastar --saida grafo-openai.json
   ```
   Para comparar modelos, repita com `--provedor gemini` e `--provedor deepseek` (cada um com a sua chave).
   O conjunto tem 18 lembranças inventadas; a estimativa fica em ~US$ 0,06 com `gpt-6-luna`,
   ~US$ 0,05 com `gemini-2.5-flash-lite` e ~US$ 0,16 com `deepseek-flash` no pico (pelo multiplicador do
   spike, que tende a exagerar). A tabela final mostra etapa 3 contra grafo por tipo de pergunta, chamadas,
   custo real e a taxa de esquema válido.
5. **Usar de verdade:** `alice-grafo derivar --sim-gastar` (de tempos em tempos, ou por um agendador),
   `alice-grafo status`, `alice-grafo buscar "onde fica a dentista agora"`. Com `ALICE_GRAFO=neo4j`, a
   `alice-api` consulta o grafo nas perguntas de tempo e propaga o esquecer.

Sem chave nenhuma dá para ver tudo funcionando com o modelo falso: `alice-avaliar-grafo --provedor falso
--sintese-falsa` (o falso é um conjunto de regras: serve para testar o encadeamento, não mede qualidade).

## O que ainda não está aqui

- Derivação automática dentro da `alice-api` (hoje é o comando `alice-grafo derivar`).
- Rótulo de sensibilidade: ainda não existe no log, então tudo que entra no log vai ao provedor de extração
  escolhido. `ALICE_GRAFO_ORIGENS` limita por origem até lá.
- A chave da API ainda vem de arquivo, não do cofre (o cofre completo é a fatia 7).
- O Neo4j não apaga os bytes do disco na hora em que um nó é removido; para sumir de vez com algo
  esquecido, `alice-grafo reconstruir` sobre um banco novo.
- Passada periódica de consistência (fatos que valem e se contradizem), sugerida pelo spike.
