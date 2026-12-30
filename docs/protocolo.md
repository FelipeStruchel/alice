# Protocolo do relay (v1)

Como o app, o relay e o nó conversam. É o que o app em Expo precisa implementar do lado dele; a referência em
Python está em `src/alice_ponte` (o cliente de teste em `src/alice_cliente` faz exatamente o papel do app).

## Peças

| Quem | Onde | Guarda |
| --- | --- | --- |
| Nó (`alice-no`) | PC, como serviço do sistema | chaves do nó, aparelhos pareados, e fala com a `alice-api` em 127.0.0.1 |
| Relay (`alice-relay`) | VPS, atrás de TLS | contas, nós, aparelhos (só chaves públicas de assinatura), tokens de push, fila curta cifrada |
| Aparelho (app) | celular, no armazenamento seguro | chaves do aparelho e as chaves públicas do nó |

Ninguém abre porta em casa: o nó e o app abrem conexões de saída (WebSocket com TLS) para o relay. A UI web
servida pela VPS, e como conferir que o código dela não foi trocado, está em [ui-pela-vps.md](ui-pela-vps.md).

## Criptografia

Tudo com construções prontas da libsodium (PyNaCl no Python; no app, `libsodium-wrappers`/`react-native-libsodium`
ou `tweetnacl`, que são compatíveis):

- **Identidade:** cada nó e cada aparelho tem duas chaves. Ed25519 (`assinatura`) para entrar no relay e
  X25519 (`troca`) para cifrar. O relay conhece só a pública de assinatura.
- **Envelope:** `crypto_box` (X25519 + XSalsa20-Poly1305) entre a `troca` de quem envia e a de quem recebe,
  nonce aleatório de 24 bytes na frente do texto cifrado. Só os dois abrem ou forjam.
- **Pareamento:** X25519 efêmero nos dois lados; QR com segredo, ou código curto com 6 dígitos de conferência e
  compromisso (detalhes abaixo).

Campos binários vão em base64 URL-safe sem `=`.

Limite conhecido da v1: as chaves de troca são de longo prazo (como no Threema), então quem roubar a chave
privada do nó ou do aparelho consegue abrir envelopes antigos que tenha guardado. O TLS de cada conexão
protege o transporte com sigilo futuro; uma catraca por sessão pode entrar numa v2 sem mudar o pareamento.

### Envelope

Fora (o que o relay vê):

```json
{"v": 1, "id": "<16 bytes>", "de": "ap_…", "para": "no_…", "c": "<nonce || crypto_box>"}
```

Dentro (depois de abrir `c`):

```json
{"v": 1, "id": "…", "de": "…", "para": "…", "ts": 1766116800, "tipo": "pedido", "corpo": {…}}
```

Quem recebe recusa se `id`/`de`/`para` de dentro não baterem com os de fora (o relay não troca cabeçalho nem
devolve um envelope a quem o mandou), se `ts` tiver mais de 900 s ou estiver 120 s no futuro, ou se o `id` já
foi visto nessa janela.

### Tipos de envelope

| tipo | de → para | corpo |
| --- | --- | --- |
| `pedido` | aparelho → nó | `{"metodo", "caminho", "corpo"?}`: uma rota `/api/...` da alice-api |
| `evento` | nó → aparelho | `{"ref", "evento", "dados"}`: um evento SSE da conversa (`etapa`, `lembrancas`, `texto`, `cartoes`, `erro`, `parada`, `fim`) |
| `lembretes` | nó → aparelho | `{}`: algum lembrete mudou no PC, buscar a lista de novo. Sem push: o celular avisa sozinho na hora |
| `resposta` | nó → aparelho | `{"ref", "status", "corpo", "fim"?}`: sempre a última mensagem de um pedido |
| `notificacao` | nó → aparelho (push) | `{"titulo", "texto", "caminho"}` |
| `ping` / `pong` | aparelho ↔ nó | `{"ref"}` |

`ref` é o `id` do envelope do pedido. Um aparelho pareado tem os mesmos poderes do frontend do PC: só passam
rotas `/api/saude`, `/api/conversas…`, `/api/memoria…`, `/api/cofre…`, `/api/dados…`, `/api/notas…`,
`/api/sugestoes…` e `/api/guardados…`. A lista inteira está em `alice_no/proxy.py`. Um valor do cofre só vai para o
aparelho quando ele diz que confirmou com a digital ou o PIN (`confirmado_com`).

## Relay

### `POST /v1/nos` (registro de um nó)

```json
{"nome": "PC de casa", "assinatura": "<Ed25519 pública>", "prova": "<assinatura>", "convite": "<token>"}
```

