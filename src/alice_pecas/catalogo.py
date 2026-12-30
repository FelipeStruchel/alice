"""O catálogo único da Alice: peças e conectores, num arquivo assinado.

O catálogo mora no repositório público ``alice-conectores`` (pastas ``pecas/`` e ``conectores/``). Dele sai um
arquivo só, ``catalogo.json``, com a assinatura Ed25519 em ``catalogo.json.sig``. A Alice só usa um catálogo
cuja assinatura confere com uma das chaves públicas que vêm no núcleo (:data:`CHAVES`): quem troca o arquivo no
caminho não consegue instalar nada.

Formato::

    {
      "formato": 1,
      "gerado_em": "2026-12-20T03:00:00Z",
      "pecas": [<peca.json>, ...],
      "conectores": [{"id", "versao", "titulo", "pacotes", "requisitos_python", "manifesto": <server.json>}, ...],
      "runtimes": {"java": [{"versao", "plataforma", "url", "sha256", "raiz"}, ...]}
    }

De onde vem: ``ALICE_CATALOGO`` (endereço https ou uma pasta/arquivo local, para testar um PR), senão o publicado
no branch ``catalogo`` do ``alice-conectores`` (a main de lá é protegida e o CI não grava nela). Chaves a mais para
confiar (o CI assina um catálogo de teste com uma chave descartável): ``ALICE_CATALOGO_CHAVES``, separadas por
vírgula.
"""

from __future__ import annotations

import base64
import json
import os
import time
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat, PublicFormat

from alice_sistema import arquivos, pastas

from . import manifesto as mf

# Chaves públicas (Ed25519, 32 bytes em base64) que assinam o catálogo oficial. A privada fica só com quem
# publica o catálogo: o segredo ALICE_CATALOGO_CHAVE_PRIVADA do repositório alice-conectores, gravado pelo
# alice-assinaturas em 20/12/2026. Trocar a chave invalida o catálogo assinado com a velha: a nova entra aqui ao
# lado da velha até o catálogo ser assinado de novo.
CHAVES: tuple[str, ...] = ("+9P+HBmq9tCf/V/X8cMKgmokJehMg4G7j7HR2wDDpOo=",)

URL_PADRAO = "https://raw.githubusercontent.com/FelipeStruchel/alice-conectores/catalogo/catalogo.json"
FORMATO = 1


class CatalogoInvalido(RuntimeError):
    pass


@dataclass(frozen=True)
class Runtime:
    tipo: str
    versao: str
    pacote: mf.Pacote


@dataclass
class EntradaConector:
    id: str
    versao: str
    titulo: str
    pacotes: tuple[mf.Pacote, ...]
    requisitos_python: tuple[mf.Pacote, ...]
    manifesto: Mapping[str, Any]


@dataclass
class Catalogo:
    pecas: dict[str, mf.Manifesto] = field(default_factory=dict)
    conectores: dict[str, EntradaConector] = field(default_factory=dict)
    runtimes: dict[str, list[Runtime]] = field(default_factory=dict)
    brutos: dict[str, dict[str, Any]] = field(default_factory=dict)  # o peca.json como veio, para o estado
    gerado_em: str = ""
    origem: str = ""

    def peca(self, pid: str) -> mf.Manifesto:
        try:
            return self.pecas[pid]
        except KeyError:
            raise CatalogoInvalido(f"a peça {pid!r} não está no catálogo") from None

    def runtime(self, tipo: str, versao: str, plataforma: str) -> Runtime | None:
        """O runtime do tipo cuja versão começa com ``versao`` (``"21"`` acha ``"21.0.9+10"``)."""
        for r in self.runtimes.get(tipo, []):
            if (r.versao == versao or r.versao.startswith(versao + ".") or not versao) and r.pacote.serve(plataforma):
                return r
        return None


# ------------------------------------------------------------------------------ montar e conferir


