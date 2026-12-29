"""Log das conversas (o que o frontend mostra). A memória de longo prazo NÃO depende dele:
vive na memória (episódios); aqui só ficam as telas e o id da sessão do provedor."""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from .formas import limpar, titulo_de

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS conversa(
  id TEXT PRIMARY KEY, titulo TEXT NOT NULL DEFAULT '', sessao_llm TEXT,
  criada_em TEXT NOT NULL, atualizada_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mensagem(
  id INTEGER PRIMARY KEY AUTOINCREMENT, conversa_id TEXT NOT NULL REFERENCES conversa(id) ON DELETE CASCADE,
  papel TEXT NOT NULL CHECK(papel IN ('felipe','alice')), texto TEXT NOT NULL,
  episodio_id TEXT, em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lembranca(
  mensagem_id INTEGER NOT NULL REFERENCES mensagem(id) ON DELETE CASCADE, episodio_id TEXT NOT NULL,
  PRIMARY KEY(mensagem_id, episodio_id));
CREATE INDEX IF NOT EXISTS mensagem_conversa ON mensagem(conversa_id, id);
"""


def _trilha(bruto: str | None) -> list[str]:
    try:
        v = json.loads(bruto) if bruto else []
    except ValueError:
        return []
    return [str(x) for x in v] if isinstance(v, list) else []


def _agora() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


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
        colunas = {r["name"] for r in self._con.execute("PRAGMA table_info(mensagem)")}
        if "trilha" not in colunas:  # o que a Alice usou para responder ("Olhou sua agenda"), em JSON
            self._con.execute("ALTER TABLE mensagem ADD COLUMN trilha TEXT")
        if "apagada" not in colunas:  # ele esqueceu e pediu para apagar aqui também: sobra só o aviso no lugar
            self._con.execute("ALTER TABLE mensagem ADD COLUMN apagada INTEGER NOT NULL DEFAULT 0")
        self._con.execute("PRAGMA secure_delete=ON")
        self._con.execute("CREATE INDEX IF NOT EXISTS mensagem_episodio ON mensagem(episodio_id)")
        self._con.execute("CREATE INDEX IF NOT EXISTS lembranca_episodio ON lembranca(episodio_id)")
        self._recomecos = 0  # quantas vezes as sessões do modelo recomeçaram (ver recomecar_sessoes)

    def criar(self) -> dict[str, Any]:
        cid, agora = uuid.uuid4().hex, _agora()
        with self._lock:
            self._con.execute("INSERT INTO conversa(id,criada_em,atualizada_em) VALUES (?,?,?)", (cid, agora, agora))
        return self.obter(cid)  # type: ignore[return-value]

    def obter(self, cid: str) -> dict[str, Any] | None:
        with self._lock:
            r = self._con.execute("SELECT * FROM conversa WHERE id=?", (cid,)).fetchone()
        return dict(r) if r else None

    def ela_ja_respondeu(self) -> bool:
        """Se já houve uma conversa de verdade: a primeira resposta dela, em qualquer conversa."""
        with self._lock:
            return self._con.execute("SELECT 1 FROM mensagem WHERE papel='alice' LIMIT 1").fetchone() is not None

    def listar(self) -> list[dict[str, Any]]:
        with self._lock:
            # `ultima`: texto da mensagem mais recente, para a lista do celular mostrar onde a conversa parou.
            rows = self._con.execute(
                "SELECT c.id, c.titulo, c.criada_em, c.atualizada_em,"
                " (SELECT CASE WHEN m.apagada THEN 'Você apagou esta mensagem' ELSE m.texto END"
                " FROM mensagem m WHERE m.conversa_id=c.id ORDER BY m.id DESC LIMIT 1) AS ultima"
                " FROM conversa c"
                " WHERE EXISTS (SELECT 1 FROM mensagem m WHERE m.conversa_id=c.id)"
                " ORDER BY c.atualizada_em DESC"
            ).fetchall()
        return [{**dict(r), "ultima": limpar((r["ultima"] or "")[:2000])[:300]} for r in rows]

    def mensagem(self, mid: int) -> dict[str, Any] | None:
        with self._lock:
            r = self._con.execute(
                "SELECT id, conversa_id, papel, texto, em, apagada FROM mensagem WHERE id=?", (mid,)
            ).fetchone()
        return dict(r) if r else None

    def mensagens(self, cid: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute(
                "SELECT id, papel, texto, episodio_id, em, trilha, apagada FROM mensagem"
                " WHERE conversa_id=? ORDER BY id",
                (cid,),
            ).fetchall()
        out = []
        for r in rows:
            m = dict(r)
            m["trilha"] = _trilha(m.pop("trilha"))
            m["apagada"] = bool(m["apagada"])
            out.append(m)
        return out

    def adicionar(
        self,
        cid: str,
        papel: str,
        texto: str,
        episodio_id: str | None = None,
        *,
        trilha: list[str] | None = None,
        titulo: str | None = None,
    ) -> int:
        """`titulo`: o nome da conversa quando a primeira mensagem dele é só um arquivo."""
        agora = _agora()
        with self._lock:
            cur = self._con.execute(
                "INSERT INTO mensagem(conversa_id,papel,texto,episodio_id,em,trilha) VALUES (?,?,?,?,?,?)",
                (cid, papel, texto, episodio_id, agora, json.dumps(trilha, ensure_ascii=False) if trilha else None),
            )
            self._con.execute("UPDATE conversa SET atualizada_em=? WHERE id=?", (agora, cid))
            if papel == "felipe":
                self._con.execute(
                    "UPDATE conversa SET titulo=? WHERE id=? AND titulo=''", (titulo_de(titulo or texto), cid)
                )
            return int(cur.lastrowid)

    def vincular_lembrancas(self, mensagem_id: int, episodio_ids: list[str]) -> None:
        with self._lock:
            self._con.executemany(
                "INSERT OR IGNORE INTO lembranca(mensagem_id,episodio_id) VALUES (?,?)",
                [(mensagem_id, e) for e in episodio_ids],
            )

    def lembrancas(self, cid: str) -> dict[int, list[str]]:
        with self._lock:
            rows = self._con.execute(
                "SELECT l.mensagem_id, l.episodio_id FROM lembranca l JOIN mensagem m ON m.id=l.mensagem_id"
                " WHERE m.conversa_id=? ORDER BY l.rowid",
                (cid,),
            ).fetchall()
        out: dict[int, list[str]] = {}
        for r in rows:
            out.setdefault(r[0], []).append(r[1])
        return out

    def titulo_por_episodio(self, episodio_id: str) -> str | None:
        with self._lock:
            r = self._con.execute(
                "SELECT c.titulo FROM mensagem m JOIN conversa c ON c.id=m.conversa_id WHERE m.episodio_id=? LIMIT 1",
                (episodio_id,),
            ).fetchone()
        return r[0] if r and r[0] else None

    # ---- o que a memória precisa saber das conversas

    def onde(self) -> dict[str, dict[str, Any]]:
        """episodio_id -> a mensagem em que ele contou aquilo: {conversa_id, titulo, mensagem_id}."""
        with self._lock:
            rows = self._con.execute(
                "SELECT m.episodio_id, m.conversa_id, c.titulo, m.id AS mensagem_id FROM mensagem m"
                " JOIN conversa c ON c.id=m.conversa_id WHERE m.episodio_id IS NOT NULL"
            ).fetchall()
        return {r["episodio_id"]: {k: r[k] for k in ("conversa_id", "titulo", "mensagem_id")} for r in rows}

    def em_volta(self, mensagem_id: int) -> list[dict[str, Any]]:
        """A mensagem com a de antes e a de depois, na ordem."""
        with self._lock:
            r = self._con.execute("SELECT conversa_id FROM mensagem WHERE id=?", (mensagem_id,)).fetchone()
            if r is None:
                return []
            campos = "SELECT id, papel, texto, em, apagada FROM mensagem WHERE conversa_id=?"
            antes = self._con.execute(f"{campos} AND id<=? ORDER BY id DESC LIMIT 2", (r[0], mensagem_id)).fetchall()
            depois = self._con.execute(f"{campos} AND id>? ORDER BY id LIMIT 1", (r[0], mensagem_id)).fetchall()
        return [dict(x) for x in [*reversed(antes), *depois]]

    def usos(self, episodio_ids: list[str]) -> list[dict[str, Any]]:
        """As respostas que usaram estas lembranças, da mais nova para a mais velha."""
        if not episodio_ids:
            return []
        marcas = ",".join("?" * len(episodio_ids))
        with self._lock:
            rows = self._con.execute(
                "SELECT DISTINCT m.id AS mensagem_id, m.conversa_id, c.titulo, m.em FROM lembranca l"  # noqa: S608
                " JOIN mensagem m ON m.id=l.mensagem_id JOIN conversa c ON c.id=m.conversa_id"
                f" WHERE l.episodio_id IN ({marcas}) ORDER BY m.id DESC",
                episodio_ids,
            ).fetchall()
        return [dict(r) for r in rows]

    def apagar_mensagens(self, episodio_ids: list[str]) -> dict[str, tuple[str, str]]:
        """Tira o texto destas mensagens das conversas (as respostas da Alice ficam). O título que veio de uma delas
        passa a ser o da próxima mensagem dele. Devolve {conversa_id: (título de antes, título novo)}."""
        mudou: dict[str, tuple[str, str]] = {}
        with self._lock:
            for eid in episodio_ids:
                for r in self._con.execute(
                    "SELECT m.id, m.texto, m.conversa_id, c.titulo FROM mensagem m JOIN conversa c"
                    " ON c.id=m.conversa_id WHERE m.episodio_id=?",
                    (eid,),
                ).fetchall():
                    self._con.execute(
                        "UPDATE mensagem SET texto='', apagada=1, episodio_id=NULL WHERE id=?", (r["id"],)
                    )
                    # o nome já saía da mensagem antes de a formatação ser tirada dele
                    if r["titulo"] and r["titulo"] in (titulo_de(r["texto"]), r["texto"].strip()[:60]):
                        p = self._con.execute(
                            "SELECT texto FROM mensagem WHERE conversa_id=? AND papel='felipe' AND apagada=0"
                            " ORDER BY id LIMIT 1",
                            (r["conversa_id"],),
                        ).fetchone()
                        novo = titulo_de(p[0]) if p else ""
                        self._con.execute("UPDATE conversa SET titulo=? WHERE id=?", (novo, r["conversa_id"]))
                        mudou[r["conversa_id"]] = (r["titulo"], novo)
        return mudou

    @property
    def recomecos(self) -> int:
        return self._recomecos

    def recomecar_sessoes(self, desde: str) -> list[str]:
        """O modelo guarda a conversa inteira na sessão dele. Quando ele esquece ou corrige algo, as sessões em que
        aquilo pode ter aparecido (as usadas de `desde` em diante) são largadas, e a próxima resposta começa uma nova
        com o que ainda vale. Devolve as sessões largadas."""
        with self._lock:
            self._recomecos += 1  # uma resposta em curso não pode gravar de volta a sessão velha
            rows = self._con.execute(
                "SELECT sessao_llm FROM conversa WHERE sessao_llm IS NOT NULL AND atualizada_em >= ?", (desde,)
            ).fetchall()
            self._con.execute("UPDATE conversa SET sessao_llm=NULL WHERE atualizada_em >= ?", (desde,))
        return [r[0] for r in rows]

    def definir_sessao(self, cid: str, sessao: str | None) -> None:
        with self._lock:
            self._con.execute("UPDATE conversa SET sessao_llm=? WHERE id=?", (sessao, cid))

    def apagar(self, cid: str) -> bool:
        with self._lock:
            return self._con.execute("DELETE FROM conversa WHERE id=?", (cid,)).rowcount > 0

    def fechar(self) -> None:
        with self._lock:
            self._con.close()
