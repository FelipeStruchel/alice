import json
import os
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from alice.voyage import ErroVoyage, Ritmo, ServicoVoyage, ler_chave_voyage, url_voyage
from alice_sistema import arquivos

CHAVE = "pa-chave-de-teste-123"


class _Voyage(BaseHTTPRequestHandler):
    pedidos: list = []
    falhas: list = []  # (código, cabeçalhos, corpo) a devolver antes de responder 200

    def do_POST(self):
        corpo = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        _Voyage.pedidos.append((self.path, self.headers.get("Authorization"), corpo))
        if _Voyage.falhas:
            codigo, cab, resp = _Voyage.falhas.pop(0)
            dados = json.dumps(resp).encode() if resp is not None else b""
            self.send_response(codigo)
            for k, v in cab.items():
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(dados)))
            self.end_headers()
            self.wfile.write(dados)
            return
        if self.path == "/v1/embeddings":
            # fora de ordem de propósito: o adaptador tem que ordenar por index
            data = [{"embedding": [3.0, 4.0 + i], "index": i} for i in range(len(corpo["input"]))][::-1]
            resp = {"data": data, "usage": {"total_tokens": 7 * len(corpo["input"])}}
        elif self.path == "/v1/contextualizedembeddings":
            # cada trecho de um grupo ganha um vetor; o 2º número diz a posição dele no grupo
            data = [
                {"index": i, "data": [{"embedding": [1.0, float(j)], "index": j, "text": t} for j, t in enumerate(c)]}
                for i, c in enumerate(corpo["inputs"])
            ]
            resp = {"data": data, "usage": {"total_tokens": 5}}
        else:  # /v1/rerank devolve ordenado pela nota, não pela entrada
            notas = [(i, 1.0 / (i + 1)) for i in range(len(corpo["documents"]))]
            resp = {
                "data": [{"index": i, "relevance_score": n} for i, n in sorted(notas, key=lambda x: -x[1])],
                "usage": {"total_tokens": 11},
            }
        dados = json.dumps(resp).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def log_message(self, *a):
        pass


@pytest.fixture
def url():
    _Voyage.pedidos, _Voyage.falhas = [], []
    srv = HTTPServer(("127.0.0.1", 0), _Voyage)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}"
    srv.shutdown()


class _Relogio:
    def __init__(self):
        self.t, self.esperas = 1000.0, []

    def __call__(self):
        return self.t

    def dormir(self, s):
        self.esperas.append(round(s, 3))
        self.t += s


def _srv(url, embed="voyage-4-lite", relogio=None, **kw):
    r = relogio or _Relogio()
    kw.setdefault("ritmo", Ritmo(relogio=r))
    s = ServicoVoyage(embed, chave=CHAVE, url=url, dormir=r.dormir, **kw)
    return s, r.esperas


def test_embed_documento_e_consulta_usam_input_type_e_normalizam(url):
    s, _ = _srv(url)
    v = s.embed_documentos(["a", "b"])
    assert v[0] == pytest.approx([0.6, 0.8])  # index 0, mesmo vindo por último
    assert v[1] == pytest.approx([3 / 34**0.5, 5 / 34**0.5])
    q = s.embed_consulta("pergunta")
    assert q == pytest.approx([0.6, 0.8])
    (c1, auth, corpo1), (c2, _, corpo2) = _Voyage.pedidos
    assert c1 == c2 == "/v1/embeddings" and auth == f"Bearer {CHAVE}"
    assert corpo1["input_type"] == "document" and corpo1["model"] == "voyage-4-lite"
    assert corpo2 == {"model": "voyage-4-lite", "input_type": "query", "input": ["pergunta"], "truncation": True}
    assert "Instruct" not in json.dumps(corpo2)  # nada do formato Qwen3
    assert s.uso["voyage-4-lite"].tokens == 21 and s.uso["voyage-4-lite"].pedidos == 2


def test_contextualizado_manda_uma_lista_por_lembranca(url):
    s, _ = _srv(url, embed="voyage-context-4", dimensao=512)
    v = s.embed_documentos(["x", "y", "z"])
    assert v == [[1.0, 0.0]] * 3
    caminho, _, corpo = _Voyage.pedidos[0]
    assert caminho == "/v1/contextualizedembeddings"
    assert corpo["inputs"] == [["x"], ["y"], ["z"]] and corpo["output_dimension"] == 512
    assert s.modelo == "voyage-context-4@512"


def test_contextualizado_junta_as_mensagens_da_mesma_conversa(url):
    s, _ = _srv(url, embed="voyage-context-4")
    s.conversa_de = {"x": "festa", "z": "festa", "w": "obra"}
    v = s.embed_documentos(["x", "y", "z", "w"])
    assert _Voyage.pedidos[0][2]["inputs"] == [["x", "z"], ["y"], ["w"]]
    meio = 0.5**0.5
    assert v[0] == [1.0, 0.0] and v[1] == [1.0, 0.0] and v[3] == [1.0, 0.0]
    assert v[2] == pytest.approx([meio, meio])  # "z" é o 2º trecho da conversa da festa
    s.lote = 2  # o lote não parte uma conversa ao meio
    s.embed_documentos(["x", "y", "z", "w"])
    assert [p[2]["inputs"] for p in _Voyage.pedidos[1:]] == [[["x", "z"]], [["y"], ["w"]]]
    s.embed_consultas(["x", "z"])  # pergunta vai sempre sozinha
    assert _Voyage.pedidos[-1][2]["inputs"] == [["x"], ["z"]]


