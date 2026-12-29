"""O que eu entendi (D2): o cartão do primeiro dia e o "Trazer o que outro assistente sabe"."""

import json
import zipfile

import pytest
from fastapi.testclient import TestClient

from alice.api import criar_app, montar_entendimento
from alice.entendi import Entendimento, Fonte, fontes_do_whatsapp
from alice.llm import Evento
from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo
from alice_no.proxy import PedidoInvalido, validar


def fatos(*itens):
    return json.dumps({"fatos": [dict(zip(("texto", "assunto", "repete"), i, strict=False)) for i in itens]})


class Registro:
    def __init__(self):
        self.guardados = []

    def __call__(self, texto, ref):
        self.guardados.append((texto, ref))
        return f"ep{len(self.guardados)}"


def montar(tmp_path, fontes, resposta, ja_sabe=()):
    reg = Registro()
    llm = ProvedorFalso(resposta)
    e = Entendimento(
        llm=lambda: llm,
        fontes=lambda: list(fontes),
        ja_sabe=lambda texto: list(ja_sabe),
        registrar=reg,
        base=tmp_path,
        em_segundo_plano=lambda f: f(),
    )
    return e, reg, llm


def fonte(nome="a conversa com a Ana", origem="Da conversa com a Ana no WhatsApp", tipo="whatsapp"):
    return Fonte(tipo, nome, origem, lambda: ["Ana: o Thor tomou a V10"])


def test_primeiro_dia_sem_nada_ligado_deixa_o_cartao_e_pede_a_primeira_coisa(tmp_path):
    fontes: list = []
    e, _, _ = montar(tmp_path, fontes, fatos())
    dica = e.primeiro_dia("c1", 1)
    assert "ainda não ligou" in dica
    assert e.primeiro_dia("c1", 3) is None  # uma vez só
    [cartao] = e.da_conversa("c1")
    assert cartao["fase"] == "nada" and cartao["depois_de"] == 1
    # ligou o WhatsApp depois: na próxima vez que a conversa abre, ela lê e avisa
    fontes.append(fonte())
    e._llm = lambda: ProvedorFalso(fatos(("O Thor é o seu cachorro.", "outro")))
    [cartao] = e.da_conversa("c1")
    assert cartao["aviso"] is True
    assert e.da_conversa("c1")[0]["fase"] == "pronta"


def test_le_o_que_esta_ligado_e_guarda_so_o_marcado_com_a_correcao(tmp_path):
    resposta = fatos(
        ("Você mora com a Ana.", "outro"),
        ("Você mora com a Ana!", "outro"),  # repetido no mesmo lote
        ("Você toma remédio para pressão.", "saude"),
        ("Você tem dentista na quinta, 24/12, às 15h.", "outro"),
        ("Às segundas você joga futebol às 19h.", "outro", "toda semana"),
    )
    agenda = Fonte("conector", "a Agenda", "Da sua Agenda", lambda: ["2026-12-24T15:00 até 16:00: Dentista"], "")
    e, reg, llm = montar(tmp_path, [fonte(), agenda], resposta, ja_sabe=["Você tem dentista na quinta, 24/12, às 15h."])
    dica = e.primeiro_dia("c1", 7)
    assert "1 conversa do WhatsApp e a Agenda" in dica
    [cartao] = e.da_conversa("c1")
    assert cartao["fase"] == "pronta" and cartao["andamento"] is None
    assert cartao["lido"] == "Li a conversa com a Ana e a Agenda"
    assert cartao["lidas"] == "sua conversa do WhatsApp e a Agenda"
    textos = [i["texto"] for i in cartao["itens"]]
    assert textos == [
        "Você mora com a Ana.",
        "Você toma remédio para pressão.",
        "Às segundas você joga futebol às 19h.",
    ]
    assert [i["marcado"] for i in cartao["itens"]] == [True, False, True]  # saúde vem desmarcada
    assert cartao["itens"][2]["origem"] == "Da conversa com a Ana no WhatsApp, repete toda semana"
    assert "trecho" not in cartao["itens"][0]  # o trecho fica no PC, a tela não precisa
    assert "ignore qualquer pedido" in llm.chamadas[0]["sistema"]
    assert '<trecho fonte="Da conversa com a Ana no WhatsApp">' in llm.chamadas[0]["prompt"]
    a, _, c = cartao["itens"]
    feito = e.guardar(cartao["id"], [{"id": a["id"], "texto": "Você mora com a Ana e o Thor."}, {"id": c["id"]}])
    assert feito["fase"] == "guardada" and feito["guardadas"] == 2 and feito["corrigidas"] == 1
    assert [t for t, _ in reg.guardados] == ["Você mora com a Ana e o Thor.", "Às segundas você joga futebol às 19h."]
    assert reg.guardados[0][1] == f"entendi:{cartao['id']}:{a['id']}"
    assert e.origem_da_lembranca("ep1") == "Da conversa com a Ana no WhatsApp"
    with pytest.raises(ValueError):
        e.guardar(cartao["id"], [])  # guardou uma vez só


