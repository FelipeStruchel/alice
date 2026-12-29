#!/bin/sh
# Instala a Alice para o seu usuário no Linux e no Mac, sem sudo e sem mexer no resto do sistema.
#
# Tudo fica em ~/.alice (ou em $ALICE_HOME): o uv e o Python em runtimes/, o núcleo em nucleo/, o Node em
# runtimes/node. Nada entra no PATH, no shell nem em pastas do sistema; desinstalar é apagar ~/.alice.
# Cada download tem versão e hash fixos e é conferido antes de abrir.
#
#   sh instalar.sh                 # a versão oficial (com o app da Alice no Google), ou a da main se não houver
#   sh instalar.sh /pasta/da/alice # uma cópia local (ou um .whl), para testar um PR
#
# Este script vai ser chamado pelo app de PC (etapa 7c); pela linha de comando ele é o modo avançado.
set -eu

UV_VERSAO="0.14.0"
PYTHON_VERSAO="3.13"
# A versão oficial é montada pelo GitHub (workflow "núcleo oficial") com o cliente do Google da Alice dentro; o
# código da main não traz esse arquivo, então sem ela o Google Agenda não aparece em Conectores.
OFICIAL="https://github.com/felipestruchel/alice/releases/download/nucleo-atual/alice-nucleo.tar.gz"
MAIN="https://github.com/felipestruchel/alice/archive/refs/heads/main.tar.gz"
BASE="${ALICE_HOME:-$HOME/.alice}"

falhar() { echo "Erro: $*" >&2; exit 1; }

# O release existe? Pergunta à API do GitHub, porque o endereço do arquivo redireciona para um link assinado que
# só aceita GET: um HEAD nele falha mesmo com o arquivo lá.
RELEASE="https://api.github.com/repos/felipestruchel/alice/releases/tags/nucleo-atual"
existe() {  # url: responde 200
  if command -v curl >/dev/null 2>&1; then
    curl --proto '=https' --tlsv1.2 -fsS -o /dev/null "$1" 2>/dev/null
  else
    wget -q -O /dev/null "$1" 2>/dev/null
  fi
}

if [ -n "${1:-}" ]; then
  FONTE="$1"
elif [ -n "${ALICE_FONTE:-}" ]; then
  FONTE="$ALICE_FONTE"
elif existe "$RELEASE"; then
  FONTE="$OFICIAL"
else
  FONTE="$MAIN"
fi

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)  ALVO="x86_64-unknown-linux-gnu";  SHA="5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9" ;;
  Linux-aarch64|Linux-arm64) ALVO="aarch64-unknown-linux-gnu"; SHA="8c02faed8eca1fba99194a9ee56c4795ff78d894bb28559cc2898257d7a88fef" ;;
  Darwin-x86_64) ALVO="x86_64-apple-darwin";       SHA="07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45" ;;
  Darwin-arm64)  ALVO="aarch64-apple-darwin";      SHA="9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1" ;;
  *) falhar "este sistema ainda não tem instalador ($(uname -s) $(uname -m))" ;;
esac

baixar() {  # url destino
  if command -v curl >/dev/null 2>&1; then
    curl --proto '=https' --tlsv1.2 -fsSL --retry 3 -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$2" "$1"
  else
    falhar "preciso do curl ou do wget para baixar"
  fi
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

# Tudo o que o uv e o Python baixam ou guardam fica dentro da pasta da Alice.
export UV_CACHE_DIR="$BASE/cache/uv"
export UV_PYTHON_INSTALL_DIR="$BASE/runtimes/python"
export UV_PYTHON_PREFERENCE="only-managed"
export UV_NO_CONFIG=1
export UV_NO_MODIFY_PATH=1
export UV_TOOL_DIR="$BASE/runtimes/uv-ferramentas"
export UV_TOOL_BIN_DIR="$BASE/runtimes/uv-ferramentas/bin"
export PIP_DISABLE_PIP_VERSION_CHECK=1
export TMPDIR="$BASE/cache/tmp"  # nem os arquivos de trava do uv ficam no /tmp

echo "Instalando a Alice em $BASE"
mkdir -p "$BASE"
chmod 700 "$BASE"
mkdir -p "$TMPDIR"
UV_PASTA="$BASE/runtimes/uv/$UV_VERSAO"
UV="$UV_PASTA/uv"
if [ ! -x "$UV" ]; then
  echo "  uv $UV_VERSAO: baixando"
  TMP="$BASE/cache/baixando-uv"
  rm -rf "$TMP"
  mkdir -p "$TMP" "$UV_PASTA"
  baixar "https://github.com/astral-sh/uv/releases/download/$UV_VERSAO/uv-$ALVO.tar.gz" "$TMP/uv.tar.gz"
  [ "$(sha256 "$TMP/uv.tar.gz")" = "$SHA" ] || { rm -rf "$TMP"; falhar "o download do uv não confere com o hash fixo; nada foi instalado"; }
  tar -xzf "$TMP/uv.tar.gz" -C "$TMP"
  mv "$TMP/uv-$ALVO/uv" "$UV"
  rm -rf "$TMP"
fi
echo "  uv $UV_VERSAO: pronto"

echo "  Python $PYTHON_VERSAO: instalando"
"$UV" python install "$PYTHON_VERSAO" --no-bin --quiet

NUCLEO="$BASE/nucleo"
if [ ! -x "$NUCLEO/bin/python" ]; then
  "$UV" venv --quiet --python "$PYTHON_VERSAO" "$NUCLEO"
fi
echo "  núcleo: instalando de $FONTE"
# Com o extra do grafo (Graphiti e o driver do Neo4j): sem ele a Memória em grafo não roda numa instalação nova.
# Uma pasta local vira file:// para caber no formato "alice[extra] @ endereço".
if [ -e "$FONTE" ]; then
  ORIGEM="file://$(cd "$FONTE" && pwd)"
else
  ORIGEM="$FONTE"
fi
# --compile-bytecode: a primeira vez que a Alice liga fica rápida (no Mac, bem mais). --refresh-package: sem
# ele, o uv reaproveita o pacote montado antes de uma pasta local e o núcleo não muda ao atualizar.
"$UV" pip install --quiet --compile-bytecode --python "$NUCLEO/bin/python" --reinstall-package alice --refresh-package alice "alice[grafo-gemini] @ $ORIGEM"

echo "  Node: instalando"
ALICE_HOME="$BASE" "$NUCLEO/bin/alice" runtimes instalar >/dev/null

echo "Pronto. Para ligar a Alice: \"$NUCLEO/bin/alice\" iniciar"
