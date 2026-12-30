#!/bin/sh
# Copia para /download/ os instaladores de um release do app de PC (pc-vX.Y.Z) publicado no GitHub.
# Uso, na VPS:  sh deploy/relay/atualizar-downloads.sh PASTA [X.Y.Z]      (sem a versão, o último release)
# A PASTA é a que o relay lê (ALICE_DOWNLOADS no .env do compose, downloads no relay.toml). Cada arquivo é conferido com
# o SHA256SUMS.txt do release antes de entrar. Os latest*.yml entram por último: até lá, a página e os apps instalados
# seguem na versão de antes. As versões antigas ficam na pasta, porque o app baixa só a diferença a partir delas.
set -eu
PASTA="${1:?diga a pasta dos instaladores, por exemplo /srv/alice-downloads}"
REPO="${ALICE_REPO:-FelipeStruchel/alice}"
BASE="${ALICE_RELEASES:-https://github.com/$REPO/releases/download}"
if [ -n "${2:-}" ]; then
  VERSAO="${2#pc-v}"
else
  VERSAO="$(curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=100" \
    | sed -n 's/.*"tag_name": *"pc-v\([^"]*\)".*/\1/p' | head -n 1)"
fi
[ -n "$VERSAO" ] || { echo "nenhum release do app de PC em $REPO" >&2; exit 1; }
mkdir -p "$PASTA"
TMP="$(mktemp -d "$PASTA/.novo.XXXXXX")" # na mesma pasta, para o mv do fim ser instantâneo
trap 'rm -rf "$TMP"' EXIT
baixar() { curl -fsSL -o "$TMP/$1" "$BASE/pc-v$VERSAO/$1"; }
baixar SHA256SUMS.txt
ARQUIVOS="$(awk '{print $2}' "$TMP/SHA256SUMS.txt")"
for nome in $ARQUIVOS; do
  case "$nome" in
    *[!A-Za-z0-9._-]* | .*) echo "nome estranho no release: $nome" >&2; exit 1 ;;
    Alice-* | latest*.yml) ;;
    *) echo "arquivo que não é do app: $nome" >&2; exit 1 ;;
  esac
done
for nome in latest.yml latest-mac.yml latest-linux.yml; do
  printf '%s\n' "$ARQUIVOS" | grep -qx "$nome" || { echo "o release pc-v$VERSAO não tem $nome" >&2; exit 1; }
done
for nome in $ARQUIVOS; do echo "baixando $nome"; baixar "$nome"; done
(cd "$TMP" && sha256sum --quiet -c SHA256SUMS.txt) || { echo "não confere com o SHA256SUMS.txt; nada mudou" >&2; exit 1; }
chmod 755 "$PASTA"
chmod 644 "$TMP"/*
for nome in $ARQUIVOS; do case "$nome" in latest*) ;; *) mv -f "$TMP/$nome" "$PASTA/$nome" ;; esac; done
for nome in SHA256SUMS.txt latest-linux.yml latest-mac.yml latest.yml; do mv -f "$TMP/$nome" "$PASTA/$nome"; done
echo "app de PC $VERSAO no ar em /download/"
