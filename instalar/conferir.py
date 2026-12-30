"""Confere uma Alice recém-instalada numa máquina limpa (teste de máquina limpa no GitHub).

Roda com o Python que o instalador pôs em ~/.alice, depois do ``instalar.sh`` ou do ``instalar.ps1``:

    ~/.alice/nucleo/bin/python instalar/conferir.py        # Linux e Mac
    ~/.alice/nucleo/Scripts/python.exe instalar/conferir.py  # Windows

Confere que o Python e o Node são os portáteis da pasta da Alice, liga a Alice com o modelo de mentira, conversa,
acha a conversa na memória por palavra, guarda um segredo no cofre, desliga e confere que nada ficou rodando.
Não gasta nada nem chama serviço de fora.
"""

from __future__ import annotations

import contextlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx

from alice_lancador import runtimes
from alice_sistema import arquivos, chaveiro, pastas, processos

BASE = pastas.base()
SEGREDO = "valor-de-teste-que-nao-pode-vazar-7c41"


def passo(texto: str) -> None:
    print(f"== {texto}", flush=True)


def falhar(texto: str) -> None:
    print(f"FALHOU: {texto}", flush=True)
    pid = BASE / "run" / "api.pid"
    if not runtimes.WINDOWS and pid.exists():  # onde a alice-api está parada: o faulthandler escreve no log
        import signal

        with contextlib.suppress(OSError, ValueError):
            os.kill(int(pid.read_text(encoding="utf-8")), signal.SIGABRT)
            time.sleep(2)
    for log in sorted((BASE / "logs").glob("*.log")):
        print(f"--- {log.name} ---\n{log.read_text(encoding='utf-8', errors='replace')[-4000:]}")
    sys.exit(1)


def dentro_da_alice(caminho: str | None) -> bool:
    if not caminho:
        return False
    try:
        Path(caminho).resolve().relative_to(BASE.resolve())
    except ValueError:
        return False
    return True


EXTRA: dict[str, str] = {}  # o catálogo de teste, depois que ele é montado


def alice(*args: str) -> subprocess.CompletedProcess:
    exe = Path(sys.executable).with_name("alice.exe" if runtimes.WINDOWS else "alice")
    env = {**os.environ, "ALICE_LLM": "falso", "ALICE_FRENTES_TRABALHO": "0", "PYTHONFAULTHANDLER": "1", **EXTRA}
    r = subprocess.run([str(exe), *args], capture_output=True, text=True, env=env, timeout=180, check=False)  # noqa: S603
    print(r.stdout + r.stderr, flush=True)
    return r


