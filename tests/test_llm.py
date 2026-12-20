import json
import os
import sys
import time

import pytest

from alice.conectores import META
from alice.llm import Evento, ProvedorIndisponivel, criar_provedor
from alice.llm.claude_cli import FERRAMENTAS_PERMITIDAS, ClaudeCLI, interpretar_linha
from alice.llm.falso import ProvedorFalso


def test_delta_de_texto_vira_evento():
    linha = json.dumps(
        {
            "type": "stream_event",
            "session_id": "s1",
            "event": {"type": "content_block_delta", "delta": {"type": "text_delta", "text": "oi"}},
        }
    )
    evs, sessao = interpretar_linha(linha)
    assert evs == [Evento("texto", "oi")] and sessao == "s1"


def test_ruido_e_ignorado():
    assert interpretar_linha("não é json")[0] == []
    assert interpretar_linha(json.dumps({"type": "rate_limit_event"}))[0] == []
    assert interpretar_linha(json.dumps({"type": "system", "subtype": "init", "session_id": "x"})) == ([], "x")


def test_resultado_com_erro_vira_evento_de_erro():
    evs, _ = interpretar_linha(json.dumps({"type": "result", "is_error": True, "result": "limite"}))
    assert evs == [Evento("erro", "limite")]


def test_comando_isola_o_cli(tmp_path):
    cli = ClaudeCLI(pasta=tmp_path, db=tmp_path / "m.db")
    cmd = cli.montar_comando("oi", "sou a Alice", None)
    assert cmd[cmd.index("--setting-sources") + 1] == ""
    assert cmd[cmd.index("--tools") + 1] == ""
    assert "--strict-mcp-config" in cmd and "--bare" not in cmd
    assert "--session-id" in cmd and "--resume" not in cmd
    permitidas = cmd[cmd.index("--allowedTools") + 1 : cmd.index("--allowedTools") + 1 + len(FERRAMENTAS_PERMITIDAS)]
    assert not any("esquecer" in p or "registrar" in p for p in permitidas)
    cfg = json.loads(cmd[cmd.index("--mcp-config") + 1])
    assert cfg["mcpServers"]["alice-memoria"]["env"]["ALICE_DB"] == str(tmp_path / "m.db")


def test_retoma_sessao(tmp_path):
    cmd = ClaudeCLI(pasta=tmp_path).montar_comando("oi", "x", "abc")
    assert cmd[cmd.index("--resume") + 1] == "abc" and "--session-id" not in cmd


def test_binario_ausente(tmp_path):
    cli = ClaudeCLI(binario="/nao/existe/claude", pasta=tmp_path)
    with pytest.raises(ProvedorIndisponivel):
        list(cli.conversar("oi", sistema="x"))


def test_falso_faz_streaming():
    evs = list(ProvedorFalso("uma resposta longa").conversar("oi", sistema="s"))
    assert "".join(e.texto for e in evs if e.tipo == "texto") == "uma resposta longa"
    assert evs[-1].tipo == "fim"


def test_provedor_desconhecido():
    with pytest.raises(ProvedorIndisponivel):
        criar_provedor("nao-existe")


@pytest.mark.skipif(not os.environ.get("ALICE_TEST_CLI"), reason="usa o login real; ALICE_TEST_CLI=1")
def test_claude_cli_real(tmp_path):
    cli = ClaudeCLI(pasta=tmp_path, db=tmp_path / "m.db")
    evs = list(cli.conversar("Responda apenas: pronto", sistema="Você é a Alice. Seja breve."))
    assert evs[-1].tipo == "fim" and evs[-1].sessao_id
    assert "pronto" in "".join(e.texto for e in evs if e.tipo == "texto").lower()


def test_cli_pendurado_vira_erro_de_tempo(tmp_path):
    cli = ClaudeCLI(binario=sys.executable, pasta=tmp_path, db=tmp_path / "m.db", timeout=0.5)
    cli.montar_comando = lambda *a: [sys.executable, "-c", "import time; time.sleep(30)"]  # um claude pendurado
    evs = list(cli.conversar("oi", sistema="x"))
    assert evs[-1].tipo == "erro" and "limite de tempo" in evs[-1].texto


