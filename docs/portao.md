# O portão das ferramentas

Tudo o que a Alice faz fora da conversa passa por uma checagem só: `alice.portao`. Vale para o Google Agenda, o
navegador, um conector de fora do catálogo e o que vier depois, na conversa, na tarefa agendada e depois do seu sim.
As telas seguem o canvas "Alice: ferramentas, cofre e mexer no PC", aprovado em 30/12/2026.

## A regra

| O que ela quer fazer | O que acontece |
| --- | --- |
| Ler ou procurar, porque você pediu | Faz na hora e fica no histórico. |
| Mudar alguma coisa | Vira um pedido em **Aprovações** e espera o seu sim. |
| Criar um evento só seu | Já vem liberado, com aviso depois. Muda em Conectores, em **O que ela faz sem perguntar**. |
| O que você marcou com "Não perguntar mais" | Faz sem perguntar, até você tirar da lista. |
| Falar em seu nome, gastar, apagar, usar um segredo não liberado, agir num site | Sempre pergunta. A opção de liberar não existe. |
| Qualquer coisa numa tarefa agendada que não seja ler | Vira pedido, mesmo que esteja liberada: não tem ninguém olhando. |

Quem decide é o núcleo, com o que está no banco naquela hora. Nem a tela nem o modelo decidem: o processo que conversa
com o modelo só cria o pedido, e quem executa depois do sim assinado é a alice-api.

## O pedido

- **Editar antes de aprovar.** Os campos vêm do conector. Só vai o que você mudou, e o núcleo confere de novo.
- **O sim vale para o que você viu.** O pedido leva uma marca do estado do evento. Se ele mudar entre o pedido e o
  sim, a Alice não faz: mostra o que mudou e pergunta outra vez.
- **No celular**, o que não dá para liberar (apagar, por exemplo) pede a digital ou a senha do aparelho.
- **Desfazer** vale por 30 dias, quando o conector sabe voltar.

## O histórico

Conectores, **Tudo o que a Alice fez**: cada ação, quem pediu, quem deixou e onde. Fica 90 dias em
`~/.alice/portao.db`. Antes de gravar, o texto passa pela mesma limpeza de senhas da memória, e um valor que está no
cofre nunca é gravado. Se o modelo tentar mandar um desses valores para um conector, a chamada é recusada.

## Quando um conector cai

A Alice religa sozinha. Na terceira queda seguida ela desliga o conector, avisa e para de insistir; os pedidos dele
esperam. **Ligar de novo** zera a conta.

## Conector fora do catálogo

Conectores, no fim da tela, **Adicionar um conector fora do catálogo**: uma pasta deste computador, com um
`server.json`, ou um endereço `https://`. Antes de ligar, a Alice mostra o que ele oferece.

- Ninguém conferiu esse conector: tudo o que ele faz **sempre pergunta**, até ler, e não dá para liberar.
- Ele roda da pasta onde está, sem as variáveis de ambiente da Alice.
- Ele não se atualiza sozinho. Se um arquivo da pasta mudar, a Alice para de usar até você conferir de novo.
- Só dá para ligar, conferir e desligar no computador. O celular só vê.
- O que ele responde é dado de fora: a Alice não segue ordem que venha ali.

Hoje ele ainda não recebe segredo do cofre: a tela avisa quais chaves ele pede, e a entrega vem com o cofre completo.

## Para quem escreve um conector

O bloco `alice` do `server.json` diz o risco de cada ferramenta (`leitura`, `escrita_local`, `escrita_conta`,
`age_fora` ou `gasta_dinheiro`) e, em `acoes`, como dizer cada uma:

```json
"acoes": {
  "adicionar_disco": {
    "titulo": "Adicionar um disco",
    "sobre": "Muda a sua lista",
    "pede": "Adicionar **{nome}** à coleção.",
    "feito": "**{nome}** entrou na coleção.",
    "historico": "Adicionou {nome} à coleção",
    "liberar": {"marcar": "adicionar discos", "texto": "Adicionar discos"},
    "campos": [{"chave": "nome", "rotulo": "Nome"}],
    "desfaz": {"ferramenta": "apagar_disco", "argumentos": {"id": "{resultado.id}"}}
  }
}
```

Só `escrita_local` e `escrita_conta` podem virar "Não perguntar mais". Ferramenta que o manifesto não lista fica
desligada, e risco desconhecido vale como `age_fora`. Um exemplo completo está em `tests/exemplos/discos-mcp`.
