"""Telas conferidas (etapa 7c): manifesto assinado do build web, conferido pelo relay antes de servir."""

from __future__ import annotations

import base64
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from alice import telas
from alice.telas import assinar, chave_nova
from alice_pecas.catalogo import assinar as assinar_catalogo


def _build(pasta: Path) -> Path:
    (pasta / "_expo" / "static" / "js").mkdir(parents=True)
    (pasta / "index.html").write_text("<!doctype html><script src='/_expo/static/js/app-1a2b.js'></script>")
    (pasta / "_expo" / "static" / "js" / "app-1a2b.js").write_text("console.log('alice')")
    return pasta


def _assinado(pasta: Path) -> tuple[Path, str]:
    priv, pub = chave_nova()
    conteudo = telas.montar(_build(pasta), versao="0.9.3", commit="e3e5626")
    (pasta / telas.MANIFESTO).write_bytes(conteudo)
    (pasta / telas.ASSINATURA).write_text(assinar(conteudo, priv))
    return pasta, pub


def test_build_assinado_confere(tmp_path):
    pasta, pub = _assinado(tmp_path / "dist")
    m = telas.conferir(pasta, [pub])
    assert m.versao == "0.9.3" and set(m.arquivos) == {"index.html", "_expo/static/js/app-1a2b.js"}


@pytest.mark.parametrize(
    "mexer",
    [
        lambda p: (p / "_expo/static/js/app-1a2b.js").write_text("fetch('https://ladrao.example')"),
        lambda p: (p / "extra.js").write_text("x"),
        lambda p: (p / "index.html").unlink(),
        lambda p: (p / telas.ASSINATURA).unlink(),
        lambda p: (p / telas.MANIFESTO).write_text((p / telas.MANIFESTO).read_text().replace("0.9.3", "0.9.4")),
    ],
    ids=["arquivo-trocado", "arquivo-a-mais", "arquivo-faltando", "sem-assinatura", "manifesto-mexido"],
)
def test_qualquer_mudanca_nao_confere(tmp_path, mexer):
    pasta, pub = _assinado(tmp_path / "dist")
    mexer(pasta)
    with pytest.raises(telas.TelasNaoConferem) as e:
        telas.conferir(pasta, [pub])
    if "trocado" in str(e.value) or "não bate" in str(e.value):
        assert e.value.esperado and e.value.recebido and e.value.esperado != e.value.recebido


def test_chaves_do_catalogo_e_das_telas_sao_do_mesmo_formato():
    priv, pub = chave_nova()
    assert assinar(b"x", priv) == assinar_catalogo(b"x", priv)


def test_chave_oficial_das_telas_e_uma_chave_ed25519_e_a_mesma_do_app():
    assert telas.CHAVES
    for c in telas.CHAVES:
        assert len(base64.b64decode(c, validate=True)) == 32
        assert c in (Path(__file__).parents[1] / "desktop" / "src" / "main" / "chaves.ts").read_text(encoding="utf-8")


def test_outra_chave_nao_confere_e_sem_chave_tambem_nao(tmp_path):
    pasta, _ = _assinado(tmp_path / "dist")
    with pytest.raises(telas.TelasNaoConferem):
        telas.conferir(pasta, [chave_nova()[1]])
    with pytest.raises(telas.TelasNaoConferem, match="ainda não tem a chave"):
        telas.conferir(pasta, [])


def test_manifesto_nao_aceita_caminho_que_sai_da_pasta(tmp_path):
    for ruim in ("../fora.js", "/etc/passwd", "a/../../b", "C:\\x", "a\\b"):
        assert not telas.caminho_seguro(ruim)
    conteudo = json.dumps({"formato": 1, "arquivos": {"../x": {"sha256": "0" * 64, "bytes": 1}}}).encode()
    with pytest.raises(telas.TelasNaoConferem):
        telas.ler_manifesto(conteudo)


def test_cli_montar_assina_com_a_chave_do_ambiente(tmp_path, monkeypatch, capsys):
    priv, pub = chave_nova()
    dist = _build(tmp_path / "dist")
    monkeypatch.setenv("ALICE_TELAS_CHAVE_PRIVADA", priv)
    assert telas.main(["montar", str(dist), "--versao", "1.0.0", "--commit", "abc"]) == 0
    assert telas.main(["conferir", str(dist), "--chave", pub]) == 0
    (dist / "index.html").write_text("trocado")
    assert telas.main(["conferir", str(dist), "--chave", pub]) == 1
    assert "esperado" in capsys.readouterr().err


def test_relay_so_serve_telas_que_conferem(tmp_path):
    from alice_relay.app import criar_app
    from alice_relay.banco import Banco
    from alice_relay.config import Config

    pasta, pub = _assinado(tmp_path / "dist")
    cfg = Config(banco=str(tmp_path / "relay.db"), telas=str(pasta), telas_chaves=[pub])
    with TestClient(criar_app(cfg, Banco(cfg.banco))) as c:
        assert c.get("/telas/manifesto.json").status_code == 200
        assert c.get("/telas/manifesto.json.sig").status_code == 200
        r = c.get("/telas/_expo/static/js/app-1a2b.js")
        assert r.status_code == 200 and "immutable" in r.headers["cache-control"]
        assert c.get("/telas/index.html").headers["cache-control"] == "no-cache"
        assert c.get("/telas/nao-listado.js").status_code == 404
        assert c.get("/telas/../relay.db").status_code == 404
        (pasta / "index.html").write_text("trocado no servidor")
        (pasta / telas.MANIFESTO).write_bytes((pasta / telas.MANIFESTO).read_bytes() + b" ")  # pasta trocada
        assert c.get("/telas/index.html").status_code == 503
