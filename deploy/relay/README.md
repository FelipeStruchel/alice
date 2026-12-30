# Publicar o relay

O relay é um processo Python pequeno (FastAPI) com um SQLite. Ele não roda modelo, não guarda conversa e não
abre envelope: precisa só de um domínio com TLS e de um diretório para o banco.

## O que precisa

- Um domínio (ou subdomínio) apontando para a VPS, por exemplo `alice.seudominio.com`.
- Portas 80 e 443 abertas na VPS (o Caddy usa a 80 para tirar o certificado do Let's Encrypt).
- Editar `relay.toml`: `url_publica` com o domínio, e o mesmo domínio no `Caddyfile`.

## Antes: ver o que já roda na VPS (só leitura)

```bash
ssh SUA_VPS 'bash -s' < deploy/relay/checar-vps.sh alice.seudominio.com.br
```

Mostra quem ocupa as portas 80, 443 e 8770, se já há nginx, Caddy ou Docker, os processos Node/Python (o
que não pode cair), o IP público e se o domínio já resolve.

## DNS

Um registro `A` com nome `alice` (ou o subdomínio escolhido) apontando para o IP público da VPS, e `AAAA` se
ela tiver IPv6. No Cloudflare, deixe como "DNS only" até o certificado sair.

## Com Docker (recomendado)

```bash
git clone https://github.com/FelipeStruchel/alice && cd alice/deploy/relay
./preparar.sh alice.seudominio.com.br caddy        # portas 80/443 livres: o compose traz o Caddy
docker compose up -d --build
#   ou, se já existe nginx ou Caddy nas portas 80/443:
./preparar.sh alice.seudominio.com.br existente    # mostra o trecho de configuração do proxy
docker compose -f compose.so-relay.yaml up -d --build
#   ou, se o Caddy das portas 80/443 roda em Docker (outro compose):
./preparar.sh alice.seudominio.com.br caddy-docker rede_do_caddy   # grava .env com a rede e a sub-rede
docker compose -f compose.rede-caddy-docker.yaml up -d --build
docker compose exec relay alice-relay convite --config /etc/alice-relay/relay.toml
```

No modo `caddy-docker` o `preparar.sh` grava em `.env` (fora do git) a rede do Caddy e a sub-rede dela, por
exemplo `REDE_DO_CADDY=caddy` e `IPS_DO_PROXY=172.22.0.0/16`. Só quem está nessa sub-rede, o Caddy, pode
informar o IP real do cliente; o compose não sobe sem as duas, para nunca cair em "qualquer um" (`*`), que
deixaria um cliente forjar o próprio IP. O relay entra na rede do Caddy com o alias `alice-relay` e você acrescenta
ao Caddyfile dele o bloco que o `preparar.sh` imprime, depois `caddy validate` e `caddy reload` (graceful).
Se esse Caddyfile é sincronizado de outro repositório (rsync --delete), leve o bloco para lá também, senão o
próximo deploy dele apaga o domínio da Alice.

`preparar.sh` gera `relay.local.toml` e `Caddyfile.local` (fora do git). O relay nunca escuta na internet:
na rede interna do compose atrás do Caddy, ou em 127.0.0.1:8770 atrás do proxy que já existe. O banco fica no
volume `dados`.

## Sem Docker (systemd)

Veja os comandos no topo de `alice-relay.service`: um usuário de sistema, um venv em `/opt/alice-relay`, o
`relay.toml` em `/etc/alice-relay/` e um Caddy (ou nginx) na frente com
`reverse_proxy 127.0.0.1:8770`.

## Depois de no ar

```bash
alice-relay convite --config /etc/alice-relay/relay.toml       # na VPS: gera o convite
alice-no registrar --relay https://alice.seudominio.com --convite TOKEN   # no PC
alice-no parear                                                   # QR para o celular
alice-no servico                                                  # como deixar o nó rodando sozinho
```

## Contas (Google e código por e-mail)

Com `cadastro = "conta"`, cada PC entra com uma conta, e cada conta nova espera a aprovação de quem cuida do
servidor (os e-mails em `administradores`, que entram já aprovados e veem os pedidos em Ajustes > Pedidos de
acesso no app de PC). Enquanto o pedido espera, a Alice funciona no PC; só o celular depende do sim. Os PCs que já
estavam ligados por convite continuam ligados e passam para a conta de quem entrar neles.

Os dois jeitos de entrar são independentes; ligue um, os dois ou nenhum (`/v1/saude` diz quais estão ligados).

**Google.** No Google Cloud, crie um cliente OAuth do tipo "Aplicativo da Web" com o endereço de retorno
`https://SEU_DOMINIO/v1/entrar/google/volta` e os escopos `openid`, `email` e `profile`. Ponha o ID do cliente
em `google_client_id` e o segredo num arquivo (abaixo).

**E-mail.** O envio do código é trocável pela configuração (`alice_relay/email.py`): `email_jeito = "smtp"`
serve qualquer servidor SMTP (no beta, um Gmail normal com uma senha de app), e `email_jeito = "resend"` usa a API
do Resend. Trocar de um para o outro é só mudar o `relay.toml`.

Senhas, segredos e chaves nunca ficam no `relay.toml`: cada um vai num arquivo 0600 dentro do volume do relay.
No Docker, grave pelo próprio contêiner (o arquivo fica do usuário do relay):

```bash
docker compose exec -T relay sh -c 'umask 077; cat > /var/lib/alice-relay/google.segredo' < segredo-do-google.txt
docker compose exec -T relay sh -c 'umask 077; cat > /var/lib/alice-relay/smtp.senha' < senha-de-app.txt
```

e aponte `google_client_secret_arquivo = "/var/lib/alice-relay/google.segredo"` e
`email_smtp_senha_arquivo = "/var/lib/alice-relay/smtp.senha"` (ou `email_resend_chave_arquivo`). Depois,
`docker compose restart relay`.

## Páginas públicas e registros de acesso

Com `site = "/app/site"` no `relay.toml` (no Docker), o relay serve a página inicial em `/`, a página de baixar o app
de PC em `/baixar`, a política de privacidade em `/privacidade`, os termos em `/termos` e o estilo, o script e as
fontes em `/arquivos/`. As páginas do
repositório falam do relay de alice.afrescodigital.com.br, com o responsável e o contato de lá: num relay
próprio, deixe `site` vazio ou aponte para uma pasta com as suas.

O relay não escreve IP na saída do processo (que no Docker vira log sem prazo). Cada pedido ou conexão vira uma
linha na tabela `acessos` do `relay.db` (IP, horário, endereço pedido sem a parte depois do `?`, e o status), e
o relay apaga as linhas com mais de `registros_dias` dias (90 por padrão) ao subir e a cada hora. Para conferir:

```bash
docker compose -f compose.rede-caddy-docker.yaml exec relay python -c "import sqlite3; c=sqlite3.connect('/var/lib/alice-relay/relay.db'); print(c.execute('select count(*), datetime(min(horario),\'unixepoch\') from acessos').fetchone())"
```

## Instaladores do app de PC

O relay serve em `/download/` os arquivos de um release `pc-vX.Y.Z` do GitHub. A página `/baixar` e a inicial leem dali
a versão, a data e o tamanho, e o app de PC já instalado procura ali a versão nova (`desktop/electron-builder.yml`).

1. Escolha uma pasta do host fora do código do relay, para uma atualização do código não apagar os instaladores, e
   ponha o caminho no `.env`, ao lado do compose: `ALICE_DOWNLOADS=/srv/alice-downloads`. Sem essa linha, vale
   `deploy/relay/downloads`.
2. No `relay.toml`: `downloads = "/srv/alice-downloads"` (o caminho dentro do contêiner, sempre esse). Só depois de o
   código novo estar na VPS: um relay antigo recusa o campo que não conhece.
3. Copie os arquivos: `sh atualizar-downloads.sh /srv/alice-downloads` traz o último release (uns 500 MB) e confere cada
   arquivo com o `SHA256SUMS.txt` antes de trocar qualquer coisa. Para uma versão certa, acrescente o número dela.
4. `docker compose up -d --build` (com o `-f` do seu modo) para o contêiner ganhar a pasta.

A cada versão nova, só o passo 3; não precisa reiniciar nada. As versões antigas ficam na pasta, porque o app baixa só
a diferença a partir delas; quando o disco apertar, apague as mais velhas. Sem instalador na pasta, o site diz que ele
ainda não saiu. Para conferir: `curl -s https://SEU_DOMINIO/download/latest.yml`.

## Backup e segurança

- O que vale guardar é só o `relay.db` (contas, nós, aparelhos). Perder ele obriga a registrar o nó e parear
  de novo, mas nenhuma conversa se perde: elas ficam no PC.
- Uma invasão da VPS expõe quem está pareado com quem e quando, nunca o conteúdo: tudo chega cifrado de
  ponta a ponta e o relay não tem as chaves.
