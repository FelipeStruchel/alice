"""Páginas públicas servidas pelo relay e registros de acesso que vencem em ``registros_dias`` (90 por padrão),
como a política de privacidade promete."""

import html
import logging
import re
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from alice_relay.acessos import SemIpNoLog
from alice_relay.app import criar_app
from alice_relay.banco import Banco
from alice_relay.config import Config
from alice_relay.downloads import SISTEMAS
from alice_relay.push import PushFalso

RAIZ = Path(__file__).resolve().parents[1]
SITE = RAIZ / "site"
PAGINAS = {"/": "index.html", "/baixar": "baixar.html", "/privacidade": "privacidade.html", "/termos": "termos.html"}


def _cliente(tmp_path, **cfg) -> tuple[TestClient, Banco]:
    c = Config(url_publica="http://127.0.0.1:8770", banco=str(tmp_path / "relay.db"), **cfg)
    banco = Banco(c.banco)
    return TestClient(criar_app(c, banco, PushFalso()), client=("203.0.113.9", 50000)), banco


@pytest.fixture
def com_site(tmp_path):
    cliente, banco = _cliente(tmp_path, site=str(SITE))
    with cliente:
        yield cliente, banco
    banco.fechar()


def test_as_paginas_saem_com_os_cabecalhos_de_seguranca(com_site):
    cliente, _ = com_site
    for rota, arquivo in PAGINAS.items():
        r = cliente.get(rota)
        assert r.status_code == 200, rota
        assert r.headers["content-type"].startswith("text/html")
        assert "default-src 'none'" in r.headers["content-security-policy"]
        assert r.headers["x-content-type-options"] == "nosniff"
        assert "script-src 'self';" in r.headers["content-security-policy"]
        if arquivo in ("privacidade.html", "termos.html"):
            assert r.text == (SITE / arquivo).read_text(encoding="utf-8")
    assert cliente.head("/privacidade").status_code == 200
    css = cliente.get("/arquivos/estilo.css")
    assert css.status_code == 200 and "@font-face" in css.text
    assert css.headers["cache-control"] == "public, max-age=300"
    fonte = cliente.get("/arquivos/fontes/newsreader.woff2")
    assert fonte.status_code == 200 and fonte.headers["cache-control"] == "public, max-age=86400"
    script = cliente.get("/arquivos/baixar.js")
    assert script.status_code == 200 and "javascript" in script.headers["content-type"]
    assert cliente.get("/arquivos/../index.html").status_code == 404
    assert cliente.get("/v1/saude").json()["ok"] is True


def test_sem_site_configurado_a_raiz_continua_404(tmp_path):
    cliente, banco = _cliente(tmp_path)
    with cliente:
        assert cliente.get("/").status_code == 404
        assert cliente.get("/privacidade").status_code == 404
        assert cliente.get("/v1/saude").status_code == 200
    banco.fechar()


def test_site_apontando_para_pasta_sem_as_paginas_nao_sobe(tmp_path):
    (tmp_path / "vazio").mkdir()
    with pytest.raises(ValueError, match="index.html"):
        _cliente(tmp_path, site=str(tmp_path / "vazio"))


def test_cada_pedido_vira_um_registro_sem_a_parte_depois_do_interrogacao(com_site):
    cliente, banco = com_site
    cliente.get("/termos?de=google")
    cliente.get("/nao-existe")
    registros = banco.acessos()
    assert [(a["ip"], a["metodo"], a["caminho"], a["status"]) for a in registros] == [
        ("203.0.113.9", "GET", "/termos", 200),
        ("203.0.113.9", "GET", "/nao-existe", 404),
    ]
    assert abs(registros[0]["horario"] - time.time()) < 60


def test_conexao_websocket_tambem_e_registrada(com_site):
    cliente, banco = com_site
    with cliente.websocket_connect("/v1/conexao") as ws:
        ws.receive_json()  # desafio do relay: a conexão foi aceita
    (acesso,) = [a for a in banco.acessos() if a["metodo"] == "WS"]
    assert (acesso["caminho"], acesso["status"]) == ("/v1/conexao", 101)


def test_registros_com_mais_de_90_dias_sao_apagados(tmp_path):
    banco = Banco(tmp_path / "relay.db")
    agora = time.time()
    for dias in (0, 89, 91, 400):
        banco._exec(
            "INSERT INTO acessos (horario, ip, metodo, caminho, status) VALUES (?, ?, ?, ?, ?)",
            int(agora - dias * 86400),
            f"198.51.100.{dias % 250}",
            "GET",
            "/",
            200,
        )
    assert Config().registros_dias == 90
    assert banco.apagar_acessos_antigos(90, agora) == 2
    restantes = sorted(round((agora - a["horario"]) / 86400) for a in banco.acessos())
    assert restantes == [0, 89]
    banco.fechar()


def test_a_faxina_apaga_registros_vencidos_ao_subir(tmp_path):
    c = Config(url_publica="http://127.0.0.1:8770", banco=str(tmp_path / "relay.db"), registros_dias=1)
    banco = Banco(c.banco)
    banco._exec(
        "INSERT INTO acessos (horario, ip, metodo, caminho, status) VALUES (?, ?, ?, ?, ?)",
        int(time.time() - 3 * 86400),
        "198.51.100.1",
        "GET",
        "/",
        200,
    )
    with TestClient(criar_app(c, banco, PushFalso())):
        limite = time.time() + 5
        while banco.acessos() and time.time() < limite:
            time.sleep(0.02)
    assert banco.acessos() == []
    banco.fechar()


