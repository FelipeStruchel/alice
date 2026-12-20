"""``alice-assinaturas``: cria as chaves de assinatura oficiais e grava as privadas como segredos no GitHub.

São duas chaves Ed25519, no formato das telas e do catálogo (32 bytes em base64):

- a das telas (``ALICE_TELAS_CHAVE_PRIVADA``, no repositório da Alice): assina o build web que o relay e o app de PC
  conferem antes de abrir;
- a do catálogo (``ALICE_CATALOGO_CHAVE_PRIVADA``, no repositório dos conectores): assina o catálogo das peças.

Roda uma vez, no seu PC, com o ``gh`` já logado (``gh auth login``). Cada privada vai direto da memória para o
``gh secret set`` pela entrada padrão: não fica em arquivo nenhum e não aparece no terminal. No fim, o comando
mostra as duas chaves públicas, que entram no código num PR (não são segredo).

Se um segredo já existe, ele fica como está, porque trocar a chave invalida o que já foi assinado com a velha;
``--trocar`` cria uma nova mesmo assim.
"""

from __future__ import annotations

import argparse
import base64
import json
import shutil
import subprocess
import sys
from collections.abc import Callable, Sequence
from dataclasses import dataclass

Rodar = Callable[[Sequence[str], str | None], subprocess.CompletedProcess]


def _rodar(argv: Sequence[str], entrada: str | None = None) -> subprocess.CompletedProcess:
    # Só o gh, com argumentos montados aqui (nada vem de fora).
    return subprocess.run(list(argv), input=entrada, text=True, capture_output=True, check=False)  # noqa: S603


@dataclass(frozen=True)
class Chave:
    segredo: str
    repo: str
    para_que: str
    onde_a_publica: str
    criar: Callable[[], tuple[str, str]]


def _chaves(repo_telas: str, repo_catalogo: str) -> list[Chave]:
    from alice.telas import chave_nova as chave_telas
    from alice_pecas.catalogo import chave_nova as chave_catalogo

    return [
        Chave(
            "ALICE_TELAS_CHAVE_PRIVADA",
            repo_telas,
            "telas",
            "CHAVES em src/alice/telas.py e CHAVES_TELAS em desktop/src/main/chaves.ts",
            chave_telas,
        ),
        Chave(
            "ALICE_CATALOGO_CHAVE_PRIVADA",
            repo_catalogo,
            "catálogo das peças",
            "CHAVES em src/alice_pecas/catalogo.py",
            chave_catalogo,
        ),
    ]


def _segredos(repo: str, rodar: Rodar) -> set[str] | None:
    r = rodar(["gh", "secret", "list", "--repo", repo, "--json", "name"], None)
    if r.returncode != 0:
        return None
    try:
        return {s["name"] for s in json.loads(r.stdout or "[]")}
    except (ValueError, TypeError, KeyError):
        return None


def criar(
    repo_telas: str,
    repo_catalogo: str,
    *,
    trocar: bool = False,
    rodar: Rodar = _rodar,
    escrever: Callable[[str], None] = print,
    chaves: list[Chave] | None = None,
) -> int:
    if rodar(["gh", "auth", "status"], None).returncode != 0:
        escrever("O gh não está logado. Rode primeiro: gh auth login")
        return 1
    publicas: list[tuple[Chave, str]] = []
    falhou = False
    for c in chaves if chaves is not None else _chaves(repo_telas, repo_catalogo):
        existentes = _segredos(c.repo, rodar)
        if existentes is None:
            escrever(f"Não consegui ler os segredos de {c.repo}: confira o nome e se você tem acesso de admin.")
            falhou = True
            continue
        if c.segredo in existentes and not trocar:
            escrever(f"{c.segredo} já existe em {c.repo}; ficou como estava (use --trocar para criar outra).")
            continue
        privada, publica = c.criar()
        if len(base64.b64decode(privada)) != 32 or not publica:  # nunca manda um segredo vazio ou quebrado
            escrever(f"A chave gerada para {c.segredo} saiu inválida; nada foi gravado.")
            falhou = True
            continue
        r = rodar(["gh", "secret", "set", c.segredo, "--repo", c.repo], privada)
        del privada
        if r.returncode != 0:
            escrever(f"Não consegui gravar {c.segredo} em {c.repo}: {(r.stderr or '').strip()}")
            falhou = True
            continue
        escrever(f"{c.segredo} gravado em {c.repo}.")
        publicas.append((c, publica))
    if publicas:
        escrever("")
        escrever("Chaves públicas (não são segredo). Mande para a Alice entrarem no código num PR:")
        for c, publica in publicas:
            escrever(f"  {c.para_que}: {publica}")
            escrever(f"    vai em {c.onde_a_publica}")
    return 1 if falhou else 0


def conferir_telas(privada: str, chaves: Sequence[str], escrever: Callable[[str], None] = print) -> int:
    """Para o GitHub Actions: o segredo das telas é o par de uma chave pública do código? Não mostra nada dele."""
    from alice.telas import _assinatura_confere, assinar

    privada = privada.strip()
    if not privada:
        escrever("O segredo ALICE_TELAS_CHAVE_PRIVADA está vazio ou não existe neste repositório.")
        return 1
    try:
        assinatura = assinar(b"alice", privada)
    except Exception:  # noqa: BLE001 (a mensagem do erro poderia citar o conteúdo)
        escrever("O segredo ALICE_TELAS_CHAVE_PRIVADA não é uma chave Ed25519 de 32 bytes em base64.")
        return 1
    for pub in chaves:
        if _assinatura_confere(b"alice", assinatura, [pub]):
            escrever(f"O segredo existe e é o par da chave pública {pub}.")
            return 0
    escrever("O segredo existe, mas não é o par de nenhuma chave pública do código.")
    return 1


def main(argv: list[str] | None = None) -> int:
    if (argv if argv is not None else sys.argv[1:])[:1] == ["conferir-telas"]:
        import os

        from alice.telas import chaves_confiaveis

        return conferir_telas(os.environ.get("PRIVADA", ""), chaves_confiaveis({}))
    p = argparse.ArgumentParser(prog="alice-assinaturas", description=__doc__.splitlines()[0])
    p.add_argument("--repo-telas", default="felipestruchel/alice", help="repositório da Alice (dono/nome)")
    p.add_argument(
        "--repo-catalogo", default="felipestruchel/alice-conectores", help="repositório do catálogo (dono/nome)"
    )
    p.add_argument("--trocar", action="store_true", help="cria chave nova mesmo se o segredo já existe")
    a = p.parse_args(argv)
    if shutil.which("gh") is None:
        print("Falta o GitHub CLI (gh): https://cli.github.com. Depois rode gh auth login.")
        return 1
    return criar(a.repo_telas, a.repo_catalogo, trocar=a.trocar)


if __name__ == "__main__":
    sys.exit(main())
