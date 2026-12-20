"""Confere um pacote do worker como a Alice vai usar: abre, instala sem scripts, liga e pede o QR.

    python ferramentas/conferir.py dist/alice-whatsapp-0.2.0-linux-x64.tar.gz

O QR só aparece se o Chrome do pacote abriu o WhatsApp Web de verdade, então isso prova o pacote inteiro. Nada é
vinculado: o QR é descartado.
"""

from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path


def porta_livre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def pedir(url: str, token: str, corpo: dict | None = None, espera: float = 30) -> tuple[int, dict]:
    dados = json.dumps(corpo).encode() if corpo is not None else None
    req = urllib.request.Request(url, data=dados, method="POST" if dados else "GET")
    req.add_header("Authorization", f"Bearer {token}")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=espera) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def main() -> None:
    pacote = Path(sys.argv[1]).resolve()
    npm = shutil.which("npm") or "npm"
    with tempfile.TemporaryDirectory() as tmp:
        with tarfile.open(pacote) as t:
            t.extractall(tmp, filter="data")
        (pasta,) = [p for p in Path(tmp).iterdir() if p.is_dir()]
        subprocess.run([npm, "ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=pasta, check=True)
        casa = Path(tmp) / "alice"
        casa.mkdir()
        porta = porta_livre()
        token_arq = casa / "whatsapp.token"
        token_arq.write_text("token-de-teste", encoding="utf-8")
        amb = {
            **os.environ,
            "ALICE_HOME": str(casa),
            "ALICE_WHATSAPP_PORTA": str(porta),
            "ALICE_WHATSAPP_TOKEN": str(token_arq),
            "PUPPETEER_SKIP_DOWNLOAD": "1",
        }
        amb.pop("PUPPETEER_EXECUTABLE_PATH", None)
        proc = subprocess.Popen(["node", "index.js"], cwd=pasta, env=amb)
        base = f"http://127.0.0.1:{porta}"
        try:
            fim = time.monotonic() + 30
            while True:
                try:
                    if pedir(base + "/saude", "token-de-teste", espera=2)[0] == 200:
                        break
                except OSError:
                    pass
                if time.monotonic() > fim or proc.poll() is not None:
                    raise SystemExit("o worker não respondeu /saude")
                time.sleep(0.5)
            print("== /saude ok")
            fim = time.monotonic() + 120
            while True:
                codigo, resp = pedir(base + "/vincular", "token-de-teste", {"modo": "qr"}, espera=30)
                if codigo == 200 and resp.get("qr"):
                    print("== o Chrome do pacote abriu o WhatsApp Web e mostrou o QR")
                    break
                _, estado = pedir(base + "/estado", "token-de-teste")
                print(f"   ainda não: {codigo} {resp} | {estado.get('conexao')} {estado.get('motivo')}")
                if time.monotonic() > fim or proc.poll() is not None:
                    diagnostico = Path(__file__).with_name("diagnostico.mjs")
                    subprocess.run(["node", str(diagnostico), str(pasta)], cwd=pasta, check=False, timeout=180)
                    raise SystemExit("o QR não apareceu")
                time.sleep(3)
        finally:
            proc.terminate()
            try:
                proc.wait(15)
            except subprocess.TimeoutExpired:
                proc.kill()
    print("== tudo certo")


if __name__ == "__main__":
    main()
