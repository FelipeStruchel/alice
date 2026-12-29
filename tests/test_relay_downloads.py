"""Os instaladores do app de PC em /download/ e o que a página inicial e a /baixar dizem deles."""

import hashlib
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from alice_relay import downloads
from alice_relay.app import criar_app
from alice_relay.banco import Banco
from alice_relay.config import Config
from alice_relay.push import PushFalso

RAIZ = Path(__file__).resolve().parents[1]
SITE = RAIZ / "site"
SCRIPT = RAIZ / "deploy" / "relay" / "atualizar-downloads.sh"

# Como o electron-builder escreve os latest*.yml (iguais aos do release pc-v0.1.0, com outros tamanhos).
WINDOWS = """version: 1.2.3
files:
  - url: Alice-Setup-1.2.3.exe
    sha512: b2v8OBEPViExHpfA+9JcZfed8UEMV5N8wgf0zmDBDfnU3oyUxHCQxvH4dv3mzUrWjQjxbnNc07+X3eNNpBpB4Q==
    size: 1400000
path: Alice-Setup-1.2.3.exe
sha512: b2v8OBEPViExHpfA+9JcZfed8UEMV5N8wgf0zmDBDfnU3oyUxHCQxvH4dv3mzUrWjQjxbnNc07+X3eNNpBpB4Q==
releaseDate: '2027-01-02T01:35:00.653Z'
"""
MAC = """version: 1.2.3
files:
  - url: Alice-1.2.3-arm64-mac.zip
    sha512: TWz0M00X4k57TOoWoRywre==
    size: 1000000
  - url: Alice-1.2.3-arm64.dmg
    sha512: rcQ0nAGI1FGtUZN+GZG3UF==
    size: 2600000
path: Alice-1.2.3-arm64-mac.zip
sha512: TWz0M00X4k57TOoWoRywre==
releaseDate: '2027-01-02T12:07:56.413Z'
"""
LINUX = """version: 1.2.3
files:
  - url: Alice-1.2.3.AppImage
    sha512: SR8Y9VhVp4ybcBujqaDH27==
    size: 3000000
    blockMapSize: 134060
path: Alice-1.2.3.AppImage
sha512: SR8Y9VhVp4ybcBujqaDH27==
releaseDate: '2027-01-02T11:33:59.287Z'
"""
ARQUIVOS = {
    "latest.yml": WINDOWS.encode(),
    "latest-mac.yml": MAC.encode(),
    "latest-linux.yml": LINUX.encode(),
    "Alice-Setup-1.2.3.exe": b"w" * 1_400_000,
    "Alice-Setup-1.2.3.exe.blockmap": b"mapa",
    "Alice-1.2.3-arm64-mac.zip": b"z" * 1_000_000,
    "Alice-1.2.3-arm64.dmg": b"m" * 2_600_000,
    "Alice-1.2.3.AppImage": b"l" * 3_000_000,
}


def _pasta(raiz: Path, *fora: str) -> Path:
    pasta = raiz / "downloads"
    pasta.mkdir()
    for nome, dados in ARQUIVOS.items():
        if nome not in fora:
            (pasta / nome).write_bytes(dados)
    return pasta


@pytest.fixture
def abrir(tmp_path):
    bancos = []

    def abrir(downloads: Path | str = "", site: Path = SITE) -> TestClient:
        c = Config(banco=str(tmp_path / f"relay{len(bancos)}.db"), site=str(site), downloads=str(downloads))
        bancos.append(Banco(c.banco))
        return TestClient(criar_app(c, bancos[-1], PushFalso()))

    yield abrir
    for b in bancos:
        b.fechar()


def _visivel(html: str) -> str:
    """O texto que a pessoa vê sem JavaScript: sem os <template>."""
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", re.sub(r"<template.*?</template>", "", html, flags=re.S)))


def test_le_versao_arquivo_tamanho_e_data_dos_latest(tmp_path):
    achados = downloads.instaladores(_pasta(tmp_path))
    assert list(achados) == ["windows", "mac", "linux"]
    w, m, x = achados.values()
    assert (w.versao, w.arquivo, w.tamanho) == ("1.2.3", "Alice-Setup-1.2.3.exe", "1 MB")
    assert (m.arquivo, m.tamanho) == ("Alice-1.2.3-arm64.dmg", "3 MB")  # o dmg, não o zip da atualização
    assert x.arquivo == "Alice-1.2.3.AppImage"
    assert w.data == "1º de janeiro de 2027"  # 01:35 em UTC ainda é dia 1º no Brasil
    assert m.data == "2 de janeiro de 2027"


