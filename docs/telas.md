# Telas conferidas (etapa 7c)

O app de PC mostra as telas do mesmo build web do Expo que o celular e o navegador usam, mas só abre um build
cuja assinatura confere. Assim, nem um servidor invadido consegue fazer o app rodar outro código: as telas
decifram as conversas, então quem confere o código é o próprio app, com a chave que veio no instalador
([ui-pela-vps.md](ui-pela-vps.md), linha "PC, recomendado").

```mermaid
flowchart LR
    G[GitHub Actions: npm run build:pc] --> M["alice-telas montar: manifesto.json (sha256 de cada arquivo)"]
    M -- "chave de release (segredo do Actions)" --> S[manifesto.json.sig]
    S --> R[Release telas-VERSÃO]
    R -- "atualizar-telas.sh confere e troca" --> V["relay: /telas/"]
    V -- "app confere de novo e guarda a versão boa" --> A[App de PC]
```

## Quem publica

1. Uma vez: `alice-telas chave-nova ~/fora-do-repo/telas.chave`. A privada vai no segredo
   `ALICE_TELAS_CHAVE_PRIVADA` do repositório; a pública entra em `alice.telas.CHAVES` e no app de PC, num PR.
2. A cada mudança do app na main, o workflow **Telas** compila, monta o manifesto, assina e publica o release
   `telas-<versão>` (o `.tar.gz`, o manifesto e a assinatura). Sem o segredo, ele compila e para.
3. Na VPS, com o relay de pé: `sh deploy/relay/atualizar-telas.sh /srv/alice-telas`. O script baixa o último
   release, confere com o próprio relay e só então troca o link `atual`. No `relay.toml`, `telas =
   "/srv/alice-telas/atual"` (montada no contêiner).

## O que é conferido

- A assinatura Ed25519 dos bytes exatos do `manifesto.json`, com uma das chaves públicas confiáveis.
- O SHA-256 de cada arquivo listado. Falta de arquivo, arquivo a mais ou caminho que sai da pasta também não
  passam.
- O relay confere ao subir e cada vez que o manifesto muda; enquanto não confere, `/telas/` responde 503.
- O app de PC confere de novo antes de trocar a versão guardada. Se não conferir, fica na última versão boa e
  mostra a tela "As telas que vieram do servidor não conferem", com o arquivo, o hash esperado e o recebido.

`alice-telas conferir PASTA --chave PUB` faz a mesma conferência à mão. No CI de cada PR, o build é assinado com
uma chave descartável e conferido.
