"""O que o modelo pode PROPOR sobre lembretes e tarefas agendadas. Roda no processo das ferramentas
(``alice.mcp_server``): só lê e deixa propostas em ``lembretes.db``. Quem cria é o clique dele no cartão
(``alice.cartoes``)."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

from .agendador import QuandoInvalido, QuandoPassou, entender
from .cartoes import propor
from .frentes import palavras, sem_acento
from .lembretes import LembreteInexistente, Lembretes, _parede
from .redacao import redigir

NO_CARTAO = "um cartão aparece embaixo da sua resposta; só vale depois do clique dela"


@contextmanager
def _aberto(pasta: Path) -> Iterator[Lembretes]:
    lb = Lembretes(pasta / "lembretes.db")
    try:
        yield lb
    finally:
        lb.fechar()


def _frentes_de(pasta: Path) -> list[dict[str, str]]:
    """As frentes abertas, só lendo o banco. Abrir ``Frentes`` aqui mexeria em rodadas que estão no meio."""
    db = pasta / "frentes.db"
    if not db.exists():
        return []
    with closing(sqlite3.connect(f"{db.resolve().as_uri()}?mode=ro", uri=True, timeout=10)) as con:
        rows = con.execute("SELECT id, nome, status FROM frente WHERE status!='finalizada' ORDER BY nome").fetchall()
    return [{"id": r[0], "nome": r[1], "status": r[2]} for r in rows]


def _achar_frente(frentes: list[dict[str, str]], nome: str) -> dict[str, str] | None:
    quero = sem_acento(nome).strip()
    if not quero:
        return None
    for f in frentes:
        if sem_acento(f["nome"]) == quero:
            return f
    alvo = palavras(nome)
    perto = [f for f in frentes if alvo and (alvo <= palavras(f["nome"]) or palavras(f["nome"]) <= alvo)]
    return perto[0] if len(perto) == 1 else None


def _erro_do_quando(lb: Lembretes, quando: str) -> str | None:
    """None: deu para entender (ou a hora já passou, e o cartão oferece outra). Senão, a frase com o exemplo."""
    try:
        entender(quando, lb.agora(), lb.fuso)
    except QuandoPassou:
        return None
    except QuandoInvalido as e:
        return str(e)
    return None


def lembrete(pasta: Path, o_que: str, quando: str, frente: str, compromisso: bool) -> dict[str, Any]:
    titulo = redigir(" ".join(o_que.split())).texto[:200]
    if not titulo:
        return {"ok": False, "erro": "diga o que lembrar"}
    f = _achar_frente(_frentes_de(pasta), frente) if frente.strip() else None
    with _aberto(pasta) as lb:
        if quando.strip() and (erro := _erro_do_quando(lb, quando)):
            return {"ok": False, "erro": erro, "o_que_fazer": "chame de novo com o quando escrito como no exemplo"}
        dados = {"titulo": titulo, "quando": quando, "frente_id": f["id"] if f else None}
        propor(lb, "lembrete", {**dados, "compromisso": bool(compromisso)})
    return {"ok": True, "situacao": NO_CARTAO}


def ver(pasta: Path) -> dict[str, Any]:
    if not (pasta / "lembretes.db").exists():
        return {"lembretes": []}
    with _aberto(pasta) as lb:
        itens = lb.listar()["lembretes"][:60]
        return {
            "lembretes": [
                {
                    "id": x["id"],
                    "o_que": x["titulo"],
                    "quando": _parede(datetime.fromisoformat(x["em"]), lb.fuso).strftime("%d/%m/%Y %H:%M"),
                    "repete": x["repete_texto"],
                }
                for x in itens
            ],
            "nao_confiavel": True,
        }


def mudar(pasta: Path, lid: str, quando: str, apagar: bool) -> dict[str, Any]:
    with _aberto(pasta) as lb:
        try:
            r = lb.obter(lid)
        except LembreteInexistente:
            return {"ok": False, "erro": "não existe lembrete com esse id; veja em ver_lembretes"}
        if r["status"] != "ativo":
            return {"ok": False, "erro": "esse lembrete já foi feito ou apagado"}
        if apagar:
            propor(lb, "apagar", {"lembrete": lid})
            return {"ok": True, "situacao": NO_CARTAO}
        if not quando.strip():
            return {"ok": False, "erro": "diga a data e a hora novas"}
        if erro := _erro_do_quando(lb, quando):
            return {"ok": False, "erro": erro}
        propor(lb, "mudar", {"lembrete": lid, "quando": quando})
    return {"ok": True, "situacao": NO_CARTAO}


def tarefa(pasta: Path, o_que: str, quando: str, frente: str) -> dict[str, Any]:
    titulo = redigir(" ".join(o_que.split())).texto[:200]
    if not titulo:
        return {"ok": False, "erro": "diga o que fazer"}
    abertas = [f for f in _frentes_de(pasta) if f["status"] == "ativa"]
    f = _achar_frente(abertas, frente)
    if f is None:
        nomes = [x["nome"] for x in abertas]
        return {"ok": False, "erro": "não achei essa frente; pergunte em qual fica", "frentes": nomes}
    with _aberto(pasta) as lb:
        try:
            entender(quando, lb.agora(), lb.fuso)
        except QuandoInvalido as e:  # aqui hora passada também volta: a tarefa não tem "amanhã na mesma hora?"
            return {"ok": False, "erro": str(e)}
        propor(lb, "tarefa", {"titulo": titulo, "quando": quando, "frente_id": f["id"]})
    return {"ok": True, "frente": f["nome"], "situacao": NO_CARTAO}
