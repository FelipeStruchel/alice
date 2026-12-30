"""As peças pela porta de controle (Este computador): listar, atualizar, voltar, desinstalar, ficar na versão."""

from __future__ import annotations

import time

import httpx
import pytest

from alice_lancador.controle import Supervisao, servir, sobre
from alice_lancador.pecas_controle import AcaoInvalida, Pecas
from alice_pecas import catalogo as cat_mod
from alice_pecas.estado import Estado

MANI = {"id": "busca", "titulo": "Busca por sentido"}


class InstaladorFalso:
    def __init__(self, estado: Estado, novas: list[dict]):
        self.estado = estado
        self.novas = novas
        self.feitos: list[tuple[str, str]] = []

    def atualizacoes(self):
        return [n for n in self.novas if n["id"] in self.estado.instaladas()]

    def instalar(self, pid, ligar=True):
        self.feitos.append(("instalar", pid))
        with self.estado.mudar() as d:
            d["pecas"][pid]["anterior"], d["pecas"][pid]["versao"] = d["pecas"][pid]["versao"], "1.1.0"
        return d["pecas"][pid]

    def voltar(self, pid):
        self.feitos.append(("voltar", pid))
        with self.estado.mudar() as d:
            i = d["pecas"][pid]
            i["versao"], i["anterior"] = i["anterior"], i["versao"]
            return dict(i)

    def remover(self, pid):
        self.feitos.append(("remover", pid))
        with self.estado.mudar() as d:
            d["pecas"].pop(pid)


def _montar(tmp_path, *, novas=None, anterior="0.9.0"):
    est = Estado(tmp_path)
    with est.mudar() as d:
        d["pecas"]["busca"] = {"versao": "1.0.0", "anterior": anterior, "ligada": True, "variante": "placa"}
    inst = InstaladorFalso(est, novas if novas is not None else [])
    registros: list[tuple[str, str, str]] = []
    p = Pecas(
        tmp_path,
        catalogo=lambda: cat_mod.Catalogo(),
        instalador=lambda _cat: inst,
        registrar=lambda n, pe, m: registros.append((n, pe, m)),
    )
    return p, inst, registros


def _esperar(p: Pecas):
    for _ in range(100):
        if not p.trabalhando:
            return
        time.sleep(0.02)
    raise AssertionError("a ação não terminou")


def test_lista_versao_guardada_e_atualizacao_que_espera_o_sim(tmp_path):
    p, _, _ = _montar(
        tmp_path, novas=[{"id": "busca", "de": "1.0.0", "para": "1.1.0", "espera_voce": "troca o modelo"}]
    )
    (peca,) = p.listar()["pecas"]
    assert peca["versao"] == "1.0.0" and peca["anterior"] == "0.9.0" and not peca["servico_seu"]
    assert peca["atualizacao"] == {"para": "1.1.0", "espera_voce": "troca o modelo"}


def test_atualizar_voltar_e_desinstalar_religam_a_alice(tmp_path):
    p, inst, reg = _montar(tmp_path, novas=[{"id": "busca", "de": "1.0.0", "para": "1.1.0", "espera_voce": ""}])
    religou: list[int] = []
    parou: list[str] = []
    p.agir("busca", "atualizar", religar=lambda: religou.append(1))
    _esperar(p)
    assert Estado(tmp_path).info("busca")["versao"] == "1.1.0"
    p.agir("busca", "voltar", religar=lambda: religou.append(1))
    _esperar(p)
    assert Estado(tmp_path).info("busca")["versao"] == "1.0.0"
    p.agir("busca", "desinstalar", religar=lambda: religou.append(1), parar=parou.append)
    _esperar(p)
    assert Estado(tmp_path).info("busca") is None and parou == ["busca"]
    assert [f[0] for f in inst.feitos] == ["instalar", "voltar", "remover"] and len(religou) == 3
    assert any("desinstalada" in m for _, _, m in reg)


def test_ficar_na_versao_para_de_pedir_ate_sair_outra(tmp_path):
    novas = [{"id": "busca", "de": "1.0.0", "para": "1.1.0", "espera_voce": "troca o modelo"}]
    p, _, _ = _montar(tmp_path, novas=novas)
    p.agir("busca", "ficar", religar=lambda: None)
    assert p.listar()["pecas"][0]["atualizacao"] is None
    novas[0]["para"] = "1.2.0"
    assert p.listar()["pecas"][0]["atualizacao"]["para"] == "1.2.0"


