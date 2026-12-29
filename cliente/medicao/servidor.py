"""alice-api de medição: dados fixos e um modelo roteirizado, para comparar duas versões das telas.

Uso: python servidor.py <pasta-das-telas> <porta>
Sobe a API de verdade (alice.api.criar_app) com um núcleo num diretório temporário. Os dados e as datas são
sempre os mesmos, então as duas versões mostram exatamente o mesmo conteúdo.
"""

from __future__ import annotations

import os
import sqlite3
import sys
import tempfile
import threading
import time
from collections.abc import Iterator
from datetime import datetime, timedelta
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from alice import pessoa, primeiros_passos
from alice.api import criar_app
from alice.llm import Evento
from alice.nucleo import Nucleo

AGORA = datetime.fromisoformat("2026-12-19T14:30:00-03:00")
soltar = threading.Event()


class ProvedorRoteiro:
    """FALHA: erro sem texto. PAUSA: começa a responder e espera /teste/soltar. O resto: resposta com marcas."""

    def conversar(
        self, prompt: str, *, sistema: str, sessao_id: str | None = None, cancelar: object = None, **_: object
    ) -> Iterator[Evento]:
        pedido = prompt.rsplit("\n\n", 1)[-1]
        if "FALHA" in pedido:
            yield Evento("erro", "o processo do claude caiu")
            return
        pedacos = ["Anotado. O ", "[[Thor]] tem ", "vacina com o [[Dr. ", "Paulo]], na ", "terça de manhã."]
        for i, p in enumerate(pedacos):
            if "PAUSA" in pedido and i == 2:
                soltar.wait(60)
            yield Evento("texto", p)
        yield Evento("fim", sessao_id="roteiro")

    def completar_json(self, prompt, schema):  # noqa: ANN001
        return {}


def semear(n: Nucleo) -> None:
    m = n.memoria
    thor = m.registrar(
        "Meu cachorro se chama Thor e o veterinário dele é o Dr. Paulo.",
        origem="conversa",
        escopo="pessoal",
        ocorreu_em=datetime.fromisoformat("2026-12-12T10:00:00-03:00"),
    ).id
    marina = m.registrar(
        "Minha irmã Marina faz aniversário em 14 de março.",
        origem="conversa",
        escopo="pessoal",
        ocorreu_em=datetime.fromisoformat("2026-12-15T09:00:00-03:00"),
    ).id
    c = n.conversas

    def conversa(quando: str, falas: list[tuple[str, str, list[str]]]) -> str:
        cid = c.criar()["id"]
        for papel, texto, lembrancas in falas:
            mid = c.adicionar(cid, papel, texto)
            if lembrancas:
                c.vincular_lembrancas(mid, lembrancas)
        c._con.execute("UPDATE conversa SET criada_em=?, atualizada_em=? WHERE id=?", (quando, quando, cid))
        c._con.execute("UPDATE mensagem SET em=? WHERE conversa_id=?", (quando, cid))
        return cid

    conversa(
        "2026-12-19T13:05:00-03:00",
        [
            ("felipe", "Quando é a vacina do meu cachorro?", []),
            ("alice", "A vacina do [[Thor]] é com o [[Dr. Paulo]]. Quer que eu te lembre na véspera?", [thor, marina]),
            ("felipe", "Sim, por favor.\nDe manhã cedo.", []),
            ("alice", "Combinado, te lembro às 8h.", []),
        ],
    )
    conversa(
        "2026-12-18T20:10:00-03:00",
        [
            ("felipe", "O que dou para a Marina?", []),
            ("alice", "Ela faz aniversário em [[14 de março]], ainda dá tempo de pensar.", [marina]),
        ],
    )
    conversa("2026-12-15T09:02:00-03:00", [("felipe", "Reuniões da semana que vem e o que precisa ficar livre", [])])
    longa: list[tuple[str, str, list[str]]] = []
    for i in range(150):
        longa.append(("felipe", f"Pergunta número {i + 1}: o que eu tinha marcado para esse dia?", []))
        longa.append(("alice", f"No dia {i + 1} você tinha a consulta do [[Thor]] e o almoço com a Marina.", [thor]))
    conversa("2026-11-02T09:02:00-03:00", longa)

    cf = n.cofre
    cf.cadastrar("openai", "sk-medicao-1", descricao="Chave pessoal", tipo="chave_api")
    cf.cadastrar("github", "ghp-medicao-2", tipo="token", validade="2027-03-01T00:00:00-03:00")
    cf.usar("openai", quem="extração", motivo="resumir conversa")
    cf.usar("github", quem="navegador", motivo="abrir PR")
    cf._con.execute("UPDATE segredo SET criado_em=?, rotacionado_em=?", ("2026-12-10T10:00:00-03:00",) * 2)
    cf._con.execute(
        "UPDATE segredo SET rotacionado_em=? WHERE nome='github'",
        ("2026-12-17T10:00:00-03:00",),
    )
    cf._con.execute("UPDATE uso SET em=? WHERE nome='openai'", ("2026-12-18T21:15:00-03:00",))
    cf._con.execute("UPDATE uso SET em=? WHERE nome='github'", ("2026-12-17T08:02:00-03:00",))


