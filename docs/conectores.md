# Conectores

Um conector deixa a Alice usar um serviço de fora, como o Google Agenda. Segue o desenho aprovado em
"Alice: conectores e módulos" (19/12/2026): cada conector é um servidor MCP com o manifesto do catálogo, o login
é o do próprio serviço (escolher a conta e aceitar) e os tokens ficam só no cofre do PC.

Tudo o que um conector faz passa pelo portão: quem decide se pode, quem pergunta e o que fica no histórico está em
[portao.md](portao.md), com o que um conector novo precisa declarar.

O primeiro é o [Google Agenda](../conectores/google-agenda).

## Google Agenda

| O que | Como |
| --- | --- |
| Criar evento só seu | Na hora, sem perguntar (`escrita_conta`). Entra com aviso no celular (padrão 30 min antes) e ninguém recebe e-mail. |
| Ver os seus eventos | Para responder "o que tenho amanhã?" e não marcar nada em cima de outra coisa (`leitura`). |
| Mudar um evento | Espera o seu sim em Aprovações, onde dá para editar antes. Se o evento é só seu, dá para marcar "Não perguntar mais". Volta atrás por 30 dias. |
| Apagar um evento | Sempre espera o seu sim. Dá para trazer de volta por 30 dias se o evento era só seu. |
| Convidar outra pessoa | Nunca sozinha (`age_fora`): vira um pedido que espera o seu sim e vence em 24 h. |
| Agenda fora do ar | O pedido de evento fica guardado e é marcado sozinho quando você conectar de novo. |

O modelo não tem como aprovar convite: não existe ferramenta para isso. O pedido aparece em **Aprovações**,
no PC e no celular, como "Convite em seu nome": o evento, quem recebe, um aviso se o horário choca com outro
compromisso seu e até quando ele espera. No celular, aprovar pede a digital (ou o PIN), como as mensagens em seu
nome. Se o Google não aceitar o envio (sem internet, acesso tirado, evento apagado), o convite volta para a fila
com o motivo e nada é enviado. Recusar, vencer ou tirar da fila nunca manda nada a ninguém. Pelo terminal
continuam `alice-agenda pendentes`, `alice-agenda aprovar <id>` e `alice-agenda recusar <id>`.

Escopo pedido ao Google: só `calendar.events.owned` (ver, criar, alterar e apagar eventos nas agendas que você
possui). Sem e-mail, contatos, Drive nem as agendas de outras pessoas que você só acompanha.

## Ligar no PC

### 1. O app da Alice no Google (já vem junto)

Todo app que usa o login do Google precisa de um "cliente OAuth": ele identifica o app, não você. Quem usa a
Alice nunca mexe no Google Cloud: a versão oficial já traz o cliente do projeto (o arquivo
`src/alice/conexoes/cliente_oficial.json`, escrito só na hora de montar a versão, a partir do segredo
`ALICE_CLIENTE_OFICIAL` do GitHub; não fica no repositório). Quem monta é o workflow "núcleo oficial"
(`.github/workflows/nucleo.yml`), ao empurrar a tag `nucleo-vX.Y.Z` com a versão do `pyproject.toml`: ele publica
`alice-nucleo.tar.gz` no release da versão e no release `nucleo-atual`, que o instalador baixa primeiro (sem ele,
o instalador usa a main, e o Google Agenda não aparece). O formato é
`{"google": {"client_id": "...", "client_secret": "...", "verificado": false}}`; com `"verificado": true`, a
Alice para de mostrar o passo do aviso abaixo. Para apps instalados, o Google diz que esse segredo do cliente "não é tratado
como segredo", então ele pode ir dentro do instalável.

Enquanto o Google não verificar o app, a tela do Google avisa uma vez que ele ainda não foi verificado: a Alice
mostra antes o passo **Avançado**, **Acessar Alice**. O aviso some depois da verificação (página inicial e
política de privacidade no domínio verificado, justificativa do escopo e um vídeo mostrando o uso).

A ordem é: o cliente próprio registrado por você, se houver, e depois o oficial. Sem nenhum dos dois (rodando a
Alice direto do código, sem o arquivo), o Google Agenda não aparece na lista de Conectores: não há tela para
isso.

**Para desenvolvedores:** rodando do código, dá para usar um cliente seu (tipo **App para computador**, com a
Google Calendar API ativada no mesmo projeto):

```bash
.venv/bin/pip install -e conectores/google-agenda   # na pasta do repositório, com a Alice já instalada
.venv/bin/alice-conexao registrar-cliente google ~/Downloads/client_secret_XXXX.json
```

O segredo do cliente vai para o cofre (`oauth-cliente:google`); o `client_id` fica em
`~/.alice/conexoes/clientes.json`. Também vale a variável `ALICE_CLIENTE_OFICIAL` com o caminho de um JSON no
formato do arquivo oficial. Use um projeto **Externo, publicado em produção** ou o **modo Pessoal**: em modo de
**teste** o Google faz o acesso vencer em 7 dias.

### 2. Conectar a sua conta

Reinicie a Alice (`alice parar && alice iniciar`) para ela achar o conector. Depois, no PC: **Conectores**,
**Conectar Google Agenda**, escolha a conta e toque em Continuar. Pelo terminal é o mesmo:

```bash
.venv/bin/alice-conexao conectar google-agenda
```