def test_pedidos_que_nao_cabem(tmp_path):
    p, _, _ = _montar(tmp_path, anterior=None)
    with pytest.raises(AcaoInvalida, match="anterior"):
        p.agir("busca", "voltar", religar=lambda: None)
    with pytest.raises(AcaoInvalida, match="não está instalada"):
        p.agir("grafo", "atualizar", religar=lambda: None)
    with pytest.raises(AcaoInvalida, match="atualização"):
        p.agir("busca", "ficar", religar=lambda: None)
    with pytest.raises(AcaoInvalida, match="desconhecida"):
        p.agir("busca", "apagar-tudo", religar=lambda: None)


def test_erro_na_acao_fica_na_lista(tmp_path):
    p, inst, _ = _montar(tmp_path)

    def falha(_pid, ligar=True):
        raise OSError("sem espaço no disco")

    inst.instalar = falha  # type: ignore[method-assign]
    p.agir("busca", "atualizar", religar=lambda: None)
    _esperar(p)
    assert p.listar()["pecas"][0]["erro"] == "sem espaço no disco"


def test_porta_de_controle_serve_pecas_e_sobre(tmp_path):
    (tmp_path / "config.toml").write_text('[api.ambiente]\nALICE_LLM = "falso"\n', encoding="utf-8")
    sup = Supervisao(tmp_path, espera_s=0)
    p, _, _ = _montar(tmp_path)
    porta = servir(sup, tmp_path, pecas=p)
    try:
        url, cab = f"http://127.0.0.1:{porta.porta}", {"Authorization": f"Bearer {porta.token}"}
        assert httpx.get(url + "/pecas", headers=cab).json()["pecas"][0]["id"] == "busca"
        r = httpx.post(url + "/pecas/busca/ficar", headers=cab, json={})
        assert r.status_code == 409 and "atualização" in r.json()["erro"]
        assert httpx.post(url + "/pecas/busca/atualizar").status_code == 401
        r = httpx.post(url + "/pecas/atualizar_sozinha", headers=cab, json={"sim": False})
        assert r.status_code == 200 and r.json()["pecas"][0]["atualizar_sozinha"] is False
        r = httpx.post(url + "/pecas/atualizar_sozinha", headers=cab, json={"sim": True})
        assert r.json()["pecas"][0]["atualizar_sozinha"] is True
        assert httpx.get(url + "/sobre", headers=cab).json()["llm"]["nome"] == "Modelo de teste"
    finally:
        porta.servidor.shutdown()
    assert sobre(tmp_path / "nada")["llm"]["nome"] == "Claude"


def test_atualiza_sozinha_so_o_que_nao_pede_o_sim(tmp_path):
    novas = [{"id": "busca", "de": "1.0.0", "para": "1.1.0", "espera_voce": "troca o modelo"}]
    p, inst, _ = _montar(tmp_path, novas=novas)
    religou: list[int] = []
    assert p.atualizar_sozinhas(lambda: religou.append(1)) == []
    novas[0]["espera_voce"] = ""
    assert p.atualizar_sozinhas(lambda: religou.append(1)) == ["busca"]
    assert Estado(tmp_path).info("busca")["versao"] == "1.1.0" and religou == [1] and not p.trabalhando


def test_voltar_para_a_peca_da_alice(tmp_path):
    p, _, reg = _montar(tmp_path)
    est = Estado(tmp_path)
    with pytest.raises(AcaoInvalida, match="já é a peça da Alice"):
        p.agir("busca", "peca_da_alice", religar=lambda: None)
    with est.mudar() as d:
        d["pecas"]["busca"]["pasta_dev"] = str(tmp_path / "minha-busca")
    est.pasta_versao("busca", "1.0.0").mkdir(parents=True)
    religou: list[int] = []
    p.agir("busca", "peca_da_alice", religar=lambda: religou.append(1))
    _esperar(p)
    assert "pasta_dev" not in est.info("busca") and religou == [1]
    assert any("peça da Alice" in m for _, _, m in reg)
