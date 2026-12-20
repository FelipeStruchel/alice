"""Escreve o ``peca.json`` do catálogo da Alice para um release do worker do WhatsApp.

    python whatsapp/ferramentas/manifesto.py whatsapp-v0.2.0 FelipeStruchel/alice dist/alice-whatsapp-0.2.0.tar.gz

Um pacote serve para todos os sistemas: o código do worker e o package-lock. A Alice instala as dependências com
o npm dela sem rodar scripts (``--ignore-scripts``). O arquivo vai para ``pecas/whatsapp/peca.json`` do
alice-conectores num PR.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

NOME = re.compile(r"^alice-whatsapp-(?P<versao>[0-9][0-9A-Za-z.+-]*)\.tar\.gz$")


def manifesto(tag: str, repo: str, pacote: Path) -> dict:
    versao = tag.removeprefix("whatsapp-v")
    achado = NOME.match(pacote.name)
    if not achado or achado["versao"] != versao:
        raise SystemExit(f"pacote fora do padrão alice-whatsapp-{versao}.tar.gz: {pacote.name}")
    dados = pacote.read_bytes()
    lista = [
        {
            "plataforma": "todas",
            "url": f"https://github.com/{repo}/releases/download/{tag}/{pacote.name}",
            "sha256": hashlib.sha256(dados).hexdigest(),
            "tamanho": len(dados),
            "raiz": f"alice-whatsapp-{versao}",
        }
    ]
    return {
        "id": "whatsapp",
        "titulo": "WhatsApp da Alice",
        "versao": versao,
        "contrato": "alice.whatsapp/1",
        "fonte": f"github.com/{repo}",
        "descricao": "Liga a Alice ao seu WhatsApp como mais um aparelho vinculado. Ela lê só as conversas que você "
        "ligar, e nada sai em seu nome sem o seu sim.",
        "pacotes": lista,
        "runtime": {"tipo": "node", "versao": "24"},
        "sob_demanda": True,
        "portas": {"porta": 8767},
        "config": {
            "numero": {"padrao": ""},
            "aparelho": {"padrao": "Alice · PC de casa"},
        },
        "preparar": [["{npm}", "ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"]],
        "execucao": {
            "comando": ["{node}", "{pasta}/index.js"],
            "ambiente": {
                "ALICE_WHATSAPP_PORTA": "{porta}",
                "ALICE_WHATSAPP_TOKEN": "{token_arquivo}",
                "ALICE_WHATSAPP_NUMERO": "{config.numero}",
                "ALICE_WHATSAPP_APARELHO": "{config.aparelho}",
            },
        },
        "saude": {"http": "/saude"},
        "espera_segundos": 60,
        "alice_minima": "0.1.0",
    }


def main() -> None:
    tag, repo, pacote = sys.argv[1:]
    print(json.dumps(manifesto(tag, repo, Path(pacote)), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