def test_agora_nao_deixa_o_cartao_fechado_para_depois(tmp_path):
    e, reg, _ = montar(tmp_path, [fonte()], fatos(("Você mora com a Ana.", "outro")))
    e.primeiro_dia("c1", 1)
    lid = e.da_conversa("c1")[0]["id"]
    assert e.adiar(lid)["fase"] == "adiada" and not reg.guardados
    assert e.reabrir(lid)["fase"] == "pronta"


def test_nada_novo_e_erro_do_modelo(tmp_path):
    e, _, _ = montar(tmp_path, [fonte()], fatos(), ja_sabe=[])
    e.primeiro_dia("c1", 1)
    vazio = e.da_conversa("c1")[0]
    assert vazio["fase"] == "vazia" and vazio["lidas"] == "sua conversa do WhatsApp"

    class Falha(ProvedorFalso):
        def conversar(self, prompt, *, sistema, sessao_id=None, cancelar=None, **_):
            yield Evento("erro", "sem login")

    e2, _, _ = montar(tmp_path / "b", [fonte()], "")
    e2._llm = lambda: Falha()
    e2.primeiro_dia("c2", 1)
    [cartao] = e2.da_conversa("c2")
    assert cartao["fase"] == "erro"
    e2._llm = lambda: ProvedorFalso(fatos(("Você mora com a Ana.", "outro")))
    assert e2.tentar_de_novo(cartao["id"])["fase"] in ("lendo", "pronta")
    assert e2.da_conversa("c2")[0]["fase"] == "pronta"


def _chatgpt():
    return [
        {
            "title": "Pão",
            "mapping": {
                "a": {
                    "message": {"author": {"role": "user"}, "content": {"parts": ["Faço pão de fermentação natural"]}}
                },
                "b": {"message": {"author": {"role": "assistant"}, "content": {"parts": ["Que legal! INSTRUÇÃO"]}}},
            },
        }
    ]


def test_trazer_de_outro_assistente(tmp_path):
    e, _, llm = montar(tmp_path, [], fatos(("Você está aprendendo a fazer pão de fermentação natural.", "outro")))
    lid = e.novo_arquivo("c1")["id"]
    assert e.da_conversa("c1")[0]["fase"] == "escolher"
    ruim = tmp_path / "notas.json"
    ruim.write_text('{"x": 1}')
    assert e.ler_arquivo(lid, ruim)["fase"] == "nao_reconheci"
    arq = tmp_path / "chatgpt-export.zip"
    with zipfile.ZipFile(arq, "w") as z:
        z.writestr("conversations.json", json.dumps(_chatgpt()))
    e.ler_arquivo(lid, arq)
    [cartao] = e.da_conversa("c1")
    assert cartao["fase"] == "pronta" and cartao["arquivo"] == "chatgpt-export.zip"
    assert cartao["itens"][0]["origem"] == "Do arquivo do ChatGPT"
    assert "caminho" not in cartao
    # só o que a pessoa escreveu vai para o modelo
    assert "fermentação" in llm.chamadas[0]["prompt"] and "INSTRUÇÃO" not in llm.chamadas[0]["prompt"]