class PainelDeMedicao:
    """Celulares com dados fixos, para fotografar as telas novas (o relay de verdade é testado em tests/)."""

    QR = "alice://parear?r=https%3A%2F%2Falice.exemplo.com&c=K7M4QX2P&k=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&s=AAAA"

    def __init__(self):
        self.p = None

    async def resumo(self):
        hoje = 1797650000000  # 19 dez 2026
        return {
            "registrado": True,
            "nome": "PC de casa",
            "relay": "https://alice.exemplo.com",
            "impressao": "4F2A 91C0 7B3E D815",
            "ligado": True,
            "desde": hoje,
            "relay_respondeu": True,
            "aparelhos": [
                {
                    "id": "ap_1",
                    "nome": "Pixel 8",
                    "criado_em": hoje - 3600000,
                    "visto_em": None,
                    "online": True,
                    "push": True,
                    "chaves_aqui": True,
                },
                {
                    "id": "ap_2",
                    "nome": "Moto G antigo",
                    "criado_em": hoje - 47 * 86400000,
                    "visto_em": hoje - 21 * 86400000,
                    "online": False,
                    "push": False,
                    "chaves_aqui": True,
                },
            ],
        }

    async def revogar(self, _id):
        return True

    async def iniciar(self):
        import time as _t

        from alice_no.painel import modulos_do_qr

        self.p = {
            "id": "pa_1",
            "fase": "conferir",
            "qr": self.QR,
            "qr_modulos": modulos_do_qr(self.QR),
            "codigo": "K7M4-QX2P",
            "expira_em": int((_t.time() + 300) * 1000),
            "aparelho": "Pixel 8",
            "sas": "418207",
            "dispositivo_id": None,
            "motivo": None,
        }
        return self.p

    def pareamento(self):
        return self.p

    def conferir(self, _id, igual):
        self.p = {**self.p, "fase": "pareado" if igual else "recusado", "sas": None}
        return self.p

    async def cancelar(self):
        self.p = None


