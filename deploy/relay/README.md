# Publicar o relay

O relay é um processo Python pequeno (FastAPI) com um SQLite. Ele não roda modelo, não guarda conversa e não
abre envelope: precisa só de um domínio com TLS e de um diretório para o banco.

## O que precisa

- Um domínio (ou subdomínio) apontando para a VPS, por exemplo `alice.seudominio.com`.
- Portas 80 e 443 abertas na VPS (o Caddy usa a 80 para tirar o certificado do Let's Encrypt).
- Editar `relay.toml`: `url_publica` com o domínio, e o mesmo domínio no `Caddyfile`.

## Com Docker (recomendado)

```bash
git clone https://github.com/FelipeStruchel/alice && cd alice/deploy/relay
# edite relay.toml (url_publica) e Caddyfile (domínio)
docker compose up -d --build
docker compose exec relay alice-relay convite --config /etc/alice-relay/relay.toml
```

O relay fica só na rede interna do compose; quem fala com a internet é o Caddy, com TLS automático. O banco
fica no volume `dados`.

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

## Backup e segurança

- O que vale guardar é só o `relay.db` (contas, nós, aparelhos). Perder ele obriga a registrar o nó e parear
  de novo, mas nenhuma conversa se perde: elas ficam no PC.
- Uma invasão da VPS expõe quem está pareado com quem e quando, nunca o conteúdo: tudo chega cifrado de
  ponta a ponta e o relay não tem as chaves.
