"""Convites esperando o sim do dono (ação pendente: ``confirmacao_no_conector`` no manifesto).

Convidar alguém é falar em nome do Felipe (risco ``age_fora``): ``convidar_pessoas`` não chama o Google,
só grava o pedido aqui e devolve ``precisa_aprovacao`` com o id. Quem aprova é o dono, por um caminho que
o modelo não enxerga: a alice-api (para a fila de aprovação do app) ou o CLI (``alice-agenda aprovar``).
Não existe ferramenta MCP que aprove. Quando o gateway existir, é ele quem segura o pedido.
"""

from __future__ import annotations

import json
import secrets
import sqlite3
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from alice_sistema import arquivos

from .agenda import Agenda, convidados_de

VALIDADE = timedelta(hours=24)  # mesma proposta da fila de aprovação (pendente vence em 24 h)

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS pedido(
  id TEXT PRIMARY KEY, tipo TEXT NOT NULL, resumo TEXT NOT NULL, dados TEXT NOT NULL,
  situacao TEXT NOT NULL, criado_em TEXT NOT NULL, vence_em TEXT NOT NULL,
  decidido_em TEXT, motivo TEXT NOT NULL DEFAULT '', resultado TEXT);
CREATE TABLE IF NOT EXISTS guardado(id INTEGER PRIMARY KEY AUTOINCREMENT, em TEXT NOT NULL, dados TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS atividade(id INTEGER PRIMARY KEY AUTOINCREMENT, em TEXT NOT NULL, texto TEXT NOT NULL);
"""
# situacao: pendente | aprovado | recusado | vencido (se o envio falha, segue pendente com o motivo)


class PedidoInexistente(KeyError):
    pass


class PedidoEncerrado(RuntimeError):
    pass


def _agora() -> datetime:
    return datetime.now(UTC)


def _iso(d: datetime) -> str:
    return d.isoformat(timespec="seconds")


class Pendentes:
    def __init__(self, db: str | Path):
        db = Path(db)
        db.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        self._con.executescript(_ESQUEMA)
        arquivos.restringir(db)

    # --- o que a Alice fez na agenda (só para mostrar ao dono; fica neste PC) ---------------------
    def anotar(self, texto: str, *, agora: datetime | None = None) -> None:
        with self._lock:
            self._con.execute("INSERT INTO atividade(em, texto) VALUES (?, ?)", (_iso(agora or _agora()), texto))
            self._con.execute(
                "DELETE FROM atividade WHERE id NOT IN (SELECT id FROM atividade ORDER BY id DESC LIMIT 200)"
            )

    # --- pedidos guardados enquanto a agenda está desconectada --------------------------------------
    def guardar(self, dados: dict[str, Any]) -> None:
        with self._lock:
            self._con.execute("INSERT INTO guardado(em, dados) VALUES (?, ?)", (_iso(_agora()), json.dumps(dados)))

    def guardados(self) -> list[tuple[int, dict[str, Any]]]:
        with self._lock:
            rows = self._con.execute("SELECT id, dados FROM guardado ORDER BY id").fetchall()
        return [(r["id"], json.loads(r["dados"])) for r in rows]

    def tirar_guardado(self, gid: int) -> None:
        with self._lock:
            self._con.execute("DELETE FROM guardado WHERE id=?", (gid,))

    def atividade(self, limite: int = 5) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute("SELECT em, texto FROM atividade ORDER BY id DESC LIMIT ?", (limite,)).fetchall()
        return [dict(r) for r in rows]

    def pedir_convite(
        self,
        evento: dict[str, Any],
        convidados: list[str],
        *,
        choque: list[dict[str, Any]] | None = None,
        agora: datetime | None = None,
    ) -> dict[str, Any]:
        """``evento``: o evento já criado (resumo_evento). ``convidados``: e-mails, ou "Nome <e-mail>".
        ``choque``: outros eventos dele no mesmo horário. Nada é enviado aqui."""
        pessoas = convidados_de(convidados)
        quem = ", ".join(c["nome"] or c["email"] for c in pessoas)
        resumo = f"Convidar {quem} para “{evento['titulo']}” ({evento['inicio']})"
        dados = {
            "evento_id": evento["id"],
            "titulo": evento["titulo"],
            "inicio": evento["inicio"],
            "fim": evento.get("fim"),
            "dia_inteiro": bool(evento.get("dia_inteiro")),
            "local": evento.get("local", ""),
            "link": evento.get("link", ""),
            "convidados": [c["email"] for c in pessoas],
            "pessoas": pessoas,
            "choque": choque or [],
        }
        agora = agora or _agora()
        pid = "conv_" + secrets.token_hex(6)
        with self._lock:
            self._con.execute(
                "INSERT INTO pedido(id,tipo,resumo,dados,situacao,criado_em,vence_em) VALUES (?,?,?,?,?,?,?)",
                (pid, "convite", resumo, json.dumps(dados), "pendente", _iso(agora), _iso(agora + VALIDADE)),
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

    def aprovar(self, pid: str, agenda: Agenda, *, agora: datetime | None = None) -> dict[str, Any]:
        """Chamado só pelo dono (fila do app ou CLI): o Google manda o convite aos convidados."""
        agora = agora or _agora()
        with self._lock:
            p = self._aberto(pid, agora)
            d = p["dados"]
            try:
                feito = agenda.convidar(d["evento_id"], d["convidados"])
            except Exception as e:  # continua pendente: o dono pode tentar de novo enquanto vale
                self._con.execute("UPDATE pedido SET motivo=? WHERE id=?", (str(e), pid))
                raise
            self._fechar(pid, "aprovado", agora, resultado=feito)
            para = feito.get("enviados") or d["convidados"]
            self.anotar(f"Enviou o convite de “{d['titulo']}” para {', '.join(para)} com o seu sim.", agora=agora)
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
