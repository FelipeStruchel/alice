import json
import sys
from pathlib import Path

import pytest

from alice.conectores import carregar, de_manifesto, instrucoes
from alice.llm.claude_cli import ClaudeCLI
from alice_google_agenda import manifesto as manifesto_agenda

META = "io.modelcontextprotocol.registry/publisher-provided"


def _m(cid="teste", **ferramentas):
    return {
        "name": f"io.github.alguem/{cid}",
        "title": cid.title(),
        "version": "0.1.0",
        "_meta": {
            META: {
                "alice": {
                    "ferramentas": ferramentas,
                    "execucao": {"modulo": "conector_teste"},
                    "instrucoes": f"use o {cid}",
                    "config": {"aviso": {"opcoes": [10, 30], "padrao": 30}, "cidade": {"padrao": "Bauru"}},
                }
            }
        },
    }


def test_o_manifesto_diz_o_que_o_modelo_pode_pedir():
    m = _m(
        ler="leitura",
        anotar="escrita_local",
        evento="escrita_conta",
        enviar="age_fora",
        pagar="gasta_dinheiro",
        estranho="qualquer",
        convidar="age_fora",
    )
    m["_meta"][META]["alice"]["confirmacao_no_conector"] = ["convidar"]
    c = de_manifesto(m)
    assert c.ferramentas == ("ler", "anotar", "evento", "enviar", "pagar", "estranho", "convidar")
    assert c.confirma_sozinho == {"convidar"}
    assert c.risco("estranho") == "age_fora"  # risco que ninguém conhece vale o mais alto
    assert c.oferece("ler") and not c.oferece("ferramenta_nova")


def test_manifesto_sem_bloco_alice_e_recusado():
    with pytest.raises(ValueError):
        de_manifesto({"name": "x"})


def test_escolha_por_ambiente(monkeypatch):
    fontes = [lambda: _m("a"), lambda: _m("b")]
    assert [c.id for c in carregar(fontes, escolha="")] == ["a", "b"]
    assert carregar(fontes, escolha="nenhum") == []
    assert [c.id for c in carregar(fontes, escolha="b")] == ["b"]
    monkeypatch.setenv("ALICE_CONECTORES", "a")
    assert [c.id for c in carregar(fontes)] == ["a"]


def test_conector_quebrado_e_pulado(capsys):
    def quebrado():
        raise RuntimeError("manifesto sumiu")

    assert [c.id for c in carregar([quebrado, lambda: _m("ok")], escolha="")] == ["ok"]
    assert "conector ignorado" in capsys.readouterr().err


def test_servidor_mcp_sem_segredos(tmp_path):
    srv = de_manifesto(_m()).servidor_mcp(tmp_path)
    # o modelo abre o portão, nunca o conector
    assert srv == {
        "command": sys.executable,
        "args": ["-m", "alice.portao.servidor", "--conector", "teste"],
        "env": {"ALICE_HOME": str(tmp_path)},
    }


def test_config_com_padrao_e_validacao(tmp_path):
    c = de_manifesto(_m())
    assert c.config(tmp_path) == {"aviso": 30, "cidade": "Bauru"}
    assert c.salvar_config({"aviso": 10}, tmp_path)["aviso"] == 10
    assert c.config(tmp_path)["aviso"] == 10
    with pytest.raises(ValueError):
        c.salvar_config({"aviso": 7}, tmp_path)
    with pytest.raises(ValueError):
        c.salvar_config({"senha": "x"}, tmp_path)


def test_manifesto_do_google_agenda_segue_o_catalogo():
    m = manifesto_agenda()
    assert m["$schema"].startswith("https://static.modelcontextprotocol.io/schemas/")
    assert m["packages"][0]["transport"] == {"type": "stdio"}
    assert len(json.dumps(m["_meta"]).encode()) <= 4096  # limite do registro do MCP para _meta
    c = de_manifesto(m)
    assert c.id == "google-agenda" and c.login["provedor"] == "google"
    assert c.ferramentas == (
        "listar_eventos",
        "criar_evento",
        "mudar_evento",
        "apagar_evento",
        "convidar_pessoas",
    )


def test_claude_cli_recebe_o_conector(tmp_path, monkeypatch):
    monkeypatch.setenv("ALICE_HOME", str(tmp_path))
    conectores = carregar([manifesto_agenda], escolha="")
    cli = ClaudeCLI(binario="claude", pasta=tmp_path, db=tmp_path / "m.db", conectores=conectores)
    cmd = cli.montar_comando("SISTEMA", None, tmp_path)
    cfg = json.loads(Path(cmd[cmd.index("--mcp-config") + 1]).read_text(encoding="utf-8"))
    assert set(cfg["mcpServers"]) == {"alice-memoria", "google-agenda"}
    assert cfg["mcpServers"]["google-agenda"]["args"][-1] == "google-agenda"
    permitidas = cmd[cmd.index("--allowedTools") + 1 : cmd.index("--permission-mode")]
    assert {"mcp__google-agenda__criar_evento", "mcp__google-agenda__convidar_pessoas"} <= set(permitidas)
    sistema = Path(cmd[cmd.index("--system-prompt-file") + 1]).read_text(encoding="utf-8")
    assert sistema.startswith("SISTEMA") and instrucoes(conectores) in sistema


def test_sintese_nao_recebe_conectores(tmp_path):
    cli = ClaudeCLI(
        binario="claude", pasta=tmp_path, memoria=False, conectores=carregar([manifesto_agenda], escolha="")
    )
    cmd = cli.montar_comando("S", None, tmp_path)
    assert json.loads(Path(cmd[cmd.index("--mcp-config") + 1]).read_text(encoding="utf-8")) == {"mcpServers": {}}
