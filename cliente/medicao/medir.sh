#!/usr/bin/env bash
# Sobe as duas versões (antigo = teste/referencia, novo = dist) e roda a comparação.
# Uso, de dentro de cliente/: PYTHON=../.venv/bin/python medicao/medir.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PYTHON:-python}"
antigo="$(mktemp -d)"
cp teste/referencia/* "$antigo/"
cp -r public/fontes "$antigo/fontes"
[ -f dist/index.html ] || npx expo export -p web --output-dir dist
npx vite build --config medicao/celular/vite.config.ts
"$PY" medicao/servidor.py "$antigo" 8801 & p1=$!
"$PY" medicao/servidor.py dist 8802 & p2=$!
"$PY" medicao/servidor.py dist 8803 celulares & p3=$!
"$PY" -m http.server 8804 --bind 127.0.0.1 --directory medicao/saida/celular-web >/dev/null 2>&1 & p4=$!
trap 'kill $p1 $p2 $p3 $p4 2>/dev/null || true' EXIT
for porta in 8801 8802 8803; do
  for _ in $(seq 1 50); do curl -sf "http://127.0.0.1:$porta/api/saude" >/dev/null && break; sleep 0.2; done
done
status=0
node medicao/medir.mjs --antigo http://127.0.0.1:8801 --novo http://127.0.0.1:8802 --celulares http://127.0.0.1:8803 --saida medicao/saida "$@" || status=$?
# depois da comparação, porque muda o estado do WhatsApp de mentira em 8803
node medicao/sem-design.mjs --com http://127.0.0.1:8803 --sem http://127.0.0.1:8802 --celular http://127.0.0.1:8804 --saida medicao/saida
exit "$status"