@pytest.mark.parametrize(
    "estrago",
    [
        lambda p: (p / "Alice-Setup-1.2.3.exe").unlink(),
        lambda p: (p / "Alice-Setup-1.2.3.exe").write_bytes(b"pela metade"),
        lambda p: (p / "latest.yml").unlink(),
        lambda p: (p / "latest.yml").write_text("", encoding="utf-8"),
        lambda p: (p / "latest.yml").write_text(WINDOWS.replace("releaseDate: '2027", "releaseDate: 'x"), "utf-8"),
        lambda p: (p / "latest.yml").write_text(WINDOWS.replace("url: Alice", "url: ../Alice"), "utf-8"),
        lambda p: (p / "latest.yml").write_text(WINDOWS.replace("version: 1.2.3", "version: <b>1"), "utf-8"),
        lambda p: (p / "latest.yml").write_bytes(b"\xff\xfe\x00"),
    ],
)
def test_sistema_sem_o_instalador_inteiro_nao_conta_como_publicado(tmp_path, estrago):
    pasta = _pasta(tmp_path)
    estrago(pasta)
    assert list(downloads.instaladores(pasta)) == ["mac", "linux"]


def test_paginas_com_os_tres_instaladores(tmp_path, abrir):
    cliente = abrir(_pasta(tmp_path))
    inicio, baixar = cliente.get("/").text, cliente.get("/baixar").text
    for pagina in (inicio, baixar):
        assert "{{" not in pagina and "<!--[" not in pagina
        assert "Em teste. Código aberto." in pagina and "ainda não saiu" not in pagina.lower()
    assert "Tem instalador para Windows, para Mac com chip Apple e para Linux." in _visivel(inicio)
    visivel = _visivel(baixar)
    assert "Os três instaladores estão logo abaixo." in visivel
    assert "Versão 1.2.3, de 1º de janeiro de 2027, com 1 MB." in visivel
    assert "Abra o arquivo Alice-Setup-1.2.3.exe" in visivel
    # sem JavaScript, os botões da lista são links de verdade para os arquivos
    fora = re.sub(r"<template.*?</template>", "", baixar, flags=re.S)
    assert set(re.findall(r'href="/download/([^"]+)"', fora)) == {
        "Alice-Setup-1.2.3.exe",
        "Alice-1.2.3-arm64.dmg",
        "Alice-1.2.3.AppImage",
    }
    modelos = set(re.findall(r'<template data-para="([^"]+)"', inicio))
    assert modelos == {"windows", "mac", "mac-sem-chip", "linux", "sem", "celular"}
    assert set(re.findall(r'<template data-para="([^"]+)"', baixar)) == modelos | {
        "comecou-windows",
        "comecou-mac",
        "comecou-linux",
    }


def test_antes_da_primeira_versao(tmp_path, abrir):
    (tmp_path / "vazia").mkdir()
    for pasta in ("", tmp_path / "vazia", tmp_path / "nao-existe"):
        cliente = abrir(pasta)
        inicio, baixar = cliente.get("/").text, cliente.get("/baixar").text
        for pagina in (inicio, baixar):
            assert "O instalador ainda não saiu" in pagina and "Em construção. Código aberto." in pagina
            assert "<template" not in pagina and "/download/" not in pagina and "{{" not in pagina
        assert "Todos os instaladores" not in baixar


def test_um_sistema_ainda_sem_versao(tmp_path, abrir):
    cliente = abrir(_pasta(tmp_path, "latest-linux.yml"))
    baixar = cliente.get("/baixar").text
    assert _visivel(baixar).count("Ainda não saiu") == 1
    assert "Quando sair, o botão aparece aqui." in baixar and "AppImage</p>" not in baixar
    assert 'data-para="linux"' not in baixar and "comecou-linux" not in baixar and "Os três" not in baixar
    assert "Tem instalador para Windows e para Mac com chip Apple." in _visivel(cliente.get("/").text)


def test_versao_nova_aparece_sem_reiniciar_o_relay(tmp_path, abrir):
    pasta = _pasta(tmp_path, "latest.yml")
    cliente = abrir(pasta)
    assert "Ainda não saiu" in cliente.get("/baixar").text
    (pasta / "latest.yml").write_text(WINDOWS, encoding="utf-8")
    assert "Ainda não saiu" not in cliente.get("/baixar").text


def test_download_entrega_os_arquivos_do_release_e_so_eles(tmp_path, abrir):
    pasta = _pasta(tmp_path)
    (pasta / "anotacoes.txt").write_text("privado", encoding="utf-8")
    (pasta / ".novo.abc").mkdir()
    (pasta / ".novo.abc" / "latest.yml").write_text("x", encoding="utf-8")
    (tmp_path / "segredo.txt").write_text("segredo", encoding="utf-8")
    cliente = abrir(pasta)

    exe = cliente.get("/download/Alice-Setup-1.2.3.exe")
    assert exe.status_code == 200 and exe.content == ARQUIVOS["Alice-Setup-1.2.3.exe"]
    assert exe.headers["content-disposition"] == 'attachment; filename="Alice-Setup-1.2.3.exe"'
    assert "immutable" in exe.headers["cache-control"] and exe.headers["x-content-type-options"] == "nosniff"
    latest = cliente.get("/download/latest-mac.yml")
    assert latest.text == MAC and latest.headers["cache-control"] == "no-cache"
    assert cliente.head("/download/Alice-1.2.3.AppImage").headers["content-length"] == "3000000"
    assert cliente.get("/download/Alice-Setup-1.2.3.exe.blockmap").status_code == 200

    for nome in (
        "anotacoes.txt",
        "",
        ".novo.abc/latest.yml",
        "../segredo.txt",
        "%2e%2e/segredo.txt",
        "Alice-9.9.9.exe",
    ):
        assert cliente.get(f"/download/{nome}").status_code == 404, nome


