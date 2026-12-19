import json
import sys

from alice.llm.claude_cli import ClaudeCLI
from alice.plugins import carregar, de_manifesto, instrucoes
from alice_google_agenda import manifesto as manifesto_agenda


def _m(nome="teste", **ferramentas):
    return {
        "nome": nome,
        "transporte": {"tipo": "stdio", "comando": ["{python}", "-m", "plugin_teste"]},
        "ferramentas": ferramentas,
        "instrucoes_modelo": f"use o {nome}",
    }


def test_so_ferramentas_seguras_ou_liberadas_chegam_ao_modelo():
    p = de_manifesto(
        _m(
            ler={"risco": "leitura"},
            anotar={"risco": "escrita_local"},
            enviar={"risco": "age_fora"},
            pagar={"risco": "gasta_dinheiro"},
            sem_risco={},
            lembrete={"risco": "age_fora", "liberado_sem_aprovacao": "pedido do dono"},
        )
    )
    assert p.ferramentas == ("ler", "anotar", "lembrete")


def test_escolha_por_ambiente(monkeypatch):
    fontes = [lambda: _m("a"), lambda: _m("b")]
    assert [p.nome for p in carregar(fontes, escolha="")] == ["a", "b"]
    assert carregar(fontes, escolha="nenhum") == []
    assert [p.nome for p in carregar(fontes, escolha="b")] == ["b"]
    monkeypatch.setenv("ALICE_PLUGINS", "a")
    assert [p.nome for p in carregar(fontes)] == ["a"]


def test_plugin_quebrado_e_pulado(capsys):
    def quebrado():
        raise RuntimeError("manifesto sumiu")

    assert [p.nome for p in carregar([quebrado, lambda: _m("ok")], escolha="")] == ["ok"]
    assert "plugin ignorado" in capsys.readouterr().err


def test_servidor_mcp_sem_segredos(tmp_path):
    srv = de_manifesto(_m()).servidor_mcp(tmp_path)
    assert srv["command"] == sys.executable and srv["args"] == ["-m", "plugin_teste"]
    assert srv["env"] == {"ALICE_HOME": str(tmp_path)}


def test_claude_cli_recebe_o_plugin_da_agenda(tmp_path, monkeypatch):
    monkeypatch.setenv("ALICE_HOME", str(tmp_path))
    plugins = carregar([manifesto_agenda], escolha="")
    cli = ClaudeCLI(binario="claude", pasta=tmp_path, db=tmp_path / "m.db", plugins=plugins)
    cmd = cli.montar_comando("oi", "SISTEMA", None)
    cfg = json.loads(cmd[cmd.index("--mcp-config") + 1])
    assert set(cfg["mcpServers"]) == {"alice-memoria", "google-agenda"}
    assert cfg["mcpServers"]["google-agenda"]["args"] == ["-m", "alice_google_agenda.servidor"]
    permitidas = cmd[cmd.index("--allowedTools") + 1 : cmd.index("--permission-mode")]
    assert "mcp__google-agenda__criar_evento" in permitidas and "mcp__google-agenda__listar_eventos" in permitidas
    sistema = cmd[cmd.index("--system-prompt") + 1]
    assert sistema.startswith("SISTEMA") and "criar_evento" in sistema
    assert instrucoes(plugins) in sistema


def test_sintese_nao_recebe_plugins(tmp_path):
    cli = ClaudeCLI(binario="claude", pasta=tmp_path, memoria=False, plugins=carregar([manifesto_agenda], escolha=""))
    cmd = cli.montar_comando("oi", "S", None)
    assert json.loads(cmd[cmd.index("--mcp-config") + 1]) == {"mcpServers": {}}
