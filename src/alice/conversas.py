"""Log das conversas (o que o frontend mostra). A memória de longo prazo NÃO depende dele:
vive na memória (episódios); aqui só ficam as telas e o id da sessão do provedor."""
from __future__ import annotations

import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS conversa(
  id TEXT PRIMARY KEY, titulo TEXT NOT NULL DEFAULT '', sessao_llm TEXT,
  criada_em TEXT NOT NULL, atualizada_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mensagem(
  id INTEGER PRIMARY KEY AUTOINCREMENT, conversa_id TEXT NOT NULL REFERENCES conversa(id) ON DELETE CASCADE,
  papel TEXT NOT NULL CHECK(papel IN ('felipe','alice')), texto TEXT NOT NULL,
  episodio_id TEXT, em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS mensagem_conversa ON mensagem(conversa_id, id);
"""


def _agora() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Conversas:
    def __init__(self, db: str | Path):
        db = Path(db)
        db.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA foreign_keys=ON")
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.executescript(_ESQUEMA)

    def criar(self) -> dict[str, Any]:
        cid, agora = uuid.uuid4().hex, _agora()
        with self._lock:
            self._con.execute("INSERT INTO conversa(id,criada_em,atualizada_em) VALUES (?,?,?)", (cid, agora, agora))
        return self.obter(cid)  # type: ignore[return-value]

    def obter(self, cid: str) -> dict[str, Any] | None:
        with self._lock:
            r = self._con.execute("SELECT * FROM conversa WHERE id=?", (cid,)).fetchone()
        return dict(r) if r else None

    def listar(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute(
                "SELECT c.id, c.titulo, c.criada_em, c.atualizada_em FROM conversa c"
                " WHERE EXISTS (SELECT 1 FROM mensagem m WHERE m.conversa_id=c.id)"
                " ORDER BY c.atualizada_em DESC").fetchall()
        return [dict(r) for r in rows]

    def mensagens(self, cid: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute(
                "SELECT id, papel, texto, episodio_id, em FROM mensagem WHERE conversa_id=? ORDER BY id", (cid,)
            ).fetchall()
        return [dict(r) for r in rows]

    def adicionar(self, cid: str, papel: str, texto: str, episodio_id: str | None = None) -> int:
        agora = _agora()
        with self._lock:
            cur = self._con.execute(
                "INSERT INTO mensagem(conversa_id,papel,texto,episodio_id,em) VALUES (?,?,?,?,?)",
                (cid, papel, texto, episodio_id, agora))
            self._con.execute("UPDATE conversa SET atualizada_em=? WHERE id=?", (agora, cid))
            if papel == "felipe":
                self._con.execute(
                    "UPDATE conversa SET titulo=? WHERE id=? AND titulo=''", (texto.strip()[:60], cid))
            return int(cur.lastrowid)

    def definir_sessao(self, cid: str, sessao: str | None) -> None:
        with self._lock:
            self._con.execute("UPDATE conversa SET sessao_llm=? WHERE id=?", (sessao, cid))

    def apagar(self, cid: str) -> bool:
        with self._lock:
            return self._con.execute("DELETE FROM conversa WHERE id=?", (cid,)).rowcount > 0

    def fechar(self) -> None:
        with self._lock:
            self._con.close()
