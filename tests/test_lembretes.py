"""Lembretes: criar, avisar uma vez na hora, feito, adiar, apagar e desfazer; frente pausada e finalizada; o que se
repete; e o relógio depois de o PC ficar desligado. As frases são as dos quadros aprovados."""

import json
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from alice.agendador import Agendador, QuandoInvalido, Regra, entender
from alice.frentes import Frentes
from alice.lembretes import (
    Lembretes,
    NaoVale,
    no_meio,
    quando_entendido,
    quando_escrito,
    quando_no_cartao,
)

SP = ZoneInfo("America/Sao_Paulo")
SEGUNDA = datetime(2026, 12, 28, 10, 12, tzinfo=SP)  # a data dos quadros


class Mundo:
    def __init__(self, pasta):
        self.t = SEGUNDA
        self.pasta = pasta
        self.fr = Frentes(pasta / "frentes.db", relogio=lambda: self.t.isoformat(timespec="seconds"), fuso=SP)
        self.avisos: list[tuple] = []
        self.abrir()

    def abrir(self):
        self.lb = Lembretes(self.pasta / "lembretes.db", agora=lambda: self.t, fuso=SP, frente=self.frente)
        self.ag = Agendador(self.fr, lembretes=self.lb, avisar=lambda *a: self.avisos.append(a), agora=lambda: self.t)
        self.fr.ao_finalizar(self.lb.soltar_da_frente)

    def frente(self, fid):
        try:
            return {k: self.fr.obter(fid)[k] for k in ("id", "nome", "inicial", "cor", "status")}
        except KeyError:
            return None

    def as_(self, dia, h, m=0, mes=12, ano=2026):
        self.t = datetime(ano, mes, dia, h, m, tzinfo=SP)

    def passar(self, **k):
        self.t += timedelta(**k)

    def volta(self):
        """Uma volta do relógio; devolve só os avisos novos, como (título, texto)."""
        antes = len(self.avisos)
        self.ag.tick()
        return [a[:2] for a in self.avisos[antes:]]


@pytest.fixture
def m(tmp_path):
    x = Mundo(tmp_path)
    yield x
    x.lb.fechar()
    x.fr.fechar()


def hora(iso_):
    return datetime.fromisoformat(iso_).astimezone(SP).strftime("%d/%m %H:%M")


# ------------------------------------------------------------------ como o "quando" aparece


@pytest.mark.parametrize(
    ("quando", "verde", "negrito", "resto"),
    [
        ("amanhã às 14h", "Amanhã, terça, 29/12, às 14:00", "Amanhã, às 14:00.", "Terça, 29 de dezembro."),
        ("sexta 10h", "Sexta, 1/1, às 10:00", "Sexta, 1/1, às 10:00.", ""),
        ("hoje às 19h", "Hoje, segunda, 28/12, às 19:00", "Hoje, às 19:00", ""),
        ("amanhã à 1h", "Amanhã, terça, 29/12, à 1:00", "Amanhã, à 1:00.", "Terça, 29 de dezembro."),
        ("toda segunda às 7h", "Toda segunda, às 7:00. O próximo é 4/1.", "Toda segunda, às 7:00.",
         "O primeiro é na segunda, 4/1."),
        ("todo sábado e domingo às 7h", "Todo sábado e domingo, às 7:00. O próximo é 2/1.",
         "Todo sábado e domingo, às 7:00.", "O primeiro é no sábado, 2/1."),
        ("todo dia às 19h, até 9/1", "Todo dia, às 19:00, até 9/1", "Todo dia, às 19:00,", "até 9/1"),
        ("todo dia 5 às 9h", "Todo dia 5, às 9:00. O próximo é 5/1.", "Todo dia 5, às 9:00.",
         "O primeiro é na terça, 5/1."),
        ("de segunda a sexta às 8h", "Todo dia útil, às 8:00. O próximo é amanhã.", "Todo dia útil, às 8:00.",
         "O primeiro é amanhã."),
        ("3/2/2028 às 9h", "Quinta, 3/2/2028, às 9:00", "Quinta, 3/2/2028, às 9:00.", ""),
    ],
)  # fmt: skip
def test_frases_do_quando(quando, verde, negrito, resto):
    r = entender(quando, SEGUNDA, SP)
    em = r.proxima(SEGUNDA, SP)
    assert quando_entendido(r, em, SEGUNDA, SP) == verde
    assert quando_no_cartao(r, em, SEGUNDA, SP) == (negrito, resto)
    # O que vai para o campo Quando ao editar volta a ser entendido igual.
    assert entender(quando_escrito(r, em, SP), SEGUNDA, SP) == r