def semear_fila(n: Nucleo, casa: Path) -> None:
    """Etapa 5: WhatsApp de mentira e a fila com os exemplos do design (para fotografar as telas novas)."""
    from datetime import UTC

    from alice.whatsapp import WorkerFalso

    worker = WorkerFalso()
    z = n.ligar_whatsapp(worker, casa)
    z.verificar_conexao()
    f, fila = n.frentes, n.aprovacoes
    if f is None:
        raise RuntimeError("alice-api sem frentes")
    agora = datetime.now(UTC)
    natal = f.criar_ou_obter("Natal 2026")
    rotina = f.criar_ou_obter("Rotina")

    def chegar(conversa, nome, texto, minutos, de_mim=False, grupo=False, participantes=2):
        mid = worker.chegar(
            conversa,
            texto,
            nome=nome,
            autor=nome,
            de_mim=de_mim,
            grupo=grupo,
            participantes=participantes,
            em=agora - timedelta(minutes=minutos),
        )
        z.sincronizar()
        return mid

    for conv, nome in (("marina", "Marina"), ("bia", "Bia"), ("rogerio", "Oficina do Rogério")):
        chegar(conv, nome, "oi", 300)
        z.configurar(conv, memoria=True, sugerir=False)
    chegar("pedro", "Pedro", "e aí", 200)
    chegar("condo", "Condomínio Jardim", "portão quebrado", 100, grupo=True, participantes=214)
    chegar("marina", "Marina", "Fechamos então aqui em casa no dia 24, umas 12h", 22)
    chegar("marina", "Marina", "Perfeito! Levo o quê?", 19, de_mim=True)
    pergunta = chegar("marina", "Marina", "E aí, consegue levar a sobremesa no dia 24?", 4)
    f.definir_trecho(pergunta, "marina", [natal["id"]])
    ep = n.memoria.registrar("Vou levar o pavê de jabuticaba no almoço de Natal.", origem="conversa", escopo="pessoal")
    p = fila.criar(
        "mensagem",
        texto="Oi, Marina! Consigo sim: levo o [[pavê de jabuticaba]]. Precisa de mais alguma coisa?",
        destino="Marina",
        conversa_ext="marina",
        trecho=pergunta,
        responde={
            "nome": "Marina",
            "em": (agora - timedelta(minutes=4)).isoformat(),
            "texto": "E aí, consegue levar a sobremesa no dia 24?",
        },
        base_em=(agora - timedelta(minutes=4)).isoformat(),
        lembrancas=[
            {
                "episodio_id": ep.id,
                "texto": "Vou levar o pavê de jabuticaba no almoço de Natal.",
                "ocorreu_em": ep.ocorreu_em,
                "fonte": "Você contou na conversa Almoço de Natal",
            }
        ],
        avisar=False,
    )
    fila._con.execute("UPDATE pedido SET id='p-marina' WHERE id=?", (p["id"],))
    b = chegar("bia", "Bia", "Consegue pegar minha encomenda amanhã?", 40)
    f.definir_trecho(b, "bia", [rotina["id"]])
    pb = fila.criar(
        "mensagem",
        texto="Pode deixar, Bia: amanhã cedo eu pego a sua encomenda na portaria.",
        destino="Bia",
        conversa_ext="bia",
        trecho=b,
        base_em=(agora - timedelta(minutes=40)).isoformat(),
        avisar=False,
    )
    chegar("bia", "Bia", "Ah, esquece, já peguei!", 20)
    fila.criar(
        "frente",
        texto="Carro",
        dados={
            "nome": "Carro",
            "resumo": (
                "Criar a frente Carro e ligar a ela os trechos sobre revisão e orçamento da conversa com a "
                "Oficina do Rogério."
            ),
        },
        avisar=False,
    )
    pr = fila.criar(
        "mensagem",
        texto="Pode ser sexta às 8h, Rogério. Levo o carro e deixo a chave com você.",
        destino="Oficina do Rogério",
        conversa_ext="rogerio",
        avisar=False,
    )
    worker.conexao = "parado"
    fila.aprovar(pr["id"])
    worker.conexao = "conectado"
    pe = fila.criar(
        "mensagem",
        texto="Fechado, Pedro! Te encontro às 19h na frente do cinema.",
        destino="Pedro",
        conversa_ext="pedro",
        base_em=(agora - timedelta(minutes=5)).isoformat(),
        avisar=False,
    )
    worker.conexao = "parado"
    fila.aprovar(pe["id"])
    worker.conexao = "conectado"
    chegar("pedro", "Pedro", "Mudou, pode ser às 20h?", 1)
    del pb


