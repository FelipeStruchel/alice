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

## Publicar uma versão

1. Suba a versão em `desktop/package.json` (`npm version patch --no-git-tag-version` em `desktop/`) num PR.
2. Depois do merge, quem tem escrita empurra a tag com a mesma versão:

   ```sh
   git fetch origin main
   git tag -a pc-v0.1.0 origin/main -m "App de PC da Alice 0.1.0"
   git push origin pc-v0.1.0
   ```

3. O workflow "App de PC (versão)" monta as telas assinadas com a chave oficial, os instaladores dos três
   sistemas (Windows NSIS por usuário, Mac com chip Apple em dmg e zip, Linux em AppImage) e publica tudo no
   release `pc-v<versão>`, com os `latest*.yml`, os `.blockmap` e o `SHA256SUMS.txt`.
   O release só sai com o "pytest nativo (macos-latest)" verde no commit da tag: o workflow espera até cerca
   de duas horas e para se ele falhar. Se o GitHub cancelar o teste do Mac, rode o job de novo nos Testes daquele
   commit. O mesmo vale para a tag `nucleo-vX.Y.Z` do núcleo.
4. Para a atualização sozinha e a página de downloads, os arquivos do release vão para `/download/` no site: na
   VPS, `sh deploy/relay/atualizar-downloads.sh PASTA` ([deploy/relay/README.md](../deploy/relay/README.md)).
