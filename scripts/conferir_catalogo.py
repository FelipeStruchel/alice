"""Confere o catálogo das peças que esta Alice vai ler, antes de publicar o núcleo (.github/workflows/nucleo.yml).

Baixa do endereço que vem no núcleo, com as chaves que vêm nele, e falha se o catálogo não estiver no ar, se a
assinatura não conferir, se faltar uma peça que as telas oferecem ou se alguma pedir uma Alice mais nova. Sem isso
uma versão pode sair sem conseguir instalar peça nenhuma.
"""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

from alice_pecas import catalogo
from alice_pecas.instalador import ErroInstalacao, Instalador

PRECISA = ("busca", "grafo", "navegador", "whatsapp")


def conferir(origem: str = catalogo.URL_PADRAO, env: dict[str, str] | None = None) -> str:
    """Vazio quando está tudo certo; senão, o motivo."""
    with tempfile.TemporaryDirectory() as tmp:
        try:
            cat = catalogo.carregar(origem, env=env or {}, cache=Path(tmp) / "cache")
        except catalogo.CatalogoInvalido as e:
            return str(e)
        falta = [p for p in PRECISA if p not in cat.pecas]
        if falta:
            return f"o catálogo não tem: {', '.join(falta)}"
        inst = Instalador(cat, Path(tmp))
        for m in cat.pecas.values():
            try:
                inst.conferir_versao_alice(m)
            except ErroInstalacao as e:
                return str(e)
    return ""


if __name__ == "__main__":
    erro = conferir()
    if erro:
        sys.exit(f"::error::{catalogo.URL_PADRAO}: {erro}")
    print(f"catálogo no ar e conferido: {catalogo.URL_PADRAO}")
