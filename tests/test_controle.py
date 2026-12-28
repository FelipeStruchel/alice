"""Supervisor com porta de controle (etapa 7c): ligar, desligar, religar, registros e config pela tela."""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from alice_lancador import controle
from alice_lancador.controle import Supervisao, conferir_config, ler_registros, mascarador, servir


@dataclass
class Comp:
    nome: str
    titulo: str
    peca: bool = False
    comando: list[str] | None = None


class GerenteFalso:
    def __init__(self, _cfg, *, sobe: dict[str, bool] | None = None):
        self.componentes = [Comp("busca", "Busca por sentido", True), Comp("api", "alice-api"), Comp("no", "nó")]
        self.sobe = sobe or {}
        self.de_pe: set[str] = set()
        self.subidas: list[str] = []
        self.paradas: list[str] = []
        self.carimbar = False

    def no_registrado(self) -> bool:
        return True

    def iniciar(self, c, avisar=print) -> bool:
        self.subidas.append(c.nome)
        ok = self.sobe.get(c.nome, True)
        if ok:
            self.de_pe.add(c.nome)
        return ok

    def parar(self, c, avisar=print) -> None:
        self.paradas.append(c.nome)
        self.de_pe.discard(c.nome)

    def caiu(self, c) -> bool:
        return c.nome not in self.de_pe


def _sup(tmp_path: Path, **kw) -> tuple[Supervisao, list[GerenteFalso]]:
    feitos: list[GerenteFalso] = []

    def fabrica(cfg):
        g = GerenteFalso(cfg, **kw)
        feitos.append(g)
        return g

    return Supervisao(tmp_path, gerente=fabrica, espera_s=0), feitos


def _situacoes(sup: Supervisao) -> dict[str, str]:
    return {p["nome"]: p["situacao"] for p in sup.instantaneo()["partes"]}


def test_ligar_sobe_na_ordem_e_marca_cada_parte(tmp_path):
    sup, g = _sup(tmp_path)
    assert sup.instantaneo()["alice"]["estado"] == "desligada"
    assert sup.ligar("bandeja", esperar=True)
    assert g[0].subidas == ["busca", "api", "no"]
    assert g[0].carimbar  # as partes que o supervisor sobe ganham hora em cada linha de log
    est = sup.instantaneo()
    assert est["alice"]["estado"] == "ligada" and est["alice"]["como"] == "bandeja"
    assert est["alice"]["api"].startswith("http://127.0.0.1:")  # o app de PC fala com a API por aqui
    assert set(_situacoes(sup).values()) == {"funcionando"}
    assert not sup.ligar("de novo")  # já ligada: nada muda


def test_parte_que_nao_sobe_fica_parada_e_o_resto_segue(tmp_path):
    sup, _ = _sup(tmp_path, sobe={"busca": False})
    sup.ligar(esperar=True)
    assert _situacoes(sup) == {"busca": "parado", "api": "funcionando", "no": "funcionando"}
    assert sup.instantaneo()["alice"]["problema"]


def test_religa_ate_tres_vezes_e_depois_para(tmp_path):
    sup, g = _sup(tmp_path)
    sup.ligar(esperar=True)
    g[0].sobe["busca"] = False
    g[0].de_pe.discard("busca")  # caiu
    for n in (1, 2, 3):
        sup.rodada()
        p = next(p for p in sup.instantaneo()["partes"] if p["nome"] == "busca")
        if n < 3:
            assert p["situacao"] == "tentando" and p["tentativa"] == n and p["caiu_em"]
    assert _situacoes(sup)["busca"] == "parado"
    assert g[0].subidas.count("busca") == 4  # a primeira subida e as 3 tentativas
    sup.rodada()
    assert g[0].subidas.count("busca") == 4  # parado não tenta mais sozinho
    g[0].sobe["busca"] = True
    sup.parte("busca", "tentar")
    assert _situacoes(sup)["busca"] == "funcionando"
    log = (tmp_path / "logs" / "supervisor.log").read_text(encoding="utf-8")
    assert "busca não voltou depois de 3 tentativas; parado" in log


def test_queda_resolvida_na_primeira_tentativa_volta_a_funcionando(tmp_path):
    sup, g = _sup(tmp_path)
    sup.ligar(esperar=True)
    g[0].de_pe.discard("no")
    sup.rodada()
    assert _situacoes(sup)["no"] == "funcionando"
    assert not sup.instantaneo()["alice"]["problema"]


