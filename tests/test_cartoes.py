"""O cartão na conversa: o modelo só propõe, o clique dele cria. Cada situação dos quadros 1 a 4 e 15 a 17."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from alice import propostas
from alice.api import criar_app
from alice.llm.falso import ProvedorFalso
from alice.nucleo import Nucleo
from alice_no import proxy

SP = ZoneInfo("America/Sao_Paulo")
SEGUNDA = datetime(2026, 12, 28, 10, 12, tzinfo=SP)


class Agenda:
    """Painel de conector que marca compromissos."""

    nome = "google-agenda"

    def __init__(self):
        self.marcados, self.cai = [], False

    def marca_compromissos(self):
        return True

    def marcar(self, titulo, inicio):
        if self.cai:
            raise RuntimeError("sem conexão")
        self.marcados.append((titulo, inicio))

    def pedidos(self):
        return []


class Casa:
    def __init__(self, pasta, monkeypatch):
        monkeypatch.delenv("ALICE_CHAVE_MESTRA", raising=False)
        monkeypatch.setenv("ALICE_FUSO", "America/Sao_Paulo")
        self.t = SEGUNDA
        self.pasta = pasta
        self.propor = lambda: None  # o que o modelo chama durante a resposta

        def responde(prompt, sistema):
            self.propor()
            return "Deixei o lembrete pronto. Ele só vale depois que você criar."

        self.n = Nucleo.abrir(pasta, ProvedorFalso(responde))
        self.n.lembretes.agora = lambda: self.t
        self.agenda = Agenda()
        self.c = TestClient(criar_app(self.n), base_url="http://localhost:8766")
        self.conversa = self.c.post("/api/conversas").json()["id"]
        # O servidor de ferramentas usa o relógio do computador; aqui, o do teste.
        monkeypatch.setattr(propostas, "Lembretes", self._lembretes)

    def _lembretes(self, db):
        from alice.lembretes import Lembretes

        return Lembretes(db, agora=lambda: self.t)

    def pedir(self, texto, propor):
        """Manda uma mensagem; `propor` é o que o modelo faz. Devolve os cartões como a tela recebe ao reabrir."""
        self.propor = propor
        r = self.c.post(f"/api/conversas/{self.conversa}/mensagens", json={"texto": texto})
        assert "event: fim" in r.text
        self.ao_vivo = "event: cartoes" in r.text
        return self.c.get(f"/api/conversas/{self.conversa}/mensagens").json()[-1]["cartoes"]

    def lembrete(self, o_que, quando="", frente="", compromisso=False):
        return propostas.lembrete(self.pasta, o_que, quando, frente, compromisso)

    def um(self, o_que, quando="", **k):
        cartoes = self.pedir("me lembra", lambda: self.lembrete(o_que, quando, **k))
        assert len(cartoes) == 1
        return cartoes[0]

    def agir(self, c, acao, **corpo):
        r = self.c.post(f"/api/lembretes/cartoes/{c['id']}/{acao}", json=corpo)
        assert r.status_code == 200, r.text
        return r.json()

    def lista(self):
        return self.c.get("/api/lembretes").json()["lembretes"]


@pytest.fixture
def casa(tmp_path, monkeypatch):
    # O começo da resposta é medido no relógio de verdade; as propostas, no do teste.
    x = Casa(tmp_path, monkeypatch)
    x.t = SEGUNDA
    monkeypatch.setattr("alice.nucleo.datetime", _Relogio(x))
    yield x
    x.n.fechar()


class _Relogio:
    def __init__(self, casa):
        self.casa = casa

    def now(self, fuso=None):
        return self.casa.t.astimezone(fuso)

    fromisoformat = staticmethod(datetime.fromisoformat)


def frase(c):
    return "".join(c["partes"])


def test_me_lembra_so_propoe_e_o_clique_cria(casa):
    c = casa.um("pagar o boleto da internet", "amanhã às 9h")
    assert casa.ao_vivo and c["tipo"] == "lembrete" and c["situacao"] == "pronto"
    i = c["itens"][0]
    assert (i["titulo"], i["negrito"], i["resto"]) == (
        "Pagar o boleto da internet", "Amanhã, às 9:00.", "Terça, 29 de dezembro.")  # fmt: skip
    assert casa.lista() == []  # nada nasce sem o clique
    c = casa.agir(c, "aceitar")
    assert c["situacao"] == "criado"
    assert frase(c) == "Lembrete criado para amanhã, às 9:00: pagar o boleto da internet."
    casa.agir(c, "aceitar")  # dois cliques não criam dois
    lista = casa.lista()
    assert len(lista) == 1 and lista[0]["conversa"] == {"id": casa.conversa, "titulo": "me lembra"}
    # Desfazer apaga na hora e deixa a porta aberta.
    c = casa.agir(c, "desfazer")
    assert casa.lista() == [] and c["situacao"] == "recusado"
    assert c["frase"] == "Lembrete não criado: pagar o boleto da internet."
    assert casa.agir(c, "aceitar")["situacao"] == "criado" and len(casa.lista()) == 1


def test_agora_nao(casa):
    c = casa.agir(casa.um("Pagar o boleto", "amanhã às 9h"), "recusar")
    assert c["frase"] == "Lembrete não criado: pagar o boleto." and casa.lista() == []


def test_mudar_no_proprio_cartao(casa):
    thor = casa.n.frentes.criar("Thor")["id"]
    c = casa.um("Pagar o boleto", "amanhã às 9h")
    r = casa.c.post(f"/api/lembretes/cartoes/{c['id']}/aceitar", json={"quando": "quando der"})
    assert r.status_code == 422 and r.json()["detail"].startswith("Não entendi quando. Escreva, por exemplo,")
    assert casa.lista() == []
    casa.agir(c, "aceitar", titulo="Pagar a internet", quando="amanhã às 14h", frente_id=thor)
    x = casa.lista()[0]
    assert (x["titulo"], x["frente"]["nome"]) == ("Pagar a internet", "Thor")
    assert x["em"] == "2026-12-29T17:00:00+00:00"


def test_sem_dizer_quando_pergunta_e_so_cria_com_a_hora(casa):
    c = casa.um("Ligar para o dentista")
    assert c["situacao"] == "sem_hora"
    assert casa.agir(c, "aceitar")["situacao"] == "sem_hora" and casa.lista() == []
    assert casa.agir(c, "aceitar", quando="hoje às 18h")["situacao"] == "criado"


def test_quando_que_ela_nao_entende_volta_para_o_modelo(casa):
    r = casa.lembrete("Ligar", "quando der")
    assert not r["ok"] and "Escreva, por exemplo" in r["erro"]


def test_a_hora_pedida_ja_passou(casa):
    c = casa.um("Levar o lixo reciclável", "hoje às 8h")
    assert c["situacao"] == "passou"
    assert (c["itens"][0]["resto"], c["itens"][0]["negrito"]) == ("Hoje às 8:00 já passou.", "Amanhã, às 8:00?")
    casa.agir(c, "aceitar")
    assert casa.lista()[0]["em"] == "2026-12-29T11:00:00+00:00"


def test_que_se_repete(casa):
    casa.n.frentes.criar("Casa")
    c = casa.um("Pôr o lixo reciclável para fora", "toda segunda às 7h", frente="casa")
    i = c["itens"][0]
    assert (i["negrito"], i["resto"], i["frente"]["nome"]) == (
        "Toda segunda, às 7:00.", "O primeiro é na segunda, 4/1.", "Casa")  # fmt: skip
    assert frase(casa.agir(c, "aceitar")).startswith("Lembrete criado para toda segunda, às 7:00: pôr o lixo")


def test_varios_num_cartao_so(casa):
    casa.n.frentes.criar("Thor")

    def dois():
        casa.lembrete("Pagar o boleto da internet", "amanhã às 9h")
        casa.lembrete("Levar o Thor para a vacina", "quinta às 14h", "Thor")
        casa.lembrete("Levar o Thor para a vacina", "quinta às 14h", "Thor")  # chamou de novo sem querer

    c = casa.pedir("me lembra dos dois", dois)
    assert len(c) == 1 and [i["linha"] for i in c[0]["itens"]] == ["Amanhã, às 9:00", "Quinta, 31/12, às 14:00"]
    c = casa.agir(c[0], "aceitar", quais=[1])
    assert [x["titulo"] for x in casa.lista()] == ["Levar o Thor para a vacina"]
    assert frase(c) == "Lembrete criado para quinta, 31/12, às 14:00: levar o Thor para a vacina."


def test_compromisso_avisa_uma_hora_antes_e_marca_na_agenda_so_se_ele_marcar(casa):
    c = casa.um("Dentista", "6/1 às 14h", compromisso=True)
    assert not c["agenda"]  # sem a Google Agenda conectada, a caixa não aparece
    assert c["itens"][0]["evento"] == "Quarta, 6/1, às 14:00."
    assert c["itens"][0]["negrito"] == "Te aviso 1 hora antes, às 13:00."
    casa.n.agenda_conectada = lambda: casa.agenda
    casa.agir(casa.um("Dentista", "6/1 às 14h", compromisso=True), "aceitar")
    assert casa.agenda.marcados == [] and casa.lista()[0]["em"] == "2027-01-06T16:00:00+00:00"
    c = casa.um("Reunião da escola", "7/1 às 14h", compromisso=True)
    assert c["agenda"]
    c = casa.agir(c, "aceitar", na_agenda=True)
    assert casa.agenda.marcados == [("Reunião da escola", "2027-01-07T14:00-03:00")] and c["agenda_ficou"] == "ok"
    casa.agenda.cai = True
    c = casa.agir(casa.um("Consulta do Thor", "8/1 às 14h", compromisso=True), "aceitar", na_agenda=True)
    assert c["situacao"] == "criado" and c["agenda_ficou"] == "falhou"  # o lembrete fica


def test_ja_tem_um_parecido(casa):
    casa.n.lembretes.criar("Pagar a internet", "amanhã às 10h")
    c = casa.um("Pagar o boleto da internet", "amanhã às 9h")
    assert c["situacao"] == "igual" and c["parecido"] == "pagar a internet, amanhã às 10:00."
    ficou = casa.agir(c, "recusar")
    assert ficou["frase"] == "Fiquei com o lembrete que já existia: pagar a internet, amanhã às 10:00."
    assert casa.agir(c, "aceitar")["situacao"] == "criado" and len(casa.lista()) == 2


def test_mudar_e_apagar_pela_conversa(casa):
    x = casa.n.lembretes.criar("Pagar o boleto da internet", "amanhã às 9h")
    assert propostas.ver(casa.pasta)["lembretes"][0]["id"] == x["id"]
    c = casa.pedir("passa o boleto para as 14h", lambda: propostas.mudar(casa.pasta, x["id"], "amanhã às 14h", False))
    i = c[0]["itens"][0]
    assert c[0]["tipo"] == "mudar" and (i["dia"], i["antes"], i["depois"]) == ("Amanhã", "às 9:00", "às 14:00")
    assert (i["botao_sim"], i["botao_nao"]) == ("Mudar para 14:00", "Deixar às 9:00")
    assert casa.lista()[0]["em"] == x["em"]
    mudado = casa.agir(c[0], "aceitar")
    assert frase(mudado) == "Lembrete mudado para amanhã, às 14:00: pagar o boleto da internet."
    casa.agir(c[0], "desfazer")
    assert casa.lista()[0]["em"] == x["em"]
    assert casa.agir(c[0], "recusar")["frase"] == "Lembrete mantido: pagar o boleto da internet."

    c = casa.pedir("não precisa mais", lambda: propostas.mudar(casa.pasta, x["id"], "", True))
    assert c[0]["tipo"] == "apagar" and c[0]["situacao"] == "pronto" and len(casa.lista()) == 1
    assert casa.agir(c[0], "aceitar")["frase"] == "Lembrete apagado: pagar o boleto da internet."
    assert casa.lista() == []
    casa.agir(c[0], "desfazer")
    assert len(casa.lista()) == 1


def test_tarefa_agendada_tem_o_proprio_cartao(casa):
    r = propostas.tarefa(casa.pasta, "Conferir no grupo quem confirmou", "todo dia às 19h", "Festa")
    assert not r["ok"] and r["frentes"] == []  # sem frente não há tarefa
    festa = casa.n.frentes.criar("Festa da Bia")["id"]
    proposta = lambda: propostas.tarefa(  # noqa: E731
        casa.pasta, "Conferir no grupo quem confirmou", "todo dia às 19h, até 9/1", "festa da bia"
    )
    c = casa.pedir("todo dia às 7 confere", proposta)[0]
    assert c["tipo"] == "tarefa" and (c["itens"][0]["negrito"], c["itens"][0]["resto"]) == (
        "Todo dia, às 19:00,", "até 9/1")  # fmt: skip
    assert casa.n.frentes.tarefas(festa) == []
    c = casa.agir(c, "aceitar")
    assert c["situacao"] == "agendado" and casa.n.frentes.tarefas(festa)[0]["repete"] and casa.lista() == []
    casa.agir(c, "desfazer")
    assert casa.n.frentes.tarefas(festa) == []
    c = casa.pedir("todo dia às 7 confere", proposta)[0]
    casa.agir(c, "aceitar", so_lembrar=True)
    assert casa.n.frentes.tarefas(festa) == [] and casa.lista()[0]["frente"]["nome"] == "Festa da Bia"


def test_pedido_de_aprovacao_ganha_um_atalho(casa):
    def rascunho():
        casa.n.aprovacoes.criar("mensagem", texto="Oi, Marina!", destino="Marina", origem="pedido")

    antes = datetime.now(UTC) - timedelta(days=5)
    casa.t = antes  # o pedido nasce no relógio de verdade; a resposta começa antes dele
    c = casa.pedir("pergunta pra Marina", rascunho)[0]
    assert c["tipo"] == "pedido" and c["situacao"] == "pronto"
    assert (c["pedido"]["titulo"], c["pedido"]["texto"]) == ("Mensagem para Marina", "Oi, Marina!")
    casa.n.aprovacoes.recusar(c["pedido"]["id"])
    c = casa.c.get(f"/api/conversas/{casa.conversa}/mensagens").json()[-1]["cartoes"][0]
    assert c["situacao"] == "resolvido" and frase(c) == "Mensagem para Marina: você não aprovou."


def reabrir(casa):
    return casa.c.get(f"/api/conversas/{casa.conversa}/mensagens").json()[-1]["cartoes"][0]


def test_voltando_a_conversa_depois(casa):
    casa.um("Pagar o boleto da internet", "amanhã às 9h")
    casa.t = SEGUNDA + timedelta(days=2)
    c = reabrir(casa)
    assert c["situacao"] == "antigo" and c["frase"] == "Era para ontem, às 9:00, e o lembrete não foi criado."
    casa.t = SEGUNDA + timedelta(days=5)
    assert reabrir(casa)["frase"] == "Era para 29/12, às 9:00, e o lembrete não foi criado."
    assert casa.agir(c, "aceitar")["situacao"] == "antigo" and casa.lista() == []  # não cria no passado
    assert casa.agir(c, "aceitar", quando="amanhã às 9h")["situacao"] == "criado"


def test_o_que_ja_foi_feito_diz_quando(casa):
    c = casa.agir(casa.um("Pagar o boleto da internet", "amanhã às 9h"), "aceitar")
    casa.t = SEGUNDA.replace(day=29, hour=9, minute=4)
    casa.c.post(f"/api/lembretes/{c['lembrete']}/feito", json={})
    c = reabrir(casa)
    assert c["situacao"] == "feito" and frase(c) == "Pagar o boleto da internet: feito em 29/12, às 9:04."


def test_apagar_a_conversa_deixa_o_lembrete(casa):
    casa.agir(casa.um("Pagar o boleto", "amanhã às 9h"), "aceitar")
    assert casa.c.delete(f"/api/conversas/{casa.conversa}").status_code == 204
    assert casa.lista()[0]["conversa"] is None


def test_proposta_de_resposta_que_parou_nao_vira_cartao_de_outra(casa):
    casa.lembrete("Sobrou", "amanhã às 9h")
    casa.t += timedelta(seconds=5)
    assert [i["titulo"] for i in casa.um("Novo", "amanhã às 10h")["itens"]] == ["Novo"]


def test_a_frente_mostra_os_lembretes_dela(casa):
    festa = casa.n.frentes.criar("Festa da Bia")["id"]
    casa.c.post("/api/lembretes", json={"titulo": "Confirmar o bolo", "quando": "sábado às 10h", "frente_id": festa})
    d = casa.c.get(f"/api/frentes/{festa}").json()
    assert [x["titulo"] for x in d["lembretes"]] == ["Confirmar o bolo"] and d["tarefas"] == []
    assert casa.c.get(f"/api/frentes/{festa}/finalizacao").json()["lembretes"] == 1
    r = casa.c.post(f"/api/frentes/{festa}/finalizar", json={"relatorio": {}})
    assert r.status_code == 200 and casa.lista()[0]["frente"] is None


def test_api_de_avisos(casa):
    c = casa.c
    x = c.post("/api/lembretes", json={"titulo": "Comprar ração", "quando": "sexta 10h"}).json()
    assert c.get("/api/lembretes/entender", params={"quando": "sexta 10h"}).json()["texto"] == "Sexta, 1/1, às 10:00"
    r = c.get("/api/lembretes/entender", params={"quando": "semana que vem"})
    assert r.status_code == 422 and r.json()["detail"] == 'Diga o dia, por exemplo "segunda às 9h".'
    r = c.post(f"/api/lembretes/{x['id']}/adiar", json={"opcao": "1h"}).json()
    assert r["proximo"] == "2027-01-01T14:00:00+00:00"
    assert c.post(f"/api/lembretes/acoes/{r['acao']}/desfazer").json()["lembrete"]["em"] == x["em"]
    assert c.patch(f"/api/lembretes/{x['id']}", json={"titulo": "Comprar a ração"}).json()["acao"]
    r = c.request("DELETE", f"/api/lembretes/{x['id']}")
    assert r.status_code == 200
    assert c.post(f"/api/lembretes/{x['id']}/feito", json={}).status_code == 409
    assert c.get("/api/lembretes/nao-existe").status_code == 404


def test_aviso_do_lembrete_e_o_sinal_de_que_mudou(casa):
    c = casa.c
    x = c.post("/api/lembretes", json={"titulo": "Comprar ração", "quando": "sexta 10h"}).json()
    r = c.get("/api/avisos").json()
    assert r["avisos"] == [] and r["mudancas"] == [{"seq": 1, "lembrete": x["id"]}] and r["ultimo"] == 1
    casa.t = datetime(2027, 1, 1, 10, tzinfo=SP)
    casa.n.agendador.agora = lambda: casa.t
    casa.n.agendador.tick()
    a = c.get("/api/avisos", params={"desde": 1}).json()["avisos"][0]
    assert (a["titulo"], a["texto"], a["tipo"]) == ("Comprar ração", "Lembrete das 10:00.", "lembrete")


@pytest.mark.parametrize(
    ("caminho", "passa"),
    [
        ("/api/lembretes", True),
        ("/api/lembretes/entender?quando=sexta", True),
        ("/api/lembretes/abc", True),
        ("/api/lembretes/abc/feito", True),
        ("/api/lembretes/abc/adiar", True),
        ("/api/lembretes/acoes/abc/desfazer", True),
        ("/api/lembretes/cartoes/abc/aceitar", True),
        ("/api/lembretes/abc/outra", False),
        ("/api/avisos", False),  # só o próprio PC lê
    ],
)
def test_o_no_repassa_as_rotas_ao_celular(caminho, passa):
    corpo = {"metodo": "GET", "caminho": caminho}
    if passa:
        assert proxy.validar(corpo).caminho == caminho.split("?")[0]
    else:
        with pytest.raises(proxy.PedidoInvalido):
            proxy.validar(corpo)


def test_duas_conversas_respondendo_ao_mesmo_tempo(casa):
    """A que termina primeiro não apaga o que a outra, que começou antes, já tinha deixado pronto."""
    cartoes, lb = casa.n.cartoes, casa.n.lembretes
    comeco_da_longa = casa.t.astimezone(UTC).isoformat()
    casa.t += timedelta(seconds=5)
    propostas.propor(lb, "lembrete", {"titulo": "Pagar o boleto", "quando": "amanhã às 9h"})
    casa.t += timedelta(seconds=5)
    assert cartoes.fechar_resposta(casa.conversa, 900, casa.t.astimezone(UTC).isoformat()) == []
    (c,) = cartoes.fechar_resposta(casa.conversa, 901, comeco_da_longa)
    assert c["itens"][0]["titulo"] == "Pagar o boleto"