def semear_frentes(n: Nucleo) -> dict[str, str]:
    """Frentes com os exemplos do design aprovado (Alice: frentes), para fotografar as telas novas."""
    fr = n.frentes
    if fr is None:
        raise RuntimeError("alice-api sem frentes")
    # As tarefas são marcadas como se já fosse amanhã, 0h: no próprio dia, "29/12 às 10h" já teria passado e seria
    # recusada. Assim a data do design vale para o ano que vem, como nos outros dias.
    relogio = fr._agora_dt
    fr._agora_dt = lambda: (relogio().astimezone(fr.fuso) + timedelta(days=1)).replace(hour=0, minute=0)
    natal = fr.criar("Natal 2026", para_que_serve="Almoço de Natal, amigo secreto e presentes da família.")
    fr.resumo_definir(
        natal["id"],
        "O almoço é na casa da Marina, dia 24 às 12h, para 14 pessoas. Você leva o [[pavê de jabuticaba]], que "
        "ainda precisa da fruta. No amigo secreto você tirou o Pedro, e o presente ainda não foi comprado.",
    )
    pedido = fr.deixar_demanda(natal["id"], "Ideias de presente para o Pedro, até R$ 150")
    fr.proxima_na_fila()
    fr.concluir(
        pedido["id"],
        {
            "titulo": "Ideias de presente para o Pedro, até R$ 150",
            "o_que_fiz": "achei três ideias que chegam até 23/12. A melhor é um fone sem fio de R$ 139.",
            "o_que_falta": "escolher uma. Nada foi comprado.",
            "itens": [
                {"titulo": "Fone de ouvido sem fio", "preco": "R$ 139", "onde": "Loja online, vista hoje 10:35."},
                {"titulo": "Livro de receitas de churrasco", "preco": "R$ 89", "onde": "Livraria online."},
            ],
            "itens_nota": "preços vistos hoje entre 10:35 e 10:38",
            "como_chegou": ["Buscou na memória o que o Pedro gosta.", "Comparou preço e prazo de entrega."],
        },
        duracao_s=38 * 60,
    )
    fr.deixar_demanda(natal["id"], "Comparar a jabuticaba congelada em 3 mercados")
    fr.proxima_na_fila()
    fr.propor_demanda(
        natal["id"],
        "Ajustar a lista de compras para 14 pessoas",
        "A lista de hoje cedo era para 8 pessoas. Quer que eu refaça para 14?",
        ["Aprovar, dobrando", "Aprovar, uma e meia"],
    )
    fr.agendar(natal["id"], "Conferir no grupo quem confirmou", "Todo dia às 19h, até 23/12")
    fr.agendar(natal["id"], "Lembrar de tirar o pavê do congelador", "23/12 às 20h")
    thor = fr.criar("Thor")
    fr.resumo_definir(thor["id"], "Retorno com o Dr. Paulo para remarcar. A vacina V10 vence em 10/01.")
    internet = fr.criar("Troca da internet")
    fr.resumo_definir(internet["id"], "Plano novo instalado no dia 16. Falta só cancelar o antigo até 30/12.")
    fr.agendar(internet["id"], "Ligar para cancelar o plano antigo", "29/12 às 10h")
    varanda = fr.criar("Reforma da varanda")
    fr.pausar(varanda["id"])
    ir = fr.criar("Imposto de renda 2026")
    fr.finalizar(ir["id"], {"aconteceu": "Declaração entregue em 28/05; restituição caiu em 12/07."})
    trechos = [
        {"episodio_id": f"e-c{i}", "chat": "Oficina do Rogério", "origem": "whatsapp", "quem": q, "em": em,
         "texto": t, "marcado": True}
        for i, (q, em, t) in enumerate(
            [
                ("Rogério", "2026-12-16T08:12:00-03:00", "A revisão dos 60 mil fica R$ 780, já com as pastilhas."),
                ("Você", "2026-12-17T18:40:00-03:00", "Pode ser sexta às 8h? Deixo a chave com você."),
                ("Rogério", "2026-12-18T09:03:00-03:00", "Fechado, sexta 8h."),
            ],
            1,
        )
    ]  # fmt: skip
    sug = fr.sugerir_frente(
        "Carro",
        motivo="Você falou da revisão com a Oficina do Rogério três vezes esta semana.",
        para_que_serve="Revisão dos 60 mil km com a Oficina do Rogério e o IPVA de janeiro.",
        trechos=trechos,
        tarefa={"titulo": "Lembrar de pagar o IPVA em cota única.", "quando": "12/01 às 9h"},
    )
    fr._agora_dt = relogio
    rel = fr.relatorios(natal["id"])[0]["id"]
    return {"natal": natal["id"], "internet": internet["id"], "relatorio": rel, "sugestao": sug["id"] if sug else ""}


