"""Os programas que a Alice traz consigo, portáteis, dentro de ``~/.alice/runtimes``.

Nada vai para o resto do sistema e nada pede administrador. Cada versão é fixa e cada download é conferido pelo
hash antes de abrir:

- **uv** e **Python**: o instalador (``instalar/instalar.sh`` ou ``instalar.ps1``) baixa o uv e, com ele, o Python
  que roda o núcleo, em ``runtimes/uv`` e ``runtimes/python``.
- **Node**: para o worker do WhatsApp e o navegador da Alice, instalado aqui (``alice runtimes instalar``) em
  ``runtimes/node/<versão>``.
- **Java**: vem com a peça do grafo, na etapa 7b.

Quem desenvolve ainda pode usar o Node do sistema: sem o portátil, a Alice usa o que estiver no PATH.
"""

from __future__ import annotations

import hashlib
import json
import platform
import posixpath
import shutil
import sys
import tarfile
import tempfile
import zipfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

from alice_sistema import pastas

WINDOWS = sys.platform == "win32"


@dataclass(frozen=True)
class Pacote:
    arquivo: str
    sha256: str


# https://nodejs.org/dist/v24.24.0/SHASUMS256.txt (LTS "Krypton", 2026-12-07). A mesma versão está em .nvmrc e
# .node-version na raiz do repositório (o CI usa ela) e o teste confere que as três batem.
NODE_VERSAO = "24.24.0"
# As versões que o app (Expo, React Native, Metro, Vitest), o WhatsApp e o navegador aceitam: as LTS pares.
# As ímpares (23, 25) não são LTS e o npm reclama delas. Igual ao "engines" de cliente/ e whatsapp/.
NODE_FAIXA = "^22.18.0 || ^24.3.0 || >=26.0.0"
NODE_URL = "https://nodejs.org/dist/v{versao}/{arquivo}"
NODE: dict[str, Pacote] = {
    "linux-x64": Pacote(
        "node-v24.24.0-linux-x64.tar.gz", "dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937"
    ),
    "linux-arm64": Pacote(
        "node-v24.24.0-linux-arm64.tar.gz", "b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8"
    ),
    "darwin-x64": Pacote(
        "node-v24.24.0-darwin-x64.tar.gz", "584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272"
    ),
    "darwin-arm64": Pacote(
        "node-v24.24.0-darwin-arm64.tar.gz", "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14"
    ),
    "win-x64": Pacote("node-v24.24.0-win-x64.zip", "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"),
    "win-arm64": Pacote(
        "node-v24.24.0-win-arm64.zip", "e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f"
    ),
}


class ErroRuntime(RuntimeError):
    pass


def plataforma() -> str:
    """linux-x64, linux-arm64, darwin-x64, darwin-arm64, win-x64 ou win-arm64 (os nomes do Node)."""
    sistema = {"win32": "win", "darwin": "darwin"}.get(
        sys.platform, "linux" if sys.platform.startswith("linux") else ""
    )
    maquina = platform.machine().lower()
    arq = {"x86_64": "x64", "amd64": "x64", "aarch64": "arm64", "arm64": "arm64"}.get(maquina, "")
    if not sistema or not arq:
        raise ErroRuntime(f"sistema não suportado: {sys.platform} {maquina}")
    return f"{sistema}-{arq}"


def pasta_node(base: Path | None = None) -> Path:
    return (base or pastas.base()) / "runtimes" / "node" / NODE_VERSAO


def _bin_node(pasta: Path) -> Path:
    return pasta / "node.exe" if WINDOWS else pasta / "bin" / "node"


def node_portatil(base: Path | None = None) -> Path | None:
    exe = _bin_node(pasta_node(base))
    return exe if exe.is_file() else None


def node(base: Path | None = None) -> str | None:
    """O Node que a Alice usa: o portátil, se instalado; senão o do sistema (quem desenvolve); senão None."""
    portatil = node_portatil(base)
    if portatil:
        return str(portatil)
    return shutil.which("node")


def npm(base: Path | None = None) -> list[str] | None:
    """Como chamar o npm do mesmo Node (pelo node, para funcionar igual nos três sistemas)."""
    pasta = pasta_node(base)
    cli = pasta / ("node_modules" if WINDOWS else "lib/node_modules") / "npm" / "bin" / "npm-cli.js"
    portatil = node_portatil(base)
    if portatil and cli.is_file():
        return [str(portatil), str(cli)]
    sistema = shutil.which("npm")
    return [sistema] if sistema else None


def versao_node(exe: str) -> tuple[int, int, int] | None:
    """A versão de um Node (``node --version``), ou None se não deu para perguntar."""
    import subprocess

    try:
        r = subprocess.run([exe, "--version"], capture_output=True, text=True, timeout=15, check=False)  # noqa: S603
    except (OSError, subprocess.SubprocessError):
        return None
    partes = r.stdout.strip().lstrip("v").split(".")
    try:
        return int(partes[0]), int(partes[1]), int(partes[2])
    except (IndexError, ValueError):
        return None


def node_aceito(versao: tuple[int, int, int]) -> bool:
    """Se a versão está em NODE_FAIXA: 22.18 ou mais nova da 22, 24.3 ou mais nova da 24, ou 26 em diante."""
    maior = versao[0]
    if maior == 22:
        return versao >= (22, 18, 0)
    if maior == 24:
        return versao >= (24, 3, 0)
    return maior >= 26


