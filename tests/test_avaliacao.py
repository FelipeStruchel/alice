import json
import re

import pytest

from alice.avaliacao import SEMENTE_PADRAO, avaliar, carregar_semente, main, tem_termos
from alice.llm.falso import ProvedorFalso
from alice.vetorial import ServicoFalso


def test_semente_e_valida_e_tem_negativas_e_vizinhas():
    s = carregar_semente()
    tipos = [p["tipo"] for p in s["perguntas"]]
    assert tipos.count("positiva") >= 15 and tipos.count("negativa") >= 5 and tipos.count("vizinha") >= 5
    assert len({p["id"] for p in s["perguntas"]}) == len(s["perguntas"])


def test_semente_invalida_e_recusada(tmp_path):
    s = json.loads(SEMENTE_PADRAO.read_text(encoding="utf-8"))
    s["perguntas"][0]["fontes"] = ["nao-existe"]
    p = tmp_path / "s.json"
    p.write_text(json.dumps(s), encoding="utf-8")
    with pytest.raises(ValueError, match="fontes"):
        carregar_semente(p)


def test_termos_com_alternativas_e_sem_acento():
    assert tem_termos("Vence em Março.", ["março|/03"])
    assert tem_termos("vence em 15/03/2027", ["marco|/03"])
    assert not tem_termos("Thor", ["thor", "bola"])


def _oraculo(prompt, sistema):
    """Finge um modelo perfeito: responde com a lembrança [1] se ela tiver as palavras da pergunta."""
    pergunta = prompt.rsplit("Pergunta:", 1)[1].lower()
    primeira = re.search(r"\[1\] \([^)]*\) (.*)", prompt).group(1)
    palavras = [p for p in re.findall(r"\w{5,}", pergunta)]
    if any(p[:5] in primeira.lower() for p in palavras):
        return primeira + " [1]"
    return "Não consta."


def test_avaliacao_ponta_a_ponta_com_falsos(tmp_path):
    msgs = []
    res = avaliar(carregar_semente(), ServicoFalso(), ProvedorFalso(_oraculo), pasta=tmp_path, progresso=msgs.append)
    s = res.resumo
    assert s["positivas"] == 18 and s["negativas_e_vizinhas"] == 15
    assert s["modos"] == ["palavras+vetor+rerank"]
    assert 0 <= s["positivas_certas"] <= 1 and isinstance(s["bateu_metas"], bool)
    assert all("certo" in p for p in res.perguntas)
    assert msgs[0].startswith("vetores: 42")
    assert s["ruido_no_top_k"] == 0 and s["bateu_meta_ruido"]


def test_cli_so_recuperacao_sem_gpu(tmp_path, capsys):
    saida = tmp_path / "r.json"
    assert main(["--sem-llm", "--servico-falso", "--saida", str(saida)]) == 0
    assert "recuperação: ouro no top-K" in capsys.readouterr().out
    dados = json.loads(saida.read_text(encoding="utf-8"))
    assert dados["resumo"]["positivas"] == 18


def test_cli_sem_servico_configurado_explica(capsys):
    assert main(["--sem-llm"]) == 2
    assert "ALICE_SERVICO_TOKEN_ARQUIVO" in capsys.readouterr().err


def test_vetor_melhora_a_recuperacao_sobre_so_palavras(tmp_path):
    s = carregar_semente()
    so_palavras = avaliar(s, None, None, pasta=tmp_path / "a").resumo
    hibrida = avaliar(s, ServicoFalso(), None, pasta=tmp_path / "b").resumo
    assert hibrida["ouro_nos_candidatos"] > so_palavras["ouro_nos_candidatos"]


def test_saida_traz_as_notas_do_rerank_para_calibrar(tmp_path, capsys):
    res = avaliar(carregar_semente(), ServicoFalso(), None, pasta=tmp_path)
    p01 = next(x for x in res.perguntas if x["id"] == "P01")
    assert len(p01["notas_top"]) == 3 and "nota_ouro" in p01
    assert "menor_nota_ouro" in res.resumo and "maior_nota_negativa" in res.resumo
    assert main(["--sem-llm", "--servico-falso"]) == 0
    out = capsys.readouterr().out
    assert "rerank top=" in out and "notas do rerank: pior lembrança certa" in out


def test_ruido_e_pego_se_a_busca_voltar_a_tratar_pergunta_como_lembranca(tmp_path, monkeypatch, capsys):
    """O erro do print: "qual seu nome?" voltando como lembrança. Sem o filtro, a avaliação tem que falhar."""
    import alice.busca

    monkeypatch.setattr(alice.busca, "sem_fato", lambda texto: False)
    res = avaliar(carregar_semente(), ServicoFalso(), None, pasta=tmp_path)
    assert res.resumo["ruido_no_top_k"] > 0 and not res.resumo["bateu_meta_ruido"]
    p01 = next(x for x in res.perguntas if x["id"] == "P01")
    assert p01["ruido_no_top_k"] >= 1  # "qual o nome do meu cachorro mesmo?" ao lado de "Thor"
    assert main(["--sem-llm", "--servico-falso"]) == 1
    assert "FALHOU" in capsys.readouterr().out


def test_ruido_nao_pode_ser_fonte(tmp_path):
    s = json.loads(SEMENTE_PADRAO.read_text(encoding="utf-8"))
    s["perguntas"][0]["fontes"] = ["r01"]
    p = tmp_path / "s.json"
    p.write_text(json.dumps(s), encoding="utf-8")
    with pytest.raises(ValueError, match="fontes"):
        carregar_semente(p)


def test_resumo_diz_ate_onde_vai_o_corte_relativo(tmp_path, capsys):
    res = avaliar(carregar_semente(), ServicoFalso(), None, pasta=tmp_path)
    seguro = res.resumo["corte_relativo_seguro"]
    assert 0 < seguro <= 1 and res.resumo["extras_de_negativa"] > 0
    com_corte = avaliar(carregar_semente(), ServicoFalso(), None, pasta=tmp_path / "b", corte_relativo=seguro)
    assert com_corte.resumo["ouro_no_top_k"] == res.resumo["ouro_no_top_k"]  # o corte seguro não perde ouro
    assert main(["--sem-llm", "--servico-falso", "--corte-relativo", "0.5"]) == 0
    assert "corte relativo: até" in capsys.readouterr().out