def test_pacote_da_fila_vencido_e_apagado_mesmo_sem_novos_pacotes(tmp_path):
    banco = Banco(tmp_path / "relay.db")
    banco.enfileirar("aparelho", {"id": "e1"}, -1, 10)
    assert banco.apagar_fila_vencida() == 1
    banco.fechar()


def test_registros_dias_invalido_e_recusado():
    with pytest.raises(ValueError):
        Config(registros_dias=0)


def test_linha_do_uvicorn_com_ip_de_websocket_sai_do_log():
    filtro = SemIpNoLog()

    def registro(msg, *args):
        return logging.LogRecord("uvicorn.error", logging.INFO, __file__, 1, msg, args, None)

    assert not filtro.filter(registro('%s - "WebSocket %s" [accepted]', "203.0.113.9:1", "/v1/conexao"))
    assert not filtro.filter(registro('%s - "WebSocket %s" 403', "203.0.113.9:1", "/v1/conexao"))
    assert filtro.filter(registro("Uvicorn running on %s", "http://0.0.0.0:8770"))


# --- o conteúdo das páginas --------------------------------------------------------------------------------


def _texto(arquivo: str) -> str:
    return (SITE / arquivo).read_text(encoding="utf-8")


def test_paginas_publicadas_sem_rascunho_e_sem_nada_de_fora_alem_de_links():
    for arquivo in PAGINAS.values():
        t = _texto(arquivo)
        assert "rascunho" not in t.lower(), arquivo
        assert ".dc.html" not in t and "[versão]" not in t, arquivo
        assert "fonts.googleapis" not in t, arquivo
        # tudo o que a página carrega sozinha (estilo, ícone, imagem) vem do próprio servidor
        for alvo in re.findall(r'<(?:link|img|script)[^>]+(?:href|src)="([^"]+)"', t):
            assert alvo.startswith("/arquivos/"), (arquivo, alvo)
        # o único script é o que escolhe o botão do sistema, e nada roda de dentro do HTML (a CSP não deixa)
        scripts = re.findall(r"<script\b.*?</script>", t, flags=re.S)
        escolhe = '<script type="module" src="/arquivos/baixar.js?v=1"></script>'
        assert scripts == ([escolhe] if arquivo in ("index.html", "baixar.html") else []), arquivo
        assert not re.search(r"<[^>]+\son[a-z]+=", t), arquivo


def destino_do_download(ancora: str) -> bool:
    return ancora.removeprefix("baixar-") in SISTEMAS


def test_links_internos_e_ancoras_existem():
    ids = {a: set(re.findall(r'\bid="([^"]+)"', _texto(a))) for a in PAGINAS.values()}
    for arquivo in PAGINAS.values():
        for alvo in re.findall(r'href="([^"]+)"', _texto(arquivo)):
            if alvo.startswith("http"):
                assert alvo.startswith("https://"), alvo
                continue
            if alvo.startswith("/download/{{"):
                continue  # o servidor põe o nome do instalador (test_relay_downloads.py)
            caminho, _, ancora = alvo.partition("#")
            caminho = caminho.partition("?")[0]
            if ancora.startswith("baixar-"):  # começa o download: é o baixar.js que lê, sem âncora na página
                assert destino_do_download(ancora) and caminho == "/baixar", alvo
                continue
            destino = arquivo if not caminho else PAGINAS.get(caminho)
            if caminho.startswith("/arquivos/"):
                assert (SITE / caminho.lstrip("/")).is_file(), alvo
                continue
            assert destino, (arquivo, alvo)
            if ancora:
                assert ancora in ids[destino], (arquivo, alvo)
    for fonte in re.findall(r"url\(([^)]+)\)", (SITE / "arquivos" / "estilo.css").read_text(encoding="utf-8")):
        assert (SITE / "arquivos" / fonte).is_file(), fonte


def test_fatos_que_a_privacidade_promete():
    t = _texto("privacidade.html")
    assert "90 dias, depois são apagados" in t
    assert "Até 10 minutos, depois são apagados" in t
    assert "felipestruchel@gmail.com" in t and "Felipe Struchel" in t
    assert "15 dias" in t
    termos = _texto("termos.html")
    assert "Bauru" in termos and "30 dias" in termos


@pytest.mark.parametrize(("pagina", "markdown"), [("privacidade.html", "PRIVACIDADE.md"), ("termos.html", "TERMOS.md")])
def test_markdown_do_repositorio_acompanha_a_pagina(pagina, markdown):
    """PRIVACIDADE.md e TERMOS.md repetem as seções da página publicada, na mesma ordem."""
    secoes = [html.unescape(re.sub(r"<[^>]+>", "", s)) for s in re.findall(r"<h2 id=[^>]*>(.*?)</h2>", _texto(pagina))]
    md = (RAIZ / markdown).read_text(encoding="utf-8")
    assert secoes and secoes == re.findall(r"^## (.+)$", md, flags=re.M)
    assert "site/" + pagina in md


def test_imagem_do_relay_leva_as_paginas():
    dockerfile = (RAIZ / "deploy" / "relay" / "Dockerfile").read_text(encoding="utf-8")
    assert "COPY site /app/site" in dockerfile
