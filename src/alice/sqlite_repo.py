"""Repositório SQLite (WAL + FTS5): a fonte de verdade da memória."""

from __future__ import annotations

import hashlib
import re
import sqlite3
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from .repositorio import EpisodioNovo, Resultado

ESQUEMA = """
CREATE TABLE IF NOT EXISTS episodio (
    id          TEXT PRIMARY KEY,
    origem      TEXT NOT NULL,
    escopo      TEXT NOT NULL,
    autor       TEXT NOT NULL,
    ocorreu_em  TEXT NOT NULL,
    ingerido_em TEXT NOT NULL,
    texto       TEXT NOT NULL,
    ref_externa TEXT,
    redacoes    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_episodio_escopo ON episodio(escopo, ocorreu_em);

CREATE TABLE IF NOT EXISTS tombstone (
    id         TEXT PRIMARY KEY,
    criado_em  TEXT NOT NULL,
    motivo     TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS fato (
    id        TEXT PRIMARY KEY,
    texto     TEXT NOT NULL,
    estado    TEXT NOT NULL DEFAULT 'candidato',
    confianca REAL NOT NULL DEFAULT 0.5,
    criado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS fato_fonte (
    fato_id     TEXT NOT NULL REFERENCES fato(id) ON DELETE CASCADE,
    episodio_id TEXT NOT NULL REFERENCES episodio(id) ON DELETE CASCADE,
    PRIMARY KEY (fato_id, episodio_id)
);

CREATE TABLE IF NOT EXISTS entidade (
    id        TEXT PRIMARY KEY,
    nome      TEXT NOT NULL,
    tipo      TEXT NOT NULL DEFAULT 'pessoa',
    criado_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS regra (
    id        TEXT PRIMARY KEY,
    texto     TEXT NOT NULL,
    estado    TEXT NOT NULL DEFAULT 'proposta',
    criado_em TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS episodio_fts USING fts5(
    texto, content='episodio', content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS episodio_ai AFTER INSERT ON episodio BEGIN
    INSERT INTO episodio_fts(rowid, texto) VALUES (new.rowid, new.texto);
END;
CREATE TRIGGER IF NOT EXISTS episodio_ad AFTER DELETE ON episodio BEGIN
    INSERT INTO episodio_fts(episodio_fts, rowid, texto) VALUES ('delete', old.rowid, old.texto);
END;

-- Vetores são derivação do log: somem com o episódio (esquecer) e são refeitos se o modelo mudar.
CREATE TABLE IF NOT EXISTS vetor (
    seq         INTEGER PRIMARY KEY AUTOINCREMENT,
    episodio_id TEXT NOT NULL UNIQUE REFERENCES episodio(id) ON DELETE CASCADE,
    modelo      TEXT NOT NULL,
    dim         INTEGER NOT NULL,
    dados       BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_vetor_modelo ON vetor(modelo);
"""

_PALAVRA = re.compile(r"\w+", re.UNICODE)


def _agora() -> str:
    return datetime.now(UTC).isoformat(timespec="microseconds")


def consulta_fts(consulta: str) -> str:
    """Transforma texto livre em consulta FTS5 segura (termos entre aspas, AND)."""
    return " ".join('"' + p.replace('"', '""') + '"' for p in _PALAVRA.findall(consulta))


def radical(palavra: str) -> str:
    """Radical leve para o português: tira o plural, para "cachorros" achar "cachorro" (prefixo no FTS5)."""
    p = palavra.lower()
    if len(p) >= 5 and p.endswith(("res", "zes", "les")):
        return p[:-2]
    if len(p) >= 5 and p.endswith("s"):
        return p[:-1]
    return p


def consulta_fts_ou(termos: list[str]) -> str:
    """Consulta FTS5 segura com OU entre os termos, cada um por prefixo do radical."""
    partes = []
    for t in termos:
        for p in _PALAVRA.findall(t):
            termo = radical(p).replace('"', '""')
            partes.append(f'"{termo}"*')
    return " OR ".join(dict.fromkeys(partes))


