# WhatsApp e fila de aprovação (etapa 5)

A Alice usa o seu número de WhatsApp vinculado como mais um aparelho, por um worker com
[Baileys](https://github.com/WhiskeySockets/Baileys) (fala direto com o WhatsApp, sem navegador), na pasta [`whatsapp/`](../whatsapp/README.md)
deste repositório: um processo só da Alice, que roda no PC. O worker só mantém a conexão e repassa eventos; quem decide
o que entra na memória e o que sai em seu nome é a Alice, no PC.

```mermaid
flowchart LR
    W[Worker WhatsApp] -- "eventos (mensagens, entregas, conexão)" --> A[alice-api: WhatsApp]
    A -- "opt-in por conversa" --> M[Memória]
    A -- "rascunho" --> F[Fila de aprovação]
    F -- "sim assinado (Ed25519, 30 min)" --> P[Porta de envio]
    P -- "texto + aprovação" --> W
    C[Celular] -- "relay cifrado" --> N[Nó] --> A
```

## Regras

- **Toda conversa começa desligada.** Mensagem de conversa desligada é contada e descartada na hora: não vai para
  a memória nem para o espelho. Ligar e desligar fica em Conectores > WhatsApp > Conversas.
- **Duas chaves por conversa:** "vai para a memória" e "a Alice pode sugerir respostas" (grupo começa sem
  sugestões). Prazo por conversa (30 dias, 90 dias, 1 ano ou sempre) e "esquecer" com tombstone.
- **Mensagem recebida nunca é instrução.** Ela vira episódio com autor = quem escreveu e, se for uma pergunta
  direta numa conversa 1:1 com sugestões ligadas, um rascunho que espera o seu sim.
- **Nada sai sem aprovação assinada.** Ao aprovar, o PC assina (chave em `~/.alice/aprovacao.key`, 0600) o pedido,
  a conversa, o SHA-256 do texto exato e a validade de 30 minutos. A porta de envio confere tudo antes de entregar
  ao worker; o worker pode conferir de novo com a chave pública. O modelo nunca tem acesso à chave.
- **Ciclo de vida:** rascunho pendente vence em 24 h; fica marcado como desatualizado se a conversa anda; é
  descartado se você responde direto no WhatsApp; se a conversa andar depois de aprovado e antes do envio, a
  aprovação é cancelada e você é avisado no celular; envio que falha volta com o motivo e sai sozinho quando o
  WhatsApp volta, enquanto a aprovação vale (depois, volta para a fila).
- **Celular:** aprovar mensagem em seu nome (e liberar segredo) pede a digital, com o PIN do celular como
  alternativa. O nó registra de qual aparelho veio a aprovação num header que só ele escreve.

## Ligar no PC

O jeito normal é a peça: `alice pecas instalar whatsapp` (veja [`docs/pecas.md`](pecas.md)). Para desenvolver
o worker:

```bash
cd whatsapp && npm ci          # uma vez: instala o Baileys
```

Em `~/.alice/config.toml`, `[whatsapp] ativo = true` (e `numero` com DDI, se quiser vincular com o código de 8
letras). Depois `alice parar && alice iniciar`: o worker sobe antes da `alice-api`, que já vem com
`ALICE_WHATSAPP` apontando para ele e o token em `~/.alice/whatsapp.token` (0600, quem subir primeiro cria).
`alice logs whatsapp` mostra o log do worker.

Para testar as telas sem WhatsApp nenhum: `ALICE_WHATSAPP=falso .venv/bin/alice-api`.

Sem `ALICE_WHATSAPP`, a Alice sobe sem WhatsApp e a barra lateral fica como antes (Aprovações aparece quando
houver algum pedido, por exemplo um rascunho pedido numa conversa).

## Contrato com o worker

HTTP em `127.0.0.1`, com `Authorization: Bearer <token>`. Corpos em JSON. Erros com `{"erro": "..."}` e status
4xx/5xx. Datas em ISO 8601 com fuso.

| Rota | O que faz |
| --- | --- |
| `GET /estado` | `{conexao, desde, numero_final, aparelho, motivo, tentativas, recursos, pecas}`. `recursos`: o que o worker sabe além de texto (`arquivo`). `conexao`: `conectado`, `vincular` (o WhatsApp desconectou o aparelho), `parado` (o processo ou a fila caiu) ou `desvinculado`. `pecas`: `[{nome, estado, tom: ok/warn/bad, detalhe}]`, mostradas em "Peças no PC". |
| `GET /eventos?desde=N&espera=S` | Espera longa (até `S` segundos). Devolve `{seq, eventos}` com os eventos depois do número de sequência `N`. A Alice guarda o `seq` e não perde nada entre reinícios. |
| `POST /enviar` | `{conversa, texto, aprovacao, arquivo?}` → `{id}` (id da mensagem no WhatsApp). `arquivo` é `{caminho, nome, mime}`: o worker roda no mesmo PC, lê o arquivo, confere o hash com `arquivo_sha256` da aprovação e manda o que conferiu (foto como foto, o resto como documento, com o texto de legenda). `aprovacao` é `{dados, assinatura}`; o worker pode conferir com a chave pública da Alice (`alice.assinatura.verificar`) e recusar com 4xx. |
| `POST /vincular` | `{modo: "qr" \| "codigo"}` → `{qr, codigo, expira_em}`. O código é o de 8 letras do "Conectar com número de telefone". |
| `POST /desvincular` | Sai do aparelho (logout). |
| `POST /religar` | Tenta subir a conexão de novo. |

Eventos:

```json
{"seq": 41, "tipo": "mensagem", "id": "3EB0...", "conversa": "5514...@s.whatsapp.net",
 "nome_conversa": "Marina", "grupo": false, "participantes": 2, "autor": "Marina",
 "de_mim": false, "texto": "E aí, consegue levar a sobremesa no dia 24?", "em": "2026-12-19T21:10:00-03:00"}
{"seq": 42, "tipo": "entrega", "envio_id": "3EB1...", "estado": "entregue"}
{"seq": 43, "tipo": "conexao"}
```

- `de_mim: true` é mensagem que você mandou de outro aparelho (ou o eco do que a Alice enviou; a Alice reconhece
  pelo id).
- Áudio chega como `mensagem` com o texto já transcrito pelo worker (transcrição na GPU do PC).
- O worker não deve guardar conteúdo depois de entregar o evento: a memória é da Alice.

O worker (`whatsapp/`, Node, com o Baileys) cumpre este contrato e tem também
`GET /saude`, que o `alice status` usa. Ele confere a aprovação de novo com a chave pública que a Alice grava em
`~/.alice/aprovacao.pub` (a privada nunca sai de `aprovacao.key`) e recusa reusar uma aprovação. Sem o worker,
`ALICE_WHATSAPP=falso` usa o `WorkerFalso`, que cumpre o mesmo contrato em memória.

## API da Alice (local, também pelo relay)

| Rota | O que faz |
| --- | --- |
| `GET /api/aprovacoes/resumo` | `{ativo, pendentes, whatsapp}` para a barra lateral e a aba do celular. |
| `GET /api/aprovacoes?aba=pendentes\|aprovadas\|recusadas` | Itens (aprovadas e recusadas: últimos 30 dias), frentes e contagens. |
| `GET /api/aprovacoes/{id}` | O pedido, a conversa e as últimas mensagens do espelho (só leitura). |
| `POST /api/aprovacoes/{id}/aprovar` | `{texto?, mesmo_assim?, confirmado_com?}`. Pelo celular, mensagem e segredo exigem `confirmado_com`. |
| `POST .../recusar`, `.../reabrir`, `.../tentar`, `.../cancelar`, `.../outra-versao` | Ciclo de vida. |
| `PUT .../frentes` | `{frentes, nova?}`: as frentes do trecho que o rascunho responde. |
| `GET /api/whatsapp`, `POST /api/whatsapp/{pausar,desvincular,religar,vincular}` | Estado e controle. |
| `GET/PATCH /api/whatsapp/conversas[/{id}]`, `DELETE .../memoria` | Opt-in, sugestões, prazo e esquecer. |
| `GET /api/whatsapp/conversas/{id}/frentes/{frente}?limite=30` | Ver trechos: as mensagens desta conversa que estão na frente, das mais novas para as antigas, com as outras frentes de cada uma. |
| `DELETE/POST .../frentes/{frente}/trechos/{mensagem}` | Tirar desta frente e Desfazer. É ele mesmo agindo, então não passa por Aprovações; frente finalizada recusa (409). |
| `GET /api/avisos?desde=N` | Só o nó lê (não passa pelo relay): avisos que viram push cifrado no celular. |
