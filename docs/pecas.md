# Peças instaláveis (etapa 7b)

Cada parte que roda ao lado do núcleo vira uma **peça** que a Alice acha num catálogo assinado, baixa, confere,
instala em `~/.alice` e liga sozinha, sem nada editado à mão: a busca por sentido, o grafo, o WhatsApp, o
navegador e, depois, a transcrição. Segue a seção "Peças instaláveis" do doc de arquitetura (aprovada em
19/12/2026). As telas (instalação, Ajustes > Memória, Este computador, modo avançado) são da etapa 7c; aqui fica
o que elas usam por baixo, e a linha de comando do modo avançado.

```mermaid
flowchart LR
    C[(alice-conectores: catalogo.json + .sig)] -- "assinatura Ed25519" --> I[instalador]
    I -- "pacote, lock, modelos (sha256)" --> P["~/.alice/pecas/&lt;id&gt;/&lt;versão&gt;"]
    I --> E["~/.alice/pecas.json"]
    E --> S[supervisor no lançador]
    S -- "porta livre, token, segredos por ambiente" --> P
    S -- "endereço de cada peça, pelo contrato" --> A[alice-api]
```

## Catálogo

Um catálogo só, para peças e conectores, no repositório público `alice-conectores`: `pecas/<id>/peca.json`,
`conectores/<id>/conector.json` e `runtimes.json` (o Java, por sistema). `alice-catalogo montar <pasta>` junta tudo
em `catalogo.json`, confere cada manifesto e assina; a assinatura vai em `catalogo.json.sig`. O CI de lá publica os
dois no branch `catalogo`, de onde a Alice lê: a main é protegida e só recebe PR. O núcleo oficial só é publicado se
o catálogo estiver no ar e servir na versão dele (`scripts/conferir_catalogo.py`).

A Alice só usa um catálogo cuja assinatura confere com uma das chaves públicas em
`alice_pecas.catalogo.CHAVES`. Quem troca o arquivo no caminho não instala nada. A cópia conferida fica em
`~/.alice/cache/catalogo` e serve quando não há rede. `ALICE_CATALOGO` aponta para outra origem (uma pasta, para
testar um PR) e `ALICE_CATALOGO_CHAVES` acrescenta chaves de confiança (o teste de máquina limpa assina um
catálogo de teste com uma chave descartável). Um catálogo baixado nunca pode apontar para `file://`.

**Passo de quem publica, uma vez:** `alice-catalogo chave-nova ~/caminho/fora/do/repo/catalogo.chave` gera o par.
A chave privada fica com você (ou num segredo do GitHub Actions do `alice-conectores`); a pública entra em
`CHAVES`, num PR. Até isso acontecer, a Alice recusa o catálogo oficial e diz por quê.

## Manifesto (`peca.json`)

| Campo | Para quê |
| --- | --- |
| `id`, `titulo`, `versao`, `fonte`, `descricao` | Quem é a peça e de qual repositório ela vem. |
| `contrato` | Como o núcleo fala com ela: `alice.busca/1`, `alice.grafo/1`, `alice.whatsapp/1`, `alice.navegador/1`. |
| `pacotes` | Um por sistema (`linux-x64`, `win-x64`, `darwin-arm64`...) ou `todas`, com `url`, `sha256`, `raiz` e, se for o caso, `variante` (`placa` ou `processador`). |
| `runtime` | `python` (ambiente próprio da peça, pelo uv da Alice), `node` (o portátil da Alice) ou `java` (o do catálogo). |
| `requisitos_python` | O lock das dependências com hash (`--require-hashes`), por sistema e variante. |
| `baixar` | Modelos, arquivo por arquivo, com hash e revisão fixa, em `~/.alice/modelos/<nome>/<revisão>`. |
| `portas` | `{"porta": 8765, "bolt": 7687}`: a preferida de cada uma. Ocupada, vai outra livre. |
| `execucao` | `comando` e `ambiente`, com marcadores (`{python}`, `{pasta}`, `{dados}`, `{porta}`, `{token_arquivo}`...). |
| `segredos` | Nomes de segredos que a Alice gera e guarda no cofre (`peca:<id>:<nome>`). Só vão por variável de ambiente; o manifesto que põe um segredo na linha de comando é recusado. |
| `arquivos` | Arquivos de configuração escritos em `{dados}` a cada vez que a peça sobe (o `neo4j.conf`, por exemplo). |
| `preparar` | Passos que rodam uma vez depois de instalar. |
| `saude` | `{"http": "/saude"}` (com o token) ou `{"tcp": true}`, na porta dada. |
| `config` | Opções simples com padrão, como `onde` (`auto`, `placa`, `processador`). |
| `depende`, `alice_minima`, `sob_demanda`, `requisitos` | Ordem de subida, versão mínima do núcleo, se só instala ao ligar e o que a tela mostra de disco e placa. |

Campo desconhecido é erro, para um erro de digitação não passar calado. A lista completa dos marcadores está em
`src/alice_pecas/manifesto.py`.

## Instalar, atualizar, voltar

`alice pecas instalar <id>` instala as dependências primeiro, baixa o pacote do sistema (e da variante), confere o
hash antes de abrir, prepara o runtime, baixa os modelos, gera os segredos, roda o `preparar` e só então grava
`~/.alice/pecas.json`. Tudo é baixado numa pasta temporária dentro da pasta da peça e vira a versão instalada de
uma vez: uma instalação que falha no meio não deixa meia peça. Os dados da peça (`pecas/<id>/dados`) sobrevivem
à atualização e à remoção (`--apagar-dados` apaga).

