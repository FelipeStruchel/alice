# Worker do WhatsApp da Alice

Liga a Alice ao seu WhatsApp como mais um aparelho vinculado, com o
[whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js) (o mesmo do bot comojaedia, de onde a conexão foi
portada). É um processo só da Alice: roda no PC, ao lado da `alice-api`, e só escuta em `127.0.0.1`.

O worker não decide nada. Ele repassa o que chega e só envia o que vem com a aprovação assinada pela Alice:

- **Toda mensagem vira evento** para a Alice, que descarta na hora o que for de conversa desligada. O texto só
  fica na memória do worker até a Alice ler; no disco vai só o número do último evento.
- **Nada sai sem aprovação assinada.** Cada `POST /enviar` traz a aprovação (Ed25519) que o PC assinou quando
  você aprovou. O worker confere de novo com a chave pública (`~/.alice/aprovacao.pub`): a conversa, o texto
  exato (SHA-256), a validade e que aquela aprovação ainda não foi usada. Sem a chave pública, não envia nada.
- **Token:** toda chamada precisa de `Authorization: Bearer <token>`, do arquivo `~/.alice/whatsapp.token`
  (0600), que a Alice e o worker leem; quem subir primeiro cria.

O contrato completo está em [`docs/whatsapp.md`](../docs/whatsapp.md).

## Ligar

Como peça da Alice (o jeito normal): `alice pecas instalar whatsapp`. A Alice baixa o pacote do seu sistema pelo
catálogo assinado, com o Chrome que o WhatsApp Web usa, e sobe o worker antes da `alice-api`, que já vem apontada
para ele. Na primeira vez ele sobe esperando vínculo: abra Conectores > WhatsApp e leia o QR, ou peça o código
(o número vai em `alice pecas ajustar whatsapp numero=5514...`). Detalhes em [`docs/pecas.md`](../docs/pecas.md).

Para desenvolver o worker:

```bash
cd whatsapp && npm ci          # o puppeteer baixa o Chrome que o WhatsApp Web usa
```

e, em `~/.alice/config.toml`, `[whatsapp]` com `ativo = true` (vale enquanto a peça não está instalada).

Sem o `alice`, à mão: `npm start` aqui e, na `alice-api`, `ALICE_WHATSAPP=http://127.0.0.1:8767`.

| Variável | Padrão | Para quê |
| --- | --- | --- |
| `ALICE_HOME` | `~/.alice` | Pasta da Alice (token, chave pública, sessão, número do último evento). |
| `ALICE_WHATSAPP_PORTA` | `8767` | Porta local. |
| `ALICE_WHATSAPP_TOKEN` | `$ALICE_HOME/whatsapp.token` | Arquivo do token. |
| `ALICE_CHAVE_PUBLICA_ARQUIVO` | `$ALICE_HOME/aprovacao.pub` | Chave pública das aprovações (ou `ALICE_CHAVE_PUBLICA` com o valor). |
| `ALICE_WHATSAPP_SESSAO` | `$ALICE_HOME/whatsapp-sessao` | Sessão do WhatsApp Web (o vínculo). Apagar = vincular de novo. |
| `ALICE_WHATSAPP_NUMERO` | | Seu número com DDI, só para o código de 8 letras. |
| `ALICE_WHATSAPP_APARELHO` | `Alice · PC de casa` | Nome do aparelho no seu WhatsApp. |
| `PUPPETEER_EXECUTABLE_PATH` | | Outro Chrome. Sem ele, o do pacote da peça (`chrome/`) ou o que o puppeteer baixou. |

## Release

Uma tag `whatsapp-v<versão do package.json>` monta e confere os pacotes nos três sistemas e publica o
release com o `peca.json` (workflow `whatsapp.yml`). O `peca.json` vai num PR para `pecas/whatsapp/` do
alice-conectores.

## Testes

```bash
npm test                       # node --test, sem WhatsApp, sem rede e sem npm ci
```

## Ainda falta

- **Áudio transcrito:** o áudio chega como `[áudio]`; a transcrição na GPU do PC fica para depois.
- **Mensagens de quando o worker estava fora:** o whatsapp-web.js não entrega o que chegou nesse intervalo como
  evento. A Alice avisa que pode faltar algo.
