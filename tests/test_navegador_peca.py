"""O Navegador em Conectores pela porta de controle: catálogo, ligar e testar, religando, falta o Chrome, Edge."""

from __future__ import annotations

import time

import pytest

from alice_lancador.navegador_peca import NavegadorPeca, achar_chrome
from alice_lancador.pecas_controle import AcaoInvalida, Pecas
from alice_pecas import catalogo as cat_mod
from alice_pecas import manifesto as mf
from alice_pecas.estado import Estado

MANI = {
    "id": "navegador",
    "titulo": "Navegador da Alice",
    "versao": "1.2.0",
    "contrato": "alice.navegador/1",
    "pacotes": [{"plataforma": "todas", "url": "https://x/n.tgz", "sha256": "a" * 64, "tamanho": 60_000_000}],
    "runtime": {"tipo": "node", "versao": "24"},
    "portas": {"porta": 9333, "controle": 7421},
    "execucao": {"comando": ["{node}", "{pasta}/src/servidor.ts"]},
    "saude": {"tcp": True, "porta": "controle"},
    "config": {"navegador": {"padrao": "chrome"}},
    "novidades": [{"tipo": "novo", "titulo": "Baixar arquivos dos sites", "texto": "Boleto e nota fiscal."}],
}


class InstaladorFalso:
    plataforma = "linux-x64"

    def __init__(self, estado: Estado, novas: list[dict] | None = None, falhar: str = ""):
        self.estado = estado
        self.novas = novas or []
        self.falhar = falhar
        self._baixar = None

    def atualizacoes(self):
        return [n for n in self.novas if n["id"] in self.estado.instaladas()]

    def variante(self, _m, _cfg):
        return None

    def config_de(self, _m, cfg):
        return cfg or {}

    def instalar(self, pid, config=None, ligar=True):
        if self.falhar:
            raise RuntimeError(self.falhar)
        with self.estado.mudar() as d:
            d["pecas"][pid] = {"versao": "1.2.0", "ligada": ligar, "manifesto": MANI, "config": {"navegador": "chrome"}}
        return d["pecas"][pid]


class ChromeFalso:
    """O instalador do Chrome sem rede: instala na hora e chama o depois."""

    def __init__(self):
        self.estado = None
        self.chamadas: list[str] = []

    def dados(self):
        return {"sistema": "windows", "pede_senha": False, "tamanho_bytes": 100_000_000, "instalando": self.estado}

    def instalar(self, depois):
        self.chamadas.append("instalar")
        self.estado = {"fase": "abrindo"}
        depois()

    def cancelar(self):
        self.chamadas.append("cancelar")

    def mostrar_senha(self):
        self.chamadas.append("mostrar_senha")


class Mundo:
    """O supervisor de mentira: a parte do navegador e o canal de controle dele."""

    def __init__(self):
        self.parte: dict | None = None
        self.religou = 0
        self.tentou = 0
        self.teste = (200, {"ok": True})
        self.chrome_vivo = {"achado": True, "nome": "Chrome", "edge": False}

    def religar(self):
        self.religou += 1
        self.parte = {"situacao": "funcionando", "tentativa": 0, "tentativas": 3, "desde": "x", "caiu_em": None}

    def chamar(self, metodo, rota):
        if rota == "/testar":
            return self.teste
        if rota == "/estado":
            return 200, {"parado": False, "chrome": self.chrome_vivo}
        return 404, {}


def _montar(tmp_path, *, instalada=None, novas=None, falhar="", sem_chrome=False):
    est = Estado(tmp_path)
    if instalada is not None:
        with est.mudar() as d:
            d["pecas"]["navegador"] = instalada
    inst = InstaladorFalso(est, novas, falhar)
    m = mf.de_dict(MANI)
    cat = cat_mod.Catalogo(pecas={"navegador": m})
    pecas = Pecas(tmp_path, catalogo=lambda: cat, instalador=lambda _c: inst)
    mundo = Mundo()
    nav = NavegadorPeca(
        tmp_path,
        pecas,
        parte=lambda: mundo.parte,
        religar=mundo.religar,
        tentar=lambda: setattr(mundo, "tentou", mundo.tentou + 1),
        chamar=mundo.chamar,
        chrome=lambda: {"achado": not sem_chrome, "nome": None if sem_chrome else "Chrome", "edge": True},
        espera_parte_s=2,
        instalador_chrome=ChromeFalso(),
        vigia_intervalo_s=0.05,
    )
    return nav, pecas, mundo, est


def _esperar(cond, s=3.0):
    fim = time.monotonic() + s
    while time.monotonic() < fim:
        if cond():
            return
        time.sleep(0.02)
    raise AssertionError("não chegou lá")