def test_semana_que_vem_e_mes_que_vem():
    assert entender("sexta da semana que vem às 10h", SEGUNDA, SP).data.isoformat() == "2027-01-08"
    assert entender("dia 30 do mês que vem às 9h", SEGUNDA, SP).data.isoformat() == "2027-01-30"
    with pytest.raises(QuandoInvalido, match='Diga o dia, por exemplo "segunda às 9h".'):
        entender("semana que vem", SEGUNDA, SP)


def test_titulo_no_meio_da_frase_nao_estraga_nome_proprio():
    assert no_meio("Pagar o boleto da internet") == "pagar o boleto da internet"
    assert no_meio("Pôr o lixo para fora") == "pôr o lixo para fora"
    assert no_meio("Marina chega às 8") == "Marina chega às 8"


# ------------------------------------------------------------------ avisar na hora


def test_avisa_uma_vez_na_hora_e_nao_repete_nem_ao_reiniciar(m):
    m.lb.criar("Pagar o boleto da internet", "amanhã às 9h")
    assert m.volta() == []
    m.as_(29, 9)
    assert m.volta() == [("Pagar o boleto da internet", "Lembrete das 9:00.")]
    aviso = m.avisos[0]
    assert aviso[2].startswith("avisos/") and aviso[3] == "lembrete"
    assert json.loads(aviso[4])["id"] == aviso[2].split("/")[1]
    m.passar(minutes=1)
    assert m.volta() == []
    m.lb.fechar()
    m.abrir()  # a Alice reiniciou
    m.passar(hours=3)
    assert m.volta() == []


def test_texto_do_aviso_com_repeticao_e_frente(m):
    casa = m.fr.criar("Casa")["id"]
    m.lb.criar("Pôr o lixo reciclável para fora", "toda segunda às 7h", frente_id=casa)
    m.as_(4, 7, mes=1, ano=2027)
    assert m.volta() == [("Pôr o lixo reciclável para fora", "Lembrete das 7:00, toda segunda. Frente Casa.")]


def test_o_relogio_acorda_na_hora_do_lembrete(m):
    assert m.ag.segundos_ate_a_proxima() == 30
    m.lb.criar("Buscar a encomenda", "daqui a 1 minuto")
    assert m.ag.segundos_ate_a_proxima() <= 30
    m.t = m.t.replace(second=0) + timedelta(seconds=50)
    assert m.ag.segundos_ate_a_proxima() == pytest.approx(10.5)


def test_atrasado_diz_a_hora_e_que_o_pc_estava_desligado(m):
    m.lb.criar("Ligar para o veterinário", "hoje às 14h")
    m.volta()
    m.as_(28, 17)
    assert m.volta() == [("Ligar para o veterinário", "Era para hoje, às 14:00. O PC estava desligado.")]
    assert m.volta() == []


def test_tres_ou_mais_atrasados_viram_um_aviso_so(m):
    for t, q in [("Separar os documentos do carro", "hoje às 11h"), ("Ligar para o veterinário", "hoje às 12h"),
                 ("Tomar o remédio", "hoje às 13h"), ("Buscar a encomenda", "hoje às 14h")]:  # fmt: skip
        m.lb.criar(t, q)
    m.lb.criar("Regar as plantas", "hoje às 18h")
    m.volta()
    m.as_(28, 18)
    assert m.volta() == [
        ("Regar as plantas", "Lembrete das 18:00."),  # este chegou na hora: avisa sozinho
        ("4 lembretes passaram da hora", "Separar os documentos do carro, ligar para o veterinário e mais 2."),
    ]
    assert m.avisos[-1][2:4] == ("avisos", "lembretes")
    assert m.volta() == []


# ------------------------------------------------------------------ feito, adiar, apagar, desfazer


def test_feito_de_uma_vez_sai_da_lista_e_desfazer_traz_de_volta(m):
    x = m.lb.criar("Mandar a foto do medidor", "hoje às 11h")
    m.as_(28, 11)
    m.volta()
    r = m.lb.feito(x["id"])
    assert r["proximo"] is None and r["lembrete"]["status"] == "feito"
    lista = m.lb.listar()
    assert lista["lembretes"] == [] and [f["titulo"] for f in lista["feitos"]] == ["Mandar a foto do medidor"]
    m.lb.desfazer(lista["feitos"][0]["acao"])
    lista = m.lb.listar()
    assert lista["feitos"] == [] and lista["lembretes"][0]["em"] == x["em"] and lista["atrasados"] == 1
    assert m.volta() == []  # o aviso que já saiu não sai de novo por causa do Desfazer
    with pytest.raises(NaoVale):
        m.lb.feito(x["id"])
        m.lb.feito(x["id"])


