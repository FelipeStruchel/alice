"""Monta o pacote do worker do WhatsApp como peça da Alice (um só, para todos os sistemas).

    python whatsapp/ferramentas/empacotar.py 0.2.0 dist/

O pacote leva o código (sem os testes), o package.json e o package-lock. O worker é só JavaScript (o Baileys fala
direto com o WhatsApp, sem navegador), então as dependências a Alice instala com o npm dela, sem rodar scripts,
conferidas pelo package-lock.
"""

from __future__ import annotations

import sys
import tarfile
from pathlib import Path

PASTA = Path(__file__).resolve().parents[1]
CODIGO = ["index.js", "aprovacao.js", "baileys.js", "conexao.js", "eventos.js", "servidor.js"]
OUTROS = ["package.json", "package-lock.json", "README.md"]


def _sem_dono(info: tarfile.TarInfo) -> tarfile.TarInfo:
    info.uid = info.gid = 0
    info.uname = info.gname = ""
    info.mtime = 0
    return info


def main() -> None:
    versao, saida = sys.argv[1], Path(sys.argv[2])
    raiz = f"alice-whatsapp-{versao}"
    saida.mkdir(parents=True, exist_ok=True)
    arquivo = saida / f"{raiz}.tar.gz"
    with tarfile.open(arquivo, "w:gz") as t:
        for nome in sorted(CODIGO + OUTROS):
            t.add(PASTA / nome, arcname=f"{raiz}/{nome}", filter=_sem_dono)
    print(arquivo)


if __name__ == "__main__":
    main()