A versão anterior fica guardada: `alice pecas voltar <id>` volta com um comando. `alice pecas atualizar` instala
sozinha o que não muda permissão (segredos, portas, contrato), modelo nem cresce o download mais de 20%; o
resto mostra por que espera você.

## Supervisor

O `alice iniciar` sobe as peças ligadas antes da alice-api, na ordem de dependência. Para cada uma: portas livres
(a do manifesto é só a preferida; a mesma da última vez enquanto ela estiver livre), um token só dela
(`pecas/<id>/dados/token`), os arquivos de configuração, o comando com os marcadores trocados e os segredos por
variável de ambiente. A alice-api recebe o endereço de cada peça pelo contrato (busca: `ALICE_SERVICO_URL` e o
token; grafo: `ALICE_NEO4J_*`; navegador: `ALICE_NAV_CONFIG` e `ALICE_NAV_CONTROLE`; WhatsApp: `ALICE_WHATSAPP*`).

No `alice rodar` (o modo serviço), o que cai é religado até 3 vezes seguidas, com 30 s entre elas; depois, a peça
fica como "não religou" em `~/.alice/run/pecas/situacao.json`, que o app lê, até a Alice ser reiniciada.

As seções `[embedding]`, `[whatsapp]` e `[navegador]` do `config.toml` continuam valendo para quem ainda não
tem a peça correspondente; quando a peça existe, a seção é deixada de lado, com um aviso.

## Campos de uma peça

`alice pecas ajustar <id> campo=valor` muda um campo de `config` do manifesto (o app faz o mesmo pela tela). O
WhatsApp tem `numero` (com DDI, só para vincular com o código de 8 letras) e `aparelho` (o nome no seu
WhatsApp). Quem já tinha `numero` e `aparelho` em `[whatsapp]` no `config.toml` não precisa digitar de novo: o
lançador copia para a peça na primeira vez.

## WhatsApp

O worker continua na pasta `whatsapp/` deste repositório, com o Baileys, que fala direto com o WhatsApp, sem
navegador. Cada release com tag `whatsapp-v*` publica um pacote só, que serve em todos os sistemas (o código e o
package-lock), e o `peca.json` para o alice-conectores; o CI liga o pacote no Linux, no Windows e no Mac e pede o
QR ao WhatsApp antes. A Alice instala as dependências com o npm dela sem rodar scripts, conferidas pelo
package-lock. A sessão fica em `~/.alice/whatsapp-baileys`, num SQLite. Quem usava a versão com o
whatsapp-web.js (antes da 0.2.0) vincula de novo uma vez: aquela sessão não serve para o Baileys.

## Navegador

O navegador liga em Conectores, sem configuração à mão: Ligar baixa a peça, liga e testa abrindo e fechando uma
página. Usa o Chrome deste computador, com um perfil só da Alice. Sem o Chrome, a Alice instala o Chrome normal
pelo instalador oficial do Google (nada de Chrome for Testing): no Windows só para o usuário, sem senha nem
administrador, conferindo a assinatura Authenticode do Google; no Mac pelo `.dmg`, conferindo a equipe do Google na
assinatura e pedindo a senha numa janela do próprio Mac; no Linux pelo `.deb` ou `.rpm`, conferido pela chave do
repositório do Google, e o `pkexec` pede a senha. Dá para usar o Edge que já está no computador
(`ALICE_NAV_NAVEGADOR=edge`, gravado pela tela) ou instalar sozinho: a Alice percebe e liga. O workflow
`chrome.yml` baixa e confere o instalador de verdade nos três sistemas toda semana.

## Busca: neste PC, na Voyage ou só por palavras

`alice pecas busca pc|voyage|palavras` grava a escolha; o lançador passa para a alice-api como `ALICE_BUSCA`.

- **pc**: a peça de busca (`alice-busca`), na placa de vídeo, no chip da Apple ou no processador.
- **voyage**: a API da Voyage, com `voyage-4-lite` e `rerank-3` (`--modelo` e `--rerank` trocam). A chave vai
  para o cofre com `alice pecas voyage-chave` (lida sem aparecer na tela). Para ligar, o comando pede
  `--aceito-enviar`, que é a caixa marcada da tela: a pergunta e até 40 trechos da memória saem do PC a cada
  busca. Desligue antes, no painel da Voyage, o uso dos dados para treino.
- **palavras**: não recomendado; a Alice só acha uma lembrança pelas mesmas palavras.

Sem conseguir montar o serviço escolhido (a chave sumiu do cofre, por exemplo), a Alice sobe assim mesmo, só
por palavras, e diz por quê no log. Trocar de jeito refaz os vetores aos poucos.

## Medir o computador

`alice pecas medir` mostra núcleos, memória livre, as instruções que aceleram modelos (AVX2, AVX-512, NEON), se
há placa NVIDIA ou chip da Apple, e a recomendação: com placa ou chip, "neste PC" é a recomendada; no
processador, até 1,5 s por busca é normal, e acima disso vem "Não recomendado para este computador" com o motivo,
e a Voyage marcada. `--testar` mede uma busca de verdade (uma pergunta e um rerank de 15 trechos) na peça de
busca já ligada. Os limiares são a proposta do desenho e mudam com a medição do `alice-avaliar` no processador.

## Modo avançado

`alice pecas pasta <id> <pasta>` faz a peça rodar de uma pasta sua, com o manifesto do catálogo (para
desenvolver o `alice-navegador`, por exemplo). Não existe endereço de busca de fora do catálogo.
