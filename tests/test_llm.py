import json
import os
import sys
import time
from pathlib import Path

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


def _arquivo(cmd, opcao):
    return Path(cmd[cmd.index(opcao) + 1]).read_text(encoding="utf-8")


def test_comando_isola_o_cli(tmp_path):
    cli = ClaudeCLI(pasta=tmp_path, db=tmp_path / "m.db")
    cmd = cli.montar_comando("sou a Alice", None, tmp_path)
    assert cmd[cmd.index("--setting-sources") + 1] == ""
    assert cmd[cmd.index("--tools") + 1] == ""
    assert "--strict-mcp-config" in cmd and "--bare" not in cmd
    assert "--session-id" in cmd and "--resume" not in cmd
    permitidas = cmd[cmd.index("--allowedTools") + 1 : cmd.index("--allowedTools") + 1 + len(FERRAMENTAS_PERMITIDAS)]
    assert not any("esquecer" in p or "registrar" in p for p in permitidas)
    cfg = json.loads(_arquivo(cmd, "--mcp-config"))
    assert cfg["mcpServers"]["alice-memoria"]["env"]["ALICE_DB"] == str(tmp_path / "m.db")
    assert _arquivo(cmd, "--system-prompt-file") == "sou a Alice"


def test_retoma_sessao(tmp_path):
    cmd = ClaudeCLI(pasta=tmp_path).montar_comando("x", "abc", tmp_path)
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
    cmd = ClaudeCLI(pasta=tmp_path, memoria=False, modelo="haiku").montar_comando("s", None, tmp_path)
    assert "--allowedTools" not in cmd
    assert json.loads(_arquivo(cmd, "--mcp-config")) == {"mcpServers": {}}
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


# Um claude de mentira em Python: lê a mensagem da entrada padrão e as instruções do arquivo, como o de verdade,
# e responde em stream-json com o tamanho do que recebeu.
CLAUDE_ECO = r"""
import json, sys
args = sys.argv[1:]
sistema = open(args[args.index("--system-prompt-file") + 1], encoding="utf-8").read()
json.load(open(args[args.index("--mcp-config") + 1], encoding="utf-8"))
msg = sys.stdin.buffer.read().decode("utf-8")
texto = f"{len(msg)} {len(sistema)} {msg[:3]} {msg[-3:]} {chr(13) in msg} {len(' '.join(sys.argv))}"
delta = {"type": "content_block_delta", "delta": {"type": "text_delta", "text": texto}}
for ev in ({"type": "stream_event", "event": delta}, {"type": "result", "is_error": False, "session_id": "s1"}):
    print(json.dumps(ev), flush=True)
"""


def test_mensagem_e_instrucoes_grandes_nao_passam_pela_linha_de_comando(tmp_path):
    """No Windows a linha de comando aceita uns 32 mil caracteres. A mensagem (com as lembranças e os fatos do
    grafo) e as instruções vão pela entrada padrão e por arquivo, então nenhum tamanho estoura nada."""
    script = tmp_path / "claude_eco.py"
    script.write_text(CLAUDE_ECO, encoding="utf-8")
    cli = ClaudeCLI(binario=sys.executable, pasta=tmp_path / "cli", db=tmp_path / "m.db", timeout=60)
    montar = cli.montar_comando
    cli.montar_comando = lambda *a: [montar(*a)[0], str(script), *montar(*a)[1:]]
    mensagem = "ção " + "lembrança antiga com acento e linha\n" * 6000 + " fim"  # ~200 mil caracteres
    sistema = "regra " * 20000
    evs = list(cli.conversar(mensagem, sistema=sistema))
    assert evs[-1].tipo == "fim", evs
    recebido, sis, comeco, fim, tem_cr, linha = "".join(e.texto for e in evs if e.tipo == "texto").split()
    assert int(recebido) == len(mensagem) and int(sis) == len(sistema)
    assert comeco == "ção" and fim == "fim" and tem_cr == "False"  # sem \r\n no Windows
    # pequena: o Windows aceita 32 mil, e o cmd 8 mil (o caminho da pasta e a lista de ferramentas somam uns 2 mil)
    assert int(linha) < 4000
    assert not [p for p in (tmp_path / "cli").iterdir() if p.name.startswith("pedido-")]  # arquivos apagados
