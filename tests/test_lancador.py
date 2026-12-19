"""``alice iniciar/parar/status``: processos de verdade (alice-api e um serviço de embedding falso)."""

import socket
import sys
import textwrap

import pytest

from alice_lancador.cli import iniciar, parar
from alice_lancador.config import carregar
from alice_lancador.processos import Gerente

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
    (emb / "token").chmod(0o600)
    pe, pa = _porta(), _porta()
    base = tmp_path / "home"
    base.mkdir()
    (base / "config.toml").write_text(
        textwrap.dedent(f"""
        [embedding]
        pasta = "{emb}"
        comando = "{sys.executable} servico.py {pe}"
        url = "http://127.0.0.1:{pe}"
        token_arquivo = "{emb / "token"}"
        espera_segundos = 15
        [api]
        porta = {pa}
        espera_segundos = 30
        """)
    )
    c = carregar(base)
    yield c
    parar(c)


def test_primeira_vez_cria_a_configuracao_comentada(tmp_path):
    c = carregar(tmp_path)
    assert (tmp_path / "config.toml").read_text().startswith("# Configuração da Alice")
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
    assert z.comando[0] == "node" and z.comando[1].endswith("whatsapp/index.js")
    assert z.ambiente["ALICE_WHATSAPP_PORTA"] == "8799"
    assert z.ambiente["ALICE_WHATSAPP_NUMERO"] == "5514999990047"
    api = g.componente("api").ambiente
    assert api["ALICE_WHATSAPP"] == "http://127.0.0.1:8799"
    assert api["ALICE_WHATSAPP_TOKEN"] == str(tmp_path / "whatsapp.token")

    # sem as dependências do worker instaladas, o iniciar avisa e segue sem ele
    from alice_lancador import cli

    monkeypatch.setattr(cli.shutil, "which", lambda _: "/usr/bin/node")
    falta = Gerente(c).componente("whatsapp")
    falta.pasta = tmp_path / "sem-node-modules"
    assert not cli._whatsapp_pronto(falta)
    assert "npm ci" in capsys.readouterr().out