def test_sintese_roda_sem_nenhuma_ferramenta(tmp_path):
    cmd = ClaudeCLI(pasta=tmp_path, memoria=False, modelo="haiku").montar_comando("p", "s", None)
    assert "--allowedTools" not in cmd
    assert json.loads(cmd[cmd.index("--mcp-config") + 1]) == {"mcpServers": {}}
    assert cmd[cmd.index("--tools") + 1] == "" and cmd[cmd.index("--model") + 1] == "haiku"


def test_provedor_de_sintese(monkeypatch):
    from alice.llm import criar_provedor_sintese

    monkeypatch.setenv("ALICE_MODELO_SINTESE", "haiku")
    p = criar_provedor_sintese()
    assert p.memoria is False and p.modelo == "haiku"


def test_uso_do_claude_cli_vem_do_evento_final():
    import json

    from alice.llm.claude_cli import uso_da_linha

    linha = json.dumps(
        {
            "type": "result",
            "subtype": "success",
            "is_error": False,
            "total_cost_usd": 0.0021,
            "usage": {"input_tokens": 10, "cache_read_input_tokens": 900, "output_tokens": 25},
        }
    )
    assert uso_da_linha(linha) == {
        "tokens_entrada": 910,
        "tokens_saida": 25,
        "usd_equivalente": 0.0021,
        "cobrado": False,
    }
    assert uso_da_linha(json.dumps({"type": "result", "is_error": True})) is None
    assert uso_da_linha("não é json") is None


def test_ferramenta_vira_etapa_com_frase():
    linha = json.dumps(
        {
            "type": "stream_event",
            "session_id": "s1",
            "event": {
                "type": "content_block_start",
                "index": 1,
                "content_block": {"type": "tool_use", "id": "t1", "name": "mcp__alice-memoria__recall", "input": {}},
            },
        }
    )
    evs, _ = interpretar_linha(linha)
    assert evs == [Evento("etapa", "Relendo o que você contou", dados={"depois": None})]


def test_frase_do_conector_vem_do_manifesto(tmp_path):
    from alice.conectores import de_manifesto

    alice = {
        "id": "agenda",
        "ferramentas": {"listar": "leitura", "outra": "leitura"},
        "frases": {"listar": {"agora": "Olhando sua agenda", "depois": "Olhou sua agenda"}},
    }
    c = de_manifesto({"name": "x/agenda", "title": "Agenda", "_meta": {META: {"alice": alice}}})
    cli = ClaudeCLI(pasta=tmp_path, db=tmp_path / "m.db", conectores=[c])
    assert cli.frase("mcp__agenda__listar") == ("Olhando sua agenda", "Olhou sua agenda")
    assert cli.frase("mcp__agenda__outra") == ("Usando Agenda", "Usou Agenda")
    assert cli.frase("mcp__alice-memoria__ver_fonte")[1] is None


def test_parar_encerra_o_cli_e_avisa(tmp_path):
    import threading

    cli = ClaudeCLI(binario=sys.executable, pasta=tmp_path, db=tmp_path / "m.db", timeout=20)
    cli.montar_comando = lambda *a: [sys.executable, "-c", "import time; time.sleep(30)"]
    cancelar = threading.Event()
    threading.Timer(0.3, cancelar.set).start()
    inicio = time.monotonic()
    evs = list(cli.conversar("oi", sistema="s", cancelar=cancelar))
    assert evs == [Evento("parada")]
    assert time.monotonic() - inicio < 5


def test_falso_para_quando_pedem():
    import threading

    cancelar = threading.Event()
    cancelar.set()
    evs = list(ProvedorFalso("uma resposta longa").conversar("p", sistema="s", cancelar=cancelar))
    assert evs == [Evento("parada")]