def main() -> None:
    passo(f"pasta da Alice: {BASE}")
    if not dentro_da_alice(sys.executable):
        falhar(f"o núcleo roda num Python fora da pasta da Alice: {sys.executable}")
    situacao = runtimes.situacao()
    print(json.dumps(situacao, ensure_ascii=False, indent=2))
    if not dentro_da_alice(situacao["node"]["usando"]):
        falhar(f"o Node usado não é o portátil da Alice: {situacao['node']['usando']}")
    versao = subprocess.run([situacao["node"]["usando"], "--version"], capture_output=True, text=True, check=True)  # noqa: S603
    if versao.stdout.strip() != f"v{runtimes.NODE_VERSAO}":
        falhar(f"Node {versao.stdout.strip()}, esperado v{runtimes.NODE_VERSAO}")
    npm = runtimes.npm()
    if not npm or not dentro_da_alice(npm[-1]):
        falhar(f"o npm não é o da Alice: {npm}")

    passo("grafo no núcleo (Graphiti, o driver do Neo4j e o cliente do Gemini)")
    try:
        import google.genai  # noqa: F401
        import graphiti_core  # noqa: F401
        import neo4j  # noqa: F401
    except ImportError as e:
        falhar(f"o núcleo veio sem a parte do grafo: {e}")

    passo("ligando a Alice (modelo de mentira)")
    if alice("iniciar", "--sem-parear").returncode != 0:
        falhar("alice iniciar")
    api = "http://127.0.0.1:8766"
    with httpx.Client(base_url=api, timeout=30) as c:
        if c.get("/api/saude").status_code != 401:
            falhar("a alice-api respondeu a um pedido sem a chave dela")
        c.headers["Authorization"] = cabecalho_api()
        if c.get("/api/saude").status_code != 200:
            falhar("/api/saude")
        passo("conversa")
        cid = c.post("/api/conversas").json()["id"]
        r = c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "Meu cachorro se chama Thor."})
        if r.status_code != 200 or "event: fim" not in r.text:
            falhar(f"a conversa não terminou: {r.status_code} {r.text[:300]}")
        papeis = [m["papel"] for m in c.get(f"/api/conversas/{cid}/mensagens").json()]
        if papeis != ["felipe", "alice"]:
            falhar(f"mensagens: {papeis}")
        passo("memória (por palavra; a busca por sentido é uma peça da etapa 7b)")
        achado = c.get("/api/memoria", params={"q": "cachorro"}).json()
        if not achado or "Thor" not in achado[0]["texto"]:
            falhar(f"a memória não achou a conversa: {achado}")
        conferir_arquivos(c, cid)
        passo("cofre")
        segredo = {"tipo": "chave", "nome": f"teste-{time.time_ns()}", "campos": [{"nome": "Chave", "valor": SEGREDO}]}
        if c.post("/api/cofre", json=segredo).status_code != 201:
            falhar("cadastrar no cofre")
        if SEGREDO in c.get("/api/cofre").text:
            falhar("o valor do segredo apareceu na API")
    for arq in BASE.rglob("*"):
        if (
            arq.is_file()
            and arq.suffix in (".db", ".log", ".key", ".json", ".toml")
            and SEGREDO.encode() in arq.read_bytes()
        ):
            falhar(f"o valor do segredo está em claro em {arq}")
    chave = BASE / "cofre.key"
    if chave.exists():
        print(f"chave do cofre: arquivo de reserva (cofre do sistema: {chaveiro.disponivel()})", flush=True)
        if not arquivos.e_privado(chave):
            falhar("a chave do cofre está num arquivo que outras contas leem")
    else:
        print("chave do cofre: no cofre do sistema", flush=True)
        if not chaveiro.ler(BASE, "chave-do-cofre:cofre.key"):
            falhar("a chave do cofre não está nem no arquivo nem no cofre do sistema")
    for nome in ("aprovacao.key", "cofre.db"):
        if (BASE / nome).exists() and not arquivos.e_privado(BASE / nome):
            falhar(f"{nome} pode ser lido por outras contas")

    desligar(api)
    conferir_peca(api)
    passo("tudo certo")


def conferir_arquivos(c: httpx.Client, cid: str) -> None:
    """Um PDF mandado na conversa: as bibliotecas de ler, desenhar e montar vieram com o núcleo."""
    import base64
    import io

    passo("arquivos na conversa")
    try:
        import docx  # noqa: F401
        import openpyxl  # noqa: F401
        import xlsxwriter  # noqa: F401
        from reportlab.pdfgen import canvas
    except ImportError as e:
        falhar(f"o núcleo veio sem a parte dos arquivos: {e}")
    folha = io.BytesIO()
    pdf = canvas.Canvas(folha)
    pdf.drawString(72, 720, "Boleto da internet, R$ 119,90")
    pdf.save()
    dados = folha.getvalue()
    novo = {"conversa": cid, "nome": "boleto.pdf", "tamanho": len(dados)}
    aid = c.post("/api/arquivos/envios", json=novo).json()["id"]
    a = c.put(f"/api/arquivos/envios/{aid}", json={"de": 0, "dados": base64.b64encode(dados).decode()}).json()
    if a.get("detalhe") != "PDF, 1 página":
        falhar(f"o PDF não abriu: {a}")
    if not c.get(f"/api/arquivos/{aid}/previa").json().get("imagem", "").startswith("data:image/"):
        falhar("a prévia do PDF não saiu")
    r = c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "guarda", "arquivos": [aid]})
    if r.status_code != 200 or "event: fim" not in r.text:
        falhar(f"a mensagem com arquivo não terminou: {r.status_code} {r.text[:300]}")


