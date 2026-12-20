"""Os programas portáteis da Alice em ~/.alice/runtimes: versão fixa, hash conferido e nada fora da pasta."""

import hashlib
import io
import sys
import tarfile
import zipfile
from pathlib import Path

import pytest

from alice_lancador import runtimes


def _tar(caminho: Path, membros: dict[str, bytes], link: tuple[str, str] | None = None) -> None:
    with tarfile.open(caminho, "w:gz") as t:
        for nome, dados in membros.items():
            info = tarfile.TarInfo(nome)
            info.size = len(dados)
            info.mode = 0o755
            t.addfile(info, io.BytesIO(dados))
        if link:
            info = tarfile.TarInfo(link[0])
            info.type = tarfile.SYMTYPE
            info.linkname = link[1]
            t.addfile(info)


def _node_falso(tmp_path: Path, monkeypatch) -> Path:
    """Um pacote no formato do Node para a plataforma atual, servido por um _baixar de mentira."""
    plat = runtimes.plataforma()
    raiz = f"node-v{runtimes.NODE_VERSAO}-{plat}"
    pacote = tmp_path / ("node.zip" if plat.startswith("win") else "node.tar.gz")
    if plat.startswith("win"):
        with zipfile.ZipFile(pacote, "w") as z:
            z.writestr(f"{raiz}/node.exe", b"exe")
    else:
        _tar(pacote, {f"{raiz}/bin/node": b"#!/bin/sh\n"}, link=(f"{raiz}/bin/npm", "../lib/npm-cli.js"))
    sha = hashlib.sha256(pacote.read_bytes()).hexdigest()
    nome = runtimes.NODE[plat].arquivo
    monkeypatch.setitem(runtimes.NODE, plat, runtimes.Pacote(nome, sha))
    baixados: list[str] = []

    def baixar(url, destino, avisar):
        baixados.append(url)
        destino.write_bytes(pacote.read_bytes())

    monkeypatch.setattr(runtimes, "_baixar", baixar)
    return pacote


def test_plataforma_tem_node_fixado():
    assert runtimes.plataforma() in runtimes.NODE
    for p in runtimes.NODE.values():
        assert runtimes.NODE_VERSAO in p.arquivo and len(p.sha256) == 64


def test_instalar_node_confere_hash_e_fica_dentro_da_pasta(tmp_path, monkeypatch):
    _node_falso(tmp_path, monkeypatch)
    base = tmp_path / "casa com espaço" / ".alice"
    destino = runtimes.instalar_node(base, avisar=lambda _: None)
    assert destino == base / "runtimes" / "node" / runtimes.NODE_VERSAO
    assert runtimes.node_portatil(base) and runtimes.node(base) == str(runtimes.node_portatil(base))
    assert [p.name for p in (base / "runtimes" / "node").iterdir()] == [runtimes.NODE_VERSAO]  # sem sobra
    saida: list[str] = []
    runtimes.instalar_node(base, avisar=saida.append)
    assert "já instalado" in saida[0]


def test_hash_diferente_nao_instala_nada(tmp_path, monkeypatch):
    _node_falso(tmp_path, monkeypatch)
    plat = runtimes.plataforma()
    monkeypatch.setitem(runtimes.NODE, plat, runtimes.Pacote(runtimes.NODE[plat].arquivo, "0" * 64))
    base = tmp_path / ".alice"
    with pytest.raises(runtimes.ErroRuntime, match="não confere"):
        runtimes.instalar_node(base, avisar=lambda _: None)
    assert runtimes.node_portatil(base) is None
    assert list((base / "runtimes" / "node").iterdir()) == []


@pytest.mark.parametrize(
    ("membros", "link"),
    [
        ({"../fora": b"x"}, None),
        ({"/etc/fora": b"x"}, None),
        ({"ok/arquivo": b"x"}, ("ok/link", "../../fora")),
    ],
)
def test_pacote_com_caminho_para_fora_e_recusado(tmp_path, membros, link):
    pacote = tmp_path / "p.tar.gz"
    _tar(pacote, membros, link)
    with pytest.raises(runtimes.ErroRuntime, match="suspeito"):
        runtimes._extrair(pacote, tmp_path / "x")


def test_zip_com_caminho_para_fora_e_recusado(tmp_path):
    pacote = tmp_path / "p.zip"
    with zipfile.ZipFile(pacote, "w") as z:
        z.writestr("..\\fora.txt", b"x")
    with pytest.raises(runtimes.ErroRuntime, match="suspeito"):
        runtimes._extrair(pacote, tmp_path / "x")


def test_sem_node_portatil_usa_o_do_sistema(tmp_path, monkeypatch):
    monkeypatch.setattr(runtimes.shutil, "which", lambda nome: f"/sistema/{nome}")
    assert runtimes.node(tmp_path) == "/sistema/node"
    monkeypatch.setattr(runtimes.shutil, "which", lambda _nome: None)
    assert runtimes.node(tmp_path) is None and runtimes.npm(tmp_path) is None


def test_situacao_diz_o_que_ha(tmp_path):
    s = runtimes.situacao(tmp_path)
    assert s["python"]["usando"] == sys.executable and s["node"]["versao_fixa"] == runtimes.NODE_VERSAO


def test_versao_do_node_e_a_mesma_no_repositorio_no_ci_e_no_portatil():
    """Uma versão só: a que a Alice traz em ~/.alice, a do .nvmrc (o CI e o nvm usam) e a do .node-version."""
    import json

    raiz = Path(__file__).resolve().parents[1]
    assert (raiz / ".nvmrc").read_text(encoding="utf-8").strip() == runtimes.NODE_VERSAO
    assert (raiz / ".node-version").read_text(encoding="utf-8").strip() == runtimes.NODE_VERSAO
    for pasta in ("cliente", "whatsapp"):
        pacote = json.loads((raiz / pasta / "package.json").read_text(encoding="utf-8"))
        assert pacote["engines"]["node"] == runtimes.NODE_FAIXA, pasta
    for wf in (raiz / ".github" / "workflows").glob("*.yml"):
        assert 'node-version: "' not in wf.read_text(encoding="utf-8"), f"{wf.name}: use node-version-file: .nvmrc"


@pytest.mark.parametrize(
    ("versao", "aceito"),
    [
        ((24, 24, 0), True),
        ((24, 3, 0), True),
        ((24, 2, 9), False),
        ((25, 6, 1), False),
        ((23, 1, 0), False),
        ((22, 18, 0), True),
        ((22, 12, 0), False),
        ((26, 0, 0), True),
        ((20, 19, 0), False),
    ],
)
def test_faixa_do_node(versao, aceito):
    assert runtimes.node_aceito(versao) is aceito


def test_aviso_quando_o_node_do_sistema_esta_fora_da_faixa(tmp_path, monkeypatch):
    monkeypatch.setattr(runtimes.shutil, "which", lambda _nome: "/sistema/node")
    monkeypatch.setattr(runtimes, "versao_node", lambda _exe: (25, 6, 1))
    aviso = runtimes.aviso_node(tmp_path)
    assert aviso and "25.6.1" in aviso and "alice runtimes instalar" in aviso
    monkeypatch.setattr(runtimes, "versao_node", lambda _exe: (24, 24, 0))
    assert runtimes.aviso_node(tmp_path) is None