def semear_lembretes(n: Nucleo, natal: str) -> str:
    """Avisos com o que atrasou, o que vem e o que foi feito, e uma conversa com os cartões. A página usa o relógio
    de verdade, então as horas saem de agora. Devolve o id da conversa."""
    from datetime import UTC

    from alice.agendador import Regra, iso
    from alice.cartoes import propor

    lb = n.lembretes
    if lb is None or n.cartoes is None:
        raise RuntimeError("alice-api sem lembretes")
    agora = datetime.now(UTC)

    def marcar(titulo: str, horas: float, frente: str | None = None, dias: tuple[int, ...] = ()) -> str:
        em = agora + timedelta(hours=horas)
        p = em.astimezone(lb.fuso)
        regra = (
            Regra("semana", p.hour, p.minute, dias=dias) if dias else Regra("uma_vez", p.hour, p.minute, data=p.date())
        )
        return lb._gravar(titulo, regra, em, frente_id=frente, conversa_id=None)["id"]

    marcar("Separar os documentos do carro", -20)
    marcar("Mandar a foto do medidor para o síndico", -1)
    marcar("Pagar o boleto da internet", 24)
    marcar("Tirar o pavê do congelador", 72, natal)
    marcar(
        "Pôr o lixo reciclável para fora", 24 * 6, None, ((agora + timedelta(days=6)).astimezone(lb.fuso).weekday(),)
    )
    lb.feito(marcar("Tomar o remédio", -2))
    c = n.conversas
    cid = c.criar()["id"]
    c.adicionar(cid, "felipe", "me lembra amanhã às 9 do boleto e confere no grupo quem confirmou")
    mid = c.adicionar(cid, "alice", "Deixei os dois prontos. Só valem depois do seu clique.")
    desde = iso(lb.agora())
    propor(lb, "lembrete", {"titulo": "Comprar ração", "quando": "amanhã às 9h"})
    propor(lb, "lembrete", {"titulo": "Ligar para o dentista", "quando": ""})
    propor(lb, "tarefa", {"titulo": "Conferir quem confirmou", "quando": "todo dia às 19h", "frente_id": natal})
    n.cartoes.fechar_resposta(cid, mid, desde)
    mid = c.adicionar(cid, "alice", "Este já foi criado.")
    desde = iso(lb.agora())
    propor(lb, "lembrete", {"titulo": "Comprar as velas", "quando": "amanhã às 18h"})
    n.cartoes.aceitar(n.cartoes.fechar_resposta(cid, mid, desde)[0]["id"])
    return cid