def de_dict(d: Mapping[str, Any], origem: str = "") -> Catalogo:
    if not isinstance(d, Mapping) or d.get("formato") != FORMATO:
        raise CatalogoInvalido(f"formato de catálogo desconhecido (esta Alice lê o formato {FORMATO})")
    cat = Catalogo(gerado_em=str(d.get("gerado_em", "")), origem=origem)
    for i, p in enumerate(d.get("pecas", [])):
        try:
            m = mf.de_dict(p)
        except mf.ManifestoInvalido as e:
            raise CatalogoInvalido(f"pecas[{i}]: {e}") from None
        if m.id in cat.pecas:
            raise CatalogoInvalido(f"a peça {m.id} aparece duas vezes")
        cat.pecas[m.id] = m
        cat.brutos[m.id] = dict(p)
    for i, c in enumerate(d.get("conectores", [])):
        onde = f"conectores[{i}]"
        try:
            if not isinstance(c, Mapping) or not mf.ID.match(str(c.get("id", ""))):
                raise mf.ManifestoInvalido("id")
            cat.conectores[c["id"]] = EntradaConector(
                id=c["id"],
                versao=mf._versao(c.get("versao"), "versao"),
                titulo=str(c.get("titulo") or c["id"]),
                pacotes=tuple(mf.Pacote.de(p, f"pacotes[{j}]") for j, p in enumerate(c.get("pacotes", []))),
                requisitos_python=tuple(
                    mf.Pacote.de(p, f"requisitos_python[{j}]") for j, p in enumerate(c.get("requisitos_python", []))
                ),
                manifesto=dict(c.get("manifesto") or {}),
            )
        except mf.ManifestoInvalido as e:
            raise CatalogoInvalido(f"{onde}: {e}") from None
    for tipo, lista in (d.get("runtimes") or {}).items():
        for j, r in enumerate(lista):
            try:
                pac = mf.Pacote.de({k: v for k, v in r.items() if k != "versao"}, f"runtimes.{tipo}[{j}]")
            except mf.ManifestoInvalido as e:
                raise CatalogoInvalido(str(e)) from None
            cat.runtimes.setdefault(tipo, []).append(Runtime(tipo, str(r.get("versao", "")), pac))
    for m in cat.pecas.values():
        for dep in m.depende:
            if dep not in cat.pecas:
                raise CatalogoInvalido(f"a peça {m.id} depende de {dep}, que não está no catálogo")
        if m.runtime == "java" and not cat.runtimes.get("java"):
            raise CatalogoInvalido(f"a peça {m.id} usa Java, mas o catálogo não traz um")
    return cat


def chaves_confiaveis(env: Mapping[str, str] | None = None) -> list[str]:
    amb = os.environ if env is None else env
    extras = [c.strip() for c in (amb.get("ALICE_CATALOGO_CHAVES") or "").split(",") if c.strip()]
    return [*CHAVES, *extras]


def conferir(conteudo: bytes, assinatura_b64: str, chaves: list[str]) -> None:
    """Levanta CatalogoInvalido se a assinatura não confere com nenhuma das chaves."""
    if not chaves:
        raise CatalogoInvalido(
            "esta Alice ainda não tem a chave pública do catálogo, então não instala peças dele "
            "(quem publica gera com: alice-catalogo chave-nova)"
        )
    try:
        assinatura = base64.b64decode(assinatura_b64.strip(), validate=True)
    except ValueError:
        raise CatalogoInvalido("a assinatura do catálogo está ilegível") from None
    for chave in chaves:
        try:
            Ed25519PublicKey.from_public_bytes(base64.b64decode(chave)).verify(assinatura, conteudo)
            return
        except (InvalidSignature, ValueError):
            continue
    raise CatalogoInvalido("a assinatura do catálogo não confere: nada dele foi usado")


def _ler_origem(origem: str) -> tuple[bytes, str]:
    if origem.startswith("https://"):
        import httpx

        def pegar(url: str) -> bytes:
            r = httpx.get(url, follow_redirects=True, timeout=30)
            r.raise_for_status()
            return r.content

        try:
            return pegar(origem), pegar(origem + ".sig").decode()
        except httpx.HTTPError as e:
            raise CatalogoInvalido(f"não consegui baixar o catálogo ({type(e).__name__})") from None
    if origem.startswith("http://"):
        raise CatalogoInvalido("o catálogo só vem por https://")
    caminho = Path(origem).expanduser()
    if caminho.is_dir():
        caminho = caminho / "catalogo.json"
    try:
        return caminho.read_bytes(), (caminho.parent / (caminho.name + ".sig")).read_text(encoding="utf-8")
    except OSError:
        raise CatalogoInvalido(f"não achei o catálogo em {caminho} (com o .sig ao lado)") from None


def carregar(
    origem: str | None = None,
    *,
    env: Mapping[str, str] | None = None,
    cache: Path | None = None,
    max_idade_s: float | None = None,
) -> Catalogo:
    """Baixa (ou lê) o catálogo, confere a assinatura e monta. Com ``cache``, guarda a cópia conferida e a usa
    enquanto for mais nova que ``max_idade_s``; se o download falhar, a última cópia conferida serve."""
    amb = os.environ if env is None else env
    origem = origem or (amb.get("ALICE_CATALOGO") or "").strip() or URL_PADRAO
    chaves = chaves_confiaveis(amb)
    cache = cache if cache is not None else pastas.cache(amb) / "catalogo"
    arq, sig = cache / "catalogo.json", cache / "catalogo.json.sig"
    origem_ok = cache / "origem"
    if (
        max_idade_s is not None
        and arq.exists()
        and time.time() - arq.stat().st_mtime < max_idade_s
        and origem_ok.exists()
        and origem_ok.read_text(encoding="utf-8") == origem
    ):
        conteudo, assinatura = arq.read_bytes(), sig.read_text(encoding="utf-8")
    else:
        try:
            conteudo, assinatura = _ler_origem(origem)
        except CatalogoInvalido:
            if not (arq.exists() and origem_ok.exists() and origem_ok.read_text(encoding="utf-8") == origem):
                raise
            conteudo, assinatura = arq.read_bytes(), sig.read_text(encoding="utf-8")
    conferir(conteudo, assinatura, chaves)
    try:
        dados = json.loads(conteudo)
    except ValueError:
        raise CatalogoInvalido("o catálogo não é um JSON válido") from None
    cat = de_dict(dados, origem)
    if origem.startswith("https://") and "file://" in conteudo.decode("utf-8", errors="replace"):
        raise CatalogoInvalido("um catálogo baixado não pode apontar para arquivos deste computador (file://)")
    cache.mkdir(parents=True, exist_ok=True)
    arq.write_bytes(conteudo)
    sig.write_text(assinatura, encoding="utf-8")
    origem_ok.write_text(origem, encoding="utf-8")
    return cat


