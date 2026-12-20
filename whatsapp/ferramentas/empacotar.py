"""Monta o pacote do worker do WhatsApp para um sistema, com o Chrome for Testing que o WhatsApp Web usa.

    cd whatsapp && npm ci --ignore-scripts
    python ferramentas/empacotar.py 0.2.0 linux-x64 dist/

Precisa do ``npm ci`` antes: a versão do Chrome é a que o puppeteer do package-lock espera, e quem baixa é o
``@puppeteer/browsers`` que vem com ele. O pacote leva o código (sem os testes), o package-lock e o Chrome em
``chrome/``; as dependências a Alice instala com o npm dela, sem rodar scripts.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

PASTA = Path(__file__).resolve().parents[1]
# Sistema da Alice -> nome do sistema no Chrome for Testing.
CHROME = {"linux-x64": "linux", "darwin-x64": "mac", "darwin-arm64": "mac_arm", "win-x64": "win64"}
CODIGO = ["index.js", "aprovacao.js", "chrome.js", "conexao.js", "eventos.js", "servidor.js"]
OUTROS = ["package.json", "package-lock.json", "README.md"]


def node(*args: str) -> str:
    return subprocess.run(["node", *args], cwd=PASTA, check=True, capture_output=True, text=True).stdout.strip()


def versao_do_chrome() -> str:
    return node("-p", "require('puppeteer-core/lib/cjs/puppeteer/revisions.js').PUPPETEER_REVISIONS.chrome")


def baixar_chrome(plataforma: str, onde: Path) -> Path:
    cli = PASTA / "node_modules" / "@puppeteer" / "browsers" / "lib" / "cjs" / "main-cli.js"
    alvo = f"chrome@{versao_do_chrome()}"
    subprocess.run(
        ["node", str(cli), "install", alvo, "--platform", CHROME[plataforma], "--path", str(onde)],
        cwd=PASTA,
        check=True,
    )
    # <onde>/chrome/<sistema>-<versão>/chrome-<sistema>/...
    (dentro,) = [p for p in (onde / "chrome").glob("*/chrome-*") if p.is_dir()]
    return dentro


def _sem_dono(info: tarfile.TarInfo) -> tarfile.TarInfo:
    info.uid = info.gid = 0
    info.uname = info.gname = ""
    info.mtime = 0
    return info


def main() -> None:
    versao, plataforma, saida = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    if plataforma not in CHROME:
        raise SystemExit(f"sem Chrome for Testing para {plataforma}")
    raiz = f"alice-whatsapp-{versao}"
    saida.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        monte = Path(tmp) / raiz
        monte.mkdir()
        for nome in CODIGO + OUTROS:
            shutil.copy2(PASTA / nome, monte / nome)
        shutil.copytree(baixar_chrome(plataforma, Path(tmp) / "baixado"), monte / "chrome", symlinks=True)
        arquivo = saida / f"{raiz}-{plataforma}.tar.gz"
        with tarfile.open(arquivo, "w:gz") as t:
            t.add(monte, arcname=raiz, filter=_sem_dono)
    print(arquivo)


if __name__ == "__main__":
    main()
