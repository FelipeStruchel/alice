"""Lembretes: o que ele pediu para lembrar, com hora. Na hora a Alice SÓ AVISA: nada roda e nada sai em nome dele.

Três coisas separadas (doc em ``docs/lembretes.md``):

- **Lembrete** (aqui, ``lembretes.db``): avisa. Pode ter frente ou não. Mora em Avisos.
- **Tarefa agendada** (``alice.frentes``): a Alice trabalha na hora marcada e deixa um relatório. Mora numa frente.
- **Pedido de aprovação** (``alice.aprovacoes``): algo que sai em nome dele.

Como funciona:

- Um lembrete tem uma ``regra`` (a mesma do agendador), a ``ocorrencia`` em curso (a hora que a regra marcou) e o
  ``em``: quando avisar, que muda se ele adiar. "Feito" vale só para a ocorrência em curso; o que se repete passa
  para a próxima. Sem "feito", a ocorrência fica atrasada até a seguinte chegar e tomar o lugar dela.
- O aviso sai UMA vez para cada ``em`` (``avisado_para``), mesmo que a Alice reinicie. Não se repete sozinho.
- Feito, adiar, apagar e editar guardam um retrato de antes em ``acao``: é o que o Desfazer usa.
- O modelo nunca cria lembrete. A ferramenta dele grava uma ``proposta``; no fim da resposta ela vira um ``cartao``
  na conversa, e só o clique dele cria.
"""

from __future__ import annotations

import contextlib
import json
import re
import sqlite3
import threading
import uuid
from collections.abc import Callable, Iterable
from datetime import UTC, date, datetime, timedelta, tzinfo
from pathlib import Path
from typing import Any

from .agendador import (
    ATRASO_QUE_SE_DIZ,
    QuandoInvalido,
    QuandoPassou,
    Regra,
    entender,
    fuso_padrao,
    iso,
)

# A partir de quantos atrasados o aviso vira um só ("4 lembretes passaram da hora").
VARIOS_ATRASADOS = 3
# Compromisso ("dentista quarta às 14h"): o aviso sai esse tanto antes.
ANTES_DO_COMPROMISSO = timedelta(hours=1)
# Dois lembretes "parecidos" só contam se estão perto no tempo.
PERTO = timedelta(hours=36)
GUARDA_ACOES = timedelta(days=90)
ADIAR = ("10min", "1h", "amanha")

DIAS = ("segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo")
MESES = (
    "janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro",
    "dezembro",
)  # fmt: skip

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS lembrete(
  id TEXT PRIMARY KEY, titulo TEXT NOT NULL, regra TEXT NOT NULL,
  em TEXT NOT NULL,                 -- quando avisar (UTC); muda ao adiar
  ocorrencia TEXT NOT NULL,         -- a hora que a regra marcou para esta vez (UTC)
  frente_id TEXT, conversa_id TEXT,
  evento_em TEXT,                   -- compromisso que ele quer lembrar (o aviso sai antes)
  status TEXT NOT NULL DEFAULT 'ativo' CHECK(status IN ('ativo','feito','apagado')),
  avisado_para TEXT,                -- o "em" que já foi avisado
  calado INTEGER NOT NULL DEFAULT 0,-- venceu com a frente pausada
  criado_em TEXT NOT NULL, feito_em TEXT);
CREATE INDEX IF NOT EXISTS lembrete_em ON lembrete(status, em);

