"""Ajustes > Memória pela porta de controle: grafo, busca, chaves no cofre, medição e instalar uma peça."""

from __future__ import annotations

import time

import httpx
import pytest

from alice_lancador.controle import Supervisao, servir
from alice_lancador.memoria_controle import Memoria
from alice_lancador.pecas_controle import AcaoInvalida, Pecas
from alice_pecas import catalogo as cat_mod
from alice_pecas.estado import Estado
from alice_pecas.supervisor import Supervisor


class CofreFalso:
    def __init__(self):
        self.d: dict[str, str] = {}

    def ler(self, nome):
        return self.d.get(nome)

    def gravar(self, nome, valor, descricao, tipo="token"):
        self.d[nome] = valor


def _memoria(tmp_path, resultado="ok"):
    pecas = Pecas(tmp_path, catalogo=lambda: cat_mod.Catalogo(), instalador=lambda _c: None)
    cofre = CofreFalso()
    testados: list[tuple[str, str]] = []

    def testar(qual, chave):
        testados.append((qual, chave))
        return resultado

    return Memoria(tmp_path, pecas, cofre=cofre, testar=testar), cofre, testados


def test_padroes_do_grafo_e_sem_chave(tmp_path):
    m, _, _ = _memoria(tmp_path)
    d = m.dados()
    assert d["grafo"]["ligado"] is True and d["grafo"]["provedor"] == "gemini"
    assert (d["grafo"]["limite_mes"], d["grafo"]["limite_dia"]) == (5.0, 1.0)
    assert d["grafo"]["chave"] is False
    assert [p["id"] for p in d["grafo"]["provedores"]] == ["gemini", "deepseek", "openai"]
    assert d["busca"]["jeito"] is None and d["busca"]["peca"] is None


def test_mudar_limites_e_recusar_valor_ruim(tmp_path):
    m, _, _ = _memoria(tmp_path)
    religou = []
    g = m.mudar_grafo({"limite_mes": "7.5", "ligado": False}, lambda: religou.append(1))
    assert g["limite_mes"] == 7.5 and g["ligado"] is False and religou == [1]
    for ruim in ({"limite_dia": "abc"}, {"limite_dia": 0}, {"provedor": "outro"}, {"cor": "azul"}):
        with pytest.raises(AcaoInvalida):
            m.mudar_grafo(ruim, lambda: None)
    assert Estado(tmp_path).grafo()["limite_dia"] == 1.0


def test_chave_testa_e_so_guarda_quando_aceita(tmp_path):
    m, cofre, testados = _memoria(tmp_path)
    religou = []
    assert m.chave("gemini", " AIza-teste ", guardar=False, religar=lambda: religou.append(1)) == {"resultado": "ok"}
    assert cofre.d == {} and religou == []
    r = m.chave("gemini", "AIza-teste", guardar=True, religar=lambda: religou.append(1))
    assert r == {"resultado": "ok", "guardada": True} and cofre.d == {"chave:gemini": "AIza-teste"} and religou == [1]
    assert m.dados()["grafo"]["chave"] is True
    assert m.chave("gemini", "com espaço", guardar=True, religar=lambda: None) == {"resultado": "recusou"}
    assert testados == [("gemini", "AIza-teste"), ("gemini", "AIza-teste")]
    with pytest.raises(AcaoInvalida):
        m.chave("outra", "x", guardar=True, religar=lambda: None)


def test_chave_recusada_nao_vai_para_o_cofre(tmp_path):
    m, cofre, _ = _memoria(tmp_path, resultado="recusou")
    assert m.chave("voyage", "pa-ruim", guardar=True, religar=lambda: None) == {"resultado": "recusou"}
    assert cofre.d == {}


def test_busca_voyage_pede_aceite_e_chave(tmp_path):
    m, cofre, _ = _memoria(tmp_path)
    with pytest.raises(AcaoInvalida, match="marque"):
        m.escolher_busca("voyage", "lite", False, lambda: None)
    with pytest.raises(AcaoInvalida, match="chave"):
        m.escolher_busca("voyage", "lite", True, lambda: None)
    cofre.d["chave:voyage"] = "pa-x"
    m.escolher_busca("voyage", "padrao", True, lambda: None)
    b = Estado(tmp_path).busca()
    assert (b["jeito"], b["modelo"], b["rerank"]) == ("voyage", "voyage-4", "rerank-3")
    m.escolher_busca("palavras", None, False, lambda: None)
    assert Estado(tmp_path).busca()["jeito"] == "palavras"


PACOTE = {"plataforma": "todas", "url": "https://exemplo.test/p.tar.gz", "sha256": "0" * 64, "tamanho": 5}


def _manifesto(pid):
    return {
        "id": pid,
        "titulo": pid,
        "versao": "1.0.0",
        "contrato": f"alice.{pid}/1",
        "fonte": "teste",
        "pacotes": [PACOTE],
        "runtime": {"tipo": "python", "versao": "3.13"},
        "portas": {"porta": 8765},
        "execucao": {"comando": ["{python}", "-m", "x"]},
        "saude": {"http": "/saude"},
    }


class InstaladorFalso:
    plataforma = "linux-x64"

    def __init__(self, base):
        self.estado = Estado(base)

    def variante(self, _m, _cfg):
        return None

    def config_de(self, _m, _cfg):
        return {}

    def instalar(self, pid, config=None, ligar=True):
        with self.estado.mudar() as d:
            d["pecas"][pid] = {"versao": "1.0.0", "ligada": ligar, "manifesto": _manifesto(pid)}
        return d["pecas"][pid]


