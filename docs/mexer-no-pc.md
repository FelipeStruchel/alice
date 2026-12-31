# Mexer no PC

A Alice lê, cria, muda e arruma arquivos nas pastas que você liberar, e desfaz o que fez. Com o **PC inteiro** ligado,
ela também abre programas e roda comandos, sempre com o seu sim. O código está em `src/alice/mexer`, as rotas em
`alice.api_mexer`, e tudo passa pelo [portão](portao.md). As telas seguem o canvas "Alice: ferramentas, cofre e mexer
no PC", aprovado em 30/12/2026.

## Os dois níveis

| | Pastas liberadas | PC inteiro |
| --- | --- | --- |
| Vem | Ligado, sem nenhuma pasta | Desligado |
| Alcança | Só o que está dentro delas | Os seus arquivos, os programas e os comandos |
| Liga | Escolhendo a pasta, no computador | No computador, com a digital ou a senha dele, por 1 hora, até meia-noite ou até você desligar |
| Pergunta | Antes de mudar. Criar arquivo novo pode ficar liberado por pasta | Antes de mudar e de rodar, a cada vez. Só abrir um programa pode ficar liberado |

Uma pasta é **só ler** ou **ler e escrever**. Numa só de ler, ela pode pedir para escrever uma vez.

## O que fica sempre de fora

Senhas do navegador, chaves de acesso, credenciais, arquivos do sistema, pastas escondidas e a pasta da própria Alice,
mesmo com o PC inteiro ligado (`mexer/lugares.py`). Nada roda como administrador.

Num comando, a leitura do texto barra o que é claro, mas um comando pode muito. Por isso ele aparece inteiro antes, a
opção "não perguntar mais" não existe, e as variáveis da Alice não vão para ele.

## Como é conferido

- **O caminho é o de verdade.** `..`, atalho, link e nome absoluto são resolvidos antes de qualquer decisão, no preparo e
  de novo na hora de fazer. Um link no meio do caminho barra.
- **O plano sai do disco**, não do que o modelo escreveu. O sim leva a marca do que a tela mostrou: se um arquivo mudou
  depois, ela refaz o plano e pergunta outra vez.
- **Nunca passa por cima** de um arquivo que já existe. Apagar é mandar para a Lixeira do sistema; num disco sem Lixeira,
  o arquivo fica onde está.
- **O texto de um arquivo é dado.** Se ele pede alguma coisa, ela avisa e não faz.
- **A permissão é lida do banco a cada vez**, em todos os processos: tirar uma pasta ou desligar o PC inteiro vale na hora,
  até para um pedido que já esperava o sim.
- **Numa tarefa agendada** ela só lê. Mudar vira pedido e espera você.

## Desfazer

Vale por 30 dias. O que foi movido volta, o que foi para a Lixeira volta se ela não foi esvaziada, e o texto que ela mudou
volta de uma cópia em `~/.alice/mexer`. Um arquivo que você mexeu depois não é tocado: ela diz quantos ainda voltam. O que
um comando fez não tem volta, e a tela diz isso antes.

## No celular

O celular vê as pastas e as últimas ações, aprova, desfaz, passa uma pasta para só ler, tira o acesso e desliga o PC
inteiro. **Dar poder é só no computador**: liberar pasta, deixar escrever de vez, parar de perguntar e ligar o PC inteiro.
Quem confere é o núcleo: essas rotas são `/api/no-pc/mexer`, que o nó não repassa.

- "Deixar pronto no PC" e "Me lembrar no PC" põem um aviso no computador, que abre a conversa.
- Com o PC desligado, tirar um acesso ou escrever numa conversa fica anotado no celular, cifrado. Quando ele liga, com a
  Alice aberta no celular, primeiro sai o acesso e depois vão as mensagens.

## Na bandeja e nos avisos

Com o PC inteiro ligado, a bandeja mostra uma faixa, desliga em um clique e para o que estiver sendo feito. Ligar o PC
inteiro sempre avisa, no computador e no celular. Um pedido, um arquivo criado pelo celular, um comando de mais de 10
segundos e um arquivo que dava ordem também avisam.

## Onde fica guardado

`~/.alice/mexer.db` guarda se está ligado, até quando, e cada passo do que ela fez. A saída de um comando passa pelo mesmo
filtro de segredos das conversas antes de ser gravada. As pastas liberadas continuam em `arquivos.db`.