def test_download_em_pedacos_para_a_atualizacao_por_diferenca(tmp_path, abrir):
    cliente = abrir(_pasta(tmp_path))
    um = cliente.get("/download/Alice-1.2.3.AppImage", headers={"Range": "bytes=10-19"})
    assert um.status_code == 206 and um.content == b"l" * 10
    varios = cliente.get("/download/Alice-1.2.3.AppImage", headers={"Range": "bytes=0-9, 100-109"})
    assert varios.status_code == 206 and "multipart/byteranges" in varios.headers["content-type"]


def test_sem_downloads_configurado_e_404(abrir):
    cliente = abrir()
    assert cliente.get("/download/latest.yml").status_code == 404


def test_pasta_propria_de_paginas_sem_baixar_continua_subindo(tmp_path, abrir):
    site = tmp_path / "site"
    (site / "arquivos").mkdir(parents=True)
    for nome in ("index.html", "privacidade.html", "termos.html"):
        (site / nome).write_text("<p>Minha {{marca}}</p>", encoding="utf-8")
    cliente = abrir(site=site)
    assert cliente.get("/").text == "<p>Minha {{marca}}</p>"
    assert cliente.get("/baixar").status_code == 404


def test_composes_levam_a_pasta_so_para_leitura():
    for nome in ("compose.yaml", "compose.so-relay.yaml", "compose.rede-caddy-docker.yaml"):
        texto = (RAIZ / "deploy" / "relay" / nome).read_text(encoding="utf-8")
        assert "- ${ALICE_DOWNLOADS:-./downloads}:/srv/alice-downloads:ro" in texto, nome


# --- atualizar-downloads.sh ---------------------------------------------------------------------------------

com_script = pytest.mark.skipif(
    os.name == "nt" or not all(shutil.which(c) for c in ("sh", "curl", "sha256sum")),
    reason="o script é da VPS (sh, curl e sha256sum)",
)


def _release(raiz: Path, troca: dict[str, bytes] | None = None, mais: str = "") -> Path:
    pasta = raiz / "releases" / "pc-v1.2.3"
    pasta.mkdir(parents=True)
    somas = "".join(f"{hashlib.sha256(d).hexdigest()}  {n}\n" for n, d in ARQUIVOS.items())
    (pasta / "SHA256SUMS.txt").write_text(somas + mais, encoding="utf-8")
    for nome, dados in (ARQUIVOS | (troca or {})).items():
        (pasta / nome).write_bytes(dados)
    return raiz / "releases"


def _copiar(releases: Path, destino: Path) -> subprocess.CompletedProcess:
    return subprocess.run(  # noqa: S603 (o script do repositório, com argumentos do teste)
        ["sh", str(SCRIPT), str(destino), "1.2.3"],  # noqa: S607
        env={**os.environ, "ALICE_RELEASES": releases.as_uri()},
        capture_output=True,
        text=True,
        timeout=60,
    )


@com_script
def test_script_copia_o_release_e_guarda_a_versao_de_antes(tmp_path):
    destino = tmp_path / "vps"
    destino.mkdir()
    (destino / "Alice-Setup-1.2.2.exe").write_bytes(b"antiga")
    r = _copiar(_release(tmp_path), destino)
    assert r.returncode == 0, r.stderr
    assert "app de PC 1.2.3 no ar" in r.stdout
    assert sorted(p.name for p in destino.iterdir()) == sorted([*ARQUIVOS, "SHA256SUMS.txt", "Alice-Setup-1.2.2.exe"])
    assert list(downloads.instaladores(destino)) == ["windows", "mac", "linux"]
    assert (destino / "latest.yml").stat().st_mode & 0o777 == 0o644


@com_script
@pytest.mark.parametrize(
    ("release", "erro"),
    [
        ({"troca": {"Alice-1.2.3.AppImage": b"trocado"}}, "não confere"),
        ({"mais": "0" * 64 + "  ../fora\n"}, "nome estranho"),
        ({"mais": "0" * 64 + "  outro.sh\n"}, "não é do app"),
    ],
)
def test_script_nao_mexe_em_nada_se_o_release_nao_confere(tmp_path, release, erro):
    destino = tmp_path / "vps"
    destino.mkdir()
    (destino / "latest.yml").write_text("a de antes", encoding="utf-8")
    r = _copiar(_release(tmp_path, **release), destino)
    assert r.returncode != 0 and erro in r.stderr
    assert [p.name for p in destino.iterdir()] == ["latest.yml"]
    assert (destino / "latest.yml").read_text(encoding="utf-8") == "a de antes"