def aviso_node(base: Path | None = None) -> str | None:
    """Uma frase clara quando a Alice vai usar um Node do sistema fora da faixa; None se está tudo certo."""
    if node_portatil(base):
        return None
    exe = shutil.which("node")
    if exe is None:
        return None
    v = versao_node(exe)
    if v is None or node_aceito(v):
        return None
    return (
        f"o Node deste computador é o {'.'.join(map(str, v))}, fora das versões que a Alice usa (22.18+, 24.3+ ou "
        f"26 em diante; as ímpares não são LTS). Instale o Node {NODE_VERSAO} da Alice, que fica só em "
        "~/.alice, com: alice runtimes instalar"
    )


def _sha256(arquivo: Path) -> str:
    h = hashlib.sha256()
    with arquivo.open("rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def _baixar(url: str, destino: Path, avisar: Callable[[str], None]) -> None:
    import httpx

    avisar(f"  baixando {url}")
    with httpx.stream("GET", url, follow_redirects=True, timeout=httpx.Timeout(30, read=120)) as r:
        r.raise_for_status()
        with destino.open("wb") as f:
            for bloco in r.iter_bytes(1 << 20):
                f.write(bloco)


def _seguro(nome: str) -> bool:
    """Se o caminho, depois de resolver os "..", continua dentro da pasta do pacote."""
    texto = nome.replace("\\", "/")
    if not texto or texto.startswith("/") or ":" in texto.split("/", 1)[0]:  # absoluto, ou C:\... no Windows
        return False
    normal = posixpath.normpath(texto)
    return normal != ".." and not normal.startswith("../")


def _extrair(arquivo: Path, destino: Path) -> None:
    """Abre o pacote recusando caminhos que saiam da pasta (e, no tar, links e arquivos especiais perigosos)."""
    if arquivo.name.endswith(".zip"):
        with zipfile.ZipFile(arquivo) as z:
            for nome in z.namelist():
                if not _seguro(nome):
                    raise ErroRuntime(f"caminho suspeito no pacote: {nome}")
            z.extractall(destino)  # noqa: S202 (nomes conferidos acima)
        return
    with tarfile.open(arquivo) as t:
        for m in t.getmembers():
            alvo = str(PurePosixPath(m.name).parent / m.linkname) if m.issym() else m.linkname
            if not _seguro(m.name) or ((m.issym() or m.islnk()) and not _seguro(alvo)):
                raise ErroRuntime(f"caminho suspeito no pacote: {m.name}")
            if not (m.isfile() or m.isdir() or m.issym() or m.islnk()):
                raise ErroRuntime(f"arquivo especial no pacote: {m.name}")
        if hasattr(tarfile, "data_filter"):  # Python 3.11.4 ou mais novo
            t.extractall(destino, filter="data")  # noqa: S202 (nomes e links conferidos acima)
        else:  # pragma: no cover
            t.extractall(destino)  # noqa: S202


def instalar_node(base: Path | None = None, *, avisar: Callable[[str], None] = print, origem: str = NODE_URL) -> Path:
    """Baixa o Node da versão fixa, confere o hash e instala em ``runtimes/node/<versão>``. Já instalado, não baixa."""
    destino = pasta_node(base)
    if node_portatil(base):
        avisar(f"  Node {NODE_VERSAO}: já instalado")
        return destino
    pacote = NODE.get(plataforma())
    if pacote is None:
        raise ErroRuntime(f"sem Node para {plataforma()}")
    raiz = destino.parent
    raiz.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=raiz, prefix=".baixando-") as tmp:
        arq = Path(tmp) / pacote.arquivo
        _baixar(origem.format(versao=NODE_VERSAO, arquivo=pacote.arquivo), arq, avisar)
        if _sha256(arq) != pacote.sha256:
            raise ErroRuntime(f"o download de {pacote.arquivo} não confere com o hash fixo; nada foi instalado")
        _extrair(arq, Path(tmp) / "x")
        (dentro,) = list((Path(tmp) / "x").iterdir())  # node-v<versão>-<plataforma>/
        if destino.exists():
            shutil.rmtree(destino)
        dentro.rename(destino)
    if not node_portatil(base):
        raise ErroRuntime("o Node foi aberto, mas o executável não está onde devia")
    avisar(f"  Node {NODE_VERSAO}: instalado em {destino}")
    return destino


def situacao(base: Path | None = None) -> dict[str, dict[str, str | None]]:
    """O que há em ``runtimes`` e o que a Alice está usando de cada um."""
    raiz = (base or pastas.base()) / "runtimes"
    uv = sorted((raiz / "uv").glob("*/uv*")) if (raiz / "uv").is_dir() else []
    pythons = sorted(p.name for p in (raiz / "python").iterdir() if p.is_dir()) if (raiz / "python").is_dir() else []
    n = node(base)
    return {
        "python": {
            "usando": sys.executable,
            "portatil": str(raiz / "python") if pythons else None,
            "versoes": ", ".join(pythons) or None,
        },
        "uv": {"portatil": str(uv[0]) if uv else None},
        "node": {
            "usando": n,
            "portatil": str(node_portatil(base)) if node_portatil(base) else None,
            "versao_fixa": NODE_VERSAO,
        },
    }


def mostrar(base: Path | None = None) -> None:
    print(json.dumps(situacao(base), ensure_ascii=False, indent=2))
