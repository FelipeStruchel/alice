"""alice-api de medição: dados fixos e um modelo roteirizado, para comparar duas versões das telas.

Uso: python servidor.py <pasta-das-telas> <porta>
Sobe a API de verdade (alice.api.criar_app) com um núcleo num diretório temporário. Os dados e as datas são
sempre os mesmos, então as duas versões mostram exatamente o mesmo conteúdo.
"""

from __future__ import annotations

import sqlite3
import sys
import tempfile
import threading
import time
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path

import uvicorn
from fastapi import FastAPI

from alice.api import criar_app
from alice.llm import Evento
from alice.nucleo import Nucleo

AGORA = datetime.fromisoformat("2026-12-19T14:30:00-03:00")
soltar = threading.Event()


class ProvedorRoteiro:
    """FALHA: erro sem texto. PAUSA: começa a responder e espera /teste/soltar. O resto: resposta com marcas."""

    def conversar(self, prompt: str, *, sistema: str, sessao_id: str | None = None) -> Iterator[Evento]:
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
    from datetime import UTC, timedelta

    from alice.whatsapp import WorkerFalso

    worker = WorkerFalso()
    z = n.ligar_whatsapp(worker, casa)
    z.verificar_conexao()
    f, fila = n.frentes, n.aprovacoes
    agora = datetime.now(UTC)
    natal = f.criar("Natal 2026")
    rotina = f.criar("Rotina")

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


def main() -> None:
    telas, porta = Path(sys.argv[1]).resolve(), int(sys.argv[2])
    casa = Path(tempfile.mkdtemp(prefix="alice-medicao-"))
    n = Nucleo.abrir(casa, ProvedorRoteiro())
    semear(n)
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

    # As rotas de teste precisam vir antes dos arquivos estáticos montados em "/".
    app.router.routes.insert(0, app.router.routes.pop())
    app.router.routes.insert(0, app.router.routes.pop())
    uvicorn.run(app, host="127.0.0.1", port=porta, log_level="warning")


if __name__ == "__main__":
    main()
