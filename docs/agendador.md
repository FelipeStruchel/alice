# Agendador das tarefas agendadas

As frentes têm tarefas agendadas ("Conferir no grupo quem confirmou, todo dia às 19h, até 23/12"). O agendador faz
essas tarefas rodarem na hora marcada, dentro do próprio núcleo. O que é só para avisar ("tirar o pavê do congelador,
23/12 às 20h") é um [lembrete](lembretes.md): usa o mesmo relógio e o mesmo "quando", mas não roda modelo.

```mermaid
flowchart LR
    V[Você agenda na frente] -- "quando escrito" --> E[entender: regra + próxima vez]
    E --> B[(frentes.db)]
    R[Relógio: fio alice-agendador] -- "a cada 30 s, no máximo" --> B
    R -- "venceu: rodada na fila" --> T[Trabalhador]
    T -- "modelo só de leitura" --> L[Relatório na frente]
    L --> A[Aviso: relatório pronto]
```

## O que entra e de onde vem

- Só existe tarefa que **você** agendou ("Agendar nesta frente") ou que veio numa sugestão de frente que você
  aceitou. A Alice não cria tarefa sozinha; o agendador só dispara as que existem.
- O "quando" continua sendo o texto que você escreveu, e é ele que a tela mostra. Ao agendar, a Alice entende o
  texto e guarda a regra e a próxima vez. O que ela não entende (ou já passou) é recusado na hora, com um
  exemplo, em vez de virar uma tarefa que nunca roda.

| Você escreve | Vira |
| --- | --- |
| `23/12 às 20h`, `29/12 às 10h30`, `1/1/2027 0:00` | uma vez, nesse dia e hora |
| `amanhã às 9h`, `hoje à noite`, `sexta às 10h`, `dia 23 ao meio-dia` | uma vez |
| `daqui a 2 horas`, `em 30 minutos`, `daqui a 3 dias às 10h` | uma vez |
| `todo dia às 19h`, `todo dia às 19h, até 23/12` | todo dia, até o dia do "até" (inclusive) |
| `toda segunda e quarta às 9h30`, `aos sábados às 11h` | nesses dias da semana |
| `dias úteis às 8h`, `todo fim de semana às 10h` | segunda a sexta; sábado e domingo |
| `todo dia 5 às 9h`, `todo mês no dia 31` | uma vez por mês; dia 31 em mês curto cai no último dia |

Sem hora, vale 9h (`23/12`, `todo dia`); "de manhã", "à tarde" e "à noite" sem hora viram 9h, 15h e 20h. Data
sem ano que já passou neste ano vai para o ano que vem. "Toda semana" ou "todo mês" sem o dia pedem o dia.

## Quando chega a hora

1. **Rodada só de leitura.** A tarefa entra na fila do trabalho das frentes, na frente das demandas, e roda com
   um provedor **só de leitura**: memória (`recall`, `ver_fonte`) e as ferramentas que o manifesto de cada
   conector marca como `leitura`. Nada de rascunho na fila, evento, convite, mensagem ou gasto: ninguém está
   olhando. O que depender disso fica em "o que falta com você", como numa demanda. Com o claude-cli, isso é
   garantido por `--allowedTools` (só leitura) e `--disallowedTools` (o resto), não só pelo texto das
   instruções.
2. **Resultado e um aviso só.** Entra um relatório de execução com a marca "Novo", listado como "Tarefa agendada,
   todo dia às 19h", e o aviso sai agora, não na hora marcada: "Relatório pronto: quem confirmou no grupo". Se a
   tarefa era só para lembrar, ela vira um lembrete em Avisos, com a mesma repetição, e não roda mais. Se o modelo fizer uma pergunta, ela vai para "o que falta com você" (ninguém responde agora).
   Se der erro, a frente registra que a tarefa não terminou e o motivo.
3. A de uma vez sai da lista "Tarefas agendadas" depois que roda; a que se repete passa para a próxima vez e sai
   da lista depois do "até".

## Alice desligada, frente pausada, reinício

| Situação | O que acontece |
| --- | --- |
| Tarefa **de uma vez** venceu com a Alice desligada | Roda assim que a Alice volta, por mais atrasada que esteja. |
| Tarefa **que se repete** perdeu uma ou mais vezes | Roda **uma** vez, para a mais recente, se ela passou há até 12 horas; as anteriores não rodam. Se a mais recente passou há mais de 12 horas, nada roda. Em todo caso, a frente registra quantas vezes não rodou e desde quando. |
| Frente **pausada** | Não dispara nada (o aviso de pausa já diz isso). Ao reativar, a que se repete segue da próxima vez; a de uma vez cujo horário passou durante a pausa não roda e fica registrada na frente. Rodada que já estava na fila quando você pausou também para; a que já estava rodando termina. |
| Núcleo caiu no meio de uma rodada | A rodada volta para a fila ao reiniciar e roda de novo (é só leitura; repetir não faz mal). |
| Ao ligar | O relógio espera 60 s antes da primeira volta, para o nó já estar lendo os avisos e o aviso de uma tarefa perdida chegar ao celular. |

Os números (12 horas, 5 minutos para dizer que atrasou, 60 s na partida) estão em `alice.agendador`.

## A tela "Tarefas agendadas"

O link **Tarefas agendadas** da barra lateral do PC (em Áreas, com as frentes) abre `#/tarefas`: as tarefas de
todas as frentes que não foram finalizadas, cada uma com a frente, o "quando" escrito e a última vez que rodou
(Deu certo com o relatório, Não terminou com o motivo, Parada quando a frente está pausada, Na fila ou Rodando
agora), e ao lado as próximas execuções, só das frentes ativas. Agendar e cancelar continuam dentro da frente.

**Rodar agora** faz a mesma rodada da hora marcada (trabalho só de leitura e aviso no fim), fora de hora, e
não muda a próxima vez. Uma tarefa que já tem rodada na fila ou rodando não ganha outra; frente pausada não roda.

| Rota | O que faz |
| --- | --- |
| `GET /api/frentes/tarefas` | `{tarefas, proximas}`: cada tarefa com `frente` e `ultima` (a rodada mais recente); as 5 próximas execuções |
| `POST /api/frentes/tarefas/{id}/rodar` | Rodar agora; devolve a rodada (409 se a frente está pausada) |

## Três sistemas, sem nada do sistema

O relógio é um fio Python dentro da `alice-api` (`alice-agendador`), igual em Linux, Windows e Mac: sem cron,
systemd, launchd nem Agendador de Tarefas do Windows. Tudo fica no `frentes.db` (tabelas `tarefa` e `rodada`), e
a próxima vez é guardada em UTC. A hora de parede é a do fuso do computador, com horário de verão onde houver;
`ALICE_FUSO` (nome IANA, por exemplo `America/Sao_Paulo`) troca. Suspender o computador funciona como
desligar a Alice: ao acordar, vale a tabela acima. O relógio só roda com a `alice-api` no ar e
`ALICE_FRENTES_TRABALHO` diferente de `0`, junto do trabalho das frentes.
