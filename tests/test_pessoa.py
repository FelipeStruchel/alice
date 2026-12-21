"""O nome da pessoa: fora do código, lido a cada uso e limpo antes de entrar nos prompts."""

import json

import pytest

from alice import pessoa
from alice_lancador.cli import comando_nome


def test_sem_nome_o_prompt_fica_como_esta(tmp_path):
    assert pessoa.nome(tmp_path) == ""
    assert pessoa.apresentar("Você é a Alice.", tmp_path) == "Você é a Alice."
    assert pessoa.rotulo(tmp_path).startswith("A pessoa")


def test_nome_gravado_entra_no_prompt_na_hora(tmp_path):
    assert pessoa.gravar_nome("  Ana \n Clara  ", tmp_path) == "Ana Clara"
    assert json.loads((tmp_path / "voce.json").read_text(encoding="utf-8")) == {"nome": "Ana Clara"}
    assert pessoa.apresentar("Você é a Alice.", tmp_path).startswith("A pessoa que você ajuda se chama Ana Clara;")
    pessoa.gravar_nome("Bia", tmp_path)
    assert pessoa.rotulo(tmp_path) == "Bia"


def test_nome_vazio_ou_estranho(tmp_path):
    with pytest.raises(ValueError):
        pessoa.gravar_nome(" \t ", tmp_path)
    assert pessoa.limpar("Zé\x00\x1b[31m") == "Zé [31m"
    assert len(pessoa.limpar("x" * 500)) == pessoa.MAX
    (tmp_path / "voce.json").write_text("[1, 2]", encoding="utf-8")
    assert pessoa.nome(tmp_path) == ""


def test_nenhum_nome_fixo_nos_prompts():
    from alice import frentes_trabalho, mcp_server, nucleo, redator

    for m in (nucleo, frentes_trabalho, redator):
        for nome in dir(m):
            if nome.startswith("SISTEMA"):
                assert "Felipe" not in getattr(m, nome), f"{m.__name__}.{nome}"
    assert "Felipe" not in (mcp_server.__doc__ or "")


def test_comando_nome(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("ALICE_HOME", str(tmp_path))
    assert comando_nome("") == 0
    assert "ainda não sabe" in capsys.readouterr().out
    assert comando_nome("Felipe") == 0
    assert pessoa.nome(tmp_path) == "Felipe"
