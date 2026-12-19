# Google Agenda

A Alice marca na sua agenda o que você pede para lembrar ("me lembra do dentista dia 23 às 14h") e
consulta o que já está marcado. O conector é o plugin [`plugins/google-agenda`](../plugins/google-agenda).

## O que a Alice pode fazer

| Ação | Como |
| --- | --- |
| Criar evento só seu | Na hora, sem perguntar. O evento entra com aviso no celular (padrão 30 min antes) e ninguém recebe e-mail. |
| Ver os seus eventos | Para responder "o que tenho amanhã?" e não marcar nada em cima de outra coisa. |
| Convidar outra pessoa | Nunca sozinha. Convite é falar em seu nome: vira um pedido que espera o seu sim e vence em 24 h. |

O modelo não tem como aprovar convite: não existe ferramenta para isso. Quem aprova é você, hoje pelo
terminal (`alice-agenda pendentes`, `alice-agenda aprovar <id>` ou `--so-para-mim`, `alice-agenda recusar <id>`)
e, quando a fila de aprovação do app existir (etapa 5), por ela.

## Como o acesso funciona

É o login normal do Google: você escolhe a conta na página do próprio Google e toca em Continuar. Não tem
chave de API, e a Alice nunca vê a sua senha.

1. A Alice abre um servidor só em `127.0.0.1`, numa porta livre, e manda o navegador para a página de
   consentimento do Google, com PKCE (S256) e um `state` aleatório ([RFC 8252](https://www.rfc-editor.org/rfc/rfc8252)).
2. O Google devolve um código para esse endereço local. A troca pelo token acontece no PC.
3. O refresh token vai cifrado para o cofre da Alice (`google-agenda-token`). O access token vive só na
   memória do processo e se renova sozinho. Nada disso passa pelo relay, pelo celular ou pelo modelo.
4. Escopo pedido: só `calendar.events.owned` (criar, ler, mudar e apagar eventos nas agendas que você
   possui). Sem e-mail, contatos, Drive nem as agendas de outras pessoas que você só acompanha.

Se você remover a Alice em [Apps com acesso à sua conta](https://myaccount.google.com/connections) ou trocar a
senha do Google, ela passa a dizer que precisa conectar de novo. `alice-agenda desconectar` revoga o acesso no
Google e apaga o token do cofre.

## Ligar no PC

### 1. Registrar o app da Alice no Google (uma vez, passo do dono)

Todo app que usa o login do Google precisa de um "cliente OAuth", que identifica o app, não você. Quem
registra é o dono do app, uma vez; quem só usa a Alice nunca faz este passo.

Use o **modo Pessoal** do Google Cloud: ele cria o projeto e o cliente de uma vez, só a conta que criou pode
autorizar, não precisa de verificação do Google, não mostra o aviso de "app não verificado" e o acesso não
vence em 7 dias como no modo de teste ([ajuda do Google](https://support.google.com/cloud/answer/15549945)).

1. Entre em <https://console.cloud.google.com/auth/overview/personal> com a conta Google da sua agenda e
   siga os passos. Se pedir o tipo de aplicativo, escolha **App para computador**.
2. Ative a **Google Calendar API** no mesmo projeto (APIs e serviços, Biblioteca, Google Calendar API, Ativar).
3. Baixe o JSON do cliente e registre na Alice:

   ```bash
   .venv/bin/pip install -e plugins/google-agenda     # na pasta do repositório, com a Alice já instalada
   .venv/bin/alice-agenda registrar-cliente ~/Downloads/client_secret_XXXX.json
   ```

   O segredo do cliente vai para o cofre; o `client_id` fica em `~/.alice/plugins/google-agenda/config.json`.
   Depois apague o arquivo baixado.

O modo Pessoal não pode virar público depois. Se a Alice um dia tiver outros usuários, o caminho é outro
projeto do tipo Externo, verificado pelo Google (ver "Mais de um usuário", abaixo).

### 2. Conectar a sua conta

```bash
.venv/bin/alice-agenda conectar
```

O navegador abre no Google: escolha a conta e toque em Continuar. A página diz que pode fechar, e o terminal
mostra a conta conectada. No WSL, se o navegador do Windows não abrir sozinho, copie o endereço que aparece
no terminal; o Windows alcança o `127.0.0.1` do WSL. Depois, reinicie a Alice (`alice parar && alice iniciar`)
para a conversa ganhar as ferramentas da agenda.

`alice-agenda estado` mostra a conta, as preferências e os convites esperando. `ALICE_PLUGINS=nenhum`
desliga todos os plugins na conversa; uma lista (`ALICE_PLUGINS=google-agenda`) liga só esses.

## O botão no app

A tela Conectores, com o botão "Conectar Google Agenda", foi desenhada em
[Alice: conectar o Google Agenda](https://claude.ai/artifact/K7QmCwJZaBziEibwbpUgJq) e só será construída
depois do design aprovado. No PC ela usa o mesmo fluxo do terminal (`FluxoConexao`): o PC abre o navegador
local e a volta é em `127.0.0.1`.

## Mais de um usuário (futuro)

- Cada usuário conecta a própria conta no próprio PC; o token nunca sai de lá.
- Conectar pelo celular: o Google abre no navegador do celular e volta para um endereço do relay
  (`https://<relay>/oauth/google/retorno`). O relay só repassa o código, cifrado de ponta a ponta, ao nó do
  PC. O verificador PKCE e o segredo do cliente ficam no PC, então o código sozinho não abre nada; a troca
  pelo token é feita no PC. Exige um cliente do tipo "Aplicativo da Web" com esse endereço cadastrado.
- Um app aberto a outras pessoas precisa de um projeto Externo publicado e da verificação do Google para o
  escopo da agenda; sem verificação, aparece o aviso de app não verificado e há um limite de 100 usuários.

## Por que um conector próprio

Comparado com servidores MCP prontos (por exemplo [nspady/google-calendar-mcp](https://github.com/nspady/google-calendar-mcp),
MIT, e [workspace-mcp](https://pypi.org/project/workspace-mcp/), MIT), o conector próprio:

- pede um escopo só (`calendar.events.owned`), em vez da agenda inteira ou do Workspace todo;
- guarda o token no cofre da Alice, não num arquivo em texto;
- separa "evento só seu" de "convite": convite não chega ao Google sem o seu sim, o que um servidor pronto
  não garante (a ferramenta dele aceita convidados direto);
- é Python, como o núcleo, e usa só `httpx` e `mcp`, que a Alice já tem.

## Para outra sessão: mover para um repositório de conectores

O plugin é um pacote isolado (`alice-plugin-google-agenda`) com o manifesto `alice-plugin.json` dentro do
pacote. O núcleo o acha pelo ponto de entrada `alice.plugins` (`alice.plugins.carregar`). Para mover, basta
levar `plugins/google-agenda` inteiro; a única dependência do núcleo é o cofre (`alice.cofre`), atrás da
interface `Guarda`.