def test_feito_no_que_se_repete_vale_so_para_esta_vez(m):
    x = m.lb.criar("Pôr o lixo para fora", "toda segunda às 7h")
    assert hora(x["em"]) == "04/01 07:00"
    r = m.lb.feito(x["id"])  # antes da hora: conta a de 4/1
    assert hora(r["proximo"]) == "11/01 07:00" and r["lembrete"]["status"] == "ativo"
    m.lb.desfazer(r["acao"])
    assert hora(m.lb.obter(x["id"])["em"]) == "04/01 07:00"


def test_repetido_sem_resposta_da_lugar_a_vez_seguinte(m):
    x = m.lb.criar("Tomar o remédio", "todo dia às 8h15")
    m.as_(29, 8, 15)
    assert len(m.volta()) == 1
    m.as_(31, 9)
    assert m.volta() == [("Tomar o remédio", "Era para hoje, às 8:15. O PC estava desligado.")]
    lista = m.lb.listar()["lembretes"]
    assert len(lista) == 1 and hora(lista[0]["em"]) == "31/12 08:15"
    assert hora(m.lb.feito(x["id"])["proximo"]) == "01/01 08:15"


def test_o_ate_acaba_com_o_lembrete(m):
    x = m.lb.criar("Regar as plantas", "todo dia às 18h, até 29/12")
    m.lb.feito(x["id"])
    r = m.lb.feito(x["id"])
    assert r["proximo"] is None and r["lembrete"]["status"] == "feito"


@pytest.mark.parametrize(
    ("agora", "opcao", "fica"),
    [
        ((28, 10, 12), "10min", "28/12 14:10"),  # ainda não chegou: conta da hora marcada
        ((28, 10, 12), "1h", "28/12 15:00"),
        ((28, 10, 12), "amanha", "29/12 14:00"),
        ((28, 14, 20), "10min", "28/12 14:30"),  # atrasado: conta de agora
        ((28, 14, 20), "1h", "28/12 15:20"),
        ((28, 14, 20), "amanha", "29/12 14:00"),
    ],
)
def test_adiar(m, agora, opcao, fica):
    x = m.lb.criar("Ligar para o veterinário", "hoje às 14h")
    m.as_(*agora)
    r = m.lb.adiar(x["id"], opcao=opcao)
    assert hora(r["proximo"]) == fica
    assert hora(r["lembrete"]["ocorrencia"]) == "28/12 14:00"  # a tela diz "Era hoje, às 14:00."
    m.lb.desfazer(r["acao"])
    assert hora(m.lb.obter(x["id"])["em"]) == "28/12 14:00"


def test_adiado_avisa_de_novo_na_hora_nova_e_so_muda_esta_vez(m):
    x = m.lb.criar("Pôr o lixo para fora", "toda segunda às 7h")
    m.as_(4, 7, mes=1, ano=2027)
    m.volta()
    m.lb.adiar(x["id"], opcao="1h")
    assert m.volta() == []
    m.passar(hours=1)
    assert m.volta() == [("Pôr o lixo para fora", "Lembrete das 8:00, toda segunda.")]
    assert hora(m.lb.feito(x["id"])["proximo"]) == "11/01 07:00"


def test_adiar_para_outra_hora_escrita(m):
    x = m.lb.criar("Ligar", "hoje às 14h")
    assert hora(m.lb.adiar(x["id"], quando="quinta às 9h")["proximo"]) == "31/12 09:00"
    with pytest.raises(QuandoInvalido, match="só esta vez"):
        m.lb.adiar(x["id"], quando="toda quinta às 9h")


def test_apagar_e_desfazer(m):
    x = m.lb.criar("Pagar o cartão", "todo dia 5 às 9h")
    r = m.lb.apagar(x["id"])
    assert m.lb.listar()["lembretes"] == []
    assert m.lb.desfazer(r["acao"])["lembrete"]["status"] == "ativo"
    m.lb.desfazer(r["acao"])  # duas vezes não estraga
    assert len(m.lb.listar()["lembretes"]) == 1


def test_desfazer_velho_nao_passa_por_cima_do_que_veio_depois(m):
    x = m.lb.criar("Ligar", "hoje às 14h")
    primeira = m.lb.adiar(x["id"], opcao="1h")
    m.lb.adiar(x["id"], opcao="amanha")
    with pytest.raises(NaoVale, match="mudou de novo"):
        m.lb.desfazer(primeira["acao"])


def test_toque_que_chega_depois_nao_mexe_na_vez_seguinte(m):
    """Celular sem conexão: "Feito" de segunda chega na terça, quando ele já marcou no PC."""
    x = m.lb.criar("Tomar o remédio", "todo dia às 8h")
    vez = x["ocorrencia"]
    m.as_(29, 8)
    toque = m.t
    m.passar(minutes=10)
    m.lb.feito(x["id"])
    r = m.lb.feito(x["id"], ocorrencia=vez, em=toque)
    assert r["ja"] and hora(m.lb.obter(x["id"])["em"]) == "30/12 08:00"
    assert len(m.lb.listar()["feitos"]) == 1


