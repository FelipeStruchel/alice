import stat

import pytest
from cryptography.fernet import Fernet

from alice.cofre import ChaveMestraInvalida, Cofre, SegredoInexistente
from alice_sistema import arquivos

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


def test_chave_mestra_vai_para_o_cofre_do_sistema(cofre, tmp_path, chaveiro):
    """Com cofre do sistema, a chave mora lá e não fica arquivo nenhum ao lado do banco."""
    assert not (tmp_path / "cofre.key").exists()
    (chave,) = chaveiro.guardado.values()
    cofre.cadastrar("a", VALOR)
    cofre.fechar()
    assert chave.encode() not in (tmp_path / "cofre.db").read_bytes()
    assert Cofre(tmp_path / "cofre.db").usar("a", quem="t", motivo="t") == VALOR


def test_sem_cofre_do_sistema_a_chave_fica_num_arquivo_so_do_usuario(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    monkeypatch.setenv("ALICE_CHAVEIRO", "desligado")
    c = Cofre(tmp_path / "cofre.db")
    chave = tmp_path / "cofre.key"
    assert chave.exists() and arquivos.e_privado(chave)
    if not arquivos.WINDOWS:
        assert stat.S_IMODE(chave.stat().st_mode) == 0o600
    c.cadastrar("a", VALOR)
    c.fechar()
    assert chave.read_bytes() not in (tmp_path / "cofre.db").read_bytes()


def test_chave_antiga_em_arquivo_passa_para_o_cofre_do_sistema(tmp_path, monkeypatch, chaveiro):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    monkeypatch.setenv("ALICE_CHAVEIRO", "desligado")
    c = Cofre(tmp_path / "cofre.db")  # instalação de antes: chave no arquivo
    c.cadastrar("a", VALOR)
    c.fechar()
    antiga = (tmp_path / "cofre.key").read_bytes().strip()
    monkeypatch.delenv("ALICE_CHAVEIRO")
    assert Cofre(tmp_path / "cofre.db").usar("a", quem="t", motivo="t") == VALOR
    assert not (tmp_path / "cofre.key").exists()
    assert list(chaveiro.guardado.values()) == [antiga.decode()]


def test_chave_em_arquivo_que_nao_abre_o_banco_nao_vai_para_o_sistema(tmp_path, monkeypatch, chaveiro):
    """Nada de apagar a única cópia de uma chave sem conferir que ela abre o cofre."""
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    monkeypatch.setenv("ALICE_CHAVEIRO", "desligado")
    c = Cofre(tmp_path / "cofre.db")
    c.cadastrar("a", VALOR)
    c.fechar()
    (tmp_path / "cofre.key").write_bytes(Fernet.generate_key())
    monkeypatch.delenv("ALICE_CHAVEIRO")
    Cofre(tmp_path / "cofre.db")
    assert (tmp_path / "cofre.key").exists() and chaveiro.guardado == {}


def test_duas_pastas_da_alice_tem_chaves_separadas_no_sistema(tmp_path, monkeypatch, chaveiro):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    Cofre(tmp_path / "a" / "cofre.db").cadastrar("x", VALOR)
    Cofre(tmp_path / "b" / "cofre.db")
    assert len(chaveiro.guardado) == 2
    assert Cofre(tmp_path / "a" / "cofre.db").usar("x", quem="t", motivo="t") == VALOR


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


def test_cofre_do_sistema_sem_resposta_nao_cria_outra_chave(tmp_path, monkeypatch, chaveiro):
    """Se o Chaveiro trancou na hora de abrir, a chave que está lá não some: a Alice avisa em vez de criar outra."""
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    Cofre(tmp_path / "cofre.db").cadastrar("a", VALOR)
    from alice_sistema import chaveiro as ch

    def travado(*_a):
        raise ch.ChaveiroSemResposta("não respondeu")

    monkeypatch.setattr(ch, "ler", travado)
    with pytest.raises(ChaveMestraInvalida, match="tente de novo"):
        Cofre(tmp_path / "cofre.db")
    assert not (tmp_path / "cofre.key").exists()
    novo = Cofre(tmp_path / "novo" / "cofre.db")  # cofre vazio: segue com o arquivo de reserva
    novo.cadastrar("b", VALOR)
    assert (tmp_path / "novo" / "cofre.key").exists()
