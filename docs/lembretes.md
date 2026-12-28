# Lembretes e Avisos

"Me lembra amanhã às 9 de pagar o boleto" vira um lembrete: na hora, a Alice avisa no PC e no celular. Só avisa: não
roda modelo, não manda mensagem, não gasta nada.

## Três coisas separadas

| Você diz | Vira | Mora em |
| --- | --- | --- |
| "me lembra…" | **lembrete**: um aviso na hora | Avisos (e na caixa Avisos da frente, se tiver uma) |
| "todo dia às 19h confere no grupo quem confirmou" | **tarefa agendada**: a Alice trabalha e deixa um relatório ([agendador](agendador.md)) | a frente |
| "marca o dentista dia 23 às 14h" | **evento** na [Google Agenda](conectores.md) | a sua agenda |

O modelo nunca cria nada disso sozinho: as ferramentas dele (`propor_lembrete`, `propor_mudar_lembrete`,
`propor_tarefa_agendada`) só escrevem uma **proposta**. No fim da resposta, o núcleo junta as propostas num cartão, e o
lembrete nasce no clique em **Criar lembrete**. `ver_lembretes` só lê.

```mermaid
flowchart LR
    C["me lembra…"] --> M[modelo] -- "propõe" --> K[cartão na conversa]
    K -- "clique" --> L[(lembretes.db)]
    V[visão Avisos] --> L
    R[relógio do agendador] -- "venceu" --> A[aviso]
    A --> P[app de PC: Feito, Daqui a 1 hora, Amanhã]
    L -- "próximas vezes" --> F[celular marca no próprio sistema]
```

O cartão conhece os casos que não são simples: sem hora (ela pergunta ali), hora que já passou, mais de um no mesmo
pedido, um parecido que já existe, mudar ou apagar um lembrete pela conversa, compromisso (avisa 1 hora antes e oferece
marcar também na Google Agenda) e cartão antigo, que não cria lembrete no passado.

## Feito, adiar e o que se repete

- **Feito** vale para uma vez. O de uma vez sai da lista; o que se repete passa para a próxima.
- **Adiar** muda só esta vez: 10 minutos, 1 hora (contam da hora marcada; num atrasado, de agora), amanhã na mesma hora,
  ou uma hora escrita. As próximas continuam iguais. **Editar** muda todas.
- Cada ação deixa um **Desfazer** por 10 segundos na tela.
- O aviso não insiste sozinho: sem resposta, o lembrete fica em Atrasados. Num que se repete, a vez nova toma o lugar da
  que ficou para trás.
- Frente **pausada** não avisa; ao **finalizar** a frente, os lembretes dela continuam em Avisos, sem frente.

Toda ação leva a `ocorrencia`, a hora marcada daquela vez. Um aviso velho, ou um celular que volta dias depois, nunca
mexe na vez seguinte: a vez já resolvida responde `ja: true` e nada muda.

## Com o PC desligado

- **Ao ligar**, o que passou da hora avisa uma vez ("Era para hoje, às 14:00. O PC estava desligado."). Três ou mais
  viram um aviso só.
- **No celular**, o app guarda a lista (cifrada, no cofre do sistema) e marca os próximos 60 avisos no próprio Android ou
  iPhone. Eles tocam sem o PC, sem o relay e com a Alice fechada; nada passa por servidor de push. Feito e Adiar entram
  numa fila e vão para o PC quando ele volta. Criar, editar e apagar precisam do PC, que é quem entende o "quando".

Limites de hoje, enquanto o celular roda no Expo Go:

- Os botões do aviso do celular abrem a Alice para agir. Com o app fechado, o sistema não entrega um toque que não o
  abre, e um Feito que se perde seria pior.
- Um lembrete feito no PC com a Alice fechada no celular ainda pode tocar lá. Ele some na próxima vez que o app abrir.
- Um lembrete criado no PC só toca no celular depois que o app abrir uma vez e buscar a lista.
- No Mac, os botões do aviso só aparecem com o app assinado. No Linux o aviso não tem botões: o clique abre Avisos no
  lembrete.

## Rotas

| Rota | O que faz |
| --- | --- |
| `GET /api/lembretes` | `{agora, lembretes, feitos, atrasados}`: os ativos, e os feitos hoje |
| `POST /api/lembretes` | cria: `{titulo, quando, frente_id}` |
| `GET /api/lembretes/entender?quando=` | como ela entende o "quando" (a linha verde dos campos), sem criar nada |
| `GET`, `PATCH`, `DELETE /api/lembretes/{id}` | ver, editar, apagar |
| `POST /api/lembretes/{id}/feito` | `{ocorrencia, em}`; `em` é quando ele tocou, se foi antes |
| `POST /api/lembretes/{id}/adiar` | `{opcao: "10min" \| "1h" \| "amanha"}` ou `{quando}`, com `ocorrencia` e `em` |
| `POST /api/lembretes/acoes/{id}/desfazer` | volta ao que era antes da ação |
| `POST /api/lembretes/cartoes/{id}/aceitar`, `/recusar`, `/desfazer` | os cliques no cartão da conversa |

`GET /api/avisos` traz também `mudancas`, os lembretes que mudaram: é assim que o app de PC tira da tela o aviso do que
já foi feito no celular. O celular recebe o envelope `lembretes` e busca a lista de novo.

Tudo fica no `lembretes.db`. A hora de parede é a do fuso do computador, como nas tarefas agendadas.
