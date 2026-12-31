# Política de privacidade da Alice

> Versão publicada: https://alice.afrescodigital.com.br/privacidade. Este arquivo repete o texto da página
> (`site/privacidade.html`); quando um mudar, o outro muda junto no mesmo PR.

Última atualização: 30 de dezembro de 2026

**Em resumo**

- Sua memória, suas conversas e suas senhas ficam no seu computador.
- O servidor só repassa pacotes cifrados e não tem a chave para abrir nenhum deles.
- Serviços de fora só recebem dados quando você liga cada um.
- Nada é vendido nem usado para anúncios.

## Quem é o responsável

A Alice é um programa de código aberto que cada pessoa instala e roda no próprio computador. Ela é mantida por Felipe Struchel, que também opera o servidor que fica em alice.afrescodigital.com.br. Para falar sobre esta política ou sobre os seus dados, escreva para felipestruchel@gmail.com.

Quem instala a Alice no próprio computador é quem controla o que fica lá. O responsável não tem acesso ao seu computador, à sua memória, às suas conversas nem ao seu cofre.

## O que fica no seu computador

Quase tudo. A Alice guarda numa pasta só sua, chamada .alice, dentro da pasta do seu usuário:

- a memória: o que você contou, os fatos e as regras que ela aprendeu, com a data e a conversa de onde vieram;
- as conversas com a Alice, as frentes e a fila de aprovação;
- o histórico do que ela fez com cada ferramenta, por 90 dias, sem senha nem chave;
- os arquivos e as fotos que você mandar para a Alice e os que ela fizer para você, até você apagar;
- o cofre de senhas, chaves, dados protegidos e notas seguras, cifrado, com a chave guardada no cofre do próprio sistema (Gerenciador de Credenciais no Windows, Chaveiro no Mac, Secret Service no Linux);
- os dados e as notas que você deixou abertos para a Alice consultar, como a placa do carro, com as versões antigas das notas;
- os acessos às contas que você conectar, como o Google Agenda, guardados dentro do cofre;
- as mensagens das conversas de WhatsApp que você ligou, se você usar o WhatsApp com a Alice.

Antes de gravar qualquer coisa ou mandar texto para um modelo de linguagem, a Alice procura senhas, tokens, números de cartão, CPF e códigos e troca por uma marca. Se você não guardar no cofre, o que ela escondeu fica cifrado por 1 dia e depois é apagado. A Alice usa o que está no cofre, com o seu sim, sem que o modelo leia o valor.

## O que passa pelo nosso servidor

O servidor existe para o seu celular achar o seu computador sem você abrir nenhuma porta em casa. O conteúdo vai cifrado de ponta a ponta entre o celular e o computador, com uma chave trocada no pareamento. O servidor só repassa os pacotes fechados e não tem como abrir nenhum deles.

O que o servidor guarda:

| Dado | Para quê | Por quanto tempo |
|---|---|---|
| Conta: nome, e-mail, se você entra com o Google ou com código, datas de criação e de uso | Saber de quem são os aparelhos e deixar você entrar de novo | Até você pedir para apagar a conta |
| Pedido de acesso: nome e sistema do computador em que você entrou, e a resposta | Aprovar ou recusar cada conta nova | Até você pedir para apagar a conta |
| Tentativa de entrar: nome, e-mail, computador e o código, guardado só como resumo (hash) | Conferir que é você | Até 3 horas, depois é apagada |
| Computadores e celulares pareados: o nome que você deu, a chave pública de cada um, quando foi criado e quando apareceu pela última vez | Entregar cada pacote só ao aparelho certo e deixar você revogar um aparelho perdido | Até você revogar o aparelho ou apagar a conta |
| Código para notificações do celular | Avisar o celular quando algo espera você | Até você revogar o aparelho ou desinstalar o app |
| Pacotes cifrados para um aparelho desligado | Entregar quando o aparelho voltar | Até 10 minutos, depois são apagados |
| Convites, guardados só como resumo (hash) | Criar uma conta nova | Até o convite ser usado ou vencer |
| Registros de acesso: endereço IP, horário e endereço pedido | Segurança e limitar tentativas erradas de pareamento | 90 dias, depois são apagados |

Se você entra com o Google, o servidor recebe dele só o seu nome, o seu e-mail e o número que identifica a sua conta. Se entra com um código por e-mail, a mensagem sai por um serviço de e-mail, hoje o Gmail, que vê o seu endereço e o código.

As notificações passam pelo serviço de notificações da Expo, que usa o da Apple ou do Google para chegar ao celular. O texto vai cifrado e o próprio celular decifra antes de mostrar. Se não conseguir, aparece só um aviso genérico.

Este site não usa cookies de rastreamento nem ferramentas de análise de visitas.

## Serviços de fora, só os que você ligar

Algumas tarefas usam um serviço de outra empresa. Cada um depende de uma escolha sua, e a tela da Alice diz o que vai para ele antes de você ligar. O que esses serviços fazem com os dados segue a política de cada um. As empresas desses serviços ficam fora do Brasil, então o que vai para elas pode ser tratado em outros países.

Serviços que só recebem dados quando você liga:

| Serviço | O que recebe | Quando |
|---|---|---|
| Modelo de linguagem (hoje o Claude, da Anthropic, pelo Claude Code com o seu login) | O que você escreveu e as lembranças usadas na resposta, já sem senhas e códigos, e o conteúdo dos arquivos que você mandar ou que estiverem nas pastas que você liberar | Em toda resposta |
| Gemini, do Google, para a memória em grafo | Trechos das conversas, em blocos de tempo, para organizar quem é quem e o que mudou | Só se você ligar a memória em grafo, com a sua chave |
| Gemini, do Google, para áudios | Os áudios do WhatsApp, para virar texto | Só se você escolher a transcrição na nuvem. Vem desligada, e dá para transcrever no próprio computador |
| Voyage AI | O texto das lembranças e das perguntas, para buscar pelo sentido | Só se você escolher a busca na nuvem. Por padrão a Voyage pode guardar e usar esse texto para treinar modelos, e isso se desliga no painel da Voyage |

