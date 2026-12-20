# Alice: app de PC

Casca em Electron sobre as mesmas telas do app (build web do Expo), com bandeja, notificações, o atalho
"Perguntar à Alice" e ligar e desligar a Alice sem terminal. Roda no Windows, no Mac e no Linux.

## Como funciona

- **Núcleo**: o app usa o `alice` instalado em `~/.alice/nucleo` (ou `ALICE_HOME`) e sobe o
  `alice supervisor --ligar`. Tudo que o app faz com a Alice passa pela porta de controle do supervisor
  (`docs/supervisor.md`), com a chave que só o seu usuário lê.
- **Telas conferidas**: a janela abre `alice://app/`, que só serve o build web cujo manifesto confere com a
  assinatura da Alice (`docs/telas.md`). Telas novas vêm do release `telas-<versão>` do GitHub, são
  conferidas antes de trocar, e a versão anterior fica guardada. Se nada confere, a janela mostra "As telas
  que vieram do servidor não conferem" e não abre nada que não passou.
- **API**: a janela chama `/api/...` no próprio `alice://app`; o app repassa para a `alice-api` local com a
  chave dela. A parte web nunca vê a chave.
- **Ponte**: as telas falam com o app por `window.aliceApp`, uma lista fechada de comandos (estado, ligar,
  desligar, registros, ajustes, atualização).

## Desenvolver

```sh
npm ci
npm run iniciar        # build + electron .
npm run lint && npm run tipos && npm run teste
npm run dist:pasta     # empacota numa pasta, sem instalador
```

Para abrir telas assinadas com uma chave de teste, monte o build do `cliente` (`npm run build:pc`),
assine com `alice-telas montar` e copie `cliente/dist` para `desktop/recursos/telas`; rode com
`ALICE_TELAS_CHAVES=<chave pública>`. A chave pública oficial entra em `src/main/chaves.ts`.

`scripts/fumaca.mjs` abre o app empacotado com o núcleo de verdade e confere a janela, a API pela chave e
a Alice ligada (roda no CI do Linux).
