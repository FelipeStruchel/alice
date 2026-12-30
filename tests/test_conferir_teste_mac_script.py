"""scripts/conferir_teste_mac.py: uma versão só é publicada com o teste do Mac verde no commit da tag."""

import importlib.util
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("conferir_teste_mac", RAIZ / "scripts" / "conferir_teste_mac.py")
modulo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(modulo)


def _run(id_, status="completed", conclusion=None, name=modulo.NOME):
    return {"id": id_, "name": name, "status": status, "conclusion": conclusion, "html_url": f"https://x/{id_}"}


@pytest.mark.parametrize(
    ("runs", "estado"),
    [
        ([], "esperar"),
        ([_run(1, name="pytest nativo (windows-latest)", conclusion="success")], "esperar"),
        ([_run(1, status="queued")], "esperar"),
        ([_run(1, status="in_progress")], "esperar"),
        ([_run(1, conclusion="cancelled")], "esperar"),
        ([_run(1, conclusion="success")], "ok"),
        ([_run(1, conclusion="failure")], "falhou"),
        ([_run(1, conclusion="cancelled"), _run(2, conclusion="success")], "ok"),  # rodou de novo e passou
        ([_run(2, conclusion="success"), _run(3, conclusion="failure")], "falhou"),  # vale a tentativa mais nova
    ],
)
def test_situacao(runs, estado):
    assert modulo.situacao(runs)[0] == estado


def test_falha_diz_onde(monkeypatch):
    estado, motivo = modulo.situacao([_run(7, conclusion="failure")])
    assert estado == "falhou" and "https://x/7" in motivo


def test_espera_ate_passar(monkeypatch):
    respostas = iter([[_run(1, status="queued")], [_run(1, conclusion="cancelled")], [_run(2, conclusion="success")]])
    monkeypatch.setattr(modulo, "ler", lambda *a: next(respostas))
    dormiu = []
    assert modulo.esperar("o/r", "abc", "t", dormir=dormiu.append) == ""
    assert len(dormiu) == 2


def test_para_logo_quando_falha(monkeypatch):
    monkeypatch.setattr(modulo, "ler", lambda *a: [_run(1, conclusion="failure")])
    assert "falhou" in modulo.esperar("o/r", "abc", "t", dormir=lambda s: pytest.fail("não devia esperar"))


def test_desiste_depois_do_prazo(monkeypatch):
    monkeypatch.setattr(modulo, "ler", lambda *a: [_run(1, status="queued")])
    relogio = iter([0, 30 * 60, 61 * 60])
    erro = modulo.esperar("o/r", "abc", "t", minutos=60, dormir=lambda s: None, agora=lambda: next(relogio))
    assert erro.startswith("esperei 60 minutos")


def test_erro_de_rede_espera(monkeypatch):
    chamadas = iter([OSError("caiu"), [_run(1, conclusion="success")]])

    def ler(*a):
        r = next(chamadas)
        if isinstance(r, Exception):
            raise r
        return r

    monkeypatch.setattr(modulo, "ler", ler)
    assert modulo.esperar("o/r", "abc", "t", dormir=lambda s: None) == ""
