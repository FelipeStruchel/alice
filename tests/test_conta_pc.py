"""A conta do PC (alice_lancador.conta) falando com um relay de verdade, em memória."""

import json
import os
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from alice_lancador.conta import SAIU, Conta, ContaErro
from alice_no.cli import registrar_no
from alice_no.estado import Estado
from alice_relay.app import criar_app
from alice_relay.banco import Banco
from alice_relay.config import Config
from alice_relay.email import EnviadorFalso
from alice_relay.push import PushFalso
from test_relay_contas import GoogleFalso

URL = "http://127.0.0.1:8770"


@pytest.fixture
def mundo(tmp_path):
    cfg = Config(url_publica=URL, banco=str(tmp_path / "relay.db"), administradores=["dona@exemplo.com"])
    banco = Banco(cfg.banco)
    google, email = GoogleFalso(), EnviadorFalso()
    cliente = TestClient(criar_app(cfg, banco, PushFalso(), google=google, email=email), base_url=URL)
    eventos: list[str] = []
    base = tmp_path / "alice"
    base.mkdir()
    (base / "voce.json").write_text(json.dumps({"nome": "Ana"}))
    conta = Conta(
        base,
        lambda: URL,
        http=cliente,
        ao_aprovar=lambda: eventos.append("aprovou"),
        ao_sair=lambda: eventos.append("saiu"),
    )
    with cliente:
        yield conta, cliente, banco, email, google, eventos, base
    banco.fechar()


def _entrar_email(conta, email, endereco):
    conta.email(endereco)
    return conta.codigo(email.enviados[-1][1])


def _sessao_da_dona(cliente, email):
    p = cliente.post("/v1/entrar/email", json={"email": "dona@exemplo.com"}).json()
    r = cliente.post("/v1/entrar/email/conferir", json={**p, "codigo": email.enviados[-1][1]}).json()
    return {"Authorization": f"Bearer {r['sessao']}"}


def test_entra_por_email_espera_e_liga_o_no_quando_o_acesso_sai(mundo):
    conta, cliente, _, email, _, eventos, base = mundo
    d = conta.dados()
    assert d["entrar"] == {"google": True, "email": True} and d["conta"] is None and not d["servidor_fora"]
    d = conta.email("ana@exemplo.com")
    assert d["entrada"]["metodo"] == "email" and "segredo" not in d["entrada"]
    assert 40 <= d["entrada"]["reenviar_em_s"] <= 45
    with pytest.raises(ContaErro) as e:
        conta.codigo("000000" if email.enviados[-1][1] != "000000" else "111111")
    assert e.value.codigo == "nao_confere" and e.value.dados["restam"] == 4
    d = conta.codigo(email.enviados[-1][1])
    assert d["conta"]["situacao"] == "esperando" and d["entrada"] is None
    assert d["conta"]["nome"] == "Ana"  # o nome da instalação
    assert not (base / "no" / "no.json").exists()
    if os.name == "posix":  # no Windows o arquivo fica só do usuário pela ACL, que o st_mode não mostra
        assert (base / "conta.json").stat().st_mode & 0o077 == 0

    admin = _sessao_da_dona(cliente, email)
    cliente.post(f"/v1/pedidos/{d['conta']['id']}/aprovar", headers=admin)
    d = conta.dados(atualizar=True)
    assert d["conta"]["situacao"] == "aprovada"
    assert d["no"]["registrado"] and d["no"]["ligado"] and eventos == ["aprovou"]


def test_google_pelo_navegador(mundo):
    conta, cliente, _, _, google, _, _ = mundo
    d = conta.google()
    assert d["entrada"]["endereco"].startswith(f"{URL}/v1/entrar/google/ir/")
    pedido = d["entrada"]["pedido"]
    cliente.get(f"/v1/entrar/google/ir/{pedido}", follow_redirects=False)
    google.perfis["x"] = {"sub": "1", "email": "dona@exemplo.com", "email_verified": True, "name": "Felipe"}
    cliente.get(f"/v1/entrar/google/volta?state={pedido}&code=x")
    # A conta aparece primeiro e o nó liga logo depois, no mesmo fio em segundo plano: espera os dois.
    for _ in range(100):
        d = conta.dados()
        if d["conta"] and d["no"]["ligado"]:
            break
        time.sleep(0.1)
    assert d["conta"]["admin"] and d["conta"]["situacao"] == "aprovada" and d["no"]["ligado"]
    assert conta.pedidos()["com_acesso"][0]["voce"] is True


def test_google_recusado_volta_para_os_botoes_com_o_aviso(mundo):
    conta, cliente, *_ = mundo
    pedido = conta.google()["entrada"]["pedido"]
    cliente.get(f"/v1/entrar/google/volta?state={pedido}&error=access_denied")
    for _ in range(50):
        if conta.dados()["entrada"] is None:
            break
        time.sleep(0.1)
    d = conta.dados()
    assert d["entrada"] is None and d["aviso"] == "recusou" and d["conta"] is None


def test_pc_que_ja_tinha_no_por_convite_leva_o_no_para_a_conta(mundo):
    conta, cliente, banco, email, *_, base = mundo
    estado = Estado(base / "no")
    no_id = registrar_no(estado, URL, banco.criar_convite(None, 600), "acerola", http=cliente)
    d = _entrar_email(conta, email, "dona@exemplo.com")
    assert d["conta"]["situacao"] == "aprovada"
    assert Estado(base / "no").no_id == no_id
    assert banco.no(no_id)["conta_id"] == d["conta"]["id"]


def test_sair_para_o_no_e_entrar_de_novo_religa(mundo):
    conta, _, _, email, _, eventos, base = mundo
    _entrar_email(conta, email, "dona@exemplo.com")
    d = conta.sair()
    assert d["conta"] is None and (base / "no" / SAIU).exists() and not d["no"]["ligado"]
    assert eventos == ["aprovou", "saiu"]
    d = _entrar_email(conta, email, "dona@exemplo.com")
    assert d["no"]["ligado"] and not (base / "no" / SAIU).exists()


def test_servidor_fora_do_ar(tmp_path):
    def cai(_req):
        raise httpx.ConnectError("fora")

    conta = Conta(tmp_path, lambda: URL, http=httpx.Client(transport=httpx.MockTransport(cai)))
    assert conta.dados()["servidor_fora"] is True
    with pytest.raises(ContaErro) as e:
        conta.email("ana@exemplo.com")
    assert e.value.codigo == "servidor"
