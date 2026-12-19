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
