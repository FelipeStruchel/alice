import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from alice.vetorial import (
    INSTRUCAO_PADRAO,
    URL_PADRAO,
    ErroServico,
    ServicoFalso,
    ServicoHTTP,
    criar_servico,
    formatar_consulta,
    ler_config,
    vetor_falso,
)
from conftest import abrir_para_todos, deixar_privado


class _Falso(BaseHTTPRequestHandler):
    pedidos: list = []
    resposta = None
    status: list = []  # códigos a devolver antes de responder 200

    def _responder(self, corpo):
        _Falso.pedidos.append((self.command, self.path, self.headers.get("Authorization"), corpo))
        if _Falso.status:
            self.send_response(_Falso.status.pop(0))
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        dados = json.dumps(_Falso.resposta(self.path, corpo)).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def do_POST(self):
        self._responder(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))

    def do_GET(self):
        self._responder(None)

    def log_message(self, *a):
        pass


@pytest.fixture
def url():
    _Falso.pedidos, _Falso.status = [], []
    _Falso.resposta = lambda p, c: (
        {"vetores": [[3.0, 4.0] for _ in c["textos"]]}
        if p == "/embed"
        else {"notas": [0.5 for _ in c["passagens"]]}
        if p == "/rerank"
        else {"ok": True}
    )
    srv = HTTPServer(("127.0.0.1", 0), _Falso)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}"
    srv.shutdown()


def _token(tmp_path, privado=True):
    p = tmp_path / "token"
    p.write_text("segredo-do-teste\n")
    (deixar_privado if privado else abrir_para_todos)(p)
    return str(p)


def _servico(url, tmp_path, **extra):
    env = {"ALICE_SERVICO_URL": url, "ALICE_SERVICO_TOKEN_ARQUIVO": _token(tmp_path), **extra}
    return criar_servico(env)


def test_sem_nada_configurado_fica_desligado_e_a_busca_segue_por_palavras():
    assert criar_servico({}) is None
    cfg = ler_config({})
    assert not cfg.embed and not cfg.rerank and cfg.instrucao == INSTRUCAO_PADRAO


def test_so_o_token_liga_na_porta_padrao_do_servico():
    cfg = ler_config({"ALICE_SERVICO_TOKEN_ARQUIVO": "/x/token"})
    assert cfg.embed and cfg.rerank and cfg.url == URL_PADRAO == "http://127.0.0.1:8765"


def test_modos_explicitos():
    cfg = ler_config({"ALICE_SERVICO_URL": "http://x", "ALICE_RERANK_MODO": "off"})
    assert cfg.embed and not cfg.rerank and cfg.url == "http://x"
    assert criar_servico({"ALICE_SERVICO_URL": "http://x", "ALICE_EMBED_MODO": "off"}) is None
    assert ler_config({"ALICE_EMBED_MODO": "api"}).url == URL_PADRAO
    with pytest.raises(ErroServico, match="http"):
        ler_config({"ALICE_SERVICO_URL": "file:///etc/passwd"})
    with pytest.raises(ErroServico, match="inválido"):
        ler_config({"ALICE_RERANK_MODO": "talvez"})


def test_embed_manda_token_em_lotes_e_normaliza(url, tmp_path):
    s = _servico(url, tmp_path)
    s.lote_embed = 2
    v = s.embed_documentos(["a", "b", "c"])
    assert v == [[0.6, 0.8]] * 3
    assert len(_Falso.pedidos) == 2
    metodo, caminho, auth, corpo = _Falso.pedidos[0]
    assert (metodo, caminho, auth) == ("POST", "/embed", "Bearer segredo-do-teste")
    assert corpo == {"textos": ["a", "b"], "tipo": "documento"}


def test_instrucao_da_consulta_e_da_alice_e_configuravel(url, tmp_path):
    s = _servico(url, tmp_path, ALICE_INSTRUCAO_CONSULTA="Ache a lembrança certa")
    s.embed_consulta("qual o nome do cão?")
    corpo = _Falso.pedidos[0][3]
    # vai como documento, para o serviço não pôr a instrução dele por cima
    assert corpo == {
        "textos": [formatar_consulta("qual o nome do cão?", "Ache a lembrança certa")],
        "tipo": "documento",
    }
    assert corpo["textos"][0] == "Instruct: Ache a lembrança certa\nQuery:qual o nome do cão?"


def test_rerank_uma_nota_por_passagem(url, tmp_path):
    s = _servico(url, tmp_path)
    s.lote_rerank = 2
    assert s.rerank("p", ["x", "y", "z"]) == [0.5, 0.5, 0.5]
    assert [c for _, c, _, _ in _Falso.pedidos] == ["/rerank", "/rerank"]


def test_tamanho_errado_e_erro(url, tmp_path):
    _Falso.resposta = lambda p, c: {"vetores": []}
    with pytest.raises(ErroServico, match="0 vetores"):
        _servico(url, tmp_path).embed_documentos(["a"])


def test_tenta_de_novo_uma_vez_em_erro_5xx(url, tmp_path):
    _Falso.status = [503]
    assert _servico(url, tmp_path).embed_documentos(["a"]) == [[0.6, 0.8]]
    _Falso.status = [503, 503]
    with pytest.raises(ErroServico, match="503"):
        _servico(url, tmp_path).embed_documentos(["a"])


def test_4xx_nao_repete(url, tmp_path):
    _Falso.status = [401]
    with pytest.raises(ErroServico, match="401"):
        _servico(url, tmp_path).embed_documentos(["a"])
    assert len(_Falso.pedidos) == 1


def test_token_legivel_por_outros_e_recusado(url, tmp_path):
    env = {"ALICE_SERVICO_URL": url, "ALICE_SERVICO_TOKEN_ARQUIVO": _token(tmp_path, privado=False)}
    with pytest.raises(ErroServico, match="outras contas"):
        criar_servico(env).embed_documentos(["a"])
    assert _Falso.pedidos == []


def test_sem_token_nao_chama(url):
    with pytest.raises(ErroServico, match="token"):
        criar_servico({"ALICE_SERVICO_URL": url}).embed_documentos(["a"])


def test_erro_nao_vaza_o_token(tmp_path):
    s = ServicoHTTP(
        ler_config({"ALICE_SERVICO_URL": "http://127.0.0.1:9", "ALICE_SERVICO_TOKEN_ARQUIVO": _token(tmp_path)}),
        timeout_consulta=1,
    )
    with pytest.raises(ErroServico) as e:
        s.embed_consulta("a")
    assert "segredo-do-teste" not in str(e.value)
    assert s.saude() is False


def test_saude(url, tmp_path):
    assert _servico(url, tmp_path).saude() is True
    assert _Falso.pedidos[0][:2] == ("GET", "/saude")


def test_falso_e_deterministico_e_pega_plural():
    assert vetor_falso("cachorro") == vetor_falso("cachorro")
    f = ServicoFalso()
    q = f.embed_consulta("cachorros")
    perto, longe = f.embed_documentos(["meu cachorro", "conta de luz"])

    def dot(a, b):
        return sum(x * y for x, y in zip(a, b, strict=True))

    assert dot(q, perto) > dot(q, longe)
    f.falhar = True
    with pytest.raises(ErroServico):
        f.embed_consulta("x")
