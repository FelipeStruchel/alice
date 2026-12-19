#!/usr/bin/env bash
# Gera a configuração do relay para um domínio. Não sobe nada.
#   ./preparar.sh alice.seudominio.com.br caddy       # nada nas portas 80/443: o compose traz o Caddy
#   ./preparar.sh alice.seudominio.com.br existente   # já há nginx ou Caddy: o relay só escuta em 127.0.0.1:8770
#   ./preparar.sh alice.seudominio.com.br caddy-docker REDE  # o Caddy das portas 80/443 roda em Docker: o relay entra na rede dele
set -eu
USO="uso: ./preparar.sh DOMINIO caddy|existente|caddy-docker [REDE_DO_CADDY]"
DOMINIO="${1:?$USO}"
MODO="${2:?$USO}"
cd "$(dirname "$0")"

sed -e "s#^url_publica = .*#url_publica = \"https://$DOMINIO\"#" relay.toml > relay.local.toml
printf '%s {\n\treverse_proxy relay:8770\n}\n' "$DOMINIO" > Caddyfile.local

if [ "$MODO" = caddy ]; then
  echo "Pronto. Suba com:  docker compose up -d --build"
elif [ "$MODO" = caddy-docker ]; then
  REDE="${3:?$USO (no modo caddy-docker, informe a rede do Caddy; veja com docker inspect NOME_DO_CONTEINER_CADDY)}"
  SUBREDE="$(docker network inspect "$REDE" -f '{{(index .IPAM.Config 0).Subnet}}')"
  [ -n "$SUBREDE" ] || { echo "a rede $REDE não tem sub-rede configurada" >&2; exit 1; }
  # o compose lê este .env sozinho; só a sub-rede da rede do Caddy pode informar o IP real do cliente
  printf 'REDE_DO_CADDY=%s\nIPS_DO_PROXY=%s\n' "$REDE" "$SUBREDE" > .env
  cat <<FIM
Pronto (.env: REDE_DO_CADDY=$REDE, IPS_DO_PROXY=$SUBREDE). Suba só o relay, sem publicar porta:
  docker compose -f compose.rede-caddy-docker.yaml up -d --build

Depois acrescente ao Caddyfile desse Caddy, valide e recarregue sem derrubar nada
(docker exec CADDY caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile; docker exec CADDY caddy reload ...):
  $DOMINIO {
  	encode zstd gzip
  	reverse_proxy alice-relay:8770
  }
FIM
elif [ "$MODO" = existente ]; then
  cat <<FIM
Pronto. Suba só o relay (fica em 127.0.0.1:8770, sem mexer nas portas 80/443):
  docker compose -f compose.so-relay.yaml up -d --build

Depois aponte o proxy que já existe para ele.

Caddy (/etc/caddy/Caddyfile), acrescente e rode "sudo systemctl reload caddy":
  $DOMINIO {
  	reverse_proxy 127.0.0.1:8770
  }

nginx, crie /etc/nginx/sites-available/alice-relay, ligue em sites-enabled e rode
"sudo nginx -t && sudo systemctl reload nginx", depois "sudo certbot --nginx -d $DOMINIO":
  server {
      listen 80;
      server_name $DOMINIO;
      location / {
          proxy_pass http://127.0.0.1:8770;
          proxy_http_version 1.1;
          proxy_set_header Upgrade \$http_upgrade;
          proxy_set_header Connection "upgrade";
          proxy_set_header Host \$host;
          proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
          proxy_set_header X-Forwarded-Proto \$scheme;
          proxy_read_timeout 3600s;
      }
  }
FIM
else
  echo "modo deve ser caddy, existente ou caddy-docker" >&2; exit 1
fi