def _primeira_instalacao(tmp_path, catalogo):
    pecas = Pecas(tmp_path, catalogo=catalogo, instalador=lambda _c: InstaladorFalso(tmp_path))
    return Memoria(tmp_path, pecas, cofre=CofreFalso())


def test_primeira_instalacao_escolhe_a_busca_neste_pc_antes_de_a_peca_chegar(tmp_path):
    """O app grava a escolha e depois baixa. Recusar a escolha aqui deixava a pessoa sem busca e sem aviso."""
    cat = cat_mod.de_dict({"formato": 1, "pecas": [_manifesto("busca"), _manifesto("grafo")]})
    m = _primeira_instalacao(tmp_path, lambda: cat)
    porta = servir(Supervisao(tmp_path, espera_s=0), tmp_path, pecas=m.pecas, memoria=m)
    try:
        url = f"http://127.0.0.1:{porta.porta}"
        with httpx.Client(base_url=url, headers={"Authorization": f"Bearer {porta.token}"}) as c:
            r = c.post("/memoria/busca", json={"jeito": "pc", "aceito": False})
            assert r.status_code == 200, r.text
            b = r.json()["busca"]
            assert b["jeito"] == "pc" and b["peca"]["id"] == "busca" and not b["peca"]["instalada"]
            assert c.post("/memoria/grafo", json={"ligado": True}).status_code == 200
            # enquanto baixa, a Alice acha por palavras: nenhum endereço de peça vai para a alice-api
            assert "ALICE_BUSCA" not in Supervisor(tmp_path, cofre=CofreFalso()).ambiente_api({})
            for pid in ("busca", "grafo"):
                assert c.post(f"/pecas/{pid}/instalar", json={}).status_code == 202
            for _ in range(100):
                if not m.pecas.trabalhando:
                    break
                time.sleep(0.02)
            d = c.get("/memoria").json()
        assert not m.pecas.erros
        assert d["busca"]["jeito"] == "pc" and d["busca"]["peca"]["instalada"] and d["grafo"]["peca"]["instalada"]
        montada = {"busca": {"portas": {"porta": 9}, "token": "t"}}
        assert Supervisor(tmp_path, cofre=CofreFalso()).ambiente_api(montada)["ALICE_BUSCA"] == "pc"
    finally:
        porta.servidor.shutdown()


def test_catalogo_que_falhou_baixa_de_novo_ao_escolher_outra_vez(tmp_path):
    """Sem rede no primeiro pedido, "Tentar de novo" não pode responder com a falha guardada."""
    tentativas = []

    def catalogo():
        tentativas.append(1)
        if len(tentativas) == 1:
            raise cat_mod.CatalogoInvalido("não consegui baixar o catálogo (ConnectError)")
        return cat_mod.de_dict({"formato": 1, "pecas": [_manifesto("busca"), _manifesto("grafo")]})

    m = _primeira_instalacao(tmp_path, catalogo)
    assert m.dados()["busca"]["peca"] is None and m.dados()["grafo"]["peca"] is None and len(tentativas) == 1
    m.escolher_busca("pc", None, False, lambda: None)
    m.mudar_grafo({"ligado": True}, lambda: None)
    d = m.dados()
    assert d["busca"]["peca"]["id"] == "busca" and d["grafo"]["peca"]["id"] == "grafo" and len(tentativas) == 2


def test_medir_grava_a_medicao(tmp_path):
    m, _, _ = _memoria(tmp_path)
    m.medir()
    for _ in range(100):
        if not m.medindo:
            break
        time.sleep(0.05)
    med = m.dados()["busca"]["medicao"]
    assert med["recomendacao"]["marcado"] in ("pc", "voyage") and med["quando"]


def test_grafo_so_liga_com_a_chave_do_provedor(tmp_path):
    est = Estado(tmp_path)
    cofre = CofreFalso()
    sup = Supervisor(tmp_path, cofre=cofre)
    assert sup._chave_grafo("gemini") is None
    cofre.d["chave:gemini"] = "AIza-x"
    assert sup._chave_grafo("gemini") == "AIza-x"
    est.mudar_grafo(limite_mes=9)
    assert est.grafo()["limite_mes"] == 9.0


def test_rotas_da_memoria(tmp_path):
    sup = Supervisao(tmp_path, espera_s=0)
    m, _, _ = _memoria(tmp_path)
    porta = servir(sup, tmp_path, pecas=m.pecas, memoria=m)
    try:
        url = f"http://127.0.0.1:{porta.porta}"
        cab = {"Authorization": f"Bearer {porta.token}"}
        assert httpx.get(url + "/memoria", headers=cab).json()["grafo"]["provedor"] == "gemini"
        r = httpx.post(url + "/memoria/grafo", headers=cab, json={"limite_dia": 2})
        assert r.status_code == 200 and r.json()["grafo"]["limite_dia"] == 2.0
        assert httpx.post(url + "/memoria/grafo", headers=cab, json={"limite_dia": "x"}).status_code == 409
        r = httpx.post(url + "/memoria/chave", headers=cab, json={"qual": "deepseek", "valor": "sk-1"})
        assert r.json() == {"resultado": "ok"}
        assert httpx.post(url + "/pecas/grafo/instalar", headers=cab, json={}).status_code == 409
        assert httpx.get(url + "/memoria").status_code == 401
    finally:
        porta.servidor.shutdown()