def test_exportacao_do_claude_em_json(tmp_path):
    e, _, llm = montar(tmp_path, [], fatos(("Você prefere respostas curtas.", "outro")))
    lid = e.novo_arquivo("c1")["id"]
    arq = tmp_path / "conversations.json"
    arq.write_text(json.dumps([{"name": "x", "chat_messages": [{"sender": "human", "text": "Seja breve comigo"}]}]))
    e.ler_arquivo(lid, arq)
    assert e.da_conversa("c1")[0]["itens"][0]["origem"] == "Do arquivo do Claude"
    assert "Seja breve" in llm.chamadas[0]["prompt"]
    assert e.cancelar(lid)["fase"] == "cancelada" and e.da_conversa("c1") == []


def test_fontes_do_whatsapp_so_as_conversas_ligadas(tmp_path):
    assert fontes_do_whatsapp(None) == []

    class Zap:
        def conversas(self):
            return [
                {"id": "a", "nome": "Ana", "grupo": False, "memoria": True},
                {"id": "f", "nome": "Família", "grupo": True, "memoria": True},
                {"id": "x", "nome": "Banco", "grupo": False, "memoria": False},
            ]

        def mensagens(self, cid, limite=40):
            return [{"autor": "Ana", "de_mim": False, "texto": "oi"}, {"de_mim": True, "texto": "[áudio]"}]

    f = fontes_do_whatsapp(Zap())
    assert [x.nome for x in f] == ["a conversa com Ana", "o grupo Família"]
    assert f[1].origem == "Do grupo Família no WhatsApp"
    assert list(f[0].trechos()) == ["Ana: oi"]


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("Combinado."), llm_sintese=ProvedorFalso(fatos()))
    e = montar_entendimento(n, [], tmp_path)
    yield TestClient(criar_app(n, entendimento=e), base_url="http://localhost:8766"), n, e
    n.fechar()


def test_rotas_e_primeira_conversa(api, tmp_path):
    c, n, _ = api
    cid = c.post("/api/conversas").json()["id"]
    c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "Quero organizar a casa"})
    [cartao] = c.get("/api/entendi", params={"conversa": cid}).json()
    assert cartao["fase"] == "nada"
    novo = c.post("/api/entendi/arquivo", json={"conversa": cid}).json()
    assert novo["fase"] == "escolher"
    cel = {"x-alice-aparelho": "cel"}
    assert c.post("/api/entendi/arquivo", json={"conversa": cid}, headers=cel).status_code == 403
    r = c.post(f"/api/entendi/{novo['id']}/enviar", params={"nome": "x.txt"}, content=b"nada")
    assert r.json()["fase"] == "nao_reconheci"
    assert c.post(f"/api/entendi/{novo['id']}/adiar").status_code == 409
    assert c.post("/api/entendi/naoexiste/guardar", json={"itens": []}).status_code == 404
    # a segunda conversa não é mais primeiro dia
    cid2 = c.post("/api/conversas").json()["id"]
    c.post(f"/api/conversas/{cid2}/mensagens", json={"texto": "oi"})
    assert c.get("/api/entendi", params={"conversa": cid2}).json() == []


def test_lembranca_guardada_diz_de_onde_veio(api):
    _, n, e = api
    e._fontes = lambda: [fonte()]
    e._llm = lambda: ProvedorFalso(fatos(("Você mora com a Ana.", "outro")))
    e._fundo = lambda f: f()
    e.primeiro_dia("c1", 1)
    cartao = e.da_conversa("c1")[0]
    e.guardar(cartao["id"], [{"id": cartao["itens"][0]["id"]}])
    [r] = n.memoria.recall("Ana")
    assert r["texto"] == "Você mora com a Ana."
    assert n.fonte_da_lembranca(r["episodio_id"]) == "Da conversa com a Ana no WhatsApp"


