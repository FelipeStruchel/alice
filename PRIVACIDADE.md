# Política de privacidade da Alice

Última atualização: 19 de dezembro de 2026.

A Alice é um assistente pessoal de código aberto que cada pessoa instala e roda no próprio computador. Esta política explica o que a Alice faz com os dados da sua conta Google quando você conecta o Google Agenda.

## O que a Alice acessa no Google

A Alice pede uma única permissão: `https://www.googleapis.com/auth/calendar.events.owned`. Com ela, a Alice pode ver, criar e editar eventos nas agendas que você possui.

A Alice usa essa permissão para:

- ver os eventos que você já tem, quando você pergunta sobre a sua agenda;
- criar eventos para você, com o lembrete que você escolheu;
- convidar outras pessoas para um evento, só depois que você aprovar o pedido.

A Alice não acessa seu e-mail, seus contatos, seus arquivos nem agendas de outras pessoas que foram compartilhadas com você.

## Onde os dados ficam

Tudo roda e fica no seu computador:

- os tokens de acesso do Google ficam no cofre local da Alice, criptografado, na pasta `~/.alice` do seu computador;
- o histórico de conversas e de atividade do conector também fica nessa pasta;
- não existe um servidor da Alice que guarde dados da sua conta Google.

O app da Alice no celular conversa com o seu computador por um relay. Esse tráfego é criptografado de ponta a ponta entre o celular e o computador, e o relay não consegue ler o conteúdo.

## Com quem os dados são compartilhados

A Alice não vende, não aluga e não compartilha dados da sua conta Google com terceiros para publicidade ou qualquer outro fim.

Para responder ao que você pede, a Alice usa um modelo de linguagem escolhido por você na configuração (hoje, o Claude, da Anthropic, pelo Claude Code instalado no seu computador). Quando você pergunta sobre a sua agenda, os dados dos eventos que a Alice leu fazem parte da conversa enviada a esse modelo, e o tratamento deles segue a política de privacidade desse provedor. A Alice não usa dados do Google para treinar modelos.

O uso e a transferência, para qualquer outro app, de informações recebidas das APIs do Google seguem a [Política de Dados do Usuário dos Serviços de API do Google](https://developers.google.com/terms/api-services-user-data-policy), incluindo os requisitos de Uso Limitado.

## Como desconectar e apagar

Você pode tirar o acesso da Alice a qualquer momento:

- na tela Conectores da Alice, em Google Agenda, com o botão Desconectar;
- no terminal, com `alice-conexao desconectar google-agenda`;
- na sua conta Google, em [myaccount.google.com/connections](https://myaccount.google.com/connections), removendo o acesso da Alice.

Ao desconectar pela Alice, o token é revogado no Google e apagado do cofre local. Para apagar todos os dados locais, basta apagar a pasta `~/.alice` do seu computador. Os eventos que a Alice criou continuam na sua agenda até você apagá-los.

## Contato

Dúvidas sobre esta política podem ser enviadas para o e-mail de suporte informado na tela de consentimento do Google.

## Mudanças

Se esta política mudar, a nova versão fica neste arquivo, com a data de atualização no topo.