def test_adiar_do_celular_conta_da_hora_do_toque(m):
    x = m.lb.criar("Ligar", "hoje às 14h")
    m.as_(28, 14, 5)
    toque = m.t
    m.as_(28, 14, 40)
    assert hora(m.lb.adiar(x["id"], opcao="1h", ocorrencia=x["ocorrencia"], em=toque)["proximo"]) == "28/12 15:05"


# ------------------------------------------------------------------ editar


def test_editar_todas_as_proximas_vezes(m):
    casa = m.fr.criar("Casa")["id"]
    x = m.lb.criar("Pôr o lixo", "toda segunda às 7h")
    r = m.lb.editar(x["id"], titulo="Pôr o lixo reciclável", quando="toda terça às 8h", frente_id=casa)["lembrete"]
    assert (r["titulo"], r["repete_texto"], hora(r["em"])) == ("Pôr o lixo reciclável", "Toda terça", "29/12 08:00")
    assert r["frente"]["nome"] == "Casa"
    assert m.lb.editar(x["id"], tirar_frente=True)["lembrete"]["frente"] is None


def test_editar_so_o_texto_de_um_atrasado(m):
    x = m.lb.criar("Ligar pro Joao", "hoje às 11h")
    m.as_(28, 12)
    m.volta()
    r = m.lb.editar(x["id"], titulo="Ligar para o João", quando=x["quando"])
    assert r["lembrete"]["em"] == x["em"] and m.volta() == []
    with pytest.raises(QuandoInvalido, match="já passou"):
        m.lb.editar(x["id"], quando="hoje às 9h")


# ------------------------------------------------------------------ frente pausada e finalizada


def test_frente_pausada_nao_avisa_mas_continua_na_lista(m):
    festa = m.fr.criar("Festa da Bia")["id"]
    m.lb.criar("Confirmar o bolo", "hoje às 11h", frente_id=festa)
    m.volta()
    m.fr.pausar(festa)
    m.as_(28, 11)
    assert m.volta() == []
    assert m.lb.listar()["lembretes"][0]["parado"]
    m.passar(minutes=4)
    m.volta()
    m.passar(minutes=4)
    m.fr.ativar(festa)
    assert m.volta() == [("Confirmar o bolo", "Era para hoje, às 11:00.")]  # o PC estava ligado: não diz que não


def test_frente_finalizada_solta_os_lembretes(m):
    festa = m.fr.criar("Festa da Bia")["id"]
    x = m.lb.criar("Confirmar o bolo", "sábado às 10h", frente_id=festa)
    assert [y["id"] for y in m.lb.da_frente(festa)] == [x["id"]]
    m.fr.finalizar(festa, {})
    r = m.lb.listar()["lembretes"][0]
    assert r["id"] == x["id"] and r["frente"] is None and not r["parado"]
    with pytest.raises(NaoVale, match="finalizada"):
        m.lb.criar("Outro", "amanhã às 9h", frente_id=festa)


# ------------------------------------------------------------------ parecido, próximas vezes


def test_parecido_pede_palavras_e_hora_perto(m):
    m.lb.criar("Pagar a internet", "amanhã às 10h")
    amanha = datetime(2026, 12, 29, 9, tzinfo=SP)
    assert m.lb.parecido("Pagar o boleto da internet", amanha)["titulo"] == "Pagar a internet"
    assert m.lb.parecido("Pagar o boleto da internet", amanha + timedelta(days=20)) is None
    assert m.lb.parecido("Pagar o cartão", amanha) is None


def test_proximas_vezes_para_o_celular_avisar_sozinho(m):
    x = m.lb.criar("Tomar o remédio", "todo dia às 8h")
    assert len(x["proximas"]) == 8 and hora(x["proximas"][1]) == "30/12 08:00"
    x = m.lb.adiar(x["id"], opcao="1h")["lembrete"]
    assert [hora(p) for p in x["proximas"][:2]] == ["29/12 09:00", "30/12 08:00"]
    assert len(m.lb.criar("Uma vez", "amanhã às 9h")["proximas"]) == 1


def test_tarefa_que_era_so_lembrete_continua_com_a_mesma_regra(m):
    casa = m.fr.criar("Casa")["id"]
    regra = Regra("semana", 19, 0, dias=(0,)).para_json()
    m.as_(28, 19)
    m.volta()
    m.lb.da_tarefa("Molhar as plantas", regra, m.t.isoformat(), casa)
    assert m.volta() == [("Molhar as plantas", "Lembrete das 19:00, toda segunda. Frente Casa.")]