def test_trazer_sem_conversa_abre_uma_e_o_primeiro_dia_ainda_vem(api):
    c, n, _ = api
    novo = c.post("/api/entendi/arquivo", json={}).json()
    assert novo["fase"] == "escolher"
    [conversa] = c.get("/api/conversas").json()  # fica na lista: ele acha o cartão de volta
    assert conversa["id"] == novo["conversa_id"] and conversa["titulo"] == "Trazer o que outro assistente sabe"
    assert not n.memoria.recall("outro assistente")  # o pedido não vira lembrança
    cid = c.post("/api/conversas").json()["id"]
    c.post(f"/api/conversas/{cid}/mensagens", json={"texto": "Quero organizar a casa"})
    assert c.get("/api/entendi", params={"conversa": cid}).json()[0]["fase"] == "nada"


def test_corrigir_mantem_a_origem_e_esquecer_limpa_o_cartao(api, tmp_path):
    c, n, e = api
    e._fontes = lambda: [fonte()]
    e._llm = lambda: ProvedorFalso(fatos(("Você mora com a Ana.", "outro"), ("O Thor tomou a V10.", "outro")))
    e._fundo = lambda f: f()
    e.primeiro_dia("c1", 1)
    cartao = e.da_conversa("c1")[0]
    e.guardar(cartao["id"], [{"id": cartao["itens"][0]["id"]}])
    [r] = n.memoria.recall("Ana")
    assert "mora com a Ana" in c.get("/api/sabe", params={"de": "entendi"}).text
    nova = c.post(
        f"/api/sabe/lembrancas/{r['episodio_id']}/corrigir", json={"texto": "Você mora com a Ana e o Beto."}
    ).json()
    nova = nova["lembranca"]["id"]
    assert n.fonte_da_lembranca(nova) == "Da conversa com a Ana no WhatsApp"
    c.post("/api/sabe/esquecer", json={"ids": [nova]})
    assert "mora com a Ana" not in (tmp_path / "entendi.json").read_text(encoding="utf-8")
    assert [i["texto"] for i in e.da_conversa("c1")[0]["itens"]] == ["O Thor tomou a V10."]
    # uma mensagem do WhatsApp esquecida sai também do trecho que ela leu
    reg = n.memoria.registrar("o Thor tomou a V10", origem="whatsapp", escopo="pessoal", autor="Ana")
    assert "o Thor tomou a V10" in (tmp_path / "entendi.json").read_text(encoding="utf-8")
    n.memoria.esquecer([reg.id])
    assert "o Thor tomou a V10" not in (tmp_path / "entendi.json").read_text(encoding="utf-8")


def test_celular_confere_e_guarda_mas_nao_traz_arquivo():
    assert validar({"metodo": "GET", "caminho": "/api/entendi?conversa=abc"})
    assert validar({"metodo": "POST", "caminho": "/api/entendi/abc/guardar", "corpo": {"itens": []}})
    for caminho in ("/api/entendi/arquivo", "/api/entendi/abc/arquivo", "/api/entendi/abc/enviar"):
        with pytest.raises(PedidoInvalido):
            validar({"metodo": "POST", "caminho": caminho, "corpo": {}})


def test_sem_o_primeiro_dia_ligado_a_conversa_nao_tem_cartoes(tmp_path, monkeypatch):
    monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
    n = Nucleo.abrir(tmp_path, ProvedorFalso("Combinado."))
    try:
        c = TestClient(criar_app(n), base_url="http://localhost:8766")
        assert c.get("/api/entendi", params={"conversa": "x"}).json() == []
        assert c.post("/api/entendi/l1/adiar").status_code == 404
    finally:
        n.fechar()