## Dados da sua conta Google

Quando você conecta o Google Agenda, a Alice pede uma única permissão, a de ver, criar, alterar e apagar eventos nas agendas que você possui (calendar.events.owned). Ela usa essa permissão para responder o que você tem na agenda, criar os eventos que você pede e, com a sua aprovação, mudar ou apagar um evento seu e mandar convites a outras pessoas. Se você marcar "Não perguntar mais", ela muda os eventos que são só seus sem perguntar, até você tirar essa permissão em Conectores.

A Alice não acessa o seu e-mail, os seus contatos, os seus arquivos no Google Drive nem as agendas de outras pessoas compartilhadas com você. O acesso fica no cofre do seu computador. Nada da sua agenda fica no servidor da Alice. Se você também usa o Google para entrar na sua conta da Alice, o servidor guarda só o seu nome, o seu e-mail e o número que identifica a sua conta Google.

Quando você pergunta sobre a sua agenda, os eventos lidos entram na conversa enviada ao modelo de linguagem que você escolheu, só para responder a você. A Alice não vende, não aluga e não usa dados do Google para anúncios nem para treinar modelos.

O uso e a transferência, para qualquer outro app, de informações recebidas das APIs do Google seguem a [Política de Dados do Usuário dos Serviços de API do Google](https://developers.google.com/terms/api-services-user-data-policy), incluindo os requisitos de Uso Limitado.

## Arquivos e pastas do seu computador

A Alice só entra numa pasta do seu computador depois que você mostra qual é e diz que pode, no próprio computador. Você escolhe se ela só lê ou se também escreve. Ela abre só o que precisa para o que você pediu, e você tira o acesso quando quiser, no computador ou no celular.

Antes de criar, mudar, mover ou mandar um arquivo para a Lixeira, ela mostra o que vai fazer e espera o seu sim. Só criar arquivo novo pode ficar liberado, pasta por pasta. Dá para desfazer por 30 dias, e para isso o seu computador guarda uma cópia do texto que ela mudou.

Se você ligar o PC inteiro, a Alice também alcança os outros arquivos do seu usuário, abre programas e roda comandos, cada um com o seu sim. Ele vem desligado e só liga no próprio computador. Senhas do navegador, chaves de acesso e arquivos do sistema ficam sempre de fora. O que um comando escreve na tela fica no seu computador e vai para o modelo de linguagem, sem o que parecer senha.

Quando ela lê um arquivo que você mandou ou que está numa dessas pastas, o conteúdo dele vai para o modelo de linguagem, como já acontece com o que você escreve. Um arquivo vai como ele é, então uma senha ou um número de cartão que estiver dentro dele vai junto. A senha de um PDF é usada uma vez, no seu computador, e não fica guardada.

O arquivo só sai para outra pessoa, por WhatsApp, com a sua aprovação, e a aprovação vale para o arquivo exato que você viu.

## WhatsApp e mensagens de outras pessoas

Se você ligar o WhatsApp, a Alice entra no seu número como mais um aparelho vinculado, igual ao WhatsApp Web, rodando no seu computador. Toda conversa começa desligada: a Alice só lê e lembra das conversas que você ligar, uma por uma.

O que outra pessoa escreveu fica guardado com o nome de quem escreveu, e uma mensagem recebida nunca vira ordem para a Alice. Você pode esquecer qualquer mensagem guardada. Se você ligar uma conversa com alguém, cabe a você decidir se essa pessoa precisa saber.

Nenhuma mensagem sai em seu nome sem a sua aprovação. A aprovação vale para o texto exato que você viu e vence em 30 minutos.

## Navegador

Se você ligar o navegador, a Alice usa o Chrome do seu computador para fazer o que você pede em sites. Quando um site pede login, a Alice usa um que você guardou no cofre, com o seu sim, ou você digita no app. O que você digita vai direto para o navegador e só fica guardado se você escolher guardar no cofre. Ações que pedem o seu sim passam pela mesma fila de aprovação.

## Seus direitos e como apagar

No seu computador, quem decide é você: dá para esquecer uma lembrança, desconectar uma conta ou apagar a pasta .alice inteira, e com ela tudo o que a Alice guardou.

No servidor, você pode revogar um aparelho pelo app a qualquer momento. Para ver, corrigir ou apagar os dados da sua conta no servidor, ou para exercer os outros direitos que a Lei Geral de Proteção de Dados (LGPD, Lei 13.709/2018) garante a você, escreva para felipestruchel@gmail.com. Esse e-mail é o canal para falar com o responsável sobre os seus dados. A resposta vem em até 15 dias a partir do seu pedido, como pede a LGPD.

Para tirar o acesso ao Google, use Desconectar na tela Conectores da Alice ou remova a Alice em myaccount.google.com/connections. Desconectar pela Alice cancela o acesso no Google e apaga a chave do cofre. Os eventos que a Alice criou continuam na sua agenda até você apagar.

## Segurança

O conteúdo entre o celular e o computador é cifrado de ponta a ponta (libsodium). O cofre é cifrado, e a chave fica fora do banco de dados. Cada aprovação é assinada pelo seu computador, para que nada saia com um texto diferente do que você aprovou. Nenhum sistema é perfeito: se descobrirmos um problema que afete os seus dados no servidor, avisamos pelo app.

## Mudanças nesta política

Quando esta política mudar, a versão nova fica nesta página com a data no topo. Se a mudança for importante, avisamos também pelo app antes de ela valer.
