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

-- Correções dele: a versão nova vale e a antiga fica no log só para consulta. Fica aqui, e não no núcleo,
-- porque o servidor MCP é outro processo sobre o mesmo banco e também não pode trazer a versão antiga.
CREATE TABLE IF NOT EXISTS correcao (
    antiga_id TEXT PRIMARY KEY REFERENCES episodio(id) ON DELETE CASCADE,
    nova_id   TEXT NOT NULL UNIQUE REFERENCES episodio(id) ON DELETE CASCADE,
    em        TEXT NOT NULL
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

-- Derivações em grafo (etapa 6): que janela de episódios virou que episódio no motor.
-- derivacao_episodio não tem chave estrangeira de propósito: o vínculo sobrevive ao esquecer, para a
-- remoção ser propagada ao motor; ele some quando a janela sai do motor.
CREATE TABLE IF NOT EXISTS derivacao_janela (
    derivador   TEXT NOT NULL,
    janela_id   TEXT NOT NULL,
    ref_motor   TEXT NOT NULL,
    conversa    TEXT NOT NULL,
    inicio      TEXT NOT NULL,
    fim         TEXT NOT NULL,
    caracteres  INTEGER NOT NULL,
    derivada_em TEXT NOT NULL,
    PRIMARY KEY (derivador, janela_id)
);
CREATE TABLE IF NOT EXISTS derivacao_episodio (
    derivador   TEXT NOT NULL,
    episodio_id TEXT NOT NULL,
    janela_id   TEXT NOT NULL,
    PRIMARY KEY (derivador, episodio_id)
);
CREATE INDEX IF NOT EXISTS ix_derivacao_episodio_janela ON derivacao_episodio(derivador, janela_id);

-- Livro de gastos com modelos pagos por token (trava de custo).
CREATE TABLE IF NOT EXISTS gasto_llm (
    seq            INTEGER PRIMARY KEY AUTOINCREMENT,
    quando         TEXT NOT NULL,
    uso            TEXT NOT NULL,
    modelo         TEXT NOT NULL,
    chamadas       INTEGER NOT NULL,
    tokens_entrada INTEGER NOT NULL,
    tokens_saida   INTEGER NOT NULL,
    usd            REAL NOT NULL,
    estimado       INTEGER NOT NULL,
    ref            TEXT
);
CREATE INDEX IF NOT EXISTS ix_gasto_llm_uso ON gasto_llm(uso, quando);
"""

_PALAVRA = re.compile(r"\w+", re.UNICODE)

# Só a versão que vale: um episódio que ele corrigiu não volta em busca, contagem, vetor nem grafo.
_VALE = " NOT EXISTS (SELECT 1 FROM correcao k WHERE k.antiga_id = e.id)"
_CORRIGIDO_EM = "(SELECT k.em FROM correcao k WHERE k.nova_id = e.id) AS corrigido_em"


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
            f"SELECT e.id AS episodio_id, e.texto, e.escopo, e.origem, e.autor, e.ocorreu_em, {_CORRIGIDO_EM},"  # noqa: S608
            " bm25(episodio_fts) AS pontuacao FROM episodio_fts"
            f" JOIN episodio e ON e.rowid = episodio_fts.rowid WHERE episodio_fts MATCH ? AND {_VALE}"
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
            f"SELECT e.id AS episodio_id, e.texto, e.escopo, e.origem, e.autor, e.ocorreu_em, {_CORRIGIDO_EM},"  # noqa: S608
            " bm25(episodio_fts) AS pontuacao FROM episodio_fts"
            f" JOIN episodio e ON e.rowid = episodio_fts.rowid WHERE episodio_fts MATCH ? AND {_VALE}"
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
        sql = f"SELECT e.id AS episodio_id, e.texto, e.escopo, e.origem, e.autor, e.ocorreu_em, {_CORRIGIDO_EM}"
        sql += " FROM episodio e WHERE e.id IN ("
        out: dict[str, dict[str, Any]] = {}
        with self._lock:
            for i in range(0, len(ids), 500):
                parte = ids[i : i + 500]
                for r in self._con.execute(sql + ",".join("?" * len(parte)) + ")", parte).fetchall():
                    out[r["episodio_id"]] = dict(r)
        return out

    # ---- a lista do que ela sabe, e as correções

    def assinatura_log(self) -> tuple[int, int, int, str]:
        """Muda a cada lembrança nova, corrigida, devolvida ou esquecida, inclusive por outro processo."""
        with self._lock:
            r = self._con.execute(
                "SELECT (SELECT COUNT(*) FROM episodio), (SELECT COALESCE(MAX(rowid), 0) FROM episodio),"
                " (SELECT COUNT(*) FROM tombstone), (SELECT COUNT(*) || COALESCE(MAX(em), '') FROM correcao)"
            ).fetchone()
        return int(r[0]), int(r[1]), int(r[2]), str(r[3])

    def listar_validos(self) -> list[dict[str, Any]]:
        """Todas as lembranças que valem hoje, da mais nova para a mais velha."""
        with self._lock:
            rows = self._con.execute(
                "SELECT e.id AS episodio_id, e.rowid AS seq, e.texto, e.origem, e.autor, e.ocorreu_em,"  # noqa: S608
                f" {_CORRIGIDO_EM} FROM episodio e WHERE {_VALE} ORDER BY e.ocorreu_em DESC, e.rowid DESC"
            ).fetchall()
        return [dict(r) for r in rows]

    def corrigir(self, antiga_id: str, nova: EpisodioNovo, em: str) -> bool:
        """Atômico: grava a versão nova e tira a antiga de circulação. False se a antiga não vale mais (foi
        esquecida ou já corrigida)."""
        with self._tx() as c:
            if not c.execute(f"SELECT 1 FROM episodio e WHERE e.id = ? AND {_VALE}", (antiga_id,)).fetchone():  # noqa: S608
                return False
            c.execute(
                "INSERT INTO episodio(id,origem,escopo,autor,ocorreu_em,ingerido_em,texto,ref_externa,redacoes)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (
                    nova.id,
                    nova.origem,
                    nova.escopo,
                    nova.autor,
                    nova.ocorreu_em,
                    nova.ingerido_em,
                    nova.texto,
                    nova.ref_externa,
                    nova.redacoes,
                ),
            )
            c.execute("INSERT INTO correcao(antiga_id,nova_id,em) VALUES (?,?,?)", (antiga_id, nova.id, em))
            c.execute("DELETE FROM vetor WHERE episodio_id = ?", (antiga_id,))  # volta a ser calculado se ela voltar
        return True

    def versao_antiga(self, episodio_id: str) -> str | None:
        """O id da versão que esta corrigiu, se ela é uma correção."""
        with self._lock:
            r = self._con.execute("SELECT antiga_id FROM correcao WHERE nova_id = ?", (episodio_id,)).fetchone()
        return r[0] if r else None

    def correcoes(self) -> dict[str, str]:
        """nova_id -> antiga_id, de todas as correções."""
        with self._lock:
            return {r[0]: r[1] for r in self._con.execute("SELECT nova_id, antiga_id FROM correcao").fetchall()}

    def versoes(self, episodio_ids: list[str]) -> list[str]:
        """Os ids pedidos com todas as versões deles, mais velhas e mais novas (esquecer leva todas juntas)."""
        out = dict.fromkeys(episodio_ids)
        with self._lock:
            fila = list(out)
            while fila:
                i = fila.pop()
                for r in self._con.execute(
                    "SELECT antiga_id FROM correcao WHERE nova_id = ?1 UNION SELECT nova_id FROM correcao"
                    " WHERE antiga_id = ?1",
                    (i,),
                ).fetchall():
                    if r[0] not in out:
                        out[r[0]] = None
                        fila.append(r[0])
        return list(out)

    def versao_que_vale(self, episodio_id: str) -> str:
        with self._lock:
            while True:
                r = self._con.execute("SELECT nova_id FROM correcao WHERE antiga_id = ?", (episodio_id,)).fetchone()
                if r is None:
                    return episodio_id
                episodio_id = r[0]

    def raiz(self, episodio_id: str) -> str:
        """O que foi dito primeiro: conversas, frentes e a cópia do WhatsApp guardam este id, e não o da correção."""
        while (antiga := self.versao_antiga(episodio_id)) is not None:
            episodio_id = antiga
        return episodio_id

    def desfazer_correcao(self, nova_id: str, agora: str) -> str | None:
        """Apaga a versão nova (com tombstone) e a antiga volta a valer. None se não é a versão que vale."""
        with self._tx() as c:
            r = c.execute("SELECT antiga_id FROM correcao WHERE nova_id = ?", (nova_id,)).fetchone()
            if r is None or c.execute("SELECT 1 FROM correcao WHERE antiga_id = ?", (nova_id,)).fetchone():
                return None
            c.execute(
                "INSERT OR IGNORE INTO tombstone(id,criado_em,motivo) VALUES (?,?,?)",
                (nova_id, agora, "voltou à versão antiga"),
            )
            c.execute("DELETE FROM episodio WHERE id = ?", (nova_id,))  # leva a linha de correcao junto
        return r[0]

    # ---- vetores (derivação regenerável do log)

    def pendentes_vetor(self, modelo: str, limite: int) -> list[dict[str, Any]]:
        """Episódios sem vetor deste modelo, os mais novos primeiro."""
        with self._lock:
            rows = self._con.execute(
                "SELECT e.id, e.texto FROM episodio e LEFT JOIN vetor v ON v.episodio_id = e.id AND v.modelo = ?"  # noqa: S608
                f" WHERE v.episodio_id IS NULL AND {_VALE} ORDER BY e.ocorreu_em DESC LIMIT ?",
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
                    "INSERT INTO vetor(episodio_id, modelo, dim, dados)"  # noqa: S608
                    f" SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM episodio e WHERE e.id = ? AND {_VALE})",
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
        ids = self.versoes(episodio_ids)  # corrigida: as versões vão juntas, senão a antiga voltaria a valer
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
            return self._con.execute(f"SELECT COUNT(*) FROM episodio e WHERE {_VALE}").fetchone()[0]  # noqa: S608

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

    # ---- derivações em grafo (etapa 6)

    def pendentes_derivacao(self, derivador: str, origens: list[str] | None = None) -> list[dict[str, Any]]:
        """Episódios que este derivador ainda não mandou ao motor, do mais velho ao mais novo."""
        sql = (
            "SELECT e.id, e.origem, e.escopo, e.autor, e.ocorreu_em, e.texto FROM episodio e"  # noqa: S608
            f" WHERE {_VALE} AND NOT EXISTS (SELECT 1 FROM derivacao_episodio d WHERE d.derivador = ?"
            " AND d.episodio_id = e.id)"
        )
        args: list[Any] = [derivador]
        if origens:
            sql += " AND e.origem IN (" + ",".join("?" * len(origens)) + ")"
            args += origens
        sql += " ORDER BY e.ocorreu_em, e.id"
        with self._lock:
            return [dict(r) for r in self._con.execute(sql, args).fetchall()]

    def marcar_derivada(
        self,
        derivador: str,
        *,
        janela_id: str,
        ref_motor: str,
        conversa: str,
        inicio: str,
        fim: str,
        caracteres: int,
        episodio_ids: list[str],
    ) -> None:
        with self._tx() as c:
            c.execute(
                "INSERT OR REPLACE INTO derivacao_janela"
                "(derivador,janela_id,ref_motor,conversa,inicio,fim,caracteres,derivada_em) VALUES (?,?,?,?,?,?,?,?)",
                (derivador, janela_id, ref_motor, conversa, inicio, fim, caracteres, _agora()),
            )
            c.executemany(
                "INSERT OR REPLACE INTO derivacao_episodio(derivador,episodio_id,janela_id) VALUES (?,?,?)",
                [(derivador, e, janela_id) for e in episodio_ids],
            )

    def janelas_derivadas(self, derivador: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute(
                "SELECT j.*, (SELECT COUNT(*) FROM derivacao_episodio d WHERE d.derivador = j.derivador"
                " AND d.janela_id = j.janela_id) AS episodios FROM derivacao_janela j WHERE j.derivador = ?"
                " ORDER BY j.inicio",
                (derivador,),
            ).fetchall()
        return [dict(r) for r in rows]

    def episodios_da_janela(self, derivador: str, janela_id: str) -> list[str]:
        with self._lock:
            return [
                r[0]
                for r in self._con.execute(
                    "SELECT episodio_id FROM derivacao_episodio WHERE derivador = ? AND janela_id = ?",
                    (derivador, janela_id),
                ).fetchall()
            ]

    def janelas_com_esquecidos(self, derivador: str) -> list[dict[str, Any]]:
        """Janelas derivadas com algum episódio que não vale mais: esquecido ou corrigido por ele."""
        with self._lock:
            rows = self._con.execute(
                "SELECT DISTINCT j.janela_id, j.ref_motor FROM derivacao_episodio d"  # noqa: S608
                " JOIN derivacao_janela j ON j.derivador = d.derivador AND j.janela_id = d.janela_id"
                " WHERE d.derivador = ? AND NOT EXISTS"
                f" (SELECT 1 FROM episodio e WHERE e.id = d.episodio_id AND {_VALE})",
                (derivador,),
            ).fetchall()
        return [dict(r) for r in rows]

    def episodios_por_ref(self, derivador: str, refs: list[str]) -> dict[str, list[str]]:
        """ref_motor -> episódios dessa janela (fonte das respostas do grafo). Uma janela com algo esquecido ou
        corrigido não sustenta mais nada: o grafo não sabe de qual frase saiu cada fato, e só a próxima
        sincronização refaz a janela sem o que saiu."""
        if not refs:
            return {}
        # Só marcadores "?" entram no texto; os valores vão como parâmetros.
        sql = (
            "SELECT j.ref_motor, d.episodio_id FROM derivacao_janela j JOIN derivacao_episodio d"
            " ON d.derivador = j.derivador AND d.janela_id = j.janela_id"
            " JOIN episodio e ON e.id = d.episodio_id WHERE NOT EXISTS (SELECT 1 FROM derivacao_episodio d2"
            " WHERE d2.derivador = j.derivador AND d2.janela_id = j.janela_id AND NOT EXISTS"
            " (SELECT 1 FROM episodio v WHERE v.id = d2.episodio_id AND NOT EXISTS"
            " (SELECT 1 FROM correcao k WHERE k.antiga_id = v.id)))"
            " AND j.derivador = ? AND j.ref_motor IN ("
        )
        sql += ",".join("?" * len(refs)) + ") ORDER BY e.ocorreu_em"
        out: dict[str, list[str]] = {}
        with self._lock:
            for r in self._con.execute(sql, [derivador, *refs]).fetchall():
                out.setdefault(r[0], []).append(r[1])
        return out

    def desmarcar_janela(self, derivador: str, janela_id: str) -> None:
        with self._tx() as c:
            c.execute("DELETE FROM derivacao_episodio WHERE derivador = ? AND janela_id = ?", (derivador, janela_id))
            c.execute("DELETE FROM derivacao_janela WHERE derivador = ? AND janela_id = ?", (derivador, janela_id))

    def limpar_derivacao(self, derivador: str) -> int:
        with self._tx() as c:
            c.execute("DELETE FROM derivacao_episodio WHERE derivador = ?", (derivador,))
            return c.execute("DELETE FROM derivacao_janela WHERE derivador = ?", (derivador,)).rowcount

    def registrar_gasto(
        self,
        *,
        uso: str,
        modelo: str,
        chamadas: int,
        tokens_entrada: int,
        tokens_saida: int,
        usd: float,
        estimado: bool,
        ref: str | None,
    ) -> None:
        with self._tx() as c:
            c.execute(
                "INSERT INTO gasto_llm(quando,uso,modelo,chamadas,tokens_entrada,tokens_saida,usd,estimado,ref)"
                " VALUES (?,?,?,?,?,?,?,?,?)",
                (_agora(), uso, modelo, chamadas, tokens_entrada, tokens_saida, usd, int(estimado), ref),
            )

    def gasto_desde(self, quando_iso: str, uso: str) -> float:
        with self._lock:
            r = self._con.execute(
                "SELECT COALESCE(SUM(usd), 0) FROM gasto_llm WHERE uso = ? AND quando >= ?", (uso, quando_iso)
            ).fetchone()
        return float(r[0])

    def gastos(self, uso: str, limite: int = 1000) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute(
                "SELECT * FROM gasto_llm WHERE uso = ? ORDER BY seq DESC LIMIT ?", (uso, limite)
            ).fetchall()
        return [dict(r) for r in rows]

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
