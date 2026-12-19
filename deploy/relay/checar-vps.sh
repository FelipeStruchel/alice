#!/usr/bin/env bash
# Só leitura: mostra o que já ocupa as portas e se há proxy ou Docker na VPS. Não muda nada.
# Do PC:  ssh comojaedia 'bash -s' < deploy/relay/checar-vps.sh alice.seudominio.com.br
set -u
DOMINIO="${1:-}"

secao() { printf '\n== %s ==\n' "$1"; }

secao "Sistema"
uname -sr; (. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME")
df -h / | tail -1; free -m | awk 'NR==2{print "memória: "$3" MB usados de "$2" MB"}'

secao "Quem escuta nas portas 80, 443 e 8770"
if sudo -n true 2>/dev/null; then
  sudo ss -ltnp '( sport = :80 or sport = :443 or sport = :8770 )'
else
  ss -ltn '( sport = :80 or sport = :443 or sport = :8770 )'
  echo "(sem sudo sem senha: os nomes dos processos ficam de fora)"
fi

secao "Proxies e servidores web"
for s in nginx caddy apache2 httpd traefik haproxy; do
  if systemctl list-unit-files "$s.service" >/dev/null 2>&1 && systemctl list-unit-files "$s.service" | grep -q "$s"; then
    echo "$s: $(systemctl is-active "$s" 2>/dev/null)"
  fi
done
ls /etc/nginx/sites-enabled 2>/dev/null | sed 's/^/nginx site: /'
[ -f /etc/caddy/Caddyfile ] && echo "Caddyfile em /etc/caddy/Caddyfile"

secao "Docker"
if command -v docker >/dev/null; then
  docker --version
  docker compose version 2>/dev/null || echo "docker compose: não encontrado"
  docker ps --format '{{.Names}}  {{.Image}}  {{.Ports}}' 2>/dev/null || echo "(sem permissão para listar contêineres)"
else
  echo "Docker não instalado"
fi

secao "Processos Node e Python que podem ser o worker do WhatsApp"
ps -eo pid,user,etime,cmd --sort=start_time | grep -Ei 'node|pm2|python' | grep -v grep | cut -c1-160 | head -20

secao "IP público desta VPS"
curl -s -4 --max-time 5 https://api.ipify.org; echo
curl -s -6 --max-time 5 https://api64.ipify.org 2>/dev/null && echo || echo "(sem IPv6)"

if [ -n "$DOMINIO" ]; then
  secao "DNS de $DOMINIO"
  (command -v dig >/dev/null && dig +short "$DOMINIO" A; dig +short "$DOMINIO" AAAA) 2>/dev/null \
    || getent hosts "$DOMINIO" || echo "ainda não resolve"
fi