Se o navegador não abrir sozinho, copie o endereço que aparece e abra no navegador deste computador. Pelo
celular, nesta versão, a tela manda terminar no PC: a volta do Google é em `127.0.0.1`, que só existe no PC.
Conectar pelo celular (desenho aprovado em 28/12) precisa de uma volta pelo relay e de um cliente do tipo Web
no projeto do Google; fica para um próximo passo.

`alice-conexao estado google-agenda` mostra a situação, o que a Alice fez e os convites esperando.
`alice-conexao desconectar google-agenda` revoga o acesso no Google e apaga o token do cofre.
`ALICE_CONECTORES=nenhum` desliga todos os conectores na conversa; uma lista liga só esses.

## Como funciona

```mermaid
flowchart LR
    App[Tela Conectores] -- "/api/conectores" --> API[alice-api]
    API --> P[Painel do núcleo]
    P --> CX[alice.conexoes: OAuth, tokens]
    CX -- "refresh token" --> Cofre[(Cofre do PC)]
    CX -- "127.0.0.1 + PKCE" --> G[Google]
    CLI[claude-cli] -- MCP --> C[Conector google-agenda]
    C -- "access token curto" --> CX
    C -- "API do Google Agenda" --> G
```

- **Login** (`alice.conexoes.oauth`): app instalado com PKCE (S256) e `state` aleatório; o Google volta para um
  servidor que só escuta em `127.0.0.1`, numa porta livre ([RFC 8252](https://www.rfc-editor.org/rfc/rfc8252)).
  A troca do código pelo token acontece no PC. Nenhuma chave de API, nenhuma senha passa pela Alice.
- **Conexões** (`alice.conexoes.loja`): uma conexão por conector, com os escopos dele (o Google não soma escopos
  depois num app de computador). Refresh token no cofre (`conexao:<id>`), o resto em `~/.alice/conexoes/<id>.json`
  (provedor, conta, escopos concedidos, desde quando). O núcleo renova; se o Google recusa, a conexão fica
  "Precisa conectar de novo". Desconectar revoga no Google e apaga do cofre.
- **Manifesto** (`conectores/google-agenda/src/alice_google_agenda/server.json`): o `server.json` do registro do
  MCP, com o bloco `alice` em `_meta` (abaixo de 4 KB, o limite do registro).
- **Painel** (`alice.conectores.Painel`): estado, conectar, desconectar e configuração de qualquer conector com
  login OAuth; o conector só acrescenta o que é dele (histórico, convites, a conta) pela classe `extras`.

### O bloco `alice` do manifesto

| Campo | Para quê |
| --- | --- |
| `id` | Nome curto (`google-agenda`): ferramentas `mcp__<id>__…`, pasta `~/.alice/conectores/<id>`, conexão `conexao:<id>`. |
| `login` | `tipo` (`oauth`, `nenhum`…), `provedor` e `escopos`, cada um com o `porque` que a tela mostra. |
| `ferramentas` | O risco de cada uma: `leitura`, `escrita_local`, `escrita_conta`, `age_fora`, `gasta_dinheiro`. Ferramenta fora da lista fica desligada. |
| `confirmacao_no_conector` | As `age_fora` que o próprio conector transforma em pedido de aprovação (não executam; devolvem `precisa_aprovacao`). |
| `frases` | Opcional. Por ferramenta, `{"agora": ..., "depois": ...}`: o que a conversa mostra enquanto ela roda ("Olhando sua agenda") e a linha que fica sob a resposta ("Olhou sua agenda"). Sem frase, aparece "Usando <título>" e "Usou <título>". |
| `rede`, `rotinas`, `dados` | Domínios que o conector usa, se pode rodar sem ninguém olhando (`so_leitura`) e a sensibilidade. |
| `config` | Campos simples com padrão e, quando for o caso, `opcoes` (o aviso antes do evento). Nunca segredo. |
| `execucao` | Como rodar o servidor no PC até o instalador existir (`python -m <modulo>`). |
| `extras` | Classe opcional `modulo:Classe` com o que a tela mostra a mais. |
| `instrucoes` | O que o modelo precisa saber para usar bem as ferramentas. |

## O que falta do desenho de conectores

Este conector já nasce no formato do catálogo e com o login genérico; o resto do desenho vem em etapas próprias:

1. **Gateway MCP com o portão por risco.** Hoje o claude-cli fala com cada conector e o núcleo libera só o que o
   portão deixaria passar sem perguntar (`leitura`, `escrita_local`, `escrita_conta` e as `age_fora` com
   `confirmacao_no_conector`). Com o gateway, o modelo fala só com ele, e o pedido de aprovação sai do conector
   para o gateway.
2. **Token só de vida curta no conector.** Enquanto não há gateway, o processo do conector pede o access token
   ao núcleo dentro do próprio processo, lendo o cofre do PC. Com o gateway como processo pai, o conector recebe
   só o token curto por variável de ambiente.
3. **Repositório `alice-conectores`, catálogo assinado e instalador no nó.** Hoje o conector mora em
   `conectores/` deste repositório e se instala com `pip install -e`; o pacote `alice-google-agenda` do manifesto
   ainda não está publicado.
4. **Telas do catálogo** (lista com filtro, antes de conectar, atualização com permissão nova), com o design
   delas aprovado antes.