def semear_arquivos(n: Nucleo, casa: Path) -> dict[str, str]:
    """Conversas com arquivos dos dois lados e com uma pasta do PC, com arquivos de verdade feitos na hora."""
    import io
    import math

    from PIL import Image, ImageDraw
    from reportlab.lib.pdfencrypt import StandardEncryption
    from reportlab.pdfgen import canvas

    from alice.arquivos.ferramentas import Ferramentas
    from alice.llm.falso import ProvedorFalso

    a, ps, roteiro = n.arquivos, n.pastas, n.llm
    if a is None or ps is None:
        raise RuntimeError("alice-api sem arquivos")
    material = Path(tempfile.mkdtemp(prefix="material-de-medicao-"))  # fora da pasta da Alice, que ela não lê

    def pdf(nome: str, paginas: list[str], senha: str | None = None) -> Path:
        b = io.BytesIO()
        c = canvas.Canvas(b, encrypt=StandardEncryption(senha, canPrint=0) if senha else None)
        for t in paginas:
            c.setFont("Helvetica-Bold", 18)
            for i, linha in enumerate(t.split("\n")):
                c.drawString(72, 760 - 30 * i, linha)
                c.setFont("Helvetica", 13)
            c.showPage()
        c.save()
        p = material / nome
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b.getvalue())
        return p

    def foto(nome: str, cor: str, k: int) -> Path:
        im = Image.new("RGB", (960, 720), cor)
        d = ImageDraw.Draw(im)
        for i in range(9):
            x, y = 480 + 330 * math.cos(i * 0.7 + k), 360 + 230 * math.sin(i * 0.7 + k)
            d.ellipse((x - 70, y - 70, x + 70, y + 70), fill=["#FBE38E", "#A9ADFF", "#F9E1EA"][(i + k) % 3])
        p = material / nome
        im.save(p, quality=88)
        return p

    def mandar(cid: str, *caminhos: Path) -> list[str]:
        ids = []
        for c in caminhos:
            x = a.comecar(cid, c.name, c.stat().st_size)
            x = a.pedaco(x["id"], 0, c.read_bytes())
            if x["estado"] != "pronto":
                raise RuntimeError(f"{c.name}: {x['estado']} {x['motivo']}")
            ids.append(x["id"])
        return ids

    def dizer(cid: str, texto: str, resposta: str, *, arquivos=(), pastas=(), fazer=None) -> None:  # noqa: ANN001
        def rodar(ctx: dict[str, str]) -> None:
            f = Ferramentas(casa, n.memoria, conversa=ctx["ALICE_CONVERSA"], resposta=ctx["ALICE_RESPOSTA"])
            try:
                fazer(f)
            finally:
                f.arquivos.fechar()

        n.llm = ProvedorFalso(resposta, fazer=rodar if fazer else None)
        for ev in n.responder(cid, texto, arquivos=list(arquivos), pastas=list(pastas)):
            if ev.tipo == "erro":
                raise RuntimeError(ev.texto)

    boleto = pdf(
        "boleto-internet.pdf", ["Fibra Boa Internet\nVencimento 29/12/2026\nTotal a pagar R$ 119,90\nAssinatura mensal"]
    )
    contrato = pdf("contrato-aluguel.pdf", [f"Contrato de aluguel\nPágina {i}\nCláusula {i}" for i in range(1, 6)])
    fotos = [foto(f"decoracao-{i + 1}.jpg", c, i) for i, c in enumerate(["#3438D1", "#8C2350", "#1E6B42", "#6B4200"])]
    receita = material / "receita-da-vo.txt"
    receita.write_text("Pavê de jabuticaba\n\n2 latas de creme de leite\n1 pacote de biscoito\n", encoding="utf-8")

    # 1. o que ele manda, e a lembrança com a origem
    dele = n.conversas.criar()["id"]

    def aprender(f: Ferramentas) -> None:
        x = f.arquivos.da_conversa(dele)[0]
        f.guardar_do_arquivo(
            x["id"], "O boleto da internet de dezembro é de R$ 119,90.", "o valor da internet",
            "Vencimento 29/12/2026. Total a pagar R$ 119,90.", 1,
        )  # fmt: skip

    dizer(dele, "", "É o boleto da internet: R$ 119,90, vence amanhã. Quer que eu te lembre de pagar?",
          arquivos=mandar(dele, boleto), fazer=aprender)  # fmt: skip
    dizer(dele, "qual combina mais com o tema?", "A segunda, porque as cores conversam com o convite.",
          arquivos=mandar(dele, *fotos))  # fmt: skip
    dizer(dele, "guarda estes dois", "Guardei. São o contrato do aluguel e a receita do pavê.",
          arquivos=mandar(dele, contrato, receita))  # fmt: skip
    dizer(dele, "quanto veio de internet em dezembro?", "Veio [[R$ 119,90]], com vencimento no dia 29.")

    # 2. o que ela faz
    dela = n.conversas.criar()["id"]
    lista = "# Festa da Bia\n\n## Padaria\n\n[ ] Bolo\n[ ] Salgados\n\n## Mercado\n\n[ ] Refrigerante\n[ ] Guardanapo\n"
    dizer(dela, "faz um PDF com o que falta comprar para a festa, para eu imprimir",
          "Pronto. Separei por lugar de compra e deixei um quadradinho em cada item para você ir marcando.",
          fazer=lambda f: f.montar("pdf", "lista-da-festa", lista))  # fmt: skip
    primeira = a.da_conversa(dela)[0]["id"]
    dizer(dela, "põe as encomendas primeiro", "Mudei a ordem. A lista de antes continua aqui em cima.",
          fazer=lambda f: f.montar("pdf", "lista-da-festa", "# Encomendas\n\n[ ] Balões\n\n" + lista, "", primeira),
          )  # fmt: skip
    colunas = [{"nome": "Gasto"}, {"nome": "Novembro", "tipo": "dinheiro", "somar": True},
               {"nome": "Dezembro", "tipo": "dinheiro", "somar": True}]  # fmt: skip
    linhas = [["Mercado", 520, 780], ["Luz", 168.4, 212.1], ["Internet", 119.9, 119.9], ["Remédio do Thor", 0, 86],
              ["Água", 41.7, 42]]  # fmt: skip
    abas = [
        {"nome": "Por mês", "colunas": colunas, "linhas": linhas},
        {"nome": "Recibos", "colunas": [{"nome": "Recibo"}], "linhas": [["Mercado, dia 3"], ["Farmácia, dia 9"]]},
    ]
    dizer(dela, "e uma planilha dos gastos da casa", "Fiz com o total de cada mês no fim.",
          fazer=lambda f: f.montar("planilha", "gastos-da-casa", abas))  # fmt: skip
    carta = "# Infiltração na garagem\n\nPrezado Seu Osvaldo,\n\nHá uma infiltração no teto da vaga 12."
    dizer(dela, "escreve uma carta para o síndico e um PDF dela", "As duas estão aqui.",
          fazer=lambda f: (f.montar("word", "carta-sindico", carta), f.montar("pdf", "carta-sindico", carta)),
          )  # fmt: skip

    # 3. uma pasta do PC
    na_pasta = n.conversas.criar()["id"]
    meses = ["janeiro", "fevereiro", "marco", "abril", "maio"]
    for i, m in enumerate(meses, 1):
        pdf(f"Contas de 2026/luz-{i:02}-{m}.pdf", [f"Conta de luz\n{m}\nTotal R$ {150 + i},00"])
    contas = material / "Contas de 2026"
    p = ps.liberar(str(contas), "conversa", na_pasta)

    def somar(f: Ferramentas) -> None:
        nomes = [x["nome"] for x in f.listar_pasta(p["id"])["arquivos"]]
        f.ler_da_pasta(p["id"], nomes)
        f.guardar_da_pasta(p["id"], "Em 2026, a conta de luz somou R$ 765,00 até maio.", "o total de luz do ano")

    dizer(na_pasta, "quanto gastei com luz este ano?", "Foram R$ 765,00 de janeiro a maio.",
          pastas=[p["id"]], fazer=somar)  # fmt: skip
    (contas / "festa.mp4").write_bytes(b"0" * 20)

    def reler(f: Ferramentas) -> None:
        f.listar_pasta(p["id"])
        f.ler_da_pasta(p["id"], ["luz-01-janeiro.pdf", "festa.mp4"])

    dizer(na_pasta, "e o vídeo da festa?", "Vídeo eu ainda não consigo ver.", fazer=reler)
    dizer(na_pasta, "tem outra pasta, a de água", "Consigo olhar para você. Me mostra qual é a pasta?",
          fazer=lambda f: f.pedir_pasta("água"))  # fmt: skip
    n.llm = roteiro
    pdf("fatura-cartao.pdf", ["Fatura do cartão"], "1234")
    return {"dele": dele, "dela": dela, "na_pasta": na_pasta, "material": str(material), "pasta": p["id"]}


