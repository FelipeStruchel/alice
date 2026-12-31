# Alice

Uma assistente pessoal de IA com memória de verdade: lembra do que você contou, mostra de onde tirou cada
lembrança, esquece quando você pede e nunca vê as suas senhas. Roda no seu computador, com os seus dados
num SQLite local, e o modelo de linguagem é uma peça trocável.

> Em construção, em etapas. Na `main` hoje: a memória (com busca por sentido e, opcional, em grafo), a
> conversa no PC e no celular mostrando o que a Alice está fazendo, o cofre de segredos, o acesso de fora de
> casa por um relay cifrado de ponta a ponta, as frentes, a fila de aprovação com o WhatsApp, o Google Agenda
> e o navegador ([alice-navegador](https://github.com/FelipeStruchel/alice-navegador)) na fila. Ainda falta
> testar com uso real o worker do WhatsApp com um número de verdade e o navegador num PC. O que está só
> planejado fica marcado como **planejado** na seção [Roteiro](#roteiro).

## O que a torna diferente

- **Memória auditável.** Cada coisa que você diz vira um episódio com id determinístico. As lembranças usadas
  numa resposta aparecem na margem, e dá para abrir a fonte original de cada uma. Em "O que a Alice sabe" (PC e
  celular) você vê tudo o que ela guardou, procura, filtra e corrige: a sua versão passa a valer, a antiga sai
  da busca, das respostas e do grafo, e dá para voltar a ela.
- **Lembra pelo sentido, não só pela palavra.** "Como se chama o meu cão?" acha "meu cachorro se chama
  Thor". A busca junta palavras (FTS5) e vetores por RRF e reordena com um reranker, num serviço de
  embedding local na GPU. Se o serviço cair, ela segue só por palavras e avisa.
- **Esquecer é de verdade.** Apaga o episódio, a cópia da mensagem do WhatsApp e, se você marcar, a mensagem na
  conversa, tira o que ela lembrava da sessão do modelo e grava um tombstone, que impede que a mesma mensagem
  volte numa reingestão.
- **Segredos nunca chegam ao modelo.** Senhas, tokens, cartões e códigos são redigidos (regex + entropia)
  antes de gravar ou enviar qualquer coisa ao modelo. O cofre guarda valores cifrados, com a chave fora do
  banco, e o modelo só enxerga que um segredo existe, nunca o valor.
- **Mostra o que está fazendo.** Assim que você envia, a conversa mostra as etapas reais da resposta
  ("procurando na memória", "achei 3 lembranças", "olhando sua agenda"), avisa quando demora e troca o
  Enviar por Parar. Embaixo da resposta fica a linha do que ela usou.
- **Frentes.** Um tema da sua vida que junta trechos de várias conversas, com um resumo "Como está",
  demandas que a Alice faz sozinha em segundo plano e relatórios. Ela só propõe frente nova, demanda nova ou
  troca de frente de um trecho; nada roda sem o seu sim.
- **Modelo trocável.** O núcleo fala com uma interface `ProvedorLLM`. O primeiro adaptador usa o Claude Code
  CLI isolado (sem configuração do usuário, sem ferramentas nativas, só a memória); outros modelos entram
  como novos adaptadores.
- **Local e fechado por padrão.** A API escuta só em `127.0.0.1`, confere `Host` e `Origin`, envia CSP e, subida
  pelo `alice`, só atende quem mostra a chave dela (o app de PC, o nó e o próprio lançador).
- **Nada sai em seu nome sem o seu sim.** Mensagens de WhatsApp, ações de ferramenta, segredos e sugestões
  esperam numa fila só. Cada aprovação é assinada pelo PC, vale 30 minutos e cobre o texto exato; se a conversa
  andar antes de sair, a aprovação cai e você é avisado. Toda conversa do WhatsApp começa desligada.
- **De fora de casa sem abrir porta.** O PC abre uma conexão de saída para um relay num servidor; o celular
  fala com o relay. Tudo vai cifrado de ponta a ponta entre o celular e o PC (libsodium), então o relay só
  repassa pacotes fechados e nem uma invasão do servidor lê as conversas ou o cofre.

## Arquitetura

```mermaid
flowchart LR
    W[App: PC e celular, Expo] -- "HTTP + SSE (127.0.0.1)" --> A[API FastAPI]
    A --> N[Núcleo]
    N --> R[Redação de segredos]
    N --> C[Cofre cifrado]
    N --> M[Memória]
    N --> L[ProvedorLLM]
    L --> CLI[claude-cli isolado]
    CLI -- "MCP: recall, ver_fonte" --> MCP[Servidor MCP da memória]
    MCP --> B
    N --> B[Busca híbrida]
    B --> M
    B -- "/embed, /rerank" --> G[Serviço de embedding e rerank na GPU]
    M --> DB[(SQLite WAL + FTS5 + vetores)]
```

| Módulo | Papel |
| --- | --- |
| `alice.memoria` / `alice.sqlite_repo` | Episódios, fatos, entidades, regras e tombstones. SQLite (WAL, FTS5) é a fonte de verdade, atrás da interface `Repositorio`, trocável por Postgres. |
| `alice.busca` | Busca híbrida: palavras (FTS5, OU entre palavras-chave, plural por radical) + vetor (cosseno), fusão por RRF, rerank (os 3 melhores sempre passam; o corte baixo só apara o resto; corte relativo opcional) e top-K. Saudações e perguntas à Alice ficam no log mas não voltam como lembrança. Disjuntor: serviço fora, busca só por palavras com aviso. |
| `alice.vetorial` | Interface `ServicoVetorial`, cliente HTTP do serviço (token em arquivo 0600, timeout curto, uma nova tentativa) e um falso determinístico para testes. A instrução da consulta é da Alice e configurável. |
| `alice.sintese` | Resposta curta (até 60 palavras) com fonte citada e cobertura; "Não consta" quando o que foi guardado não responde. Modelo sem ferramentas. |
| `alice.relevancia` | O que conta como lembrança (`sem_fato`: saudação e pergunta ao assistente não contam) e quais lembranças a resposta citou com `[[ ]]` (`citadas`): só essas aparecem ao lado dela e ficam ligadas a ela. |
| `alice.avaliacao` | `alice-avaliar`: conjunto semente com positivas, negativas, vizinhas e ruído (perguntas antigas que nunca podem voltar como lembrança), num banco temporário. |
| `alice.voyage`, `alice.comparar_busca` | Adaptador da Voyage AI (embedding, embedding contextualizado e rerank) e `alice-comparar-busca`, que mede cada embedding com cada rerank no conjunto semente, com tempo e tokens gastos. Só a avaliação usa a Voyage por enquanto. |
| `alice.ids` | Ids determinísticos: reingerir o mesmo episódio não duplica. |
| `alice.redacao` | Redação de segredos por padrões conhecidos e por entropia. |
| `alice.cofre` | Valores cifrados com Fernet, chave mestra fora do banco (no cofre do sistema: Gerenciador de Credenciais, Chaveiro do Mac ou Secret Service; sem ele, num arquivo só do seu usuário), só metadados fora do núcleo, máscara também no streaming. |
| `alice.nucleo` | Junta memória, cofre, conversas e LLM. Busca lembranças antes de cada resposta, grava cada mensagem como episódio e manda as etapas reais da resposta ao vivo (com Parar). O cofre segura no streaming só o fim que pode ser o começo de um segredo. |
| `alice.grafo` | Memória em grafo (Graphiti + Neo4j) derivada do log: janelas por conversa, trava de custo, esquecer propagado, roteador de perguntas de tempo e `alice-avaliar-grafo`. Opcional (extra `grafo`). Ver [docs/grafo.md](docs/grafo.md). |
| `alice.transcricao` | Whisper local (faster-whisper) e `alice-avaliar-transcricao`, que compara modelos em áudio em português (WER e tempo, na GPU e na CPU, em WAV e em Opus como o WhatsApp manda) e também o Gemini na nuvem. Escolhido: `large-v3-turbo` local. Por enquanto é só a avaliação: o áudio do WhatsApp ainda chega à Alice como "[áudio]". Opcional (extra `transcricao`). Ver [docs/transcricao.md](docs/transcricao.md). |
| `alice.llm` | Interface `ProvedorLLM`, adaptador `claude-cli` (com limite de tempo que encerra o grupo de processos) e um provedor falso para testes. Escolha por `ALICE_LLM`. |
| `alice.mcp_server` | Servidor MCP `alice-memoria` com `registrar`, `recall` (híbrido, com cobertura), `ver_fonte` e `esquecer`. |
| `alice.api` | FastAPI em `127.0.0.1:8766` (`ALICE_PORTA`): conversa por SSE, memória, cofre (sem rota que leia o valor de um segredo) e celulares (parear e revogar, só do próprio PC: o nó não repassa essas rotas aos aparelhos). Serve as telas do PC já compiladas (`cliente/dist`, ou `ALICE_WEB`), se existirem. |
| `alice.aprovacoes` / `alice.assinatura` | Fila de aprovação e o ciclo de vida de cada pedido (pendente, aprovado, enviado, falhou, recusado, cancelado, descartado, vencido); aprovação assinada com Ed25519 (chave 0600 fora do banco), validade de 30 min, vencimento de 24 h e avisos para o celular. |
| `alice.whatsapp` / `alice.redator` | WhatsApp: contrato com o worker (HTTP local com token) e um worker falso; opt-in por conversa, espelho só das ligadas, memória com autor, rascunhos de resposta (o modelo sem ferramentas, com a conversa como dado), prazo, esquecer e a porta de envio que confere a assinatura. Veja [docs/whatsapp.md](docs/whatsapp.md). |
| `alice.navegador` | Liga o [alice-navegador](https://github.com/FelipeStruchel/alice-navegador) à fila: cada ação que pede o seu sim e cada passo seu (login, código, desafio) vira um pedido, e a resposta volta pelo canal de controle dele. Login digitado no app passa direto para o navegador, sem ser gravado; senha pelo celular pede a digital. O `alice iniciar` sobe o navegador junto com `[navegador] ativo = true` e a `pasta` dele. |
| `alice.frentes` / `alice.frentes_trabalho` / `alice.api_frentes` | Frentes num SQLite próprio (`frentes.db`): vínculo por trecho (episódio + mensagem), uma conversa alimentando várias frentes, estados ativa, pausada e finalizada, demandas, tarefas agendadas e relatórios. O trabalho em segundo plano roda as demandas pelo `ProvedorLLM`, reescreve o "Como está" e propõe frentes novas. Rotas em `/api/frentes`, repassadas também ao celular. |
| `alice.agendador` | Agendador das tarefas agendadas: entende o "quando" escrito ("todo dia às 19h, até 23/12"), dispara na hora por um fio do próprio núcleo (sem cron nem nada do sistema), avisa o celular e põe uma rodada só de leitura na fila das frentes; decide o que fazer com o que se perdeu com a Alice desligada. Veja [docs/agendador.md](docs/agendador.md). |
| `alice.sabe` / `alice.api_sabe` | O que a Alice sabe: a lista em páginas sem precisar de busca (WhatsApp junto por conversa e dia), filtros e contas, corrigir e voltar, e esquecer uma ou várias, em segundo plano quando são muitas. Rotas em `/api/sabe`, repassadas também ao celular. |
| `alice.arquivos` / `alice.api_arquivos` | Arquivos na conversa: recebe em pedaços com retomada (PC e celular), lê foto, PDF, planilha, Word e texto, monta PDF, planilha e documento, guarda versões e de qual arquivo veio cada lembrança, e lê só as pastas do PC que você liberou. Veja [docs/arquivos.md](docs/arquivos.md). |
| `alice.conversas` / `alice.achar` / `alice.nomes` | Log das conversas que as telas mostram (a memória de longo prazo não depende dele) e o id da sessão do provedor. Procura por palavras (FTS5), nomes (seus ou dados pela Alice, uma vez) e fixadas. Veja [docs/conversas.md](docs/conversas.md). |
| `alice_lancador` | O comando `alice` (`iniciar`, `status`, `parar`, `logs`, `rodar`, `supervisor`, `abrir`, `servico`, `runtimes`): sobe na ordem o que estiver configurado, espera cada parte responder e troca uma `alice-api` de código antigo pela atual. O `alice supervisor` fica de pé com uma porta de controle em `127.0.0.1` (com chave), que o app de PC usa para ligar, desligar, religar, ver registros e salvar a configuração ([docs/supervisor.md](docs/supervisor.md)). |
| `alice_sistema` | O que muda entre Linux, Windows e Mac, num lugar só: a pasta `~/.alice`, arquivos só do seu usuário (modo 600 ou a permissão do Windows), processos (achar e parar com tudo o que abriram, pelo psutil) e o cofre do sistema. |
| `alice_ponte` | Protocolo compartilhado: identidades (Ed25519 + X25519), envelope `crypto_box`, pareamento por QR ou código curto com 6 dígitos de conferência. Veja [docs/protocolo.md](docs/protocolo.md). |
| `alice_relay` | `alice-relay`: relay multiusuário para a VPS. Contas, convites, nós, aparelhos, fila curta cifrada para quem está offline e push pela Expo com conteúdo cifrado. Um arquivo de configuração ([deploy/relay](deploy/relay)). |
| `alice_no` | `alice-no`: roda no PC como serviço, conecta ao relay, pareia e revoga aparelhos e repassa os pedidos deles à `alice-api` local. `painel` faz o mesmo para a tela Celulares do PC: QR e código ao mesmo tempo, com conferência dos 6 dígitos nos dois casos. |
| `alice_cliente` | `alice-cliente`: faz o papel do celular na linha de comando, para testar relay e nó sem o app. |
| `whatsapp/` | O worker do WhatsApp, em Node (Baileys): o seu número como mais um aparelho vinculado, só para a Alice, em `127.0.0.1` com token. Confere de novo cada aprovação assinada antes de enviar. O `alice iniciar` sobe junto com `[whatsapp] ativo = true`. Veja [whatsapp/README.md](whatsapp/README.md). |
| `alice.portao` | A checagem única por onde passa toda ferramenta: ler é livre quando você pede, mudar espera o seu sim, "Não perguntar mais", histórico de 90 dias, desfazer e os conectores fora do catálogo. Veja [docs/portao.md](docs/portao.md). |
| `alice.mexer` / `alice.api_mexer` | Mexer no PC: as pastas liberadas, criar, mudar, arrumar e desfazer, abrir programa e rodar comando com o PC inteiro ligado. Veja [docs/mexer-no-pc.md](docs/mexer-no-pc.md). |
| `alice.guardados` | Dados e notas abertos, os pedidos para usar o que está no cofre, os cartões da conversa e as ferramentas do modelo. Veja [docs/cofre.md](docs/cofre.md). |
| `alice.conexoes` | Login OAuth dos conectores (escolher a conta e aceitar, PKCE, retorno em 127.0.0.1), refresh token no cofre, renovação e revogação. Um cliente OAuth por provedor, uma conexão por conector. `alice-conexao` faz o mesmo pelo terminal. |
| `alice.conectores` | Acha os conectores instalados (manifesto `server.json` do registro do MCP com o bloco `alice`), monta o servidor MCP de cada um, libera ao modelo só o que o portão deixaria passar e serve a tela Conectores. `ALICE_CONECTORES` liga e desliga. |
| `alice.lembretes`, `alice.cartoes` | Lembretes: "me lembra…" vira um cartão na conversa, e o lembrete nasce no clique. Aviso na hora no PC e no celular, com Feito, adiar e desfazer. Veja [docs/lembretes.md](docs/lembretes.md). |
| `conectores/google-agenda` | Conector do Google Agenda: o modelo cria evento só seu na hora; convite vira pedido de aprovação. Veja [docs/conectores.md](docs/conectores.md). |
| `cliente/` | O app, em Expo e TypeScript. `src/nucleo` é o que o PC e o celular dividem: transporte (HTTP local; o relay entra pela mesma interface), API, leitura do SSE, marcação das lembranças e formatos. `src/pc` são as telas do PC, em React DOM com o mesmo HTML e CSS aprovados, sem fontes externas. `src/celular` são as telas nativas. |

## Instalar

A Alice roda direto no Linux, no Windows e no Mac, nativa em cada um, para o seu usuário e sem pedir administrador. O
instalador põe tudo em `~/.alice` (no Windows, `C:\Users\<você>\.alice`): o uv e o Python em `runtimes/`, o
núcleo em `nucleo/` e o Node em `runtimes/node`. Nada entra no PATH, no registro nem em pastas do sistema, e cada
download tem versão e hash fixos. Desinstalar é apagar a pasta. O app de PC chama o mesmo
instalador, e se baixa em https://alice.afrescodigital.com.br/baixar; pela linha de comando ele é o modo avançado.

```bash
sh instalar/instalar.sh            # Linux e Mac (a main do GitHub; passe uma pasta para instalar uma cópia local)
~/.alice/nucleo/bin/alice iniciar
```

```powershell
powershell -ExecutionPolicy Bypass -File instalar\instalar.ps1
& "$env:USERPROFILE\.alice\nucleo\Scripts\alice.exe" iniciar
```

O GitHub confere isso a cada PR que mexe na instalação: o teste de máquina limpa instala num Ubuntu sem Python
nem Node, num Windows e num Mac, liga a Alice, conversa com um modelo de mentira, desliga e falha se algo ficou
fora de `~/.alice`. E o teste de amarração (`tests/test_amarracao.py`) falha se o código citar caminhos de uma
máquina em particular.

### Chaves de assinatura (uma vez, para quem publica a Alice)

As telas e o catálogo das peças saem assinados, e o app só abre o que bate com a chave pública que está no código.
Um comando cria as duas chaves e grava cada privada como segredo no GitHub, direto da memória para o
`gh secret set`: ela não fica em arquivo nenhum e não aparece no terminal. Precisa do
[GitHub CLI](https://cli.github.com) logado (`gh auth login`) com acesso de admin aos dois repositórios, e do
[uv](https://docs.astral.sh/uv/). O mesmo comando serve no Linux, no Mac e no Windows (PowerShell ou cmd):

```bash
uvx --from git+https://github.com/felipestruchel/alice alice-assinaturas
```

No fim ele mostra as duas chaves públicas e onde cada uma entra no código; elas não são segredo e entram num PR.
Se um segredo já existe, ele fica como está, porque uma chave nova invalida o que já foi assinado com a velha
(`--trocar` cria outra mesmo assim). Para um fork, passe `--repo-telas dono/alice` e
`--repo-catalogo dono/alice-conectores`. O GitHub Actions só lê esses segredos; nenhum workflow tem permissão
para gravá-los.

## Rodar

O jeito curto, depois de instalar: um comando sobe tudo na ordem (serviço de embedding, se configurado,
`alice-api` e o nó do relay), espera cada parte responder, não duplica o que já está de pé e, se ainda não
houver aparelho pareado, mostra o QR.

```bash
.venv/bin/alice iniciar      # alice status | alice parar | alice logs api -f
.venv/bin/alice abrir        # abre a Alice no navegador deste PC
```

A `alice-api` subida pelo `alice` pede uma chave (`~/.alice/api.token`, só do seu usuário), para que outros
programas e páginas abertas no PC não falem com ela. O app de PC, o nó e o lançador usam essa chave; o navegador
deste PC entra pelo `alice abrir`, que abre um link de uso único e deixa um cookie de sessão. Com o app de PC
aberto, o `alice iniciar` e o `alice parar` pedem a ele, pela porta de controle do supervisor, em vez de subir
ou parar as partes por conta própria ([docs/supervisor.md](docs/supervisor.md)).

A configuração fica em `~/.alice/config.toml` (criada na primeira vez, com comentários): onde está e como sobe
o serviço de embedding, a porta da API, se o nó sobe e se o WhatsApp e o navegador sobem junto. `alice servico`
mostra como deixar a Alice subindo com o computador (systemd no Linux, launchd no Mac, tarefa agendada no
Windows). `alice runtimes` mostra o Python e o Node que a Alice usa; `alice runtimes instalar` baixa o Node
portátil para o WhatsApp e o navegador.

O núcleo e o lançador rodam direto no Linux, no Windows e no Mac (etapa 7a). A busca por sentido, o grafo e o
navegador são **peças** que a Alice instala de um catálogo assinado e liga sozinha (etapa 7b,
[docs/pecas.md](docs/pecas.md)): `alice pecas listar`, `alice pecas instalar busca`, `alice pecas busca voyage`.
As telas disso são do app de PC (etapa 7c).

Depois de um `git pull`, rode `alice parar && alice iniciar`. O `alice parar` derruba também uma `alice-api`
subida por fora (à mão ou por testes) que esteja na mesma porta, e o `alice iniciar` troca sozinho uma API de
código antigo pela atual. O `alice status` mostra de qual commit é a API que está rodando e avisa quando as
telas compiladas (`cliente/dist`) são mais velhas que o código do app, com o comando para compilar de novo.

Peça por peça:

Requer Python 3.11 ou mais novo. Para conversar com o adaptador padrão, o [Claude Code](https://claude.com/claude-code)
precisa estar instalado e logado.

```bash
python -m venv .venv && .venv/bin/pip install -e '.[dev]'
(cd cliente && npm ci && npm run build:pc)   # compila as telas do PC (Node 22 ou mais novo)
.venv/bin/alice-api                     # abre http://localhost:8766 ; dados em ~/.alice (ALICE_HOME); sem chave
ALICE_DB=~/.alice/memoria.db .venv/bin/alice-memoria   # só o servidor MCP da memória
```

### Busca por sentido (serviço de embedding e rerank)

A Alice usa um serviço HTTP local com `POST /embed` (`{"textos", "tipo"}` → `{"vetores"}`),
`POST /rerank` (`{"pergunta", "passagens"}` → `{"notas"}`) e `GET /saude`, com token Bearer. O de
referência roda Qwen3-Embedding-0.6B e bge-reranker-v2-m3 numa GPU. Sem ele, tudo funciona só por palavras.

```bash
export ALICE_SERVICO_TOKEN_ARQUIVO=~/.config/alice/token  # chmod 600; liga a busca por sentido
# opcional: ALICE_SERVICO_URL (padrão http://127.0.0.1:8765; a alice-api fica na 8766 para não brigar)
# opcionais: ALICE_RERANK_MODO=off, ALICE_INSTRUCAO_CONSULTA="...", ALICE_EMBED_MODELO=<rótulo>
# opcional: ALICE_CORTE_RELATIVO=0.1 (o 2º e o 3º do rerank precisam de 10% da nota do 1º; padrão desligado)
```

Os vetores ficam no mesmo SQLite, como derivação do log: são calculados aos poucos (os que faltam, a cada
busca), somem junto com o episódio no `esquecer` e são refeitos se `ALICE_EMBED_MODELO` mudar.

### Fora de casa: relay e nó

Com a `alice-api` no ar, um comando mostra o caminho inteiro (relay, nó, pareamento por QR e conversa)
funcionando no próprio PC, tudo temporário:

```bash
.venv/bin/alice-demo
```

Passo a passo, como vai ser com a VPS:

```bash
# relay local de teste (em produção ele fica na VPS: deploy/relay/README.md)
printf 'url_publica = "http://127.0.0.1:8770"\nbanco = "/tmp/relay.db"\n' > /tmp/relay.toml
.venv/bin/alice-relay rodar --config /tmp/relay.toml &
TOKEN=$(.venv/bin/alice-relay convite --config /tmp/relay.toml)

# no PC: registra o nó, pareia e deixa rodando (com a alice-api no ar)
.venv/bin/alice-no registrar --relay http://127.0.0.1:8770 --convite "$TOKEN"
.venv/bin/alice-no rodar &
.venv/bin/alice-no parear            # mostra o QR e o texto dele e fica esperando; --codigo usa o código curto

# em outro terminal, no lugar do celular (o alice-no parear precisa continuar rodando)
.venv/bin/alice-cliente parear "alice://parear?..."   # o texto que o alice-no parear mostrou
.venv/bin/alice-cliente conversar
```

`alice-no aparelhos` lista os pareados, `alice-no revogar ID` corta um aparelho e `alice-no servico` mostra
como deixar o nó rodando como serviço no Linux, no Mac ou no Windows. O estado fica em `~/.alice/no` e
`~/.alice/cliente` (arquivos 0600).

### Avaliar

```bash
.venv/bin/alice-avaliar --modelo haiku        # ponta a ponta: metas positivas >= 85%, negativas >= 90%, ruído 0
.venv/bin/alice-avaliar --sem-llm             # só recuperação, sem chamar modelo (mostra o corte relativo seguro)
.venv/bin/alice-avaliar --sem-llm --sem-vetor # linha de base só por palavras
```

Roda num banco temporário com o conjunto semente de `avaliacao/semente.json` (pessoa e fatos inventados):
18 positivas escritas com outras palavras, 8 negativas e 6 vizinhas ("o meu gato?" quando só existe cachorro).

Comparar modelos de embedding e rerank (o serviço local e os da Voyage) na mesma recuperação, sem LLM:

```bash
.venv/bin/alice-comparar-busca            # mostra quantos tokens a rodada gastaria e para
.venv/bin/alice-comparar-busca --rodar --saida comparacao.json
```

A chave da Voyage vai em `~/.alice/segredos.env` (`VOYAGE_API_KEY=...`, `chmod 600`). A rodada inteira gasta
menos de 0,1% dos 200 milhões de tokens grátis de cada modelo, em 78 pedidos. Conta sem cartão aceita 3 pedidos
por minuto: a rodada passa a esse ritmo sozinha no primeiro 429 (uns 30 min) e guarda o que já veio num cache em
disco, então rodar de novo retoma de onde parou. `--reranks sem,local` mede só os embeddings (12 pedidos).
Detalhes em `src/alice/voyage.py`; o resultado de 19/12/2026 e a recomendação estão em
[docs/busca-voyage.md](docs/busca-voyage.md).

### Grafo (etapa 6, opcional)

```bash
.venv/bin/pip install -e '.[grafo-gemini]'
.venv/bin/alice-avaliar-grafo --provedor falso --sintese-falsa   # encadeamento, sem chave nem gasto
.venv/bin/alice-avaliar-grafo --provedor gemini --modelo-sintese haiku   # mostra a estimativa e para
.venv/bin/alice-grafo estimar | derivar --sim-gastar | status | buscar "..."
```

Compara a etapa 3 com log + grafo nas perguntas de estado atual e histórico de `avaliacao/temporal.json`.
Configuração do Neo4j, da chave e da trava de custo em [docs/grafo.md](docs/grafo.md).

### Transcrição de áudio (opcional, só a avaliação por enquanto)

```bash
.venv/bin/pip install --no-deps faster-whisper==1.2.1   # à parte: ele exige o onnxruntime, sem versão no 3.15
.venv/bin/pip install -e '.[transcricao-gpu]'       # ou '.[transcricao]' só para CPU
.venv/bin/alice-avaliar-transcricao baixar           # 40 frases do FLEURS pt_br, em WAV e em Opus
.venv/bin/alice-avaliar-transcricao rodar --saida ~/.alice/transcricao/resultado.json
```

O Whisper roda local e de graça. A comparação com o Gemini é paga e só roda com `--dispositivo api --sim-gastar`;
sem isso, mostra a estimativa e para. Passo a passo, os seus próprios áudios e como ler a tabela em
[docs/transcricao.md](docs/transcricao.md).

### Celular

```bash
cd cliente && npm ci && npm run celular   # abre o Expo; leia o QR code com o Expo Go
```

## Testes

```bash
.venv/bin/pytest                                         # núcleo, API, relay, nó e grafo, sem GPU e sem modelo
ALICE_TEST_CLI=1 .venv/bin/pytest tests/test_llm.py      # inclui o claude-cli real
cd cliente && npm run lint && npm run tipos && npm run teste   # app: Biome, TypeScript e Vitest
cd cliente && PYTHON=../.venv/bin/python npm run medir         # PC: pixels e desempenho contra o aprovado
```

`npm run teste` inclui a paridade do PC: o frontend aprovado da etapa 2 (guardado em `cliente/teste/referencia`)
e o novo rodam lado a lado, com o mesmo servidor falso, e o DOM e o foco têm que sair iguais em cada tela e
depois de cada ação. `npm run medir` faz a prova no Chromium: captura as duas versões em 5 tamanhos de janela
e 9 cenários e compara pixel a pixel, além de medir download, tempo de abrir, de responder e memória.

Os testes cobrem ids, redação (com segredos plantados que não podem sobreviver), memória e esquecimento,
busca híbrida (com um serviço falso determinístico, inclusive fora do ar), síntese, avaliação, cofre,
núcleo, servidor MCP e API, e o relay de ponta a ponta (relay de verdade em localhost, nó ligado à API com
um modelo falso, pareamento, conversa, PC offline, push, revogação e tentativas de intermediário), e o
grafo: com o graphiti-core de verdade, um Neo4j de verdade (no CI, um service container) e um modelo de
extração falso e determinístico, testam a linha do tempo, o esquecer de verdade e a trava de custo.

No GitHub Actions, todo pull request roda os testes em Python 3.11 e 3.13 (com o Neo4j ao lado), o lint, os
tipos, os testes e o build do app, a comparação do PC com o aprovado (com as capturas guardadas no próprio job)
e confere as mensagens de commit no padrão Conventional Commits. Veja [CONTRIBUTING.md](CONTRIBUTING.md).

## Roteiro

Feito, na `main`:

- **Memória** (etapa 1): log em SQLite, ids determinísticos, esquecer com tombstone e redação de segredos.
- **Conversa e cofre** (etapa 2): telas do PC e cofre cifrado.
- **Busca por sentido** (etapa 3): vetor, rerank, síntese curta e `alice-avaliar`.
- **Fora de casa** (etapa 4): relay multiusuário, nó no PC, pareamento e criptografia de ponta a ponta; o
  relay já roda numa VPS. O app em Expo, com o PC idêntico ao aprovado e as telas do celular.
- **Fila de aprovação e WhatsApp** (etapa 5): fila, ciclo de vida, assinatura, opt-in por conversa, telas no
  PC e no celular e o worker do WhatsApp. Falta testar com um número de verdade.
- **Memória em grafo** (etapa 6, opcional): derivador, trava de custo, esquecer propagado, roteamento das
  perguntas de tempo e `alice-avaliar-grafo`, já rodado com o Gemini.
- **Frentes**: núcleo, trabalho em segundo plano e telas no PC e no celular.
- **Agendador** das tarefas agendadas das frentes ([docs/agendador.md](docs/agendador.md)).
- **Conectores**: login OAuth genérico, tela Conectores e o primeiro conector, o Google Agenda
  ([docs/conectores.md](docs/conectores.md)).
- **Navegador**: o [alice-navegador](https://github.com/FelipeStruchel/alice-navegador) na fila do PC e do
  celular, com ações, login digitado no app e o painel de modo e níveis por site. Falta testar num PC.
- **O que a Alice sabe**: a página com tudo o que ela guardou, no PC e no celular, com corrigir e esquecer de
  verdade.
- **Arquivos na conversa**: mandar, ver, pedir de volta em PDF, planilha ou Word, mandar por WhatsApp com aprovação
  e ler direto de uma pasta do PC ([docs/arquivos.md](docs/arquivos.md)). Contas e gráficos dentro de um arquivo ficam
  para a caixa de rodar código.
- **Respostas visuais**: texto formatado, código, tabela, cartões, gráficos e desenho na conversa, salvos como foto, e
  arquivos de texto com prévia e versões ([docs/respostas-visuais.md](docs/respostas-visuais.md)).
- **Buscar, renomear e fixar conversas**: busca por palavras que abre no trecho, nome dado por você ou pela Alice, e as
  fixadas no alto, no PC e no celular ([docs/conversas.md](docs/conversas.md)).
- **Cofre completo, dados e notas**: logins, chaves, dados protegidos e notas com pastas, validade e quem pode usar;
  dados abertos que a Alice repete igual, e o login em sites pelo cofre ([docs/cofre.md](docs/cofre.md)).
- **Mexer no PC**: criar, mudar e arrumar arquivos nas pastas que você liberar, com plano antes e desfazer por 30 dias;
  e o PC inteiro, desligado de fábrica, que abre programas e roda comandos com o seu sim a cada vez
  ([docs/mexer-no-pc.md](docs/mexer-no-pc.md)). Falta testar a Lixeira do Windows e do Mac num computador de verdade.
- **Alice pensando**: etapas reais da resposta ao vivo, aviso de demora e Parar.
- **Transcrição, só a avaliação**: Whisper local contra o Gemini em áudio em português; escolhido o
  `large-v3-turbo` local.
- **Núcleo nativo** (etapa 7a): o núcleo roda direto no Linux, no Windows e no Mac, com uv, Python e Node
  portáteis dentro de `~/.alice`, a chave do cofre no cofre do sistema, o teste de máquina limpa nos três
  sistemas e o teste de amarração.

**Planejado** (aprovado, ainda não construído):

- **Etapa 7, peças instaláveis**, nas partes que faltam, nesta ordem:
  - **7b, peças**: em construção ([docs/pecas.md](docs/pecas.md)): catálogo assinado, instalador, supervisor,
    busca neste PC ou na Voyage, grafo sem Docker e navegador como peça; o WhatsApp vira peça em seguida;
  - **7c, app de PC em Electron**: o mesmo build web, com ícone na bandeja, notificações, instalação guiada e
    ligar e desligar a Alice sem terminal;
  - **transcrição de verdade** dos áudios do WhatsApp, depois da 7b.
- **Telas servidas pela VPS**, com o build assinado e conferido ([docs/ui-pela-vps.md](docs/ui-pela-vps.md),
  proposta).

## Privacidade e termos

A política de privacidade e os termos de serviço estão publicados em
https://alice.afrescodigital.com.br/privacidade e https://alice.afrescodigital.com.br/termos, servidos pelo
próprio relay (pasta `site/`). O mesmo texto está em [PRIVACIDADE.md](PRIVACIDADE.md) e [TERMOS.md](TERMOS.md).

## Licença

[PolyForm Noncommercial 1.0.0](LICENSE.md). O código é aberto para ler, estudar, modificar e usar sem fins comerciais. Uso comercial, inclusive vender o projeto ou um produto feito a partir dele, não é permitido sem autorização do autor.
