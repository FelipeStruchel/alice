#!/bin/sh
# Troca as telas que o relay serve em /telas/ pela última versão publicada no GitHub (docs/telas.md).
# Uso, na VPS:  sh deploy/relay/atualizar-telas.sh /srv/alice-telas
# A pasta ganha uma subpasta por versão e o link "atual", que o relay.toml aponta (telas = ".../atual").
# Antes de trocar, a versão nova é conferida (assinatura e hash de cada arquivo) com o próprio relay; se não
# conferir, nada muda. O relay confere de novo ao servir, e o app de PC confere uma terceira vez.
set -eu
PASTA="${1:?diga a pasta das telas, por exemplo /srv/alice-telas}"
REPO="${ALICE_REPO:-FelipeStruchel/alice}"
IMAGEM="${ALICE_RELAY_IMAGEM:-alice-relay-relay}"
TAG="$(curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=30" \
  | sed -n 's/.*"tag_name": *"\(telas-[^"]*\)".*/\1/p' | head -n 1)"
[ -n "$TAG" ] || { echo "nenhum release de telas em $REPO"; exit 1; }
VERSAO="${TAG#telas-}"
DESTINO="$PASTA/$VERSAO"
if [ -d "$DESTINO" ]; then echo "já em $VERSAO"; exit 0; fi
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/telas.tar.gz" "https://github.com/$REPO/releases/download/$TAG/$TAG.tar.gz"
mkdir -p "$TMP/novas" && tar -C "$TMP/novas" -xzf "$TMP/telas.tar.gz"
docker run --rm -v "$TMP/novas:/novas:ro" --entrypoint alice-telas "$IMAGEM" conferir /novas
mkdir -p "$PASTA" && mv "$TMP/novas" "$DESTINO"
ln -sfn "$VERSAO" "$PASTA/atual.novo" && mv -T "$PASTA/atual.novo" "$PASTA/atual"
echo "telas $VERSAO no ar"
