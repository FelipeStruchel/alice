# Buscar, renomear e fixar conversas

A lista de conversas do PC e do celular é a mesma: as fixadas no alto, na ordem que você escolheu, e as outras por dia e,
depois de uma semana, por mês. Ela vem de 60 em 60, e mais chegam ao rolar.

## Procurar

"Procurar conversa" (Ctrl K no PC, ⌘ K no Mac) olha o nome da conversa e tudo o que foi escrito nela, por você e pela Alice.
Acontece no seu PC, com um índice de texto do SQLite (FTS5) no mesmo banco das conversas. Nada vai para fora e não custa nada.

- Cada palavra vale pelo começo, sem ligar para acento nem maiúscula: `racao` acha "ração" e "rações".
- Primeiro contam as palavras juntas e na ordem. Depois, as mensagens que têm todas. Por último, as conversas em que cada
  palavra aparece em algum lugar.
- As que têm a palavra no nome vêm antes, e o nome de uma frente traz as conversas ligadas a ela.
- Abrir um resultado leva ao trecho, com uma faixa para andar entre eles. Ctrl F abre a mesma faixa em qualquer conversa.
- Dentro de um código, de um cartão ou de um desenho, a peça inteira ganha um contorno e conta uma vez.

A regra está em `src/alice/achar.py` e, para marcar as palavras na tela, em `cliente/src/nucleo/achar.ts`. As duas têm que
dizer a mesma coisa: uma mudança numa pede a mesma mudança na outra.

O que você apaga ou manda esquecer sai do índice na hora. Para procurar pelo sentido, e também no WhatsApp, existe "O que a
Alice sabe".

## O nome

Uma conversa começa com o começo da sua primeira mensagem. Depois da segunda resposta, a Alice troca por um nome curto, uma vez
só, e avisa se você estiver nela. Se não conseguir, tenta de novo nas próximas, no máximo três vezes. Um nome que você deu
nunca é trocado. "Pedir um nome para a Alice" traz uma sugestão para o campo, e só vale quando você salva.

O nome aparece fora da conversa (na lista, no celular e nas frentes), então ela não põe nele senha, valor, número de documento
nem detalhe de saúde. O que ela devolve passa por uma conferência em `src/alice/nomes.py` antes de valer.

## No celular

Com o PC desligado, o celular mostra a última lista e as 40 conversas que você abriu por último nele, só para ler, e procura
pelos nomes. Fixar e renomear esperam o PC, porque a lista mora nele.

Essa cópia fica cifrada, com uma chave que só este aparelho tem (Keychain ou Keystore), e some quando o celular sai da Alice. Se
você apaga uma mensagem, a cópia daquela conversa some do celular na próxima vez que ele falar com o PC.

## As rotas

| Rota | O que faz |
| --- | --- |
| `GET /api/conversas?limite=` | A lista: todas as fixadas e as `limite` mais recentes das outras |
| `GET /api/conversas/buscar?q=` | As 30 primeiras que têm as palavras, com o trecho, quantas vezes aparece e o total |
| `GET /api/conversas/{id}` | Uma só, como na lista |
| `PATCH /api/conversas/{id}` | O nome (`titulo`, até 80 letras), `fixada` e `posicao` entre as fixadas |
| `POST /api/conversas/{id}/nome` | Pede um nome à Alice. Não grava nada |