class RepositorioSQLite:
    def __init__(self, caminho: str | Path):
        self._lock = threading.RLock()
        self._fechado = False
        self._con = sqlite3.connect(str(caminho), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.execute("PRAGMA foreign_keys=ON")
        self._con.execute("PRAGMA secure_delete=ON")  # apagar de verdade, não só marcar
        self._con.execute("PRAGMA synchronous=NORMAL")
        self._con.executescript(ESQUEMA)

    # utilidades de inspeção (testes e diagnóstico)
    def pragma(self, nome: str) -> Any:
        return self._con.execute(f"PRAGMA {nome}").fetchone()[0]

    def tabelas(self) -> set[str]:
        rows = self._con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        return {r[0] for r in rows}

    def _tx(self):
        return _Transacao(self._con, self._lock)

    def inserir_episodio(self, ep: EpisodioNovo) -> Resultado:
        with self._tx() as c:
            if c.execute("SELECT 1 FROM tombstone WHERE id=?", (ep.id,)).fetchone():
                return "bloqueado"
            cur = c.execute(
                "INSERT OR IGNORE INTO episodio"
                "(id,origem,escopo,autor,ocorreu_em,ingerido_em,texto,ref_externa,redacoes)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (
                    ep.id,
                    ep.origem,
                    ep.escopo,
                    ep.autor,
                    ep.ocorreu_em,
                    ep.ingerido_em,
                    ep.texto,
                    ep.ref_externa,
                    ep.redacoes,
                ),
            )
            return "inserido" if cur.rowcount else "existente"

    def obter_episodio(self, episodio_id: str) -> dict[str, Any] | None:
        with self._lock:
            r = self._con.execute("SELECT * FROM episodio WHERE id=?", (episodio_id,)).fetchone()
        return dict(r) if r else None

    def buscar(self, consulta: str, escopo: str | None, limite: int) -> list[dict[str, Any]]:
        q = consulta_fts(consulta)
        if not q:
            return []
        sql = (
            "SELECT e.id AS episodio_id, e.texto, e.escopo, e.origem, e.autor, e.ocorreu_em,"
            " bm25(episodio_fts) AS pontuacao FROM episodio_fts"
            " JOIN episodio e ON e.rowid = episodio_fts.rowid WHERE episodio_fts MATCH ?"
        )
        args: list[Any] = [q]
        if escopo is not None:
            sql += " AND e.escopo = ?"
            args.append(escopo)
        sql += " ORDER BY pontuacao, e.ocorreu_em DESC LIMIT ?"
        args.append(limite)
        with self._lock:
            return [dict(r) for r in self._con.execute(sql, args).fetchall()]

    def buscar_ou(self, termos: list[str], escopo: str | None, limite: int) -> list[dict[str, Any]]:
        """Busca lexical com OU entre os termos (radical por prefixo), ordenada por BM25."""
        q = consulta_fts_ou(termos)
        if not q:
            return []
        sql = (
            "SELECT e.id AS episodio_id, e.texto, e.escopo, e.origem, e.autor, e.ocorreu_em,"
            " bm25(episodio_fts) AS pontuacao FROM episodio_fts"
            " JOIN episodio e ON e.rowid = episodio_fts.rowid WHERE episodio_fts MATCH ?"
        )
        args: list[Any] = [q]
        if escopo is not None:
            sql += " AND e.escopo = ?"
            args.append(escopo)
        sql += " ORDER BY pontuacao, e.ocorreu_em DESC LIMIT ?"
        args.append(limite)
        with self._lock:
            return [dict(r) for r in self._con.execute(sql, args).fetchall()]

    def obter_episodios(self, ids: list[str]) -> dict[str, dict[str, Any]]:
        if not ids:
            return {}
        # Só marcadores "?" entram no texto; os valores vão como parâmetros.
        sql = "SELECT id AS episodio_id, texto, escopo, origem, autor, ocorreu_em FROM episodio WHERE id IN ("
        sql += ",".join("?" * len(ids)) + ")"
        with self._lock:
            rows = self._con.execute(sql, ids).fetchall()
        return {r["episodio_id"]: dict(r) for r in rows}

    # ---- vetores (derivação regenerável do log)

    def pendentes_vetor(self, modelo: str, limite: int) -> list[dict[str, Any]]:
        """Episódios sem vetor deste modelo, os mais novos primeiro."""
        with self._lock:
            rows = self._con.execute(
                "SELECT e.id, e.texto FROM episodio e LEFT JOIN vetor v ON v.episodio_id = e.id AND v.modelo = ?"
                " WHERE v.episodio_id IS NULL ORDER BY e.ocorreu_em DESC LIMIT ?",
                (modelo, limite),
            ).fetchall()
        return [dict(r) for r in rows]

    def salvar_vetores(self, modelo: str, itens: list[tuple[str, int, bytes]]) -> int:
        """(episodio_id, dim, dados). Ignora episódio que foi esquecido enquanto o vetor era calculado."""
        salvos = 0
        with self._tx() as c:
            for eid, dim, dados in itens:
                c.execute("DELETE FROM vetor WHERE episodio_id = ?", (eid,))
                salvos += c.execute(
                    "INSERT INTO vetor(episodio_id, modelo, dim, dados)"
                    " SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM episodio WHERE id = ?)",
                    (eid, modelo, dim, dados, eid),
                ).rowcount
        return salvos

    def vetores(self, modelo: str, desde_seq: int = 0) -> list[tuple[str, int, bytes]]:
        """Vetores do modelo com seq > desde_seq, em ordem de seq (para crescer a matriz aos poucos)."""
        with self._lock:
            return [
                (r[0], r[1], r[2])
                for r in self._con.execute(
                    "SELECT episodio_id, dim, dados FROM vetor WHERE modelo = ? AND seq > ? ORDER BY seq",
                    (modelo, desde_seq),
                ).fetchall()
            ]

    def assinatura_vetores(self, modelo: str) -> tuple[int, int]:
        """(quantos, maior seq): muda a cada vetor novo ou apagado, inclusive por outro processo."""
        with self._lock:
            r = self._con.execute(
                "SELECT COUNT(*), COALESCE(MAX(seq), 0) FROM vetor WHERE modelo = ?", (modelo,)
            ).fetchone()
        return int(r[0]), int(r[1])

    def esquecer(self, episodio_ids: list[str], motivo: str, agora: str) -> int:
        ids = list(dict.fromkeys(episodio_ids))
        if not ids:
            return 0
        with self._tx() as c:
            c.executemany(
                "INSERT OR IGNORE INTO tombstone(id,criado_em,motivo) VALUES (?,?,?)",
                [(i, agora, motivo) for i in ids],
            )
            apagados = 0
            for i in ids:
                apagados += c.execute("DELETE FROM episodio WHERE id=?", (i,)).rowcount
            # fatos que perderam a última fonte somem junto
            c.execute("DELETE FROM fato WHERE id NOT IN (SELECT fato_id FROM fato_fonte)")
        # Compacta o índice para o texto antigo não ficar nos segmentos do FTS5.
        with self._lock:
            self._con.execute("INSERT INTO episodio_fts(episodio_fts) VALUES ('optimize')")
            self._con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        return apagados

    def tem_tombstone(self, episodio_id: str) -> bool:
        with self._lock:
            return self._con.execute("SELECT 1 FROM tombstone WHERE id=?", (episodio_id,)).fetchone() is not None

    def contar_episodios(self) -> int:
        with self._lock:
            return self._con.execute("SELECT COUNT(*) FROM episodio").fetchone()[0]

    def inserir_fato(self, texto: str, episodio_ids: list[str]) -> str:
        fid = "fa_" + hashlib.sha256(" ".join(texto.split()).lower().encode()).hexdigest()[:32]
        with self._tx() as c:
            c.execute("INSERT OR IGNORE INTO fato(id,texto,criado_em) VALUES (?,?,?)", (fid, texto, _agora()))
            c.executemany(
                "INSERT OR IGNORE INTO fato_fonte(fato_id,episodio_id) VALUES (?,?)",
                [(fid, e) for e in episodio_ids],
            )
        return fid

    def fato_existe(self, fato_id: str) -> bool:
        with self._lock:
            return self._con.execute("SELECT 1 FROM fato WHERE id=?", (fato_id,)).fetchone() is not None

    def fechar(self) -> None:
        with self._lock:
            if self._fechado:
                return
            self._fechado = True
            try:
                self._con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            finally:
                self._con.close()


class _Transacao:
    def __init__(self, con: sqlite3.Connection, lock: threading.RLock):
        self.con, self.lock = con, lock

    def __enter__(self) -> sqlite3.Connection:
        self.lock.acquire()
        self.con.execute("BEGIN IMMEDIATE")
        return self.con

    def __exit__(self, tipo, _v, _tb) -> None:
        try:
            self.con.execute("ROLLBACK" if tipo else "COMMIT")
        finally:
            self.lock.release()