def test_rerank_devolve_na_ordem_das_passagens(url):
    s, _ = _srv(url, embed=None, modelo_rerank="rerank-3-lite")
    assert s.rerank_ligado and s.rerank("q", ["p0", "p1", "p2"]) == pytest.approx([1.0, 0.5, 1 / 3])
    assert _Voyage.pedidos[0][2] == {
        "model": "rerank-3-lite",
        "query": "q",
        "documents": ["p0", "p1", "p2"],
        "truncation": True,
    }
    assert s.rerank("q", []) == [] and len(_Voyage.pedidos) == 1
    with pytest.raises(ErroVoyage, match="embedding"):
        s.embed_consulta("q")


def test_5xx_espera_cada_vez_mais_e_respeita_retry_after(url):
    s, esperas = _srv(url)
    _Voyage.falhas = [(503, {}, None), (502, {"Retry-After": "7"}, None), (500, {}, None)]
    assert len(s.embed_documentos(["a"])) == 1
    assert esperas == [2.0, 7.0, 8.0]
    assert s.uso["voyage-4-lite"].esperas == 3 and s.uso["voyage-4-lite"].pedidos == 4
    assert not s.ritmo.limitado and s.ultimo_tempo is not None


def test_429_poe_o_ritmo_de_conta_sem_cartao_para_todos_e_nao_volta_a_2s(url):
    rel = _Relogio()
    ritmo = Ritmo(relogio=rel)
    avisos = []
    a, esperas = _srv(url, relogio=rel, ritmo=ritmo, avisar=avisos.append)
    b = ServicoVoyage(None, modelo_rerank="rerank-3", chave=CHAVE, url=url, dormir=rel.dormir, ritmo=ritmo)
    _Voyage.falhas = [(429, {"Retry-After": "5"}, None), (429, {}, None)]
    a.embed_documentos(["a"])
    assert ritmo.rpm == 3 and ritmo.tpm == 10_000 and "conta sem cartão" in avisos[0]
    assert esperas == [22.0, 22.0]  # 60/3 com 10% de folga, acima do Retry-After e do 2, 4...
    b.rerank("q", ["p"])  # o outro serviço da mesma conta também espera
    a.embed_consulta("q")
    assert esperas[2:] == [22.0, 22.0]
    assert len(_Voyage.pedidos) == 5


def test_ritmo_tambem_conta_os_tokens_por_minuto():
    rel = _Relogio()
    r = Ritmo(rpm=3, tpm=10_000, relogio=rel, margem=1.0)
    r.registrar(tokens=5_000)  # metade do minuto
    assert r.espera() == 30.0
    r.registrar(tokens=100)
    assert r.espera() == 20.0
    assert not Ritmo().limitado and Ritmo().intervalo(10**6) == 0.0


def test_desiste_depois_das_tentativas(url):
    s, esperas = _srv(url, tentativas=2)
    _Voyage.falhas = [(503, {}, None)] * 2
    with pytest.raises(ErroVoyage, match="503 depois de 2 tentativas"):
        s.embed_documentos(["a"])
    assert len(esperas) == 1


def test_erro_do_pedido_nao_repete_e_nunca_mostra_a_chave(url):
    s, esperas = _srv(url)
    _Voyage.falhas = [(400, {}, {"detail": f"modelo invalido; chave {CHAVE}"})]
    with pytest.raises(ErroVoyage) as e:
        s.embed_documentos(["a"])
    assert "HTTP 400" in str(e.value) and "modelo invalido" in str(e.value) and CHAVE not in str(e.value)
    _Voyage.falhas = [(401, {}, None)]
    with pytest.raises(ErroVoyage, match="chave recusada"):
        s.embed_documentos(["a"])
    assert esperas == []


def test_chave_do_ambiente_do_arquivo_de_segredos_ou_do_arquivo_proprio(tmp_path):
    assert ler_chave_voyage({"VOYAGE_API_KEY": " k1 "}) == "k1"
    seg = tmp_path / "segredos.env"
    arquivos.gravar_privado(seg, "# chaves\nexport VOYAGE_API_KEY='k2'\nOUTRA=x\n")
    assert ler_chave_voyage({"ALICE_SEGREDOS": str(seg)}) == "k2"
    arq = tmp_path / "voyage.chave"
    arquivos.gravar_privado(arq, "k3\n")
    assert ler_chave_voyage({"ALICE_VOYAGE_CHAVE_ARQUIVO": str(arq), "VOYAGE_API_KEY": "k1"}) == "k3"
    with pytest.raises(ErroVoyage, match="sem chave"):
        ler_chave_voyage({"ALICE_HOME": str(tmp_path / "vazio")})
    if os.name == "posix":
        os.chmod(seg, 0o644)
        with pytest.raises(ErroVoyage, match="600"):
            ler_chave_voyage({"ALICE_SEGREDOS": str(seg)})


def test_url_so_https():
    assert url_voyage({}) == "https://api.voyageai.com"
    assert url_voyage({"ALICE_VOYAGE_URL": "https://ai.mongodb.com/"}) == "https://ai.mongodb.com"
    with pytest.raises(ErroVoyage, match="https"):
        url_voyage({"ALICE_VOYAGE_URL": "http://api.voyageai.com"})