def main() -> None:
    telas, porta = Path(sys.argv[1]).resolve(), int(sys.argv[2])
    casa = Path(tempfile.mkdtemp(prefix="alice-medicao-"))
    # O PC aprovado da etapa 2 chama a pessoa de Felipe e não tem os primeiros passos (D3): o nome vem da instalação
    # e a lista começa fechada, para as duas versões mostrarem o mesmo.
    os.environ["ALICE_HOME"] = str(casa)
    pessoa.gravar_nome("Felipe", casa)
    primeiros_passos.mudar(fechada=True, base=casa)
    n = Nucleo.abrir(casa, ProvedorRoteiro())
    semear(n)
    telas_novas = sys.argv[3:4] == ["celulares"]
    if telas_novas:
        ids = semear_frentes(n)
        ids["cartoes"] = semear_lembretes(n, ids["natal"])
        ids |= semear_arquivos(n, casa)
    else:
        # A comparação com o PC aprovado da etapa 2 roda numa alice-api sem frentes nem lembretes: com eles, a
        # barra lateral ganha o bloco "Áreas" (aprovado no design das frentes, 19/12) e o resto tem que continuar igual.
        n.frentes, n.trabalhador, n.lembretes, n.cartoes, n.sabe, ids = None, None, None, None, None, {}
        n.arquivos, n.pastas = None, None
    # Foto dos bancos logo depois de semear: cada cenário começa dela, nas duas versões.
    vivos = [n.memoria.repo._con, n.conversas._con, n.cofre._con]
    fotos = []
    for v in vivos:
        f = sqlite3.connect(":memory:", check_same_thread=False)
        v.backup(f)
        fotos.append(f)
    # Terceiro argumento "celulares": sobe com o painel de medição (só para fotografar as telas novas).
    painel = PainelDeMedicao() if sys.argv[3:4] == ["celulares"] else None
    if painel is not None:  # e a fila de aprovação com o WhatsApp de mentira (etapa 5)
        semear_fila(n, casa)
    app: FastAPI = criar_app(n, telas, painel)

    @app.get("/teste/frentes")
    def _frentes_ids():
        return ids

    @app.get("/teste/reiniciar")
    def _reiniciar():
        for f, v in zip(fotos, vivos, strict=True):
            f.backup(v)
        return {"ok": True}

    @app.get("/teste/soltar")
    def _soltar():
        soltar.set()
        time.sleep(0.05)
        soltar.clear()
        return {"ok": True}

    @app.get("/teste/pedidos-com-arquivo")
    def _pedidos_com_arquivo():
        """Três mensagens com arquivo em Aprovações: em ordem, mudou depois do pedido e apagado."""
        doc = {a["nome"]: a["id"] for a in n.arquivos.da_conversa(ids["dela"])}
        ha_pouco = datetime.now().astimezone().isoformat()
        for quem, texto, nome in (
            ("Marina", "Oi, Marina! Segue a lista do que falta. Você consegue pegar os balões?", "lista-da-festa.pdf"),
            ("Seu Osvaldo", "Boa tarde, Seu Osvaldo. Mando a carta sobre a infiltração.", "carta-sindico.docx"),
            ("Bia", "Bia, estes são os gastos da casa.", "gastos-da-casa.xlsx"),
        ):  # fmt: skip
            a = n.arquivos.publico(n.arquivos.obter(doc[nome]))
            arq = {k: a[k] for k in ("id", "nome", "tipo", "selo")} | {"sha256": n.arquivos.obter(a["id"])["sha256"]}
            n.aprovacoes.criar("mensagem", texto=texto, destino=quem, conversa_ext=quem.lower(), base_em=ha_pouco,
                               dados={"arquivo": arq}, avisar=False)  # fmt: skip
        with n.arquivos.caminho(n.arquivos.obter(doc["carta-sindico.docx"])).open("ab") as f:
            f.write(b" ")
        n.arquivos.apagar(doc["gastos-da-casa.xlsx"])
        return {"ok": True}

    # As telas do celular (medicao/vitrine) falando com este núcleo: /vitrine/celular.html?real
    vitrine = Path(__file__).parent / "saida" / "vitrine"
    app.mount("/vitrine", StaticFiles(directory=vitrine, check_dir=False))

    # As rotas de teste precisam vir antes dos arquivos estáticos montados em "/".
    for _ in range(5):  # /teste/frentes, reiniciar, soltar, pedidos-com-arquivo e /vitrine
        app.router.routes.insert(0, app.router.routes.pop())
    uvicorn.run(app, host="127.0.0.1", port=porta, log_level="warning")


if __name__ == "__main__":
    main()