def test_desligar_uma_parte_vale_ate_ligar_de_novo(tmp_path):
    sup, g = _sup(tmp_path)
    sup.ligar(esperar=True)
    sup.parte("busca", "desligar")
    sup.rodada()
    assert _situacoes(sup)["busca"] == "desligada"
    assert g[0].subidas.count("busca") == 1  # não religa o que você desligou
    with pytest.raises(controle.EstadoErrado):
        sup.parte("api", "desligar")  # o núcleo só desliga com tudo
    sup.desligar("bandeja")
    assert sup.instantaneo()["alice"]["estado"] == "desligada"
    assert g[0].paradas[-3:] == ["no", "api", "busca"]
    sup.ligar(esperar=True)
    assert _situacoes(sup)["busca"] == "funcionando"


def test_cancelar_enquanto_liga(tmp_path):
    sup, g = _sup(tmp_path)

    lento = g  # o gerente é criado dentro do ligar; a lista guarda o novo

    def fabrica(cfg):
        x = GerenteFalso(cfg)
        original = x.iniciar

        def devagar(c, avisar=print):
            time.sleep(0.2)
            return original(c, avisar)

        x.iniciar = devagar
        lento.append(x)
        return x

    sup._fabrica = fabrica
    sup.ligar()
    time.sleep(0.05)
    sup.desligar("cancelar")
    assert sup.instantaneo()["alice"]["estado"] == "desligada"
    assert len(lento[-1].subidas) < 3


# --- registros ----------------------------------------------------------------------------------------------


def test_registros_juntam_as_partes_em_ordem_e_filtram(tmp_path):
    logs = tmp_path / "logs"
    logs.mkdir()
    (logs / "whatsapp.log").write_text(
        "\n--- iniciado em 2026-12-20 13:38:00 ---\n"
        "2026-12-20 13:38:02 conexão estável, 0 eventos pendentes\n"
        "2026-12-20 13:40:11 Error: Protocol error (Runtime.callFunctionOn): Target closed\n"
        "    at linha de continuação\n",
        encoding="utf-8",
    )
    (logs / "supervisor.log").write_text(
        "2026-12-20 13:40:11 aviso whatsapp caiu; nova tentativa em 10 s (1 de 3)\n", encoding="utf-8"
    )
    linhas = ler_registros(logs)
    assert [(d["hora"], d["nivel"], d["parte"]) for d in linhas] == [
        ("13:38:02", "info", "whatsapp"),
        ("13:40:11", "erro", "whatsapp"),
        ("13:40:11", "erro", "whatsapp"),  # a continuação herda a hora e o nível da linha de cima
        ("13:40:11", "aviso", "supervisor"),  # no mesmo segundo, o supervisor vem depois
    ]
    assert linhas[-1]["texto"] == "whatsapp caiu; nova tentativa em 10 s (1 de 3)"
    so = ler_registros(logs, so_problemas=True)
    assert all(d["nivel"] != "info" for d in so)
    assert [d["parte"] for d in ler_registros(logs, ["supervisor"])] == ["supervisor"]
    assert ler_registros(logs, ["../fora"]) == []
    # O acesso de pedidos que deram certo (o app pergunta a cada 2 s) fica de fora; os que falharam ficam.
    (logs / "api.log").write_text(
        '2026-12-20 13:41:00 INFO:     127.0.0.1:60202 - "GET /api/saude HTTP/1.1" 200 OK\n'
        '2026-12-20 13:41:01 INFO:     127.0.0.1:60203 - "POST /api/conversas HTTP/1.1" 500 Internal Server Error\n',
        encoding="utf-8",
    )
    assert [d["texto"][-25:] for d in ler_registros(logs, ["api"])] == ['1.1" 500 Internal Server Error'[-25:]]


def test_ao_copiar_tira_cofre_segredos_e_telefones(tmp_path):
    from alice.cofre import Cofre

    Cofre(tmp_path / "cofre.db", tmp_path / "cofre.key").cadastrar("banco", "minha-senha-do-banco", tipo="senha")
    m = mascarador(tmp_path)
    texto = m(
        "login com minha-senha-do-banco para 5511912345678@c.us e +55 11 91234-5678, token sk-abcDEF1234567890xyzQWE"
    )
    assert "minha-senha-do-banco" not in texto
    assert "912345678" not in texto and "91234-5678" not in texto
    assert "sk-abcDEF1234567890xyzQWE" not in texto


