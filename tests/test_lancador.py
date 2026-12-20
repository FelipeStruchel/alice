"""``alice iniciar/parar/status``: processos de verdade (alice-api e um serviço de embedding falso)."""

import os
import socket
import subprocess
import sys
import textwrap
import time
from pathlib import Path

import pytest

from alice_lancador.cli import iniciar, parar
from alice_lancador.config import carregar
from alice_lancador.processos import Gerente
from conftest import deixar_privado

EMBEDDING_FALSO = """
import http.server, sys
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        ok = self.path == "/saude" and self.headers.get("Authorization") == "Bearer tk"
        self.send_response(200 if ok else 401); self.end_headers()
    def log_message(self, *a): pass
http.server.HTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
"""


def _porta() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def cfg(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    emb = tmp_path / "emb"
    emb.mkdir()
    (emb / "servico.py").write_text(EMBEDDING_FALSO)
    (emb / "token").write_text("tk")
    deixar_privado(emb / "token")
    pe, pa = _porta(), _porta()
    base = tmp_path / "home"
    base.mkdir()
    (base / "config.toml").write_text(
        textwrap.dedent(f"""
        [embedding]
        pasta = "{emb.as_posix()}"
        comando = "'{Path(sys.executable).as_posix()}' servico.py {pe}"
        url = "http://127.0.0.1:{pe}"
        token_arquivo = "{(emb / "token").as_posix()}"
        espera_segundos = 60
        [api]
        porta = {pa}
        espera_segundos = 60
        """)
    )
    c = carregar(base)
    yield c
    parar(c)


def test_primeira_vez_cria_a_configuracao_comentada(tmp_path):
    c = carregar(tmp_path)
    assert (tmp_path / "config.toml").read_text(encoding="utf-8").startswith("# Configuração da Alice")
    assert c.api.porta == 8766 and c.no.ativo


def test_campo_desconhecido_e_recusado(tmp_path):
    (tmp_path / "config.toml").write_text("[api]\nporat = 1\n")
    with pytest.raises(ValueError, match="porat"):
        carregar(tmp_path)


def test_iniciar_sobe_na_ordem_nao_duplica_e_parar_derruba(cfg, capsys):
    assert iniciar(cfg, parear=False) == 0
    g = Gerente(cfg)
    emb, api = g.componente("embedding"), g.componente("api")
    assert g.situacao(emb).de_pe and g.situacao(api).de_pe
    pids = (g.situacao(emb).pid, g.situacao(api).pid)
    saida = capsys.readouterr().out
    assert saida.index("embedding: de pé") < saida.index("alice-api: de pé")
    assert "não foi registrado num relay" in saida

    assert iniciar(cfg, parear=False) == 0
    assert "já estava de pé" in capsys.readouterr().out
    assert (g.situacao(emb).pid, g.situacao(api).pid) == pids

    parar(cfg)
    assert not g.situacao(emb).de_pe and not g.situacao(api).de_pe
    assert g.situacao(api).pid is None


def test_servico_ja_de_pe_por_fora_nao_e_derrubado(cfg, capsys):
    """Se o embedding já estava rodando (subido à mão), o alice usa e não para o que não subiu."""
    g = Gerente(cfg)
    emb = g.componente("embedding")
    assert g.iniciar(emb)
    g.arquivo_pid("embedding").rename(g.arquivo_pid("embedding").with_suffix(".outro"))
    g.parar(emb)
    assert "não fui eu que subi" in capsys.readouterr().out
    assert g.situacao(emb).de_pe
    g.arquivo_pid("embedding").with_suffix(".outro").rename(g.arquivo_pid("embedding"))


def test_whatsapp_comeca_desligado_e_ligado_aponta_a_api_para_o_worker(tmp_path, capsys, monkeypatch):
    c = carregar(tmp_path)
    assert not c.whatsapp.ativo
    assert [x.nome for x in Gerente(c).componentes if x.nome == "whatsapp"] == []
    assert "ALICE_WHATSAPP" not in Gerente(c).componente("api").ambiente

    (tmp_path / "config.toml").write_text('[whatsapp]\nativo = true\nporta = 8799\nnumero = "5514999990047"\n')
    c = carregar(tmp_path)
    g = Gerente(c)
    assert [x.nome for x in g.componentes] == ["whatsapp", "api", "no"]  # o worker sobe antes da api
    z = g.componente("whatsapp")
    assert Path(z.comando[0]).stem == "node" and Path(z.comando[1]).as_posix().endswith("whatsapp/index.js")
    assert z.ambiente["ALICE_WHATSAPP_PORTA"] == "8799"
    assert z.ambiente["ALICE_WHATSAPP_NUMERO"] == "5514999990047"
    api = g.componente("api").ambiente
    assert api["ALICE_WHATSAPP"] == "http://127.0.0.1:8799"
    assert api["ALICE_WHATSAPP_TOKEN"] == str(tmp_path / "whatsapp.token")

    # sem as dependências do worker instaladas, o iniciar avisa e segue sem ele
    from alice_lancador import cli

    monkeypatch.setattr(cli.runtimes, "node", lambda _base=None: "node")
    falta = Gerente(c).componente("whatsapp")
    falta.pasta = tmp_path / "sem-node-modules"
    falta.pasta.mkdir()
    assert not cli._whatsapp_pronto(c, falta)
    saida = capsys.readouterr().out
    assert "npm" in saida and " ci" in saida


API_ANTIGA = """
import http.server, sys
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200 if self.path == "/api/saude" else 404); self.end_headers()
    def log_message(self, *a): pass
http.server.HTTPServer(("127.0.0.1", int(sys.argv[3])), H).serve_forever()
"""


def _subir_por_fora(cfg, argv: list[str]) -> subprocess.Popen:
    env = {**os.environ, "ALICE_PORTA": str(cfg.api.porta), "ALICE_HOME": str(cfg.base)}
    p = subprocess.Popen(argv, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)  # noqa: S603
    g = Gerente(cfg)
    for _ in range(120):
        if g.componente("api").saude():
            return p
        time.sleep(0.25)
    p.kill()
    raise AssertionError("o processo de fora não subiu")


def test_parar_derruba_alice_api_subida_por_fora(cfg, capsys):
    """Uma alice-api subida à mão (ou por testes) segurava a porta e escondia as telas novas."""
    p = _subir_por_fora(cfg, [sys.executable, "-m", "alice.api"])
    g = Gerente(cfg)
    assert g.situacao(g.componente("api")).pid is None
    parar(cfg)
    assert p.wait(timeout=15) is not None
    assert f"parei a que estava rodando por fora (pid {p.pid})" in capsys.readouterr().out
    assert not g.componente("api").saude()


def test_iniciar_troca_alice_api_antiga_pela_deste_codigo(cfg, capsys):
    p = _subir_por_fora(cfg, [sys.executable, "-c", API_ANTIGA, "-m", "alice.api", str(cfg.api.porta)])
    g = Gerente(cfg)
    assert g.instancia_api() == {}
    assert g.iniciar(g.componente("api"))
    saida = capsys.readouterr().out
    assert "é de uma versão antiga da Alice; trocando pela deste código" in saida
    assert p.wait(timeout=15) is not None
    inst = g.instancia_api()
    assert inst and inst["pid"] == g.situacao(g.componente("api")).pid
    assert g.api_desatualizada() is None


def test_porta_ocupada_por_outro_programa_avisa_e_nao_sobe(cfg, capsys):
    with socket.socket() as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(("127.0.0.1", cfg.api.porta))
        s.listen()
        g = Gerente(cfg)
        assert not g.iniciar(g.componente("api"))
    saida = capsys.readouterr().out
    assert f"a porta {cfg.api.porta} está ocupada por outro programa" in saida
    assert "subindo..." not in saida


def test_status_avisa_quando_as_telas_ficaram_para_tras(cfg, tmp_path, capsys, monkeypatch):
    from alice_lancador import cli

    web = tmp_path / "dist"
    monkeypatch.setitem(cfg.api.ambiente, "ALICE_WEB", str(web))
    cli._mostrar_codigo_e_telas(Gerente(cfg))
    saida = capsys.readouterr().out
    assert "telas: ainda não compiladas" in saida
    assert "npm run build:pc" in saida


def test_telas_atrasadas_compara_com_o_codigo_do_app(tmp_path):
    from alice.instancia import telas_atrasadas

    raiz, web = tmp_path, tmp_path / "cliente" / "dist"
    (raiz / "cliente" / "src").mkdir(parents=True)
    web.mkdir()
    fonte = raiz / "cliente" / "src" / "App.tsx"
    fonte.write_text("x")
    assert telas_atrasadas(web, raiz)  # nunca compilou
    (web / "index.html").write_text("<html></html>")
    os.utime(fonte, (1_000, 1_000))
    assert not telas_atrasadas(web, raiz)
    os.utime(fonte, None)
    os.utime(web / "index.html", (1_000, 1_000))
    assert telas_atrasadas(web, raiz)  # git pull trouxe código novo do app depois do último build


@pytest.mark.parametrize(
    ("argv", "e"),
    [
        (["python", "-m", "alice.api"], True),
        (["/home/x/.venv/bin/alice-api"], True),
        (["python", "-m", "alice_no.cli", "rodar"], False),
        (["vim", "alice.api"], False),
        (["/bin/alice-api-outra"], False),
    ],
)
def test_reconhece_so_alice_api(argv, e):
    from alice_lancador.processos import _e_alice_api

    assert _e_alice_api(argv) is e


def test_navegador_comeca_desligado_e_ligado_sobe_antes_da_api(tmp_path, monkeypatch):
    monkeypatch.setenv("ALICE_NAV_CONFIG", str(tmp_path / "nav"))
    c = carregar(tmp_path)
    assert not c.navegador.ativo
    assert "navegador" not in [x.nome for x in Gerente(c).componentes]
    pasta = tmp_path / "alice-navegador"
    (pasta / "src").mkdir(parents=True)
    (pasta / "src" / "servidor.ts").write_text("")
    (tmp_path / "config.toml").write_text(f'[navegador]\nativo = true\npasta = "{pasta.as_posix()}"\ncontrole = 7499\n')
    g = Gerente(carregar(tmp_path))
    nomes = [x.nome for x in g.componentes]
    assert nomes.index("navegador") < nomes.index("api")
    n = g.componente("navegador")
    assert Path(n.comando[0]).stem == "node" and n.comando[1:] == ["src/servidor.ts", "--http"] and n.pasta == pasta
    assert n.detalhe() == "http://127.0.0.1:7499"
    from alice_lancador.cli import _navegador_pronto

    assert not _navegador_pronto(g.cfg, n)  # sem node_modules: diz o que fazer e a Alice sobe sem o navegador


def test_comando_do_config_no_windows_e_no_posix(monkeypatch):
    from alice_lancador import config

    assert config.dividir_comando("'/a b/python' servico.py 1") == ["/a b/python", "servico.py", "1"]
    monkeypatch.setattr(config.sys, "platform", "win32")
    assert config.dividir_comando(r'"C:\Alice nova\py.exe" C:\x\servico.py --porta 1') == [
        r"C:\Alice nova\py.exe",
        r"C:\x\servico.py",
        "--porta",
        "1",
    ]
