import stat

import pytest

from alice.cofre import ChaveMestraInvalida, Cofre, SegredoInexistente

VALOR = "s3gredo-MUITO-unico-9f8e7d"


@pytest.fixture
def cofre(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    return Cofre(tmp_path / "cofre.db")


def test_valor_nao_aparece_em_disco(cofre, tmp_path):
    cofre.cadastrar("openai", VALOR, descricao="chave pessoal", tipo="chave_api")
    cofre.fechar()
    for arq in tmp_path.iterdir():
        assert VALOR.encode() not in arq.read_bytes(), arq.name


def test_chave_mestra_fora_do_banco_e_privada(cofre, tmp_path):
    chave = tmp_path / "cofre.key"
    assert chave.exists() and stat.S_IMODE(chave.stat().st_mode) == 0o600
    cofre.cadastrar("a", VALOR)
    cofre.fechar()
    assert chave.read_bytes() not in (tmp_path / "cofre.db").read_bytes()


def test_listar_e_metadados_nunca_trazem_valor(cofre):
    cofre.cadastrar("openai", VALOR, descricao="d", tipo="chave_api")
    todos = str(cofre.listar()) + str(cofre.metadados("openai")) + str(cofre.historico())
    assert VALOR not in todos
    assert set(cofre.listar()[0]) == {"nome", "descricao", "tipo", "criado_em", "rotacionado_em", "validade"}


def test_usar_devolve_valor_e_registra_uso_sem_valor(cofre):
    cofre.cadastrar("openai", VALOR)
    assert cofre.usar("openai", quem="nucleo", motivo="teste") == VALOR
    h = cofre.historico("openai")
    assert h[0]["quem"] == "nucleo" and h[0]["motivo"] == "teste" and VALOR not in str(h)


def test_rotacionar_apagar(cofre):
    cofre.cadastrar("x", "um-valor-antigo")
    cofre.rotacionar("x", "um-valor-novo")
    assert cofre.usar("x", quem="n", motivo="m") == "um-valor-novo"
    cofre.apagar("x")
    with pytest.raises(SegredoInexistente):
        cofre.usar("x", quem="n", motivo="m")
    with pytest.raises(SegredoInexistente):
        cofre.rotacionar("x", "y")


def test_nome_duplicado_e_tipo_invalido(cofre):
    cofre.cadastrar("x", "v1v1v1")
    with pytest.raises(ValueError):
        cofre.cadastrar("x", "v2v2v2")
    with pytest.raises(ValueError):
        cofre.cadastrar("y", "v", tipo="inventado")


def test_mascarar_texto(cofre):
    cofre.cadastrar("openai", VALOR)
    assert cofre.mascarar(f"minha chave é {VALOR}!") == "minha chave é [REDIGIDO:cofre:openai]!"


def test_mascarar_em_streaming_mesmo_cortado(cofre):
    cofre.cadastrar("openai", VALOR)
    m = cofre.mascarador()
    saida = "".join(m.alimentar(p) for p in ["a chave é s3gre", "do-MUITO-un", "ico-9f8e7d, ok"]) + m.terminar()
    assert saida == "a chave é [REDIGIDO:cofre:openai], ok"
    assert VALOR not in saida


def test_streaming_so_segura_o_que_pode_ser_segredo(cofre):
    # Um segredo longo no cofre (como o refresh token do Google) não pode prender o fim de toda resposta.
    cofre.cadastrar("token", "1//0gLONGO-" + "x" * 90)
    m = cofre.mascarador()
    assert m.alimentar("Tem, sim: às 9h está na sua agenda.") == "Tem, sim: às 9h está na sua agenda."
    assert m.alimentar(" Quer que eu te lembre?") == " Quer que eu te lembre?"
    # o começo do segredo fica retido até se saber o que vem depois
    assert m.alimentar(" o código é 1//0g") == " o código é "
    assert m.alimentar("ato") == "1//0gato"
    assert m.terminar() == ""


def test_streaming_segredo_cortado_em_muitos_pedacos(cofre):
    cofre.cadastrar("openai", VALOR)
    m = cofre.mascarador()
    saida = "".join(m.alimentar(c) for c in f"antes {VALOR} depois") + m.terminar()
    assert saida == "antes [REDIGIDO:cofre:openai] depois"


def test_streaming_sem_segredos_preserva_texto(cofre):
    m = cofre.mascarador()
    assert "".join(m.alimentar(p) for p in ["olá ", "mundo"]) + m.terminar() == "olá mundo"


def test_chave_errada_nao_abre(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    c = Cofre(tmp_path / "c.db", tmp_path / "k1")
    c.cadastrar("a", VALOR)
    c.fechar()
    c2 = Cofre(tmp_path / "c.db", tmp_path / "k2")
    with pytest.raises(ChaveMestraInvalida):
        c2.usar("a", quem="n", motivo="m")
    assert c2.mascarar(VALOR) == VALOR  # sem a chave não há o que mascarar, e não quebra


def test_apagar_tira_valor_do_arquivo(cofre, tmp_path):
    cofre.cadastrar("a", VALOR)
    cofre.apagar("a")
    cofre.fechar()
    assert all(VALOR.encode() not in p.read_bytes() for p in tmp_path.iterdir())
