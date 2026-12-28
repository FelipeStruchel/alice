"""Primeiros passos (D3): fechar, mostrar de novo e o nome para a primeira conversa."""

from alice import pessoa, primeiros_passos
from alice_no.proxy import validar


def test_fechar_e_mostrar_de_novo(tmp_path):
    assert primeiros_passos.dados(tmp_path) == {
        "fechada_em": None,
        "concluida_em": None,
        "ja_fechou": False,
        "nome": "",
    }
    pessoa.gravar_nome("Ana", tmp_path)
    d = primeiros_passos.fechar(True, tmp_path)
    assert d["fechada_em"] and d["nome"] == "Ana"
    assert primeiros_passos.dados(tmp_path)["fechada_em"] == d["fechada_em"]
    d = primeiros_passos.fechar(False, tmp_path)
    assert d["fechada_em"] is None and d["ja_fechou"] is True
    c = primeiros_passos.mudar(concluida=True, base=tmp_path)["concluida_em"]
    assert c and primeiros_passos.mudar(concluida=True, base=tmp_path)["concluida_em"] == c


def test_o_celular_alcanca_pelo_no():
    assert validar({"metodo": "GET", "caminho": "/api/primeiros-passos"}).caminho == "/api/primeiros-passos"
    assert validar({"metodo": "POST", "caminho": "/api/primeiros-passos", "corpo": {"fechada": True}})


def test_rota_da_api(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from alice.api import criar_app
    from alice.llm.falso import ProvedorFalso
    from alice.nucleo import Nucleo

    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    monkeypatch.setenv("ALICE_HOME", str(tmp_path))
    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    try:
        c = TestClient(criar_app(n), base_url="http://localhost:8766")
        assert c.get("/api/primeiros-passos").json()["fechada_em"] is None
        assert c.post("/api/primeiros-passos", json={"fechada": True}).json()["fechada_em"]
        assert (tmp_path / "primeiros-passos.json").exists()
    finally:
        n.fechar()
