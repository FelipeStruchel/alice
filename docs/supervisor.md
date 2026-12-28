# Supervisor e porta de controle (etapa 7c)

O app de PC liga, desliga e acompanha a Alice sem terminal. Quem faz isso é o **supervisor** (`alice
supervisor`): um processo que fica de pé enquanto o app estiver aberto e cuida de cada parte da Alice (a
`alice-api`, o nó do relay e as peças). O app fala com ele por uma **porta de controle**; a linha de comando usa
a mesma porta quando o supervisor está rodando.

```bash
alice supervisor --ligar     # sobe o supervisor e já liga a Alice (o app faz isso ao abrir)
alice iniciar | alice parar  # com o supervisor de pé, pedem a ele; sem ele, sobem e param por conta própria
```

## A porta

- Só em `127.0.0.1`, numa porta livre escolhida a cada vez. A porta e o pid ficam em `~/.alice/run/controle.json`
  e a chave em `~/.alice/run/controle.token`, os dois só do seu usuário (modo 600 ou a permissão do Windows).
- Todo pedido precisa de `Authorization: Bearer <chave>`. Pedido com `Origin` (uma página da web) ou com outro
  `Host` é recusado.

| Pedido | O que faz |
| --- | --- |
| `GET /estado` | A Alice (`ligada`, `ligando`, `desligando`, `desligada`, se há problema, desde quando e a versão) e cada parte: `na_fila`, `ligando`, `funcionando`, `tentando` (com a tentativa e quantos segundos faltam para a próxima), `parado`, `desligada` ou `fora` (com o motivo). |
| `POST /ligar`, `/desligar`, `/reiniciar` | Em segundo plano; `{"como": "bandeja"}` diz de onde veio, para a tela mostrar "Desligada desde 22:40 de ontem, pela bandeja". Desligar durante o ligar cancela o que falta subir. |
| `POST /partes/<nome>/reiniciar`, `/desligar`, `/tentar` | Uma parte só. Desligar vale até a próxima vez que a Alice ligar; a `alice-api` (o núcleo) não se desliga sozinha. `tentar` religa uma parte parada. |
| `GET /registros?parte=&so_problemas=1&linhas=300&para_copiar=1` | As linhas de cada parte juntas, na ordem do tempo, com hora, nível (`info`, `aviso`, `erro`) e parte. `para_copiar=1` tira o que está no cofre, os segredos reconhecíveis e os números de telefone. O acesso dos pedidos que deram certo fica de fora. |
| `GET /config`, `POST /config/conferir`, `PUT /config` | O `config.toml` para o modo avançado: conferir devolve cada erro com a linha ("espera_segundos precisa ser um número, como 30"); salvar confere de novo, grava e reinicia a Alice. |
| `GET /sobre` | Quem pensa (o modelo e com que conta) e o relay ao qual este PC está ligado, para Este computador. |
| `GET /pecas` | As peças instaladas: versão, versão guardada para voltar, se usa um serviço seu (modo avançado), a atualização que espera o seu sim (com o motivo: troca o modelo, pede permissão nova, o download cresce) e o que está em andamento. |
| `POST /pecas/<id>/atualizar`, `/voltar`, `/desinstalar`, `/ficar` | Atualizar e desinstalar rodam em segundo plano e religam a Alice no fim; desinstalar guarda os dados da peça. `ficar` fica na versão de agora: a atualização para de pedir até sair uma mais nova. 409 quando o pedido não cabe (sem versão guardada, já em andamento). |
| `GET /navegador` | O navegador como peça, para Conectores: no catálogo (tamanho, data), instalada e ligada, versão e a que espera você (com as novidades do `peca.json`), atualizar sozinha, o que está baixando, a fase de ligar (baixando, abrindo, testando, pronto, erro, falta o Chrome), a parte no supervisor (religando, parado), qual navegador achou (Chrome, Edge) e, sem o Chrome, a instalação dele. |
| `POST /navegador/<ação>` | `ligar` (instala, liga e testa abrindo uma página), `cancelar`, `desligar`, `tentar`, `atualizar`, `ficar`, `voltar`, `desinstalar` (apaga também o perfil da Alice), `atualizar_sozinha` (`{"sim": true}`), `usar_edge`, `instalar_chrome`, `cancelar_chrome`, `mostrar_senha` (Mac), `vigiar_chrome` (quem instala sozinho: liga quando o Chrome aparecer, por até 2 h), `visto`. O núcleo repassa em `/api/navegador/peca`; o celular, pelo relay, só pode ligar, cancelar, tentar, atualizar, ficar, usar o Edge e instalar o Chrome. |
| `POST /sair` | Desliga tudo e encerra o supervisor (o app de PC fechando), igual nos três sistemas. |

## Religar o que cai

Uma parte que cai é religada na hora; se não voltar, mais duas vezes, com 30 s entre as tentativas. Depois da
terceira, fica `parado` até alguém pedir `tentar` ou reiniciar a Alice. Uma queda resolvida na primeira tentativa
não deixa marca de problema. O que o supervisor faz vai para `~/.alice/logs/supervisor.log`, e as partes que ele
sobe ganham a hora no começo de cada linha do log delas, para a tela Registros juntar tudo em ordem.

## A chave da alice-api

Subida pelo `alice`, a `alice-api` só atende `/api/*` com `Authorization: Bearer` e a chave de
`~/.alice/api.token` (criada na primeira vez, só do seu usuário), ou com o cookie de sessão que `/entrar` dá a um
navegador deste PC. O `alice abrir` pede um código de uso único (vale 1 minuto) e abre o navegador nele. O app de
PC põe a chave em cada pedido por conta própria, sem que as telas a vejam. A `alice-api` subida à mão
(`alice-api`, sem `ALICE_API_TOKEN_ARQUIVO`) continua sem chave, para desenvolver.