def conferir_peca(api: str) -> None:
    """Etapa 7b: uma peça do catálogo assinado (de teste), instalada e ligada pela Alice."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import peca_teste

    passo("peça de teste: catálogo assinado com chave descartável")
    EXTRA.update(peca_teste.montar(BASE / "cache" / "catalogo-teste"))
    escolher_como_o_app()
    if alice("pecas", "instalar", "busca").returncode != 0:  # já instalada: tem que continuar tudo certo
        falhar("alice pecas instalar busca")
    pasta = BASE / "pecas" / "busca" / "0.1.0"
    py = pasta / "venv" / ("Scripts/python.exe" if runtimes.WINDOWS else "bin/python")
    if not py.exists():
        falhar(f"a peça não ganhou o ambiente Python próprio em {py}")
    six = subprocess.run([str(py), "-c", "import six; print(six.__version__)"], capture_output=True, text=True)  # noqa: S603
    if six.stdout.strip() != "1.17.0":
        falhar(f"a dependência travada por hash não entrou no ambiente da peça: {six.stdout}{six.stderr}")
    if alice("pecas", "busca", "pc").returncode != 0:
        falhar("alice pecas busca pc")
    alice("pecas", "listar")
    passo("ligando a Alice com a peça")
    if alice("iniciar", "--sem-parear").returncode != 0:
        falhar("alice iniciar com a peça")
    with httpx.Client(base_url=api, headers={"Authorization": cabecalho_api()}, timeout=60) as c:
        cid = c.post("/api/conversas").json()["id"]
        r = c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "A revisão do carro ficou para sexta."})
        if r.status_code != 200:
            falhar("conversa com a peça ligada")
        achado = c.get("/api/memoria", params={"q": "revisões dos carros"}).json()
        if not achado or "revisão do carro" not in achado[0]["texto"]:
            falhar(f"a memória não achou pela peça: {achado}")
    pedidos = BASE / "pecas" / "busca" / "dados" / "pedidos.json"
    contagem = json.loads(pedidos.read_text(encoding="utf-8")) if pedidos.exists() else {}
    if not contagem.get("embed"):
        falhar(f"a busca não passou pela peça (pedidos: {contagem})")
    print(f"pedidos à peça: {contagem}", flush=True)
    situacao = json.loads((BASE / "run" / "pecas" / "busca.json").read_text(encoding="utf-8"))
    print(f"portas da peça: {situacao}", flush=True)
    desligar(api)


def escolher_como_o_app() -> None:
    """A tela da primeira instalação, com "Busca neste PC": os mesmos pedidos à porta de controle, na mesma ordem
    (desktop/src/main/instalacao.ts, ``escolher``), com o supervisor de verdade."""
    from alice_lancador.controle import ler_controle

    passo("primeira instalação: escolher a busca neste PC pela porta de controle")
    exe = Path(sys.executable).with_name("alice.exe" if runtimes.WINDOWS else "alice")
    env = {**os.environ, "ALICE_LLM": "falso", **EXTRA}
    sup = subprocess.Popen(  # noqa: S603
        [str(exe), "supervisor"],
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(60):
            if (controle := ler_controle(BASE)) is not None:
                break
            time.sleep(0.5)
        else:
            falhar("o supervisor não subiu")
        url, tok = controle
        with httpx.Client(base_url=url, headers={"Authorization": f"Bearer {tok}"}, timeout=60) as c:
            r = c.post("/memoria/busca", json={"jeito": "pc", "aceito": False})
            if r.status_code != 200 or not r.json()["busca"]["peca"]:
                falhar(f"escolher a busca neste PC antes de instalar: {r.status_code} {r.text[:300]}")
            r = c.post(f"/pecas/{r.json()['busca']['peca']['id']}/instalar", json={})
            if r.status_code != 202:
                falhar(f"instalar a peça de busca: {r.status_code} {r.text[:300]}")
            for _ in range(180):
                b = c.get("/memoria").json()["busca"]
                if not b["peca"]["trabalhando"]:
                    break
                time.sleep(1)
            if b["jeito"] != "pc" or not b["peca"]["instalada"] or b["peca"]["erro"]:
                falhar(f"a busca escolhida na instalação não ficou pronta: {b}")
            c.post("/sair")
        sup.wait(timeout=60)
    finally:
        if sup.poll() is None:
            sup.kill()


def cabecalho_api() -> str:
    """A chave que o lançador gerou para a alice-api; precisa ser um arquivo só deste usuário."""
    chave = BASE / "api.token"
    if not arquivos.e_privado(chave):
        falhar("a chave da alice-api está num arquivo que outras contas leem")
    return "Bearer " + chave.read_text(encoding="utf-8").strip()


def desligar(api: str) -> None:
    passo("status e desligar")
    alice("status")  # sem relay registrado, o nó aparece fora e o status não sai com zero
    alice("parar")
    for _ in range(40):
        try:
            httpx.get(api + "/api/saude", timeout=1)
        except httpx.HTTPError:
            break
        time.sleep(0.5)
    else:
        falhar("a alice-api continuou respondendo depois de parar")
    import psutil

    meus = {p.pid for p in psutil.Process().parents()}  # no Windows, o python.exe do venv abre o de verdade
    sobra = [pid for pid, argv, _ in processos.do_usuario() if argv[:1] and dentro_da_alice(argv[0])]
    sobra = [p for p in sobra if p not in meus]
    if sobra:
        falhar(f"processos da Alice ainda rodando: {sobra}")


if __name__ == "__main__":
    main()
