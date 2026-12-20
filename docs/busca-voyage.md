# Busca: serviço local x Voyage (medido em 19 e 20/12/2026)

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

## Recomendação (antes do conjunto difícil)

- Onde o serviço local roda, ele continua o padrão: mesma qualidade, 10 a 15 vezes mais rápido e sem mandar nada
  para fora.
- Na nuvem, voyage-4-lite + rerank-3-lite empataram ou ganharam dos mais caros neste teste. O conjunto difícil,
  abaixo, mudou o rerank para o rerank-3.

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

## Resultado do conjunto difícil (20/12/2026)

| embedding | sem rerank | rerank local | rerank-3 | rerank-3-lite |
|---|---|---|---|---|
| local | 0,731 (57/61, 37 em 1º) | 0,918 (60, 52) | 0,918 (60, 52) | 0,902 (60, 50) |
| voyage-4-lite | 0,781 (58, 42) | 0,918 (60, 52) | **0,934 (61, 53)** | 0,918 (61, 51) |
| voyage-4 | 0,834 (61, 45) | 0,918 (60, 52) | 0,934 (61, 53) | 0,918 (61, 51) |
| voyage-4-large | 0,823 (60, 44) | 0,918 (60, 52) | 0,934 (61, 53) | 0,918 (61, 51) |
| voyage-context-4 | 0,826 (60, 44) | 0,918 (60, 52) | 0,934 (61, 53) | 0,918 (61, 51) |

MRR, e entre parênteses quantas certas no top-6 e quantas em 1º. Por categoria, com voyage-4-lite: contexto 0,975
com rerank-3 e 0,925 com rerank-3-lite; distrator e paráfrase 1,000 com os dois; tempo 0,611 com qualquer rerank.
Ruído no top-6: zero em todas. Tempo de uma chamada: Voyage 335 a 365 ms; local 21 ms (embedding) e 160 ms (rerank).

- **Sem rerank, a Voyage ganha do local** (0,78 a 0,83 contra 0,73), e o voyage-4 é o melhor embedding. Com rerank,
  o embedding deixa de importar: todos os da Voyage chegam ao mesmo número.
- **rerank-3 é o melhor:** todas as 61 no top-6 e 53 em 1º, contra 51 do rerank-3-lite. A diferença está nas
  perguntas de contexto. O rerank local fica no nível do rerank-3-lite e deixa uma de fora do top-6.
- **voyage-context-4 não ganhou nada** mesmo com as mensagens da conversa juntas: o rerank já resolve o contexto.
- **Tempo (0,611 em todas):** a busca ordena por sentido, não por data, e a lembrança antiga do mesmo assunto às
  vezes vem antes da nova. A nova chega ao top-6 nas 9 (com rerank da Voyage), e a síntese recebe a data de cada
  lembrança com a regra "vale a mais recente". Dar peso à data na busca é uma melhoria possível, para medir depois.
- **Negativas e corte:** a busca sempre manda ao menos a primeira lembrança à síntese, então nenhuma pergunta sem
  resposta volta vazia (0/26 em todas), de propósito: quem diz "Não consta" é a síntese. Nenhum corte fixo na nota
  do rerank separa a pior lembrança certa da melhor de uma pergunta sem resposta, em nenhum reranker; o corte fica
  baixo e a decisão continua com a síntese.

## Decisão (20/12/2026)

Na Alice do Felipe, a busca vai pela Voyage com **voyage-4-lite + rerank-3**, para ter menos coisas rodando no PC;
a diferença de preço para o rerank-3-lite (US$ 0,05 contra US$ 0,02 por milhão de tokens) é insignificante, e o
rerank pesa muito na qualidade das lembranças. A opção local, na placa de vídeo, continua no produto.