# --- config pela tela ---------------------------------------------------------------------------------------


def test_conferir_config_diz_a_linha_e_o_que_esta_errado(tmp_path):
    texto = (
        '[embedding]\npasta = ""\nurl = "http://127.0.0.1:8765"\n\n'
        '[api]\nporta = 8766\nespera_segundos = "trinta"\n\n[api.ambiente]\nALICE_RERANK_MODO = "off"\n'
    )
    assert conferir_config(texto, tmp_path) == [
        {"linha": 7, "mensagem": "espera_segundos precisa ser um número, como 30."}
    ]
    assert conferir_config("[api]\nporta = \n", tmp_path)[0]["linha"] == 2
    assert conferir_config("[xyz]\na = 1\n", tmp_path) == [{"linha": 1, "mensagem": "a seção [xyz] não existe."}]
    assert conferir_config("[no]\nativo = 1\n", tmp_path)[0]["mensagem"] == "ativo precisa ser true ou false."
    assert conferir_config("[api]\nporta = 9000\n", tmp_path) == []


# --- a porta de controle ------------------------------------------------------------------------------------


def test_porta_de_controle_pede_a_chave_e_so_local(tmp_path):
    sup, _ = _sup(tmp_path)
    p = servir(sup, tmp_path)
    try:
        url = f"http://127.0.0.1:{p.porta}"
        assert controle.ler_controle(tmp_path) == (url, p.token)
        assert httpx.get(url + "/estado").status_code == 401
        assert httpx.get(url + "/estado", headers={"Authorization": "Bearer errada"}).status_code == 401
        cab = {"Authorization": f"Bearer {p.token}"}
        assert httpx.get(url + "/estado", headers={**cab, "Origin": "https://exemplo.com"}).status_code == 403
        assert httpx.get(url + "/estado", headers={**cab, "Host": "evil.com"}).status_code == 403
        assert httpx.get(url + "/estado", headers=cab).json()["alice"]["estado"] == "desligada"
        assert httpx.post(url + "/ligar", json={"como": "bandeja"}, headers=cab).status_code == 202
        for _ in range(50):
            if httpx.get(url + "/estado", headers=cab).json()["alice"]["estado"] == "ligada":
                break
            time.sleep(0.05)
        assert httpx.post(url + "/partes/zz/reiniciar", headers=cab).status_code == 409
        assert httpx.post(url + "/partes/busca/reiniciar", headers=cab).status_code == 202
        r = httpx.post(url + "/config/conferir", json={"texto": '[api]\nporta = "x"\n'}, headers=cab)
        assert r.json()["erros"][0]["linha"] == 2
        assert httpx.put(url + "/config", json={"texto": '[api]\nporta = "x"\n'}, headers=cab).status_code == 422
        assert httpx.put(url + "/config", json={"texto": "[api]\nporta = 8766\n"}, headers=cab).status_code == 200
        assert (tmp_path / "config.toml").read_text(encoding="utf-8") == "[api]\nporta = 8766\n"
        assert "linhas" in httpx.get(url + "/registros?so_problemas=1", headers=cab).json()
        assert httpx.get(url + "/voce", headers=cab).json() == {"nome": ""}
        assert httpx.post(url + "/voce", json={"nome": "  "}, headers=cab).status_code == 409
        assert httpx.post(url + "/voce", json={"nome": "Ana"}, headers=cab).json() == {"nome": "Ana"}
        assert httpx.get(url + "/voce", headers=cab).json() == {"nome": "Ana"}
        assert httpx.post(url + "/sair", headers=cab).status_code == 202
        assert sup.fim.is_set()
    finally:
        p.servidor.shutdown()


# --- a chave da alice-api -----------------------------------------------------------------------------------


