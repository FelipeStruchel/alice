"""Frentes: temas de trabalho que juntam trechos de várias conversas.

Esta é a base mínima que a fila de aprovação precisa (etapa 5): a lista de frentes, o vínculo de cada trecho
(uma mensagem) com uma ou mais frentes e a contagem por conversa. A tela de Frentes, as demandas e os
relatórios são uma etapa própria. Nada aqui cria vínculo sozinho: frente nova e vínculo novo passam pela
fila de aprovação (ver ``alice.aprovacoes``) ou são escolhidos pelo Felipe direto no pedido.
"""

from __future__ import annotations

import sqlite3
import threading
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS frente(
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'ativa'
    CHECK(estado IN ('ativa','pausada','finalizada')),
  criada_em TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS frente_nome ON frente(lower(nome));
CREATE TABLE IF NOT EXISTS trecho_frente(
  trecho TEXT NOT NULL, frente_id TEXT NOT NULL REFERENCES frente(id) ON DELETE CASCADE,
  conversa TEXT NOT NULL, criado_em TEXT NOT NULL, PRIMARY KEY(trecho, frente_id));
CREATE INDEX IF NOT EXISTS trecho_frente_conversa ON trecho_frente(conversa);
"""


def _agora() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


class Frentes:
    def __init__(self, db: str | Path):
        db = Path(db)
        db.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA foreign_keys=ON")
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.executescript(_ESQUEMA)

    def listar(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute("SELECT id, nome, estado FROM frente ORDER BY lower(nome)").fetchall()
        return [dict(r) for r in rows]

    def obter(self, fid: str) -> dict[str, Any] | None:
        with self._lock:
            r = self._con.execute("SELECT id, nome, estado FROM frente WHERE id=?", (fid,)).fetchone()
        return dict(r) if r else None

    def criar(self, nome: str) -> dict[str, Any]:
        """Cria a frente; se já existe uma com o mesmo nome, devolve essa."""
        nome = " ".join(nome.split())[:60]
        if not nome:
            raise ValueError("a frente precisa de um nome")
        with self._lock:
            r = self._con.execute("SELECT id FROM frente WHERE lower(nome)=lower(?)", (nome,)).fetchone()
            if r:
                return self.obter(r[0])  # type: ignore[return-value]
            fid = uuid.uuid4().hex[:12]
            self._con.execute("INSERT INTO frente(id,nome,criada_em) VALUES (?,?,?)", (fid, nome, _agora()))
        return self.obter(fid)  # type: ignore[return-value]

    def nomes(self, ids: list[str]) -> list[str]:
        if not ids:
            return []
        with self._lock:
            q = ",".join("?" * len(ids))
            rows = self._con.execute(f"SELECT id, nome FROM frente WHERE id IN ({q})", ids).fetchall()  # noqa: S608
        por_id = {r[0]: r[1] for r in rows}
        return [por_id[i] for i in ids if i in por_id]

    def do_trecho(self, trecho: str) -> list[str]:
        with self._lock:
            rows = self._con.execute(
                "SELECT t.frente_id FROM trecho_frente t JOIN frente f ON f.id=t.frente_id WHERE t.trecho=?"
                " ORDER BY lower(f.nome)",
                (trecho,),
            ).fetchall()
        return [r[0] for r in rows]

    def definir_trecho(self, trecho: str, conversa: str, frente_ids: list[str]) -> list[str]:
        """Troca as frentes do trecho (lista vazia = nenhuma). Ids que não existem são recusados."""
        ids = list(dict.fromkeys(frente_ids))
        with self._lock:
            for fid in ids:
                if self.obter(fid) is None:
                    raise KeyError(fid)
            self._con.execute("BEGIN")
            try:
                self._con.execute("DELETE FROM trecho_frente WHERE trecho=?", (trecho,))
                self._con.executemany(
                    "INSERT INTO trecho_frente(trecho,frente_id,conversa,criado_em) VALUES (?,?,?,?)",
                    [(trecho, f, conversa, _agora()) for f in ids],
                )
                self._con.execute("COMMIT")
            except Exception:
                self._con.execute("ROLLBACK")
                raise
        return self.do_trecho(trecho)

    def ligar_trechos(self, frente_id: str, conversa: str, trechos: list[str]) -> int:
        with self._lock:
            cur = self._con.executemany(
                "INSERT OR IGNORE INTO trecho_frente(trecho,frente_id,conversa,criado_em) VALUES (?,?,?,?)",
                [(t, frente_id, conversa, _agora()) for t in trechos],
            )
        return cur.rowcount

    def da_conversa(self, conversa: str) -> list[dict[str, Any]]:
        """Frentes que a conversa alimenta, com o número de trechos de cada uma."""
        with self._lock:
            rows = self._con.execute(
                "SELECT f.id, f.nome, f.estado, count(*) AS trechos FROM trecho_frente t"
                " JOIN frente f ON f.id=t.frente_id WHERE t.conversa=? GROUP BY f.id ORDER BY trechos DESC,"
                " lower(f.nome)",
                (conversa,),
            ).fetchall()
        return [dict(r) for r in rows]

    def esquecer_trechos(self, trechos: list[str]) -> None:
        with self._lock:
            self._con.executemany("DELETE FROM trecho_frente WHERE trecho=?", [(t,) for t in trechos])

    def esquecer_conversa(self, conversa: str) -> None:
        with self._lock:
            self._con.execute("DELETE FROM trecho_frente WHERE conversa=?", (conversa,))

    def fechar(self) -> None:
        with self._lock:
            self._con.close()
