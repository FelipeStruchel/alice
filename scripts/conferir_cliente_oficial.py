"""Confere o cliente oficial do Google sem mostrar nada dele (workflow "núcleo oficial").

    python scripts/conferir_cliente_oficial.py ARQUIVO   # o arquivo gravado do segredo
    python scripts/conferir_cliente_oficial.py --instalado  # o que o pacote instalado trouxe

Só diz se o formato confere: {"google": {"client_id": "...", "client_secret": "...", "verificado": false}}. Nunca
imprime o ID nem o segredo, nem em mensagem de erro.
"""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path


def problema(texto: str) -> str | None:
    try:
        dados = json.loads(texto)
    except ValueError:
        return "não é um JSON válido"
    google = dados.get("google") if isinstance(dados, dict) else None
    if not isinstance(google, dict):
        return 'falta o objeto "google"'
    for campo in ("client_id", "client_secret"):
        if not isinstance(google.get(campo), str) or not google[campo].strip():
            return f'falta "google.{campo}"'
    if not google["client_id"].endswith(".apps.googleusercontent.com"):
        return '"google.client_id" não parece um ID de cliente do Google'
    if "verificado" in google and not isinstance(google["verificado"], bool):
        return '"google.verificado" precisa ser true ou false'
    return None


def arquivo_instalado() -> Path:
    spec = importlib.util.find_spec("alice")  # sem importar o pacote (o teste instala sem as dependências)
    if spec is None or not spec.submodule_search_locations:
        raise SystemExit("o pacote alice não está instalado")
    return Path(next(iter(spec.submodule_search_locations))) / "conexoes" / "cliente_oficial.json"


def main(argv: list[str]) -> int:
    if argv == ["--instalado"]:
        arq = arquivo_instalado()
        if not arq.is_file():
            print("o pacote instalado não trouxe conexoes/cliente_oficial.json", file=sys.stderr)
            return 1
    elif len(argv) == 1:
        arq = Path(argv[0])
    else:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        texto = arq.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        texto = ""  # sem ler, nada do que estiver no arquivo aparece no erro
    erro = problema(texto)
    if erro:
        print(f"o cliente oficial não confere: {erro}", file=sys.stderr)
        return 1
    print("cliente oficial confere" + (" no pacote instalado" if argv == ["--instalado"] else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
