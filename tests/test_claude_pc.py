"""O Claude que pensa pela Alice: achar o do PC ou a cópia da Alice, instalar com versão fixa e ver o login."""

import json
import subprocess

import pytest

from alice_lancador import claude_pc, runtimes
from alice_sistema import claude


def _exe_portatil(base):
    exe = base / "runtimes" / "claude" / claude.VERSAO / "node_modules" / "@anthropic-ai" / "claude-code" / "bin"
    exe.mkdir(parents=True)
    (exe / "claude.exe").write_text("", encoding="utf-8")
    return exe / "claude.exe"


def test_achar_na_ordem(tmp_path, monkeypatch):
    monkeypatch.setattr(claude.shutil, "which", lambda _n: None)
    env = {"ALICE_HOME": str(tmp_path)}
    assert claude.achar(env) is None and claude.binario(env) == "claude"
    monkeypatch.setattr(claude.shutil, "which", lambda _n: "/usr/bin/claude")
    assert claude.achar(env) == ("/usr/bin/claude", "pc")
    exe = _exe_portatil(tmp_path)
    assert claude.achar(env) == (str(exe), "alice")
    assert claude.achar({**env, "ALICE_CLAUDE_BIN": "/x/claude"}) == ("/x/claude", "configurado")


def test_situacao_le_versao_e_login(tmp_path, monkeypatch):
    monkeypatch.setenv("ALICE_HOME", str(tmp_path))
    monkeypatch.delenv("ALICE_CLAUDE_BIN", raising=False)
    exe = _exe_portatil(tmp_path)

    def rodar(cmd, **_kw):
        if cmd[1:] == ["--version"]:
            return subprocess.CompletedProcess(cmd, 0, "2.1.353 (Claude Code)\n", "")
        return subprocess.CompletedProcess(cmd, 0, json.dumps({"loggedIn": True}), "")

    s = claude_pc.situacao(tmp_path, rodar)
    assert s == {
        "caminho": str(exe),
        "origem": "alice",
        "versao": "2.1.353",
        "entrou": True,
        "versao_da_alice": claude.VERSAO,
    }


def test_instalar_pelo_npm_da_alice(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CLAUDE_BIN", raising=False)
    monkeypatch.setattr(runtimes, "node_portatil", lambda _b: tmp_path / "node")
    monkeypatch.setattr(runtimes, "npm", lambda _b: ["node", "npm-cli.js"])
    chamadas = []

    def rodar(cmd, **kw):
        chamadas.append((cmd, kw["env"]["npm_config_cache"]))
        _exe_portatil(tmp_path)
        return subprocess.CompletedProcess(cmd, 0, "", "")

    avisos = []
    exe = claude_pc.instalar(tmp_path, avisos.append, rodar)
    assert exe == claude.portatil({"ALICE_HOME": str(tmp_path)})
    cmd, cache = chamadas[0]
    assert cmd[:4] == ["node", "npm-cli.js", "install", "--prefix"]
    assert f"@anthropic-ai/claude-code@{claude.VERSAO}" in cmd
    assert cache == str(tmp_path / "cache" / "npm")
    assert avisos[-1].endswith("pronto")
    assert claude_pc.instalar(tmp_path, avisos.append, rodar) == exe and len(chamadas) == 1


def test_instalar_que_falha_diz_o_motivo(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CLAUDE_BIN", raising=False)
    monkeypatch.setattr(runtimes, "node_portatil", lambda _b: tmp_path / "node")
    monkeypatch.setattr(runtimes, "npm", lambda _b: ["npm"])
    falhou = subprocess.CompletedProcess([], 1, "", "npm error\nnpm error network ECONNRESET")
    with pytest.raises(runtimes.ErroRuntime, match="ECONNRESET"):
        claude_pc.instalar(tmp_path, lambda _m: None, lambda *_a, **_k: falhou)


def test_testar_faz_uma_pergunta_sem_ferramentas(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CLAUDE_BIN", raising=False)
    _exe_portatil(tmp_path)
    vistos = []

    def rodar(cmd, **kw):
        vistos.append((cmd, kw["cwd"]))
        return subprocess.CompletedProcess(cmd, 0, "ok\n", "")

    assert claude_pc.testar(tmp_path, rodar) == (True, "ok")
    cmd, cwd = vistos[0]
    assert cmd[1:3] == ["-p", "Responda só com a palavra ok."] and cmd[-2:] == ["--tools", ""]
    assert cwd == str(tmp_path)
    falhou = subprocess.CompletedProcess([], 1, "", "Invalid API key · Please run /login")
    assert claude_pc.testar(tmp_path, lambda *_a, **_k: falhou) == (False, "Invalid API key · Please run /login")
