# UI servida pela VPS (proposta, ainda não implementada)

Decisão do Felipe (19/12/2026): toda UI vem da VPS; no PC fica só o "backend" da IA (memória, modelos locais e
a ferramenta CLI escolhida). O frontend web do PC vira mais um aparelho pareado pelo relay, com chaves próprias
e revogável como qualquer outro.

O problema que isso cria: a UI é o código que decifra as conversas. Se a VPS for invadida e servir um JavaScript
trocado, esse código lê tudo que passar por ele enquanto estiver aberto, mesmo com a criptografia de ponta a
ponta intacta. Então a pergunta não é só "como servir", é "quem confere que o código servido é o certo".

## Como o relay serviria o build

- O build web (Expo para web, o mesmo código do app) sai do GitHub Actions a cada release: arquivos estáticos
  com nome por hash, sem script inline, mais um `manifesto.json` com o SHA-256 de cada arquivo.
- O manifesto é assinado com uma chave Ed25519 de release (privada fora da VPS: segredo do Actions ou no PC do
  Felipe), e o Actions publica também uma atestação de proveniência (Sigstore), que fica num log público.
- O relay ganha um campo `ui_pasta` no `relay.toml` e serve essa pasta em `/`, com CSP fechada
  (`default-src 'self'; connect-src 'self' wss://<domínio>; script-src 'self'; frame-ancestors 'none'`),
  `Cross-Origin-Opener-Policy: same-origin` e HSTS pelo Caddy. A API do relay continua em `/v1`.
- Atualizar a UI na VPS = baixar o release, conferir a assinatura do manifesto e os hashes, e só então trocar a
  pasta. Isso protege contra erro e adulteração no caminho, mas não contra quem já tem root na VPS.

## Quem confere o código contra uma VPS invadida

| Onde a UI roda | Como o código é conferido | Proteção |
| --- | --- | --- |
| App no celular (Expo) | Vai assinado dentro do binário; as atualizações OTA (EAS Update) com assinatura de código ligada, chave do Felipe | Forte: a VPS não entrega código ao app, só dados |
| PC, recomendado | O nó baixa o build da VPS, confere a assinatura do manifesto com a chave pública de release que veio na instalação do nó e serve em `localhost` | Forte: VPS invadida não consegue rodar código no PC |
| PC abrindo `https://<domínio>` direto, ou qualquer outro navegador | Confiança no primeiro acesso: a UI mostra o hash do build e o `alice-no` mostra o esperado, para comparar | Fraca: no navegador não há como conferir o código com o próprio código que chegou do servidor |

A linha do meio contraria um pouco o "no PC só o backend": o nó passaria a servir arquivos estáticos em
localhost, sem nada de UI própria, só o build oficial conferido. É a única forma de um navegador no PC não
depender da VPS estar íntegra. Se preferir abrir direto pelo domínio, o risco fica documentado e o cofre deve
ser preenchido só pelo app ou por uma UI conferida.

## Cuidados que valem em qualquer caso

- Chaves do aparelho web geradas no navegador como não extraíveis (WebCrypto X25519 e Ed25519): um código
  trocado consegue usar a chave enquanto estiver aberto, mas não levá-la embora.
- Escopo por aparelho: um aparelho web pode nascer com menos poder (por exemplo, sem cadastrar ou rotacionar
  segredos do cofre e sem apagar memória em lote), decidido no pareamento e conferido pelo nó.
- Revogar um aparelho continua cortando tudo dele, no relay e no nó.

## Páginas públicas da Alice no domínio dela

A página inicial, a de baixar o app de PC, a política de privacidade e os termos de serviço ficam em
https://alice.afrescodigital.com.br/, `/baixar`, `/privacidade` e `/termos`, servidos pelo relay a partir da pasta
`site/` (opção `site` do `relay.toml`; desenho aprovado no canvas "Alice: páginas do site").

O relay preenche a versão, a data e o tamanho dos instaladores com os `latest*.yml` da pasta de `/download/`
(`alice_relay/downloads.py` explica as marcas `{{...}}` e `<!--[...]-->` do HTML). A página chega pronta para qualquer
sistema; `site/arquivos/baixar.js` troca o quadro pelo do sistema de quem visita, que o próprio navegador diz, sem
mandar nem guardar nada. Ao mudar o `estilo.css` ou o `baixar.js`, aumente o `?v=` nas páginas. A tela de consentimento
do Google deve apontar para elas. [PRIVACIDADE.md](../PRIVACIDADE.md) e [TERMOS.md](../TERMOS.md) repetem o texto, e um
teste confere que as seções batem.

Isso também destrava a verificação da marca no Google: para o app externo em produção mostrar nome e logo, o
Google pede página inicial pública e política de privacidade no mesmo domínio, com o domínio verificado no
Google Search Console. Quando a UI vier para a VPS, ela entra ao lado dessas páginas, no mesmo relay.
