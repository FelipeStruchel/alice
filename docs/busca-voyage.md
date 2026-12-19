# Busca: serviço local x Voyage (medido em 19/12/2026)

`alice-comparar-busca --rodar`, conjunto semente (`avaliacao/semente.json`: 42 lembranças inventadas, 18 perguntas
positivas, 15 negativas e vizinhas), sem LLM. Rodado no PC de desenvolvimento (GPU RTX 5080), Voyage pela internet
a partir do Brasil.

## Resultado

Todas as 20 combinações acharam a lembrança certa no top-6 nas 18 positivas, sem nenhuma lembrança de ruído no
top-6. O que muda é a ordem (MRR: 1 = a certa sempre em 1º):

| embedding | sem rerank | rerank local | rerank-3 | rerank-3-lite |
|---|---|---|---|---|
| local (Qwen3-Embedding-0.6B) | 0,898 | 0,944 | 0,944 | 0,972 |
| voyage-4-lite | 0,894 | 0,944 | 0,944 | 0,972 |
| voyage-4 | 0,907 | 0,944 | 0,944 | 0,972 |
| voyage-4-large | 0,907 | 0,944 | 0,944 | 0,972 |
| voyage-context-4 | 0,907 | 0,944 | 0,944 | 0,972 |

Tempo de uma chamada (mediana):

| | local | Voyage |
|---|---|---|
| embedding de uma pergunta | 21 ms | 328 a 359 ms |
| rerank de uma pergunta | 66 ms | 319 a 327 ms |

Gasto da rodada inteira: 1.171 a 1.217 tokens por embedding e 38.745 por reranker, menos de 0,02% dos 200 milhões
grátis de cada modelo (pago, menos de US$ 0,01 no total).

## O que dá para concluir

- **O teste saturou.** Com 18 perguntas, todos acertam tudo. A diferença de 0,944 para 0,972 é uma pergunta só
  saindo do 2º para o 1º lugar, e de 0,894 para 0,907 é menos que isso. Não dá para dizer que um modelo é melhor
  que outro com esta semente.
- **O rerank ajuda mais que o embedding:** qualquer rerank sobe a ordem (0,90 para 0,94 ou mais), e o embedding
  quase não muda nada depois dele.
- **voyage-4-large e voyage-context-4 não ganharam nada** do voyage-4 aqui. O context-4 recebeu cada lembrança
  sozinha (a semente não tem conversas agrupadas), então foi medido como embedding comum; a vantagem dele, que é
  juntar trechos do mesmo documento, não aparece neste teste.
- **A nuvem custa tempo:** uma mensagem com embedding e rerank pela Voyage leva uns 0,65 s a mais que no local.

## Recomendação

- **Onde o serviço local roda, ele continua o padrão:** mesma qualidade, 10 a 15 vezes mais rápido e sem mandar
  nada para fora.
- **Na nuvem, voyage-4-lite + rerank-3-lite:** os dois mais baratos (US$ 0,02 por milhão de tokens cada) empatam
  ou ganham dos mais caros neste teste.
- **Antes de decidir por diferença pequena, um conjunto maior e mais difícil:** umas 200 lembranças com
  distratores do mesmo assunto (o cachorro do vizinho e o dele), fatos que mudam com o tempo ("mudei de emprego"),
  60 ou mais perguntas parafraseadas e algumas que precisam de duas lembranças juntas, e conversas agrupadas para
  dar ao voyage-context-4 a chance de mostrar o que faz.

## Conjunto difícil (`avaliacao/semente-dificil.json`)

Para separar os modelos de verdade: 103 lembranças inventadas mais 12 de ruído, 61 positivas e 26 negativas e
vizinhas. As positivas vêm em quatro categorias, e a comparação mostra o MRR de cada uma:

- **contexto (20):** a resposta está numa mensagem de uma conversa longa que sozinha não diz do que fala ("Ele
  cobrou 8 mil reais pela mão de obra", sem a palavra pedreiro). O voyage-context-4 recebe juntas as mensagens da
  mesma conversa (campo `conversa`); os outros veem cada uma sozinha.
- **tempo (9):** o fato mudou (emprego, endereço, carro, academia); vale a lembrança nova, e a antiga é distrator.
- **distrator (12):** lembranças parecidas sobre outra pessoa ou coisa (dois Diegos, três médicos, três
  prestadores de serviço).
- **paráfrase (20):** outras palavras que as da lembrança.

Só por palavras, ele dá MRR 0,587, e o top-40 de candidatos já deixa de fora algumas lembranças certas: há espaço
para os modelos se separarem.

```bash
.venv/bin/alice-comparar-busca --semente avaliacao/semente-dificil.json            # estimativa
.venv/bin/alice-comparar-busca --semente avaliacao/semente-dificil.json --rodar --saida dificil.json
```

Rodada do zero: 186 pedidos, uns 5 mil tokens por embedding e uns 480 mil (estimados por cima; na prática perto da
metade) por reranker, abaixo de 0,25% do grátis de cada modelo.