`prova` = Ed25519 sobre `"alice-relay-registro-v1" \0 <url do relay> \0 <assinatura pública> \0 <nome>`.
Com `cadastro = "convite"` o convite é obrigatório e de uso único (cria conta nova ou junta a uma existente).

### `WS /v1/conexao` (nó ou aparelho já pareado)

1. relay → `{"t": "desafio", "nonce": "<32 bytes>", "relay": "<url>"}`
2. → `{"t": "entrar", "papel": "no"|"dispositivo", "id": "…", "assinatura": "…", "servico": bool}`, com a
   assinatura Ed25519 sobre `"alice-relay-entrar-v1" \0 <url do relay> \0 <papel> \0 <id> \0 <nonce>`.
   A URL é a que o próprio cliente conhece (normalizada: minúsculas, sem `/` no fim, `wss` → `https`).
3. relay → `{"t": "pronto"}` (aparelho: `{"t": "pronto", "no_online": bool}`) ou fecha com 4401.

Quadros do aparelho:

- `{"t": "enviar", "env": {…}}`: só para o próprio nó. PC offline → `{"t": "guardado", "id", "expira_em"}`.
- `{"t": "push", "token": "ExponentPushToken[…]"|null}`

Quadros do nó (`servico: true` é a conexão que recebe o tráfego; as outras servem para administrar):

- `{"t": "enviar", "env": {…}, "push": {envelope notificacao}?}`: a push só sai se o aparelho estiver fora.
- `{"t": "parear", "ref"}` → `{"t": "pareamento.criado", "codigo", "segundos"}`
- `{"t": "parear.enviar", "codigo", "dados"}`, `{"t": "parear.aceitar", "codigo", "dispositivo": {"id", "nome",
  "assinatura"}, "dados"}`, `{"t": "parear.cancelar", "codigo"}`
- `{"t": "dispositivos", "ref"}`, `{"t": "revogar", "ref", "id"}`

Do relay: `{"t": "env", "env"}`, `{"t": "no", "online"}` (presença do PC para o aparelho), `{"t": "pareamento",
"codigo", "dados"}`, `{"t": "pareamento.fim", "codigo", "motivo"}`, `{"t": "revogado"}`, `{"t": "erro", "motivo"}`.

### `WS /v1/pareamento` (aparelho novo)

→ `{"t": "oi", "codigo": "ABCD-EFGH"}`, relay → `{"t": "ok"}`; depois `{"t": "dados", "dados": {…}}` nos dois
sentidos e, no fim, `{"t": "fim", "dispositivo_id"}`. Código errado conta tentativa por IP.

## Pareamento

**QR:** `alice://parear?r=<relay>&c=<código>&k=<efêmera do nó>&s=<segredo de 32 bytes>`

1. aparelho → `p3 {"efemera", "caixa"}`, com `caixa = crypto_box(efêmera do aparelho → k)` de
   `{"nome", "assinatura", "troca", "segredo"}`
2. nó confere o segredo e aceita → `p5 {"caixa"}` com `{"no_id", "dispositivo_id", "assinatura", "troca"}`

O relay não vê `k` nem `s` (vão do monitor para a câmera), então não consegue nem ler nem se parear no lugar.

**Código curto** (o código só serve para o relay achar o pareamento):

1. aparelho → `p1 {"compromisso": SHA-256("alice-compromisso-v1" \0 || efêmera_ap || sal)}`
2. nó → `p2 {"efemera"}` (só depois do compromisso)
3. aparelho → `p3 {"efemera", "sal", "caixa"}`; o nó confere o compromisso
4. os dois mostram `SAS = uint32(SHA-256("sas" \0 || T)[0:4]) mod 10⁶`, com
   `T = SHA-256("alice-pareamento-v1" \0 código \0 modo \0 compromisso \0 efêmera_nó \0 efêmera_ap)`
   (no QR, `compromisso` é vazio); a pessoa confirma no PC que os 6 dígitos são iguais
5. nó → `p5` como no QR

O compromisso obriga cada lado a fixar a sua chave antes de ver a do outro, então um intermediário acerta os
6 dígitos com chance de 1 em 1 milhão.

## Push

O nó manda junto com a resposta um envelope `notificacao`; se o aparelho estiver fora, o relay chama a Expo com
`data.alice = <envelope>`, `mutableContent: true` e o texto genérico do `relay.toml`. O celular decifra com a
própria chave de troca antes de mostrar: no iPhone numa Notification Service Extension, no Android tratando a
mensagem de dados. Esse pedaço nativo é construído junto com o app.
