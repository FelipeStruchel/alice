"""scripts/conferir_catalogo.py: o núcleo só é publicado se o catálogo que ele lê estiver no ar e servir nele."""

import importlib.util
import json
from pathlib import Path

import pytest

from alice_pecas import catalogo

RAIZ = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("conferir_catalogo", RAIZ / "scripts" / "conferir_catalogo.py")
modulo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(modulo)


def _publicar(pasta, ids=modulo.PRECISA, minima="0.1.0"):
    pecas = [
        {
            "id": i,
            "titulo": i,
            "versao": "1.0.0",
            "contrato": f"alice.{i}/1",
            "fonte": "teste",
            "pacotes": [{"plataforma": "todas", "url": "https://exemplo.test/p.tar.gz", "sha256": "0" * 64}],
            "runtime": {"tipo": "node", "versao": "24"},
            "portas": {"porta": 8765},
            "execucao": {"comando": ["{node}", "x.js"]},
            "saude": {"http": "/saude"},
            "alice_minima": minima,
        }
        for i in ids
    ]
    conteudo = json.dumps({"formato": 1, "pecas": pecas}).encode()
    priv, pub = catalogo.chave_nova()
    (pasta / "catalogo.json").write_bytes(conteudo)
    (pasta / "catalogo.json.sig").write_text(catalogo.assinar(conteudo, priv), encoding="utf-8")
    return {"ALICE_CATALOGO_CHAVES": pub}


def test_catalogo_no_ar_passa(tmp_path):
    env = _publicar(tmp_path)
    assert modulo.conferir(str(tmp_path), env) == ""


@pytest.mark.parametrize(
    ("ids", "minima", "motivo"),
    [(("busca", "grafo", "navegador"), "0.1.0", "whatsapp"), (modulo.PRECISA, "99.0.0", "99.0.0")],
)
def test_peca_que_falta_ou_pede_alice_mais_nova(tmp_path, ids, minima, motivo):
    env = _publicar(tmp_path, ids, minima)
    assert motivo in modulo.conferir(str(tmp_path), env)


def test_fora_do_ar_ou_com_outra_chave(tmp_path):
    assert "não achei o catálogo" in modulo.conferir(str(tmp_path))
    _publicar(tmp_path)
    assert "não confere" in modulo.conferir(str(tmp_path), {})  # a chave descartável não é a oficial


def test_o_endereco_oficial_nao_e_a_main_protegida():
    """A main do alice-conectores só recebe PR: o CI de lá publica o catálogo no branch ``catalogo``."""
    assert catalogo.URL_PADRAO.endswith("/alice-conectores/catalogo/catalogo.json")