def test_antes_de_ligar_mostra_o_catalogo_e_o_tamanho(tmp_path):
    nav, *_ = _montar(tmp_path)
    d = nav.dados()
    assert d["no_catalogo"] and not d["instalada"]
    assert d["catalogo"] == {"versao": "1.2.0", "download_bytes": 60_000_000, "publicado_em": ""}
    assert d["chrome"] == {"achado": True, "nome": "Chrome", "edge": True}  # sem o navegador rodando: pelo PC
    assert d["ligando"] is None and d["parte"] is None


def test_ligar_instala_religa_e_testa_ate_pronto(tmp_path):
    nav, _, mundo, est = _montar(tmp_path)
    nav.agir("ligar")
    _esperar(lambda: (nav.ligando or {}).get("fase") == "pronto")
    assert est.info("navegador")["ligada"] and mundo.religou == 1
    d = nav.dados()
    assert d["parte"]["situacao"] == "funcionando"
    assert d["chrome"] == mundo.chrome_vivo  # com ele rodando, quem diz é o navegador
    nav.visto()
    assert nav.dados()["ligando"] is None


def test_teste_sem_chrome_vira_falta_o_chrome(tmp_path):
    nav, _, mundo, _ = _montar(tmp_path)
    mundo.teste = (409, {"ok": False, "erro": "chrome_ausente: o Google Chrome não está instalado"})
    nav.agir("ligar")
    _esperar(lambda: (nav.ligando or {}).get("fase") == "falta_chrome")


def test_teste_que_falha_mostra_a_frase_sem_o_codigo(tmp_path):
    nav, _, mundo, _ = _montar(tmp_path)
    mundo.teste = (409, {"ok": False, "erro": "navegador_indisponivel: o Chrome não abriu a página (500)"})
    nav.agir("ligar")
    _esperar(lambda: (nav.ligando or {}).get("fase") == "erro")
    assert nav.ligando["erro"] == "o Chrome não abriu a página (500)"


def test_download_que_falha_volta_com_o_erro(tmp_path):
    nav, pecas, _, est = _montar(tmp_path, falhar="a conexão caiu")
    nav.agir("ligar")
    _esperar(lambda: (nav.ligando or {}).get("fase") == "erro")
    assert nav.ligando["erro"] == "a conexão caiu" and est.info("navegador") is None


def test_ja_instalado_e_desligado_liga_na_hora(tmp_path):
    nav, _, mundo, est = _montar(tmp_path, instalada={"versao": "1.2.0", "ligada": False, "manifesto": MANI})
    assert not nav.dados()["ligada"]
    nav.agir("ligar")
    _esperar(lambda: (nav.ligando or {}).get("fase") == "pronto")
    assert est.info("navegador")["ligada"] and mundo.religou == 1


def test_ligado_nao_liga_de_novo(tmp_path):
    nav, *_ = _montar(tmp_path, instalada={"versao": "1.2.0", "ligada": True, "manifesto": MANI})
    with pytest.raises(AcaoInvalida):
        nav.agir("ligar")


def test_desligar_tira_de_ligados_e_religa(tmp_path):
    nav, _, mundo, est = _montar(tmp_path, instalada={"versao": "1.2.0", "ligada": True, "manifesto": MANI})
    nav.agir("desligar")
    _esperar(lambda: mundo.religou == 1)
    assert est.info("navegador")["ligada"] is False


def test_religando_e_nao_religou_vem_da_parte(tmp_path):
    nav, _, mundo, _ = _montar(tmp_path, instalada={"versao": "1.2.0", "ligada": True, "manifesto": MANI})
    mundo.parte = {"situacao": "tentando", "tentativa": 2, "tentativas": 3, "caiu_em": "2026-12-28T15:41:00-0300"}
    p = nav.dados()["parte"]
    assert p["situacao"] == "tentando" and p["tentativa"] == 2 and p["caiu_em"].startswith("2026-12-28T15:41")
    mundo.parte = {"situacao": "parado", "tentativa": 3, "tentativas": 3, "motivo": "não voltou"}
    assert nav.dados()["parte"]["situacao"] == "parado"
    nav.agir("tentar")
    assert mundo.tentou == 1


def test_versao_nova_que_espera_traz_o_que_muda(tmp_path):
    nav, *_ = _montar(
        tmp_path,
        instalada={"versao": "1.1.0", "anterior": "1.0.0", "ligada": True, "manifesto": MANI},
        novas=[{"id": "navegador", "de": "1.1.0", "para": "1.2.0", "espera_voce": "pede permissão nova"}],
    )
    a = nav.dados()["atualizacao"]
    assert a["para"] == "1.2.0" and a["espera_voce"] == "pede permissão nova"
    assert a["novidades"] == [{"tipo": "novo", "titulo": "Baixar arquivos dos sites", "texto": "Boleto e nota fiscal."}]
    nav.agir("ficar")
    assert nav.dados()["atualizacao"] is None


