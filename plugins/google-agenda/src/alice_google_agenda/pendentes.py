"""Convites esperando o sim do dono (ação pendente do contrato de plugin).

Convidar alguém é falar em nome do Felipe: ``criar_evento`` com convidados não chama o Google, só
grava o pedido aqui e devolve ``precisa_aprovacao`` com o id. Quem aprova é o dono, por um caminho
que o modelo não enxerga: o CLI (``alice-agenda aprovar``) hoje, a fila de aprovação do app
(etapa 5) depois. Não existe ferramenta MCP que aprove.
"""

from __future__ import annotations

import json
import os
import secrets
import sqlite3
import threading
from dataclasses import asdict
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from .agenda import Agenda, NovoEvento, corpo_do_evento
from .config import Preferencias

VALIDADE = timedelta(hours=24)  # mesma proposta da fila de aprovação (pendente vence em 24 h)

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS pedido(
  id TEXT PRIMARY KEY, tipo TEXT NOT NULL, resumo TEXT NOT NULL, dados TEXT NOT NULL,
  situacao TEXT NOT NULL, criado_em TEXT NOT NULL, vence_em TEXT NOT NULL,
  decidido_em TEXT, motivo TEXT NOT NULL DEFAULT '', resultado TEXT);
CREATE TABLE IF NOT EXISTS atividade(id INTEGER PRIMARY KEY AUTOINCREMENT, em TEXT NOT NULL, texto TEXT NOT NULL);
"""
# situacao: pendente | aprovado | so_para_mim | recusado | vencido (se o envio falha, segue pendente com o motivo)


class PedidoInexistente(KeyError):
    pass


class PedidoEncerrado(RuntimeError):
    pass


def _agora() -> datetime:
    return datetime.now(UTC)


def _iso(d: datetime) -> str:
    return d.isoformat(timespec="seconds")


def resumo_convite(ev: NovoEvento, prefs: Preferencias) -> str:
    corpo = corpo_do_evento(ev, prefs, com_convidados=True)  # valida datas e e-mails já no pedido
    ini = corpo["start"].get("dateTime") or corpo["start"].get("date")
    quem = ", ".join(a["email"] for a in corpo.get("attendees", []))
    return f"Convite “{ev.titulo.strip()}” em {ini} para {quem}"


class Pendentes:
    def __init__(self, db: str | Path):
        db = Path(db)
        db.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        self._con.executescript(_ESQUEMA)
        os.chmod(db, 0o600)

    # --- o que a Alice fez na agenda (só para mostrar ao dono; fica neste PC) ---------------------
    def anotar(self, texto: str, *, agora: datetime | None = None) -> None:
        with self._lock:
            self._con.execute("INSERT INTO atividade(em, texto) VALUES (?, ?)", (_iso(agora or _agora()), texto))
            self._con.execute(
                "DELETE FROM atividade WHERE id NOT IN (SELECT id FROM atividade ORDER BY id DESC LIMIT 200)"
            )

    def atividade(self, limite: int = 5) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute("SELECT em, texto FROM atividade ORDER BY id DESC LIMIT ?", (limite,)).fetchall()
        return [dict(r) for r in rows]

    def pedir_convite(self, ev: NovoEvento, prefs: Preferencias, *, agora: datetime | None = None) -> dict[str, Any]:
        resumo = resumo_convite(ev, prefs)
        agora = agora or _agora()
        pid = "conv_" + secrets.token_hex(6)
        with self._lock:
            self._con.execute(
                "INSERT INTO pedido(id,tipo,resumo,dados,situacao,criado_em,vence_em) VALUES (?,?,?,?,?,?,?)",
                (pid, "convite", resumo, json.dumps(asdict(ev)), "pendente", _iso(agora), _iso(agora + VALIDADE)),
            )
        return self.obter(pid)

    def _vencer(self, agora: datetime) -> None:
        with self._lock:
            self._con.execute(
                "UPDATE pedido SET situacao='vencido', decidido_em=? WHERE situacao='pendente' AND vence_em < ?",
                (_iso(agora), _iso(agora)),
            )

    def obter(self, pid: str) -> dict[str, Any]:
        with self._lock:
            r = self._con.execute("SELECT * FROM pedido WHERE id=?", (pid,)).fetchone()
        if r is None:
            raise PedidoInexistente(pid)
        d = dict(r)
        d["dados"] = json.loads(d["dados"])
        d["resultado"] = json.loads(d["resultado"]) if d["resultado"] else None
        return d

    def listar(self, situacao: str | None = "pendente", *, agora: datetime | None = None) -> list[dict[str, Any]]:
        self._vencer(agora or _agora())
        sql, args = "SELECT id FROM pedido", []
        if situacao:
            sql += " WHERE situacao=?"
            args.append(situacao)
        with self._lock:
            ids = [r["id"] for r in self._con.execute(sql + " ORDER BY criado_em", args).fetchall()]
        return [self.obter(i) for i in ids]

    def _aberto(self, pid: str, agora: datetime) -> dict[str, Any]:
        self._vencer(agora)
        p = self.obter(pid)
        if p["situacao"] != "pendente":
            raise PedidoEncerrado(f"o pedido {pid} já está {p['situacao']}")
        return p

    def aprovar(
        self, pid: str, agenda: Agenda, *, so_para_mim: bool = False, agora: datetime | None = None
    ) -> dict[str, Any]:
        """Chamado só pelo dono (CLI ou fila do app). ``so_para_mim`` cria o evento sem convidados."""
        agora = agora or _agora()
        with self._lock:
            p = self._aberto(pid, agora)
            ev = NovoEvento(**p["dados"])
            try:
                criado = agenda.criar(ev, com_convidados=not so_para_mim)
            except Exception as e:  # continua pendente: o dono pode tentar de novo enquanto vale
                self._con.execute("UPDATE pedido SET motivo=? WHERE id=?", (str(e), pid))
                raise
            self._fechar(pid, "so_para_mim" if so_para_mim else "aprovado", agora, resultado=criado)
            quando = criado.get("inicio") or ""
            if so_para_mim:
                self.anotar(f"Criou “{criado.get('titulo')}” só para você ({quando}), sem convidados.", agora=agora)
            else:
                self.anotar(f"Enviou o convite “{criado.get('titulo')}” ({quando}) com a sua aprovação.", agora=agora)
        return self.obter(pid)

    def recusar(self, pid: str, motivo: str = "", *, agora: datetime | None = None) -> dict[str, Any]:
        agora = agora or _agora()
        with self._lock:
            self._aberto(pid, agora)
            p = self._fechar_e_obter(pid, "recusado", agora, motivo)
            self.anotar(f"Você recusou: {p['resumo']}.", agora=agora)
        return self.obter(pid)

    def _fechar(self, pid: str, situacao: str, agora: datetime, *, motivo: str = "", resultado: Any = None) -> None:
        self._con.execute(
            "UPDATE pedido SET situacao=?, decidido_em=?, motivo=?, resultado=? WHERE id=?",
            (situacao, _iso(agora), motivo, json.dumps(resultado) if resultado is not None else None, pid),
        )

    def _fechar_e_obter(self, pid: str, situacao: str, agora: datetime, motivo: str) -> dict[str, Any]:
        self._fechar(pid, situacao, agora, motivo=motivo)
        return self.obter(pid)

    def fechar(self) -> None:
        with self._lock:
            self._con.close()
