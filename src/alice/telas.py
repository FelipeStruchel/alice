"""Telas conferidas: o build web do app com um manifesto assinado (etapa 7c).

O app de PC abre as telas de um build que veio do servidor, mas só depois de conferir que cada arquivo é o que a
Alice publicou. O GitHub Actions compila o app (``npm run build:pc``), monta o ``manifesto.json`` com o SHA-256
de cada arquivo e assina o manifesto com a chave de release (Ed25519). O relay serve a pasta em ``/telas/``; o
app baixa, confere a assinatura com a chave pública que veio no instalador e cada arquivo com o hash do
manifesto, e só então troca a versão guardada. Um servidor invadido não consegue fazer o app rodar outro código:
o que não confere fica de fora e o app avisa (tela "As telas que vieram do servidor não conferem").

Formato do manifesto (os bytes exatos são assinados; a assinatura vai em ``manifesto.json.sig``)::

    {"formato": 1, "versao": "0.9.3", "commit": "e3e5626...", "gerado_em": "2026-12-20T16:05:00Z",
     "arquivos": {"index.html": {"sha256": "...", "bytes": 1234}, "_expo/static/js/web/...": {...}}}

    alice-telas chave-nova ARQUIVO          # gera o par (a privada fica fora do repositório)
    alice-telas montar DIST --versao V      # escreve DIST/manifesto.json (e assina, com ALICE_TELAS_CHAVE_PRIVADA)
    alice-telas conferir PASTA [--chave PUB]    # confere assinatura e hashes; sai com 1 se algo não bate
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import subprocess
import sys
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath

from nacl.exceptions import BadSignatureError
from nacl.signing import SigningKey, VerifyKey

FORMATO = 1
MANIFESTO = "manifesto.json"
ASSINATURA = "manifesto.json.sig"
# Chaves públicas (Ed25519, base64) que assinam as telas oficiais. A privada fica num segredo do GitHub Actions
# (ALICE_TELAS_CHAVE_PRIVADA), gravado pelo alice-assinaturas em 20/12/2026. Trocar a chave invalida o que já foi
# assinado: a nova entra aqui ao lado da velha até as telas antigas saírem de uso.
CHAVES: tuple[str, ...] = ("HUcMkeKVvU1orBbgsmQbX4/4Hc8+ozejTW+UmjapgjM=",)


class TelasNaoConferem(RuntimeError):
    """Algo no build não bate com o manifesto assinado. ``arquivo``, ``esperado`` e ``recebido`` vão para a tela
    de detalhes, para conferir no GitHub."""

    def __init__(self, motivo: str, arquivo: str = "", esperado: str = "", recebido: str = ""):
        super().__init__(motivo)
        self.arquivo, self.esperado, self.recebido = arquivo, esperado, recebido


@dataclass(frozen=True)
class Manifesto:
    versao: str
    commit: str
    gerado_em: str
    arquivos: dict[str, dict[str, int | str]]


def chave_nova() -> tuple[str, str]:
    """(privada, pública) em base64, no mesmo formato das chaves do catálogo."""
    k = SigningKey.generate()
    return base64.b64encode(bytes(k)).decode(), base64.b64encode(bytes(k.verify_key)).decode()


def assinar(conteudo: bytes, privada_b64: str) -> str:
    return base64.b64encode(SigningKey(base64.b64decode(privada_b64.strip())).sign(conteudo).signature).decode() + "\n"


def _assinatura_confere(conteudo: bytes, assinatura_b64: str, chaves: list[str]) -> bool:
    # Só PyNaCl, que o relay já tem: a imagem dele não traz o resto das dependências da Alice.
    try:
        sig = base64.b64decode(assinatura_b64.strip(), validate=True)
    except ValueError:
        return False
    for chave in chaves:
        try:
            VerifyKey(base64.b64decode(chave)).verify(conteudo, sig)
            return True
        except (BadSignatureError, ValueError, TypeError):
            continue
    return False


def chaves_confiaveis(env: Mapping[str, str] | None = None) -> list[str]:
    amb = os.environ if env is None else env
    extras = [c.strip() for c in (amb.get("ALICE_TELAS_CHAVES") or "").split(",") if c.strip()]
    return [*CHAVES, *extras]


def _sha256(caminho: Path) -> str:
    h = hashlib.sha256()
    with caminho.open("rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def caminho_seguro(nome: str) -> bool:
    """Só caminhos relativos simples, sem subir pastas: um manifesto não escreve fora da pasta das telas."""
    p = PurePosixPath(nome)
    return (
        bool(nome)
        and not p.is_absolute()
        and "\\" not in nome
        and ":" not in nome
        and all(parte not in ("", ".", "..") for parte in p.parts)
    )


def _arquivos(dist: Path) -> Iterable[Path]:
    for p in sorted(dist.rglob("*")):
        if p.is_file() and p.name not in (MANIFESTO, ASSINATURA):
            yield p


def montar(dist: Path, *, versao: str, commit: str = "", agora: datetime | None = None) -> bytes:
    arquivos = {}
    for p in _arquivos(dist):
        nome = p.relative_to(dist).as_posix()
        if not caminho_seguro(nome):
            raise ValueError(f"nome de arquivo não permitido no build: {nome}")
        arquivos[nome] = {"sha256": _sha256(p), "bytes": p.stat().st_size}
    if "index.html" not in arquivos:
        raise ValueError(f"{dist} não tem index.html: é mesmo o build do app?")
    dados = {
        "formato": FORMATO,
        "versao": versao,
        "commit": commit,
        "gerado_em": (agora or datetime.now(UTC)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "arquivos": arquivos,
    }
    return (json.dumps(dados, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode()


def ler_manifesto(conteudo: bytes) -> Manifesto:
    try:
        d = json.loads(conteudo)
    except ValueError:
        raise TelasNaoConferem("o manifesto das telas não é um JSON válido") from None
    if not isinstance(d, dict) or d.get("formato") != FORMATO or not isinstance(d.get("arquivos"), dict):
        raise TelasNaoConferem("o manifesto das telas está num formato que esta Alice não conhece")
    for nome, info in d["arquivos"].items():
        if not caminho_seguro(nome) or not isinstance(info, dict) or len(str(info.get("sha256", ""))) != 64:
            raise TelasNaoConferem("o manifesto das telas tem um arquivo inválido", arquivo=str(nome))
    return Manifesto(str(d.get("versao", "")), str(d.get("commit", "")), str(d.get("gerado_em", "")), d["arquivos"])


def conferir(pasta: Path, chaves: list[str] | None = None) -> Manifesto:
    """Confere a assinatura do manifesto e cada arquivo da pasta. Arquivo a mais na pasta também não passa."""
    conteudo = (pasta / MANIFESTO).read_bytes()
    try:
        sig = (pasta / ASSINATURA).read_text(encoding="utf-8")
    except OSError:
        raise TelasNaoConferem("as telas vieram sem a assinatura da Alice") from None
    chaves = chaves_confiaveis() if chaves is None else chaves
    if not chaves:
        raise TelasNaoConferem("esta Alice ainda não tem a chave pública das telas")
    if not _assinatura_confere(conteudo, sig, chaves):
        raise TelasNaoConferem("o manifesto das telas não tem a assinatura da Alice", arquivo=MANIFESTO)
    m = ler_manifesto(conteudo)
    for nome, info in m.arquivos.items():
        arq = pasta / nome
        if not arq.is_file():
            raise TelasNaoConferem("falta um arquivo das telas", arquivo=nome, esperado=str(info["sha256"]))
        recebido = _sha256(arq)
        if recebido != info["sha256"]:
            raise TelasNaoConferem(
                "um arquivo das telas não bate com o manifesto",
                arquivo=nome,
                esperado=str(info["sha256"]),
                recebido=recebido,
            )
    for p in _arquivos(pasta):
        nome = p.relative_to(pasta).as_posix()
        if nome not in m.arquivos:
            raise TelasNaoConferem("há um arquivo nas telas que o manifesto não lista", arquivo=nome)
    return m


def _commit() -> str:
    try:
        r = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True, check=False)  # noqa: S607
    except OSError:
        return ""
    return r.stdout.strip() if r.returncode == 0 else ""


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="alice-telas", description="Build web das telas com manifesto assinado.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    cn = sub.add_parser("chave-nova", help="gera o par de chaves de release das telas")
    cn.add_argument("arquivo", type=Path, help="onde guardar a chave privada (fora do repositório)")
    mt = sub.add_parser("montar", help="escreve manifesto.json no build (e assina, com a chave no ambiente)")
    mt.add_argument("dist", type=Path)
    mt.add_argument("--versao", required=True)
    mt.add_argument("--commit", default=None)
    cf = sub.add_parser("conferir", help="confere a assinatura e os hashes de uma pasta de telas")
    cf.add_argument("pasta", type=Path)
    cf.add_argument("--chave", action="append", default=None, help="chave pública a mais em que confiar")
    a = ap.parse_args(argv)
    if a.cmd == "chave-nova":
        from alice_sistema import arquivos

        priv, pub = chave_nova()
        arquivos.gravar_privado(a.arquivo, priv + "\n", exclusivo=True)
        print(f"Chave privada em {a.arquivo} (guarde no segredo ALICE_TELAS_CHAVE_PRIVADA do GitHub).")
        print(f"Chave pública (entra em alice.telas.CHAVES e no app de PC): {pub}")
        return 0
    if a.cmd == "montar":
        conteudo = montar(a.dist, versao=a.versao, commit=_commit() if a.commit is None else a.commit)
        (a.dist / MANIFESTO).write_bytes(conteudo)
        priv = os.environ.get("ALICE_TELAS_CHAVE_PRIVADA", "").strip()
        if priv:
            (a.dist / ASSINATURA).write_text(assinar(conteudo, priv), encoding="utf-8")
            print(f"Manifesto assinado ({len(json.loads(conteudo)['arquivos'])} arquivos).")
        else:
            print("Manifesto escrito sem assinatura (falta ALICE_TELAS_CHAVE_PRIVADA): o app não abre essas telas.")
        return 0
    try:
        m = conferir(a.pasta, [*chaves_confiaveis(), *(a.chave or [])])
    except (TelasNaoConferem, OSError) as e:
        print(f"Não confere: {e}", file=sys.stderr)
        if isinstance(e, TelasNaoConferem) and e.arquivo:
            print(f"  arquivo: {e.arquivo}\n  esperado: {e.esperado}\n  recebido: {e.recebido}", file=sys.stderr)
        return 1
    print(f"Confere: versão {m.versao}, commit {m.commit[:7]}, {len(m.arquivos)} arquivos, de {m.gerado_em}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