def test_atualizar_sozinha_desligado_nao_atualiza(tmp_path):
    nav, pecas, _, est = _montar(
        tmp_path,
        instalada={"versao": "1.1.0", "ligada": True, "manifesto": MANI},
        novas=[{"id": "navegador", "de": "1.1.0", "para": "1.2.0", "espera_voce": ""}],
    )
    nav.agir("atualizar_sozinha", {"sim": False})
    assert nav.dados()["atualizar_sozinha"] is False
    assert pecas.atualizar_sozinhas(lambda: None) == []
    nav.agir("atualizar_sozinha", {"sim": True})
    assert pecas.atualizar_sozinhas(lambda: None) == ["navegador"]


def test_usar_edge_grava_a_escolha_e_testa(tmp_path):
    nav, _, mundo, est = _montar(
        tmp_path, instalada={"versao": "1.2.0", "ligada": True, "manifesto": MANI, "config": {}}
    )
    nav.agir("usar_edge")
    _esperar(lambda: (nav.ligando or {}).get("fase") == "pronto")
    assert est.info("navegador")["config"]["navegador"] == "edge" and nav.dados()["usa"] == "edge"


def test_usar_edge_sem_edge_recusa(tmp_path):
    nav, *_ = _montar(tmp_path, instalada={"versao": "1.2.0", "ligada": True, "manifesto": MANI})
    nav._chrome = lambda: {"achado": False, "nome": None, "edge": False}
    with pytest.raises(AcaoInvalida):
        nav.agir("usar_edge")


def test_acao_desconhecida_e_sem_peca(tmp_path):
    nav, *_ = _montar(tmp_path)
    with pytest.raises(AcaoInvalida):
        nav.agir("formatar")
    with pytest.raises(AcaoInvalida):
        nav.agir("desligar")


def test_achar_chrome_em_cada_sistema():
    win = {"ProgramFiles": r"C:\PF", "LOCALAPPDATA": r"C:\U\L"}
    tem = {r"C:\U\L/Google/Chrome/Application/chrome.exe", r"C:\PF/Microsoft/Edge/Application/msedge.exe"}

    def existe(p):
        return p.replace("\\", "/") in {t.replace("\\", "/") for t in tem}

    assert achar_chrome("win32", win, existe) == {"achado": True, "nome": "Chrome", "edge": True}
    assert achar_chrome("darwin", {"HOME": "/Users/a"}, lambda p: p == "/Applications/Chromium.app") == {
        "achado": True,
        "nome": "Chromium",
        "edge": False,
    }
    assert achar_chrome("linux", {}, lambda _p: False, lambda e: None) == {"achado": False, "nome": None, "edge": False}
    assert achar_chrome("linux", {}, lambda _p: False, lambda e: "/usr/bin/x" if e == "microsoft-edge" else None)[
        "edge"
    ]


def test_manifesto_aceita_novidades_e_recusa_tipo_errado():
    assert mf.de_dict(MANI).novidades[0]["titulo"] == "Baixar arquivos dos sites"
    with pytest.raises(mf.ManifestoInvalido):
        mf.de_dict({**MANI, "novidades": [{"tipo": "talvez", "titulo": "x"}]})
    with pytest.raises(mf.ManifestoInvalido):
        mf.de_dict({**MANI, "novidades": [{"titulo": "x", "link": "https://x"}]})


