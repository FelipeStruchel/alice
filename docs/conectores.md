# Conectores

Um conector deixa a Alice usar um serviço de fora, como o Google Agenda. Segue o desenho aprovado em
"Alice: conectores e módulos" (19/12/2026): cada conector é um servidor MCP com o manifesto do catálogo, o login
é o do próprio serviço (escolher a conta e aceitar) e os tokens ficam só no cofre do PC.

O primeiro é o [Google Agenda](../conectores/google-agenda).

## Google Agenda

| O que | Como |
| --- | --- |
| Criar evento só seu | Na hora, sem perguntar (`escrita_conta`). Entra com aviso no celular (padrão 30 min antes) e ninguém recebe e-mail. |
| Ver os seus eventos | Para responder "o que tenho amanhã?" e não marcar nada em cima de outra coisa (`leitura`). |
| Convidar outra pessoa | Nunca sozinha (`age_fora`): vira um pedido que espera o seu sim e vence em 24 h. |
| Agenda fora do ar | O pedido de evento fica guardado e é marcado sozinho quando você conectar de novo. |

O modelo não tem como aprovar convite: não existe ferramenta para isso. Quem aprova é você, pela fila de
aprovação do app quando ela estiver pronta (etapa 5; as rotas `POST /api/conectores/google-agenda/pedidos/<id>/aprovar`
e `/recusar` já existem para ela) e, até lá, pelo terminal: `alice-agenda pendentes`, `alice-agenda aprovar <id>`,
`alice-agenda recusar <id>`.

Escopo pedido ao Google: só `calendar.events.owned` (ver, criar, alterar e apagar eventos nas agendas que você
possui). Sem e-mail, contatos, Drive nem as agendas de outras pessoas que você só acompanha.

## Ligar no PC

### 1. Registrar o app da Alice no Google (passo do dono, uma vez)

Todo app que usa o login do Google precisa de um "cliente OAuth". Ele identifica o app, não você, e é o mesmo
para todos os conectores do Google (Agenda agora; Contatos, Gmail e Drive depois). Quem só usa a Alice nunca faz
este passo.

Para a Alice só com a sua conta, o caminho mais curto é o **modo Pessoal** do Google Cloud: cria o projeto e o
cliente de uma vez, só a conta que criou pode autorizar, não aparece o aviso de "app não verificado" e o acesso
não vence em 7 dias ([ajuda do Google](https://support.google.com/cloud/answer/15549945)).

1. Entre em <https://console.cloud.google.com/auth/overview/personal> com a conta Google da sua agenda e siga
   os passos. Se pedir o tipo de aplicativo, escolha **App para computador**.
2. No mesmo projeto, ative a **Google Calendar API** (APIs e serviços, Biblioteca).
3. Baixe o JSON do cliente e registre:

   ```bash
   .venv/bin/pip install -e conectores/google-agenda   # na pasta do repositório, com a Alice já instalada
   .venv/bin/alice-conexao registrar-cliente google ~/Downloads/client_secret_XXXX.json
   ```

   O segredo do cliente vai para o cofre (`oauth-cliente:google`); o `client_id` fica em
   `~/.alice/conexoes/clientes.json`. Depois, apague o arquivo baixado.

O modo Pessoal não muda de tipo depois. Se outras contas forem usar a Alice, o caminho do doc de conectores é
outro projeto do tipo **Externo, publicado em produção** sem verificação: aparece uma vez o aviso de app não
verificado (Avançado, continuar), o acesso não vence em 7 dias e o projeto aceita até 100 pessoas. Em modo
de **teste** o Google faz o acesso vencer em 7 dias, então ele não serve.

Para publicar em produção, a tela de consentimento pede uma página inicial, uma política de privacidade e,
de preferência, os termos de serviço. Use as páginas que o relay serve (pasta `site/` do repositório):
https://alice.afrescodigital.com.br/, https://alice.afrescodigital.com.br/privacidade e
https://alice.afrescodigital.com.br/termos. O texto é o mesmo de [PRIVACIDADE.md](../PRIVACIDADE.md) e
[TERMOS.md](../TERMOS.md). Num relay próprio, com páginas próprias, use os endereços dele.

### 2. Conectar a sua conta

Reinicie a Alice (`alice parar && alice iniciar`) para ela achar o conector. Depois, no PC: **Conectores**,
**Conectar Google Agenda**, escolha a conta e toque em Continuar. Pelo terminal é o mesmo:

```bash
.venv/bin/alice-conexao conectar google-agenda
```

Se o navegador não abrir sozinho, copie o endereço que aparece e abra no navegador deste computador. Pelo celular, nesta versão, a tela manda terminar no PC (a volta do Google é em
`127.0.0.1`, que só existe no PC).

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
