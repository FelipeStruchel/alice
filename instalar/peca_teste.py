"""Uma peça de busca de mentira e um catálogo de teste assinado com uma chave descartável.

O teste de máquina limpa (``conferir.py``) usa isto para passar pelo caminho inteiro de uma peça sem baixar
modelo nenhum: catálogo assinado → instalar (pacote conferido pelo hash, ambiente Python próprio pelo uv, lock
com ``--require-hashes``) → supervisor (porta livre, token) → alice-api falando com a peça pelo contrato
``alice.busca/1``. A peça devolve vetores de trigramas, como o ``ServicoFalso`` do núcleo, e conta os pedidos
num arquivo, para o teste saber que a busca passou pelo vetor.

Tudo fica dentro da pasta da Alice (``cache/catalogo-teste``), com ``file://``, que a Alice só aceita num
catálogo lido de uma pasta.
"""

from __future__ import annotations

import hashlib
import io
import json
import tarfile
from pathlib import Path

SERVIDOR = r'''
"""Peça de teste do contrato alice.busca/1 (só biblioteca padrão)."""
import hashlib, http.server, json, math, re, sys, unicodedata
from pathlib import Path

porta, token_arq, dados = int(sys.argv[1]), sys.argv[2], Path(sys.argv[3])
token = Path(token_arq).read_text(encoding="utf-8").strip()
contagem = dados / "pedidos.json"


def tri(t):
    t = "".join(c for c in unicodedata.normalize("NFD", t.lower()) if unicodedata.category(c) != "Mn")
    g = []
    for p in re.findall(r"\w+", t):
        if len(p) >= 3:
            p = f"#{p}#"
            g += [p[i:i + 3] for i in range(len(p) - 2)]
    return g


def vetor(t, dim=256):
    v = [0.0] * dim
    for g in tri(t):
        v[int.from_bytes(hashlib.blake2b(g.encode(), digest_size=4).digest(), "big") % dim] += 1
    n = math.sqrt(sum(x * x for x in v)) or 1
    return [x / n for x in v]


def contar(rota):
    c = json.loads(contagem.read_text(encoding="utf-8")) if contagem.exists() else {}
    c[rota] = c.get(rota, 0) + 1
    contagem.write_text(json.dumps(c), encoding="utf-8")


class H(http.server.BaseHTTPRequestHandler):
    def _ok(self):
        if self.headers.get("Authorization") != "Bearer " + token:
            self.send_response(401)
            self.end_headers()
            return False
        return True

    def _json(self, obj):
        b = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self._ok():
            self._json({"contrato": "alice.busca/1", "modelo": "teste-trigramas", "onde": "processador"})

    def do_POST(self):
        if not self._ok():
            return
        corpo = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        if self.path == "/embed":
            contar("embed")
            self._json({"vetores": [vetor(t) for t in corpo["textos"]]})
        elif self.path == "/rerank":
            contar("rerank")
            q = vetor(corpo["pergunta"])
            self._json({"notas": [max(0.0, sum(a * b for a, b in zip(q, vetor(p)))) for p in corpo["passagens"]]})
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, *a):
        pass


class S(http.server.ThreadingHTTPServer):
    def server_bind(self):  # sem o getfqdn do HTTPServer, que no Mac pode levar dezenas de segundos
        import socketserver
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = "127.0.0.1", self.server_address[1]


S(("127.0.0.1", porta), H).serve_forever()
'''

# Uma dependência minúscula e pura, travada por hash, só para passar pelo --require-hashes do instalador.
LOCK = (
    "six==1.17.0 \\\n"
    "    --hash=sha256:4721f391ed90541fddacab5acf947aa0d3dc7d27b2e1e8eda2be8970586c3274 \\\n"
    "    --hash=sha256:ff70335d468e7eb6ec65b95b99d3a2836546063f63acc5171de367e834932a81\n"
)


def _sha(dados: bytes) -> str:
    return hashlib.sha256(dados).hexdigest()


def montar(pasta: Path) -> dict[str, str]:
    """Monta o catálogo de teste em ``pasta`` e devolve as variáveis para a Alice usar ele."""
    from alice_pecas import catalogo

    arquivos = pasta / "arquivos"
    arquivos.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as t:
        dados = SERVIDOR.encode()
        info = tarfile.TarInfo("busca-teste-0.1.0/servidor.py")
        info.size = len(dados)
        t.addfile(info, io.BytesIO(dados))
    pacote = arquivos / "busca-teste-0.1.0.tar.gz"
    pacote.write_bytes(buf.getvalue())
    lock = arquivos / "requisitos.txt"
    lock.write_text(LOCK, encoding="utf-8")
    manifesto = {
        "id": "busca",
        "titulo": "Busca por sentido",
        "versao": "0.1.0",
        "contrato": "alice.busca/1",
        "fonte": "teste de máquina limpa",
        "pacotes": [
            {
                "plataforma": "todas",
                "url": pacote.resolve().as_uri(),
                "sha256": _sha(pacote.read_bytes()),
                "raiz": "busca-teste-0.1.0",
            }
        ],
        "runtime": {"tipo": "python", "versao": "3.13"},
        "requisitos_python": [
            {"plataforma": "todas", "url": lock.resolve().as_uri(), "sha256": _sha(lock.read_bytes())}
        ],
        "portas": {"porta": 8765},
        "execucao": {"comando": ["{python}", "{pasta}/servidor.py", "{porta}", "{token_arquivo}", "{dados}"]},
        "saude": {"http": "/saude"},
        "espera_segundos": 30,
    }
    (pasta / "pecas" / "busca").mkdir(parents=True, exist_ok=True)
    (pasta / "pecas" / "busca" / "peca.json").write_text(json.dumps(manifesto, indent=2), encoding="utf-8")
    priv, pub = catalogo.chave_nova()  # descartável: some junto com a pasta
    conteudo = catalogo.montar(pasta)
    (pasta / "catalogo.json").write_bytes(conteudo)
    (pasta / "catalogo.json.sig").write_text(catalogo.assinar(conteudo, priv), encoding="utf-8")
    return {"ALICE_CATALOGO": str(pasta), "ALICE_CATALOGO_CHAVES": pub}