def test_do_app_ao_supervisor_pela_api_e_pelo_no(tmp_path):
    """O app (PC ou celular pelo nó) pergunta à API, que repassa à porta de controle do supervisor."""
    from fastapi.testclient import TestClient

    from alice.api import criar_app
    from alice.llm.falso import ProvedorFalso
    from alice.nucleo import Nucleo
    from alice.peca_navegador import SupervisorNavegador
    from alice_lancador.controle import Supervisao, servir
    from alice_no import proxy

    nav, _, mundo, _ = _montar(tmp_path)
    p = servir(Supervisao(tmp_path, espera_s=0), tmp_path, navegador=nav)
    n = Nucleo.abrir(tmp_path / "nucleo", ProvedorFalso("ok"))
    try:
        c = TestClient(
            criar_app(n, whatsapp_em_fundo=False, supervisor_nav=SupervisorNavegador(tmp_path)),
            base_url="http://localhost:8766",
        )
        assert c.get("/api/navegador/peca").json()["catalogo"]["versao"] == "1.2.0"
        assert c.post("/api/navegador/peca/ligar").status_code == 200
        _esperar(lambda: c.get("/api/navegador/peca").json()["ligando"]["fase"] == "pronto")
        r = c.post("/api/navegador/peca/ligar")
        assert r.status_code == 409 and "já está ligado" in r.json()["detail"]
        assert c.post("/api/navegador/peca/formatar").status_code == 404
        assert c.post("/api/navegador/peca/atualizar_sozinha", json={"sim": False}).json()["atualizar_sozinha"] is False
        # sem supervisor (a Alice rodando direto do código)
        sem = TestClient(criar_app(n, whatsapp_em_fundo=False), base_url="http://localhost:8766")
        r = sem.get("/api/navegador/peca")
        assert r.status_code == 200 and r.json() is None
        assert sem.post("/api/navegador/peca/ligar").status_code == 409
    finally:
        p.servidor.shutdown()
        n.fechar()
    # o supervisor parou: 503 com a frase
    (tmp_path / "run" / "controle.json").unlink(missing_ok=True)
    n = Nucleo.abrir(tmp_path / "nucleo", ProvedorFalso("ok"))
    try:
        c = TestClient(criar_app(n, supervisor_nav=SupervisorNavegador(tmp_path)), base_url="http://localhost:8766")
        r = c.get("/api/navegador/peca")
        assert r.status_code == 503 and "não está rodando" in r.json()["detail"]
    finally:
        n.fechar()
    # o celular liga, tenta e atualiza; desligar, desinstalar e voltar ficam no PC
    for ok in ("/api/navegador/peca", "/api/navegador/peca/ligar", "/api/navegador/peca/usar_edge"):
        proxy.validar({"metodo": "POST", "caminho": ok})
    for nao in ("/api/navegador/peca/desligar", "/api/navegador/peca/desinstalar", "/api/navegador/peca/voltar"):
        with pytest.raises(proxy.PedidoInvalido):
            proxy.validar({"metodo": "POST", "caminho": nao})


def test_desinstalar_apaga_o_perfil_e_guarda_as_regras(tmp_path):
    nav, pecas, mundo, est = _montar(tmp_path, instalada={"versao": "1.2.0", "ligada": True, "manifesto": MANI})
    pecas._instalador = lambda _c: _Remove(est)
    dados = est.pasta_dados("navegador")
    (dados / "perfil" / "Default").mkdir(parents=True)
    (dados / "config.json").write_text('{"sites": {"github.com": "livre"}}', encoding="utf-8")
    nav.agir("desinstalar")
    _esperar(lambda: not (dados / "perfil").exists())
    assert est.info("navegador") is None and (dados / "config.json").exists()


class _Remove:
    def __init__(self, est):
        self.est = est

    def remover(self, pid):
        with self.est.mudar() as d:
            d["pecas"].pop(pid)


def test_instalar_o_chrome_e_depois_testa(tmp_path):
    nav, _, mundo, _ = _montar(tmp_path, instalada={"versao": "1.2.0", "ligada": True, "manifesto": MANI})
    mundo.parte = {"situacao": "funcionando", "tentativa": 0, "tentativas": 3}
    mundo.chrome_vivo = {"achado": False, "nome": None, "edge": True}
    nav._chrome = lambda: {"achado": False, "nome": None, "edge": True}
    d = nav.dados()
    assert d["instalar_chrome"]["tamanho_bytes"] == 100_000_000 and not d["instalar_chrome"]["pede_senha"]
    nav.agir("instalar_chrome")
    assert nav.chrome_inst.chamadas == ["instalar"]
    assert nav.ligando["fase"] == "pronto" and nav.chrome_inst.estado is None  # testou e limpou
    nav.agir("mostrar_senha")
    assert nav.chrome_inst.chamadas[-1] == "mostrar_senha"


def test_instalou_o_chrome_por_fora_e_a_alice_percebe(tmp_path):
    nav, _, mundo, _ = _montar(tmp_path, instalada={"versao": "1.2.0", "ligada": True, "manifesto": MANI})
    mundo.parte = {"situacao": "funcionando", "tentativa": 0, "tentativas": 3}
    mundo.chrome_vivo = {"achado": False, "nome": None, "edge": False}
    tem = {"sim": False}
    nav._chrome = lambda: {"achado": tem["sim"], "nome": "Chrome" if tem["sim"] else None, "edge": False}
    nav.agir("vigiar_chrome")
    time.sleep(0.1)
    assert nav.ligando is None
    tem["sim"] = True
    _esperar(lambda: (nav.ligando or {}).get("fase") == "pronto")