# ------------------------------------------------------------------------------ quem publica


def montar(pasta: Path, *, agora: datetime | None = None) -> bytes:
    """Junta ``pecas/*/peca.json``, ``conectores/*/conector.json`` e ``runtimes.json`` num catálogo, confere tudo
    e devolve os bytes exatos que são assinados."""
    pecas = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(pasta.glob("pecas/*/peca.json"))]
    conectores = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(pasta.glob("conectores/*/conector.json"))]
    rt = pasta / "runtimes.json"
    runtimes = json.loads(rt.read_text(encoding="utf-8")) if rt.exists() else {}
    quando = (agora or datetime.now(UTC)).strftime("%Y-%m-%dT%H:%M:%SZ")
    dados = {"formato": FORMATO, "gerado_em": quando, "pecas": pecas, "conectores": conectores, "runtimes": runtimes}
    de_dict(dados)  # nada inválido é assinado
    return (json.dumps(dados, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode()


def assinar(conteudo: bytes, privada_b64: str) -> str:
    chave = Ed25519PrivateKey.from_private_bytes(base64.b64decode(privada_b64.strip()))
    return base64.b64encode(chave.sign(conteudo)).decode() + "\n"


def publica_de(privada_b64: str) -> str:
    chave = Ed25519PrivateKey.from_private_bytes(base64.b64decode(privada_b64.strip()))
    return base64.b64encode(chave.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)).decode()


def chave_nova() -> tuple[str, str]:
    """(privada, pública) em base64."""
    k = Ed25519PrivateKey.generate()
    priv = base64.b64encode(k.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())).decode()
    return priv, publica_de(priv)


def _sem_data(conteudo: bytes) -> dict:
    try:
        d = json.loads(conteudo)
    except ValueError:
        return {}
    d.pop("gerado_em", None)
    return d


def main(argv: list[str] | None = None) -> None:
    """``alice-catalogo``: para quem publica o catálogo (repositório alice-conectores)."""
    import argparse
    import sys

    ap = argparse.ArgumentParser(prog="alice-catalogo", description="Monta, assina e confere o catálogo da Alice.")
    sub = ap.add_subparsers(dest="comando", required=True)
    cn = sub.add_parser("chave-nova", help="gera o par de chaves; a privada vai para um arquivo só seu")
    cn.add_argument("arquivo", type=Path, help="onde guardar a chave privada (nunca no repositório)")
    m = sub.add_parser("montar", help="junta pecas/ e conectores/ em catalogo.json e assina")
    m.add_argument("pasta", type=Path)
    m.add_argument("--chave", type=Path, help="arquivo da chave privada (ou ALICE_CATALOGO_CHAVE_PRIVADA)")
    c = sub.add_parser("conferir", help="confere a assinatura e o conteúdo de um catálogo")
    c.add_argument("origem")
    a = ap.parse_args(argv)
    if a.comando == "chave-nova":
        if a.arquivo.exists():
            sys.exit(f"{a.arquivo} já existe; não sobrescrevo uma chave")
        priv, pub = chave_nova()
        arquivos.gravar_privado(a.arquivo, priv + "\n", exclusivo=True)
        print(f"Chave privada em {a.arquivo} (só o seu usuário lê). Guarde uma cópia num lugar seguro.")
        print(f"Chave pública, para pôr em alice_pecas.catalogo.CHAVES:\n{pub}")
    elif a.comando == "montar":
        priv = (os.environ.get("ALICE_CATALOGO_CHAVE_PRIVADA") or "").strip()
        if a.chave:
            priv = arquivos.ler_privado(a.chave, nome="a chave do catálogo").strip()
        conteudo = montar(a.pasta)
        atual = a.pasta / "catalogo.json"
        if atual.exists() and _sem_data(atual.read_bytes()) == _sem_data(conteudo):
            conteudo = atual.read_bytes()  # nada mudou além da data: o arquivo (e a assinatura) ficam como estão
        atual.write_bytes(conteudo)
        if priv:
            (a.pasta / "catalogo.json.sig").write_text(assinar(conteudo, priv), encoding="utf-8")
            print(f"catalogo.json montado e assinado (chave pública {publica_de(priv)})")
        else:
            print("catalogo.json montado e conferido, sem assinar (falta a chave privada)")
    else:
        try:
            cat = carregar(a.origem)
        except CatalogoInvalido as e:
            sys.exit(f"Catálogo recusado: {e}")
        print(f"Catálogo de {cat.gerado_em} confere: {len(cat.pecas)} peças, {len(cat.conectores)} conectores")