def test_api_com_chave_recusa_quem_nao_tem_e_navegador_entra_por_codigo(tmp_path):
    from alice.api import criar_app
    from alice.llm.falso import ProvedorFalso
    from alice.nucleo import Nucleo

    n = Nucleo.abrir(tmp_path, ProvedorFalso("ok"))
    c = TestClient(criar_app(n, token="segredo-da-api", whatsapp_em_fundo=False), base_url="http://127.0.0.1:8766")
    assert c.get("/api/saude").status_code == 401
    assert c.get("/api/saude", headers={"Authorization": "Bearer outra"}).status_code == 401
    cab = {"Authorization": "Bearer segredo-da-api"}
    assert c.get("/api/saude", headers=cab).status_code == 200
    assert c.post("/api/entrar").status_code == 401
    cod = c.post("/api/entrar", headers=cab).json()["codigo"]
    assert c.get("/entrar?codigo=errado", follow_redirects=False).status_code == 403
    r = c.get(f"/entrar?codigo={cod}", follow_redirects=False)
    assert r.status_code == 303 and "httponly" in r.headers["set-cookie"].lower()
    assert "samesite=strict" in r.headers["set-cookie"].lower()
    assert c.get("/api/saude").status_code == 200  # o cookie da sessão vale no lugar da chave
    c.cookies.clear()
    assert c.get(f"/entrar?codigo={cod}", follow_redirects=False).status_code == 403  # uso único
    sem = TestClient(criar_app(n, whatsapp_em_fundo=False), base_url="http://127.0.0.1:8766")
    assert sem.get("/api/saude").status_code == 200  # sem chave configurada, vale só a defesa de host e origem
    assert sem.post("/api/entrar").status_code == 404


def test_lancador_gera_a_chave_da_api_so_do_usuario_e_passa_a_api_e_ao_no(tmp_path):
    from alice_lancador.config import carregar
    from alice_lancador.processos import Gerente
    from alice_sistema import arquivos

    g = Gerente(carregar(tmp_path))
    assert arquivos.e_privado(tmp_path / "api.token")
    assert g.componente("api").ambiente["ALICE_API_TOKEN_ARQUIVO"] == str(tmp_path / "api.token")
    assert g.componente("no").ambiente["ALICE_API_TOKEN_ARQUIVO"] == str(tmp_path / "api.token")
    antes = (tmp_path / "api.token").read_text(encoding="utf-8")
    Gerente(carregar(tmp_path))
    assert (tmp_path / "api.token").read_text(encoding="utf-8") == antes  # a mesma chave, sempre


def test_rotas_da_conta_pela_porta_de_controle(tmp_path):
    from alice_lancador.conta import Conta

    def cai(_req):
        raise httpx.ConnectError("fora")

    sup, _ = _sup(tmp_path)
    conta = Conta(tmp_path, lambda: "https://relay.exemplo.com", http=httpx.Client(transport=httpx.MockTransport(cai)))
    p = servir(sup, tmp_path, conta=conta)
    try:
        url, cab = f"http://127.0.0.1:{p.porta}", {"Authorization": f"Bearer {p.token}"}
        d = httpx.get(url + "/conta", headers=cab).json()
        assert d["servidor_fora"] is True and d["conta"] is None and d["relay"] == "https://relay.exemplo.com"
        r = httpx.post(url + "/conta/email", json={"email": "ana@exemplo.com"}, headers=cab)
        assert r.status_code == 409 and r.json()["erro"] == "servidor"
        assert httpx.post(url + "/conta/codigo", json={"codigo": "1"}, headers=cab).json()["erro"] == "pedido"
        assert httpx.post(url + "/conta/pedidos/x/apagar", headers=cab).status_code == 404
    finally:
        p.servidor.shutdown()


def test_cliente_oauth_proprio_pela_porta_de_controle(tmp_path, monkeypatch):
    from alice.conexoes import GuardaMemoria, loja

    guarda = GuardaMemoria()
    monkeypatch.setattr(loja, "GuardaCofre", lambda _base: guarda)
    sup, _ = _sup(tmp_path)
    p = servir(sup, tmp_path)
    try:
        url, cab = f"http://127.0.0.1:{p.porta}", {"Authorization": f"Bearer {p.token}"}
        assert httpx.get(url + "/conectores/cliente", headers=cab).json() == {"proprio": False, "desde": None}
        r = httpx.post(url + "/conectores/cliente", json={"texto": '{"web": {}}'}, headers=cab)
        assert r.status_code == 409 and r.json() == {"erro": "arquivo"}
        texto = '{"installed": {"client_id": "a.apps", "client_secret": "b"}}'
        assert httpx.post(url + "/conectores/cliente", json={"texto": texto}, headers=cab).json()["proprio"] is True
        assert httpx.post(url + "/conectores/cliente/voltar", headers=cab).json()["proprio"] is False
    finally:
        p.servidor.shutdown()