CREATE TABLE IF NOT EXISTS acao(
  id TEXT PRIMARY KEY, lembrete_id TEXT NOT NULL REFERENCES lembrete(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK(tipo IN ('feito','adiar','apagar','editar')), ocorrencia TEXT NOT NULL,
  antes TEXT NOT NULL, em TEXT NOT NULL, desfeita INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS acao_em ON acao(tipo, em);

-- O que o modelo propôs durante uma resposta. O servidor MCP só escreve aqui.
CREATE TABLE IF NOT EXISTS proposta(
  id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT NOT NULL CHECK(tipo IN ('lembrete','tarefa','mudar','apagar')),
  dados TEXT NOT NULL, criada_em TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS cartao(
  id TEXT PRIMARY KEY, conversa_id TEXT NOT NULL, mensagem_id INTEGER NOT NULL,
  tipo TEXT NOT NULL CHECK(tipo IN ('lembrete','tarefa','mudar','apagar','pedido')),
  itens TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pendente'
    CHECK(status IN ('pendente','aceito','recusado')),
  resultado TEXT NOT NULL DEFAULT '{}', criado_em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS cartao_conversa ON cartao(conversa_id, mensagem_id);
"""


class LembreteInexistente(KeyError):
    pass


class NaoVale(ValueError):
    """A ação não vale mais no estado atual. Vira 409 na API."""


def _id() -> str:
    return uuid.uuid4().hex[:16]


# ------------------------------------------------------------------------------------- frases de data


def _parede(t: datetime, fuso: tzinfo | None) -> datetime:
    return t.astimezone(fuso) if fuso is not None else t.astimezone()


def _hora(h: int, m: int) -> str:
    return f"{h}:{m:02d}"


def as_hora(t: datetime) -> str:
    """ "às 9:00", "à 1:00"."""
    return f"{'à' if t.hour == 1 else 'às'} {_hora(t.hour, t.minute)}"


def das_hora(t: datetime) -> str:
    """ "das 9:00", "da 1:00"."""
    return f"{'da' if t.hour == 1 else 'das'} {_hora(t.hour, t.minute)}"


def ddmm(d: date, hoje: date) -> str:
    """ "6/1"; com o ano quando está a um ano ou mais ("6/1/2029")."""
    longe = abs((d - hoje).days) >= 360
    return f"{d.day}/{d.month}" + (f"/{d.year}" if longe else "")


def dia_relativo(d: date, hoje: date) -> str:
    """ "hoje", "amanhã", "ontem" ou "" (fora disso)."""
    return {0: "hoje", 1: "amanhã", -1: "ontem"}.get((d - hoje).days, "")


def no_dia(d: date, hoje: date) -> str:
    """ "hoje", "amanhã", "na segunda, 4/1", "no sábado, 2/1"."""
    return dia_relativo(d, hoje) or f"{'no' if d.weekday() > 4 else 'na'} {DIAS[d.weekday()]}, {ddmm(d, hoje)}"


def maiuscula(t: str) -> str:
    return t[:1].upper() + t[1:]


def _lista(itens: list[str]) -> str:
    return itens[0] if len(itens) == 1 else ", ".join(itens[:-1]) + " e " + itens[-1]


def repete_texto(r: Regra) -> str:
    """ "toda segunda", "todo dia", "todo dia 5", "todo dia útil"; "" quando é uma vez só."""
    if r.tipo == "mes":
        return f"todo dia {r.dia_mes}"
    if r.tipo != "semana":
        return ""
    dias = tuple(sorted(r.dias))
    if len(dias) == 7:
        return "todo dia"
    if dias == (0, 1, 2, 3, 4):
        return "todo dia útil"
    return ("todo " if dias[0] > 4 else "toda ") + _lista([DIAS[d] for d in dias])


def _hora_escrita(h: int, m: int) -> str:
    return f"{h}h{m:02d}" if m else f"{h}h"


def quando_escrito(r: Regra, em: datetime, fuso: tzinfo | None, agora: datetime | None = None) -> str:
    """Do jeito que ele escreveria, e que ``entender`` lê de volta igual: "29/12 às 9h", "toda segunda às 7h". Com
    `agora`, o ano só aparece quando faz falta (data que já passou ou de daqui a muito tempo)."""
    if not r.repete:
        p = _parede(em, fuso)
        perto = agora is not None and timedelta(0) <= em - agora < timedelta(days=350)
        ano = "" if perto else f"/{p.year}"
        return f"{p.day}/{p.month}{ano} às {_hora_escrita(p.hour, p.minute)}"
    t = f"{repete_texto(r)} às {_hora_escrita(r.hora, r.minuto)}"
    return t + (f", até {r.ate.day}/{r.ate.month}/{r.ate.year}" if r.ate else "")


def quando_entendido(r: Regra, em: datetime, agora: datetime, fuso: tzinfo | None) -> str:
    """A linha verde: "Amanhã, terça, 29/12, às 14:00" ou "Toda segunda, às 7:00. O próximo é 4/1."."""
    p, hoje = _parede(em, fuso), _parede(agora, fuso).date()
    if not r.repete:
        rel = dia_relativo(p.date(), hoje)
        return maiuscula(f"{rel + ', ' if rel else ''}{DIAS[p.weekday()]}, {ddmm(p.date(), hoje)}, {as_hora(p)}")
    ate = f", até {ddmm(r.ate, hoje)}" if r.ate else ""
    base = f"{maiuscula(repete_texto(r))}, {as_hora(p)}{ate}"
    if repete_texto(r) == "todo dia":
        return base
    return f"{base}. O próximo é {dia_relativo(p.date(), hoje) or ddmm(p.date(), hoje)}."


def quando_no_cartao(r: Regra, em: datetime, agora: datetime, fuso: tzinfo | None) -> tuple[str, str]:
    """(em negrito, o resto): ("Amanhã, às 9:00.", "Terça, 29 de dezembro.")."""
    p, hoje = _parede(em, fuso), _parede(agora, fuso).date()
    if r.repete:
        negrito = f"{maiuscula(repete_texto(r))}, {as_hora(p)}"
        if r.ate:
            return f"{negrito},", f"até {ddmm(r.ate, hoje)}"
        return f"{negrito}.", f"O primeiro é {no_dia(p.date(), hoje)}."
    rel = dia_relativo(p.date(), hoje)
    if rel == "hoje":
        return f"Hoje, {as_hora(p)}", ""
    ano = f" de {p.year}" if p.year != hoje.year and (p.date() - hoje).days >= 360 else ""
    if rel:
        return (
            f"{maiuscula(rel)}, {as_hora(p)}.",
            f"{maiuscula(DIAS[p.weekday()])}, {p.day} de {MESES[p.month - 1]}{ano}.",
        )
    return f"{maiuscula(DIAS[p.weekday()])}, {ddmm(p.date(), hoje)}, {as_hora(p)}.", ""


def quando_na_frase(em: datetime, agora: datetime, fuso: tzinfo | None) -> str:
    """No meio de uma frase: "amanhã, às 9:00", "quinta, 31/12, às 14:00"."""
    p, hoje = _parede(em, fuso), _parede(agora, fuso).date()
    return f"{dia_relativo(p.date(), hoje) or f'{DIAS[p.weekday()]}, {ddmm(p.date(), hoje)}'}, {as_hora(p)}"


def era_para(em: datetime, agora: datetime, fuso: tzinfo | None) -> str:
    """ "hoje, às 14:00", "ontem, às 20:00", "29/12, às 9:00"."""
    p, hoje = _parede(em, fuso), _parede(agora, fuso).date()
    return f"{dia_relativo(p.date(), hoje) or ddmm(p.date(), hoje)}, {as_hora(p)}"


_COMUM = re.compile(
    r"^(\w+[aeiôo]r|[oa]s?|quem|que|como|onde|quando|qua(?:l|is)|quant[oa]s?|uma?|lista|resumo|pre[çc]os?)$", re.I
)


def no_meio(titulo: str) -> str:
    """O título no meio de uma frase: "Pagar o boleto" vira "pagar o boleto". Só muda o que com certeza não
    é nome próprio (verbo, artigo, pergunta); o resto fica como está."""
    primeira = titulo.split(maxsplit=1)[0] if titulo.split() else ""
    return titulo[:1].lower() + titulo[1:] if _COMUM.match(primeira) else titulo


# ------------------------------------------------------------------------------------------ guarda


class Lembretes:
    """Guarda e regras dos lembretes. Thread-safe (um lock, como ``Conversas``)."""

    def __init__(
        self,
        db: str | Path,
        *,
        agora: Callable[[], datetime] = lambda: datetime.now(UTC),
        fuso: tzinfo | None | str = "sistema",
        frente: Callable[[str], dict[str, Any] | None] | None = None,
        titulo_da_conversa: Callable[[str], str | None] | None = None,
    ):
        """`frente`: id -> {id, nome, inicial, cor, status} ou None. Sem ela, lembrete nenhum mostra frente."""
        db = Path(db)
        db.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None, timeout=15)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA foreign_keys=ON")
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.executescript(_ESQUEMA)
        self.agora = agora
        self.fuso: tzinfo | None = fuso_padrao() if fuso == "sistema" else fuso  # type: ignore[assignment]
        self._frente = frente or (lambda _fid: None)
        self._titulo_da_conversa = titulo_da_conversa or (lambda _cid: None)
        self._ao_mudar: list[Callable[[str], None]] = []

    # ------------------------------------------------------------------ infraestrutura

    def ao_mudar(self, f: Callable[[str], None]) -> None:
        """Avisado com o id do lembrete a cada mudança (o relógio recalcula; os aparelhos tiram o aviso)."""
        self._ao_mudar.append(f)

    def _mudou(self, lid: str) -> None:
        for f in self._ao_mudar:
            with contextlib.suppress(Exception):  # um ouvinte com defeito não derruba a ação dele
                f(lid)

    def _q(self, sql: str, args: Iterable[Any] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._con.execute(sql, tuple(args)).fetchall()

    def _x(self, sql: str, args: Iterable[Any] = ()) -> int:
        with self._lock:
            return self._con.execute(sql, tuple(args)).rowcount

    def fechar(self) -> None:
        with self._lock:
            self._con.close()

    def _linha(self, lid: str) -> sqlite3.Row:
        r = self._q("SELECT * FROM lembrete WHERE id=?", (lid,))
        if not r:
            raise LembreteInexistente(lid)
        return r[0]

    # ------------------------------------------------------------------ ver

    def _publico(self, r: sqlite3.Row) -> dict[str, Any]:
        regra = Regra.de_json(json.loads(r["regra"]))
        em = datetime.fromisoformat(r["em"])
        frente = self._frente(r["frente_id"]) if r["frente_id"] else None
        titulo = self._titulo_da_conversa(r["conversa_id"]) if r["conversa_id"] else None
        return {
            "id": r["id"],
            "titulo": r["titulo"],
            "em": r["em"],
            "ocorrencia": r["ocorrencia"],
            "repete": regra.repete,
            "repete_texto": maiuscula(repete_texto(regra)),
            "quando": quando_escrito(regra, em, self.fuso, self.agora()),
            "frente": frente,
            "parado": bool(frente and frente.get("status") == "pausada"),
            "conversa": {"id": r["conversa_id"], "titulo": titulo} if titulo is not None else None,
            "evento_em": r["evento_em"],
            "status": r["status"],
            # O celular avisa sozinho, com o PC desligado: precisa saber as próximas vezes.
            "proximas": self._proximas(regra, r["ocorrencia"], em) if r["status"] == "ativo" else [],
        }

    def _proximas(self, regra: Regra, ocorrencia: str, em: datetime, quantas: int = 8) -> list[str]:
        out = [iso(em)]
        t: datetime | None = datetime.fromisoformat(ocorrencia)
        while regra.repete and len(out) < quantas:
            t = regra.proxima(t, self.fuso)  # type: ignore[arg-type]
            if t is None:
                break
            if t > em:
                out.append(iso(t))
        return out

    def obter(self, lid: str) -> dict[str, Any]:
        return self._publico(self._linha(lid))

    def listar(self) -> dict[str, Any]:
        """A visão Avisos: os que esperam, em ordem, e os feitos hoje (cada um com o id para desfazer)."""
        agora = self.agora()
        with self._lock:
            self._avancar(agora)
            ativos = [self._publico(r) for r in self._q("SELECT * FROM lembrete WHERE status='ativo' ORDER BY em")]
            hoje = _parede(agora, self.fuso).replace(hour=0, minute=0, second=0, microsecond=0)
            feitos = []
            for a in self._q(
                "SELECT a.*, l.titulo, l.frente_id, l.regra FROM acao a JOIN lembrete l ON l.id=a.lembrete_id"
                " WHERE a.tipo='feito' AND a.desfeita=0 AND a.em>=? AND l.status!='apagado' ORDER BY a.em DESC",
                (iso(hoje),),
            ):
                regra = Regra.de_json(json.loads(a["regra"]))
                feitos.append({
                    "acao": a["id"], "id": a["lembrete_id"], "titulo": a["titulo"], "ocorrencia": a["ocorrencia"],
                    "feito_em": a["em"], "repete_texto": maiuscula(repete_texto(regra)),
                    "frente": self._frente(a["frente_id"]) if a["frente_id"] else None,
                })  # fmt: skip
        return {
            "agora": iso(agora),
            "lembretes": ativos,
            "feitos": feitos,
            "atrasados": sum(1 for x in ativos if x["em"] <= iso(agora)),
        }

    def da_frente(self, frente_id: str) -> list[dict[str, Any]]:
        rows = self._q("SELECT * FROM lembrete WHERE status='ativo' AND frente_id=? ORDER BY em", (frente_id,))
        return [self._publico(r) for r in rows]

    def interpretar(self, quando: str) -> dict[str, Any]:
        """Enquanto ele digita o "quando": como a Alice entendeu (``QuandoInvalido`` com a frase, se não deu)."""
        agora = self.agora()
        regra = entender(quando, agora, self.fuso)
        em = regra.proxima(agora, self.fuso)
        assert em is not None  # noqa: S101 (entender já recusou o que não tem próxima vez)
        return {"em": iso(em), "repete": regra.repete, "texto": quando_entendido(regra, em, agora, self.fuso)}

    # ------------------------------------------------------------------ criar e editar

    def _conferir_frente(self, frente_id: str | None) -> str | None:
        if not frente_id:
            return None
        f = self._frente(frente_id)
        if f is None:
            raise LembreteInexistente(frente_id)
        if f.get("status") == "finalizada":
            raise NaoVale("Essa frente já foi finalizada. Escolha outra ou deixe sem frente.")
        return frente_id

    def _gravar(
        self, titulo: str, regra: Regra, em: datetime, *, frente_id: str | None, conversa_id: str | None,
        evento_em: datetime | None = None, lid: str | None = None,
    ) -> dict[str, Any]:  # fmt: skip
        titulo = " ".join(titulo.split())
        if not titulo:
            raise ValueError("Diga o que lembrar.")
        lid = lid or _id()
        self._x(
            "INSERT INTO lembrete(id,titulo,regra,em,ocorrencia,frente_id,conversa_id,evento_em,criado_em)"
            " VALUES (?,?,?,?,?,?,?,?,?)",
            (lid, titulo[:200], json.dumps(regra.para_json()), iso(em), iso(em), self._conferir_frente(frente_id),
             conversa_id, iso(evento_em) if evento_em else None, iso(self.agora())),
        )  # fmt: skip
        self._mudou(lid)
        return self.obter(lid)

    def criar(
        self, titulo: str, quando: str, *, frente_id: str | None = None, conversa_id: str | None = None
    ) -> dict[str, Any]:
        agora = self.agora()
        regra = entender(quando, agora, self.fuso)
        em = regra.proxima(agora, self.fuso)
        assert em is not None  # noqa: S101
        return self._gravar(titulo, regra, em, frente_id=frente_id, conversa_id=conversa_id)

    def da_tarefa(self, titulo: str, regra: dict[str, Any], em: str, frente_id: str) -> dict[str, Any]:
        """Tarefa agendada que era só lembrete: continua aqui, com a mesma regra, a partir da hora que chegou."""
        return self._gravar(
            titulo, Regra.de_json(regra), datetime.fromisoformat(em), frente_id=frente_id, conversa_id=None
        )

    def editar(
        self,
        lid: str,
        *,
        titulo: str | None = None,
        quando: str | None = None,
        frente_id: str | None = None,
        tirar_frente: bool = False,
    ) -> dict[str, Any]:
        """Muda o lembrete (num que se repete, todas as próximas vezes). `quando` igual ao que está não mexe na
        hora: dá para corrigir o texto de um atrasado sem ele reclamar que a hora já passou."""
        with self._lock:
            r = self._ativo(lid)
            novo: dict[str, Any] = {}
            if titulo is not None:
                titulo = " ".join(titulo.split())
                if not titulo:
                    raise ValueError("Diga o que lembrar.")
                novo["titulo"] = titulo[:200]
            if tirar_frente:
                novo["frente_id"] = None
            elif frente_id is not None:
                novo["frente_id"] = self._conferir_frente(frente_id)
            if quando is not None and not self.mesmo_quando(quando, json.loads(r["regra"]), r["em"]):
                agora = self.agora()
                regra = entender(quando, agora, self.fuso)
                em = regra.proxima(agora, self.fuso)
                assert em is not None  # noqa: S101
                novo |= {
                    "regra": json.dumps(regra.para_json()), "em": iso(em), "ocorrencia": iso(em),
                    "avisado_para": None, "calado": 0, "evento_em": None,
                }  # fmt: skip
            acao = self._agir(r, "editar", novo)
        return {"lembrete": self.obter(lid), "acao": acao}

    # ------------------------------------------------------------------ feito, adiar, apagar, desfazer

    def mesmo_quando(self, quando: str, regra: dict[str, Any], em: str) -> bool:
        """O campo "Quando" voltou como estava (com ou sem o ano)?"""
        r, t = Regra.de_json(regra), datetime.fromisoformat(em)
        perto = t - timedelta(days=1)  # um "agora" qualquer em que o ano não aparece
        return quando.strip() in (quando_escrito(r, t, self.fuso), quando_escrito(r, t, self.fuso, perto))

    def _ativo(self, lid: str) -> sqlite3.Row:
        r = self._linha(lid)
        if r["status"] != "ativo":
            raise NaoVale("Esse lembrete já foi feito." if r["status"] == "feito" else "Esse lembrete foi apagado.")
        return r

    def _agir(self, r: sqlite3.Row, tipo: str, novo: dict[str, Any], em: datetime | None = None) -> str:
        """Grava o retrato de antes e muda a linha, juntos."""
        aid = _id()
        with self._lock:
            self._con.execute("BEGIN IMMEDIATE")
            try:
                self._con.execute(
                    "INSERT INTO acao(id,lembrete_id,tipo,ocorrencia,antes,em) VALUES (?,?,?,?,?,?)",
                    (aid, r["id"], tipo, r["ocorrencia"], json.dumps(dict(r)), iso(em or self.agora())),
                )
                if novo:
                    campos = ", ".join(f"{k}=?" for k in novo)
                    self._con.execute(f"UPDATE lembrete SET {campos} WHERE id=?", (*novo.values(), r["id"]))  # noqa: S608
                self._con.execute("COMMIT")
            except BaseException:
                self._con.execute("ROLLBACK")
                raise
        self._mudou(r["id"])
        return aid

    def _ja_resolvida(self, r: sqlite3.Row, ocorrencia: str | None) -> dict[str, Any] | None:
        """O aviso de um aparelho pode chegar depois (celular sem conexão): se a vez dele já foi resolvida, não
        mexe na vez seguinte."""
        if r["status"] == "ativo" and (ocorrencia is None or ocorrencia == r["ocorrencia"]):
            return None
        if ocorrencia is None:
            self._ativo(r["id"])
        return {"lembrete": self._publico(r), "acao": None, "proximo": None, "ja": True}

    def feito(self, lid: str, *, ocorrencia: str | None = None, em: datetime | None = None) -> dict[str, Any]:
        """Esta vez está feita. O que se repete passa para a próxima; o de uma vez sai da lista."""
        agora = self.agora()
        em = min(em, agora) if em else agora
        with self._lock:
            r = self._linha(lid)
            if (ja := self._ja_resolvida(r, ocorrencia)) is not None:
                return ja
            regra = Regra.de_json(json.loads(r["regra"]))
            prox = None
            if regra.repete:
                prox = regra.proxima(max(datetime.fromisoformat(r["ocorrencia"]), em), self.fuso)
            novo: dict[str, Any] = {"feito_em": iso(em), "calado": 0}
            if prox is None:
                novo["status"] = "feito"
            else:
                novo |= {"em": iso(prox), "ocorrencia": iso(prox), "avisado_para": None}
            acao = self._agir(r, "feito", novo, em)
        return {"lembrete": self.obter(lid), "acao": acao, "proximo": iso(prox) if prox else None}

    def hora_adiada(self, r: sqlite3.Row, opcao: str, base: datetime) -> datetime:
        """10 minutos e 1 hora contam da hora marcada; num atrasado, de agora. Amanhã é na mesma hora."""
        em = datetime.fromisoformat(r["em"])
        if opcao == "amanha":
            hora = _parede(datetime.fromisoformat(r["ocorrencia"]), self.fuso)
            dia = _parede(base, self.fuso).date() + timedelta(days=1)
            regra = Regra("uma_vez", hora.hour, hora.minute, data=dia)
            t = regra.proxima(base, self.fuso)
            assert t is not None  # noqa: S101
            return t
        partida = em if em > base else base.replace(second=0, microsecond=0)
        return partida + (timedelta(minutes=10) if opcao == "10min" else timedelta(hours=1))

    def adiar(
        self, lid: str, *, opcao: str | None = None, quando: str | None = None, ocorrencia: str | None = None,
        em: datetime | None = None,
    ) -> dict[str, Any]:  # fmt: skip
        """Muda só esta vez. `em`: quando ele tocou (o celular pode mandar depois, ao voltar a conexão)."""
        agora = self.agora()
        base = min(em, agora) if em else agora
        with self._lock:
            r = self._linha(lid)
            if (ja := self._ja_resolvida(r, ocorrencia)) is not None:
                return ja
            if quando is not None:
                regra = entender(quando, agora, self.fuso)
                if regra.repete:
                    raise QuandoInvalido('Adiar muda só esta vez. Escreva, por exemplo, "amanhã às 9h".')
                novo_em = regra.proxima(agora, self.fuso)
                assert novo_em is not None  # noqa: S101
            elif opcao in ADIAR:
                novo_em = self.hora_adiada(r, opcao, base)
            else:
                raise ValueError("diga para quando adiar")
            acao = self._agir(r, "adiar", {"em": iso(novo_em), "avisado_para": None, "calado": 0}, base)
        return {"lembrete": self.obter(lid), "acao": acao, "proximo": iso(novo_em)}

    def apagar(self, lid: str) -> dict[str, Any]:
        with self._lock:
            r = self._ativo(lid)
            acao = self._agir(r, "apagar", {"status": "apagado"})
        return {"lembrete": self.obter(lid), "acao": acao, "proximo": None}

    def desfazer(self, acao_id: str) -> dict[str, Any]:
        """Volta o lembrete ao retrato de antes da ação."""
        with self._lock:
            a = self._q("SELECT * FROM acao WHERE id=?", (acao_id,))
            if not a:
                raise LembreteInexistente(acao_id)
            if a[0]["desfeita"]:
                return {"lembrete": self.obter(a[0]["lembrete_id"])}
            depois = self._q(
                "SELECT 1 FROM acao WHERE lembrete_id=? AND desfeita=0 AND rowid>(SELECT rowid FROM acao WHERE id=?)",
                (a[0]["lembrete_id"], acao_id),
            )
            if depois:
                raise NaoVale("Esse lembrete já mudou de novo depois disso.")
            antes = json.loads(a[0]["antes"])
            lid = antes.pop("id")
            # O aviso que já saiu não sai de novo por causa do Desfazer.
            campos = ", ".join(f"{k}=?" for k in antes)
            self._x(f"UPDATE lembrete SET {campos} WHERE id=?", (*antes.values(), lid))  # noqa: S608
            self._x("UPDATE acao SET desfeita=1 WHERE id=?", (acao_id,))
        self._mudou(lid)
        return {"lembrete": self.obter(lid)}

    def soltar_da_frente(self, frente_id: str) -> int:
        """Frente finalizada: os lembretes dela continuam em Avisos, sem frente."""
        ids = [r["id"] for r in self._q("SELECT id FROM lembrete WHERE frente_id=? AND status='ativo'", (frente_id,))]
        self._x("UPDATE lembrete SET frente_id=NULL, calado=0 WHERE frente_id=?", (frente_id,))
        for lid in ids:
            self._mudou(lid)
        return len(ids)

    def esquecer_conversa(self, conversa_id: str) -> None:
        """A conversa foi apagada: os lembretes ficam, os cartões dela somem."""
        self._x("DELETE FROM cartao WHERE conversa_id=?", (conversa_id,))
        self._x("UPDATE lembrete SET conversa_id=NULL WHERE conversa_id=?", (conversa_id,))

    # ------------------------------------------------------------------ o relógio

    def _avancar(self, agora: datetime) -> None:
        """O que se repete e já chegou numa vez mais nova: a nova toma o lugar da que ficou sem resposta."""
        for r in self._q("SELECT * FROM lembrete WHERE status='ativo' AND ocorrencia<=?", (iso(agora),)):
            regra = Regra.de_json(json.loads(r["regra"]))
            if not regra.repete:
                continue
            t, nova = datetime.fromisoformat(r["ocorrencia"]), None
            for _ in range(5000):
                seguinte = regra.proxima(t, self.fuso)
                if seguinte is None or seguinte > agora:
                    break
                t = nova = seguinte
            if nova is not None:
                self._x(
                    "UPDATE lembrete SET em=?, ocorrencia=?, avisado_para=NULL, calado=0 WHERE id=?",
                    (iso(nova), iso(nova), r["id"]),
                )

    def vencidos(self, agora: datetime, ligado_desde: datetime | None = None) -> list[dict[str, Any]]:
        """Os avisos que faltam sair agora, prontos (título, texto, tipo e referência), cada um uma vez só.
        `ligado_desde`: o que venceu antes disso diz que o PC estava desligado."""
        avisos: list[dict[str, Any]] = []
        with self._lock:
            self._avancar(agora)
            atrasados: list[tuple[sqlite3.Row, dict[str, Any]]] = []
            for r in self._q(
                "SELECT * FROM lembrete WHERE status='ativo' AND em<=? AND (avisado_para IS NULL OR avisado_para!=em)"
                " ORDER BY em",
                (iso(agora),),
            ):
                pub = self._publico(r)
                if pub["parado"]:
                    if not r["calado"]:
                        self._x("UPDATE lembrete SET calado=1 WHERE id=?", (r["id"],))
                    continue
                self._x("UPDATE lembrete SET avisado_para=em, calado=0 WHERE id=?", (r["id"],))
                if agora - datetime.fromisoformat(r["em"]) > ATRASO_QUE_SE_DIZ:
                    atrasados.append((r, pub))
                else:
                    avisos.append(self._aviso(r, pub))
            if len(atrasados) >= VARIOS_ATRASADOS:
                titulos = [atrasados[0][1]["titulo"], no_meio(atrasados[1][1]["titulo"])]
                avisos.append({
                    "titulo": f"{len(atrasados)} lembretes passaram da hora",
                    "texto": f"{titulos[0]}, {titulos[1]} e mais {len(atrasados) - 2}.",
                    "caminho": "avisos", "tipo": "lembretes", "ref": "",
                })  # fmt: skip
            else:
                for r, pub in atrasados:
                    desligado = not r["calado"] and (
                        ligado_desde is None or datetime.fromisoformat(r["em"]) < ligado_desde
                    )
                    texto = f"Era para {era_para(datetime.fromisoformat(r['em']), agora, self.fuso)}."
                    avisos.append(self._aviso(r, pub, texto + (" O PC estava desligado." if desligado else "")))
            self._x("DELETE FROM acao WHERE em<?", (iso(agora - GUARDA_ACOES),))
        return avisos

    def _aviso(self, r: sqlite3.Row, pub: dict[str, Any], texto: str | None = None) -> dict[str, Any]:
        if texto is None:
            p = _parede(datetime.fromisoformat(r["em"]), self.fuso)
            rep = repete_texto(Regra.de_json(json.loads(r["regra"])))
            texto = f"Lembrete {das_hora(p)}{', ' + rep if rep else ''}."
            if pub["frente"]:
                texto += f" Frente {pub['frente']['nome']}."
        return {
            "titulo": pub["titulo"],
            "texto": texto,
            "caminho": f"avisos/{r['id']}",
            "tipo": "lembrete",
            "ref": json.dumps({"id": r["id"], "ocorrencia": r["ocorrencia"]}),
        }

    def proximo(self) -> datetime | None:
        """A próxima hora em que o relógio tem o que fazer (a que já avisou não conta)."""
        r = self._q(
            "SELECT MIN(em) FROM lembrete WHERE status='ativo' AND calado=0"
            " AND (avisado_para IS NULL OR avisado_para!=em)"
        )[0][0]
        return datetime.fromisoformat(r) if r else None

    # ------------------------------------------------------------------ parecido

    def parecido(self, titulo: str, em: datetime | None, *, menos: str | None = None) -> dict[str, Any] | None:
        """Um lembrete que ele já tem com quase as mesmas palavras e perto no tempo."""
        from .frentes import palavras

        minhas = palavras(titulo)
        if not minhas:
            return None
        for r in self._q("SELECT * FROM lembrete WHERE status='ativo' ORDER BY em"):
            if r["id"] == menos:
                continue
            outras = palavras(r["titulo"])
            comuns = len(minhas & outras)
            if not comuns or comuns / len(minhas | outras) < 0.6:
                continue
            if em is None or abs(datetime.fromisoformat(r["em"]) - em) <= PERTO:
                return self._publico(r)
        return None

    def procurar(self, texto: str) -> list[dict[str, Any]]:
        """Os lembretes que combinam com o que ele disse ("o boleto"), para mudar ou apagar pela conversa."""
        from .frentes import palavras

        quero = palavras(texto)
        notas = []
        for r in self._q("SELECT * FROM lembrete WHERE status='ativo' ORDER BY em"):
            tem = palavras(r["titulo"])
            if quero and (n := len(quero & tem)):
                notas.append((n / len(quero | tem), n, r))
        if not notas:
            return []
        melhor = max(n for _, n, _ in notas)
        return [self._publico(r) for _, n, r in notas if n == melhor]


__all__ = ["Lembretes", "LembreteInexistente", "NaoVale", "QuandoInvalido", "QuandoPassou"]
