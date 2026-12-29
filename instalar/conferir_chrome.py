"""Confere, com o Google de verdade, o instalador oficial do Chrome que a tela "Falta o Chrome" usa.

    python instalar/conferir_chrome.py            # baixa e confere que é do Google
    python instalar/conferir_chrome.py --instalar # no Windows, também instala só para este usuário

Roda no CI nos três sistemas (``.github/workflows/chrome.yml``): baixa o instalador do endereço que a Alice usa,
confere a assinatura do jeito de cada sistema (Authenticode da Google LLC no Windows, a equipe do Google no app do
Mac, a lista assinada do repositório do Google no Linux) e, no Windows, instala sem administrador e acha o Chrome
na pasta do usuário. Assim, se o Google mudar um endereço, uma chave ou o jeito de instalar, o CI fica vermelho
antes de alguém ver "Não consegui instalar o Chrome".
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

from alice_lancador.chrome import ErroChrome, InstaladorChrome


def main() -> int:
    inst = InstaladorChrome()
    url = inst.url()
    if not url:
        print("este sistema não tem um jeito de instalar o Chrome que a Alice conheça")
        return 1
    print(f"{inst.sistema}: {url.rsplit('/', 1)[-1]}, {inst.tamanho() / 1e6:.0f} MB pelo que o Google informa")
    with tempfile.TemporaryDirectory(prefix="alice-chrome-") as tmp:
        try:
            arq = inst.baixar_e_conferir(url, Path(tmp))
        except ErroChrome as e:
            print(f"ERRO: {inst._frase(e)} {e.extra or ''}")
            return 1
        print(f"ok: baixado ({arq.stat().st_size / 1e6:.0f} MB) e conferido como do Google")
        if "--instalar" in sys.argv and inst.sistema == "windows":
            try:
                inst._instalar_arquivo(arq, Path(tmp))
            except ErroChrome as e:
                print(f"ERRO: {inst._frase(e)} {e.extra or ''}")
                return 1
            exe = Path(os.environ["LOCALAPPDATA"]) / "Google" / "Chrome" / "Application" / "chrome.exe"
            if not exe.is_file():
                print(f"ERRO: o instalador terminou, mas o Chrome não está em {exe}")
                return 1
            print("ok: instalado só para este usuário, sem administrador")
    return 0


if __name__ == "__main__":
    sys.exit(main())
