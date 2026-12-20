"""SQLite do relay. Nada de conteúdo: contas, nós, aparelhos, convites, a fila curta de envelopes cifrados e os
registros de acesso (IP, horário e endereço pedido), que vencem no prazo de ``registros_dias``."""

from __future__ import annotations

import hashlib
import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

from nacl.utils import random

from alice_ponte.base64url import b64e
from alice_ponte.pareamento import novo_id

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS contas (
    id TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    criada_em INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS convites (
    hash TEXT PRIMARY KEY,
    conta_id TEXT REFERENCES contas(id),
    expira_em INTEGER NOT NULL,
    usado_em INTEGER
);
CREATE TABLE IF NOT EXISTS nos (
    id TEXT PRIMARY KEY,
    conta_id TEXT NOT NULL REFERENCES contas(id),
    nome TEXT NOT NULL,
    assinatura TEXT NOT NULL UNIQUE,
    criado_em INTEGER NOT NULL,
    revogado_em INTEGER
);
CREATE TABLE IF NOT EXISTS dispositivos (
    id TEXT PRIMARY KEY,
    no_id TEXT NOT NULL REFERENCES nos(id),
    nome TEXT NOT NULL,
    assinatura TEXT NOT NULL UNIQUE,
    push_token TEXT,
    criado_em INTEGER NOT NULL,
    visto_em INTEGER,
    revogado_em INTEGER
);
CREATE TABLE IF NOT EXISTS fila (
    id TEXT PRIMARY KEY,
    destino TEXT NOT NULL,
    envelope TEXT NOT NULL,
    criado_em INTEGER NOT NULL,
    expira_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS fila_destino ON fila(destino, criado_em);
CREATE TABLE IF NOT EXISTS acessos (
    horario INTEGER NOT NULL,
    ip TEXT NOT NULL,
    metodo TEXT NOT NULL,
    caminho TEXT NOT NULL,
    status INTEGER
);
CREATE INDEX IF NOT EXISTS acessos_horario ON acessos(horario);
"""


def _hash_convite(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Banco:
    def __init__(self, caminho: str | Path):
        self._con = sqlite3.connect(str(caminho), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.execute("PRAGMA foreign_keys=ON")
        self._con.executescript(_ESQUEMA)
        self._trava = threading.Lock()

    def fechar(self) -> None:
        self._con.close()

    def _um(self, sql: str, *args: Any) -> dict | None:
        with self._trava:
            linha = self._con.execute(sql, args).fetchone()
        return dict(linha) if linha else None

    def _todos(self, sql: str, *args: Any) -> list[dict]:
        with self._trava:
            return [dict(x) for x in self._con.execute(sql, args).fetchall()]

    def _exec(self, sql: str, *args: Any) -> int:
        with self._trava:
            return self._con.execute(sql, args).rowcount

    # --- contas e convites -------------------------------------------------------------------
    def criar_conta(self, nome: str) -> str:
        cid = novo_id("conta")
        self._exec("INSERT INTO contas (id, nome, criada_em) VALUES (?, ?, ?)", cid, nome, int(time.time()))
        return cid

    def contas(self) -> list[dict]:
        return self._todos(
            "SELECT c.id, c.nome, c.criada_em, COUNT(n.id) AS nos FROM contas c "
            "LEFT JOIN nos n ON n.conta_id = c.id AND n.revogado_em IS NULL GROUP BY c.id ORDER BY c.criada_em"
        )

    def criar_convite(self, conta_id: str | None, validade_s: int) -> str:
        """Convite de uso único. Sem conta, cria uma conta nova ao ser usado; com conta, junta um nó a ela."""
        if conta_id and not self._um("SELECT 1 FROM contas WHERE id = ?", conta_id):
            raise ValueError("conta não existe")
        token = b64e(random(18))
        self._exec(
            "INSERT INTO convites (hash, conta_id, expira_em) VALUES (?, ?, ?)",
            _hash_convite(token),
            conta_id,
            int(time.time()) + validade_s,
        )
        return token

    def usar_convite(self, token: str) -> tuple[bool, str | None]:
        """Marca o convite como usado. Devolve (válido, conta_id ou None para conta nova)."""
        agora = int(time.time())
        h = _hash_convite(token)
        with self._trava:
            linha = self._con.execute("SELECT * FROM convites WHERE hash = ?", (h,)).fetchone()
            if not linha or linha["usado_em"] or linha["expira_em"] < agora:
                return False, None
            self._con.execute("UPDATE convites SET usado_em = ? WHERE hash = ?", (agora, h))
            return True, linha["conta_id"]

    # --- nós -----------------------------------------------------------------------------
    def registrar_no(self, conta_id: str, nome: str, assinatura: str) -> str:
        nid = novo_id("no")
        self._exec(
            "INSERT INTO nos (id, conta_id, nome, assinatura, criado_em) VALUES (?, ?, ?, ?, ?)",
            nid,
            conta_id,
            nome,
            assinatura,
            int(time.time()),
        )
        return nid

    def no(self, no_id: str) -> dict | None:
        return self._um("SELECT * FROM nos WHERE id = ? AND revogado_em IS NULL", no_id)

    def no_por_assinatura(self, assinatura: str) -> dict | None:
        return self._um("SELECT * FROM nos WHERE assinatura = ?", assinatura)

    # --- aparelhos -----------------------------------------------------------------------
    def criar_dispositivo(self, dispositivo_id: str, no_id: str, nome: str, assinatura: str) -> None:
        self._exec(
            "INSERT INTO dispositivos (id, no_id, nome, assinatura, criado_em) VALUES (?, ?, ?, ?, ?)",
            dispositivo_id,
            no_id,
            nome,
            assinatura,
            int(time.time()),
        )

    def dispositivo(self, dispositivo_id: str) -> dict | None:
        return self._um("SELECT * FROM dispositivos WHERE id = ? AND revogado_em IS NULL", dispositivo_id)

    def dispositivos_do_no(self, no_id: str) -> list[dict]:
        return self._todos(
            "SELECT id, nome, criado_em, visto_em, push_token IS NOT NULL AS push FROM dispositivos "
            "WHERE no_id = ? AND revogado_em IS NULL ORDER BY criado_em",
            no_id,
        )

    def revogar_dispositivo(self, no_id: str, dispositivo_id: str) -> bool:
        n = self._exec(
            "UPDATE dispositivos SET revogado_em = ?, push_token = NULL "
            "WHERE id = ? AND no_id = ? AND revogado_em IS NULL",
            int(time.time()),
            dispositivo_id,
            no_id,
        )
        self.descartar_fila(dispositivo_id)
        return n > 0

    def visto(self, dispositivo_id: str) -> None:
        self._exec("UPDATE dispositivos SET visto_em = ? WHERE id = ?", int(time.time()), dispositivo_id)

    def gravar_push_token(self, dispositivo_id: str, token: str | None) -> None:
        self._exec("UPDATE dispositivos SET push_token = ? WHERE id = ?", token, dispositivo_id)

    # --- fila curta ----------------------------------------------------------------------
    def enfileirar(self, destino: str, envelope: dict, ttl_s: int, maximo: int) -> int | None:
        """Guarda um envelope cifrado até o destino voltar. Devolve quando expira, ou None se a fila encheu."""
        agora = int(time.time())
        with self._trava:
            self._con.execute("DELETE FROM fila WHERE expira_em < ?", (agora,))
            (n,) = self._con.execute("SELECT COUNT(*) FROM fila WHERE destino = ?", (destino,)).fetchone()
            if n >= maximo:
                return None
            self._con.execute(
                "INSERT OR IGNORE INTO fila (id, destino, envelope, criado_em, expira_em) VALUES (?, ?, ?, ?, ?)",
                (envelope["id"], destino, json.dumps(envelope), agora, agora + ttl_s),
            )
        return agora + ttl_s

    def retirar_fila(self, destino: str) -> list[dict]:
        agora = int(time.time())
        with self._trava:
            linhas = self._con.execute(
                "SELECT envelope FROM fila WHERE destino = ? AND expira_em >= ? ORDER BY criado_em", (destino, agora)
            ).fetchall()
            self._con.execute("DELETE FROM fila WHERE destino = ?", (destino,))
        return [json.loads(x["envelope"]) for x in linhas]

    def descartar_fila(self, destino: str) -> None:
        self._exec("DELETE FROM fila WHERE destino = ?", destino)

    def apagar_fila_vencida(self) -> int:
        return self._exec("DELETE FROM fila WHERE expira_em < ?", int(time.time()))

    # --- registros de acesso -------------------------------------------------------------
    def registrar_acesso(self, ip: str, metodo: str, caminho: str, status: int | None) -> None:
        """Um registro por pedido ou conexão: IP, horário e endereço pedido (sem a parte depois do ``?``)."""
        self._exec(
            "INSERT INTO acessos (horario, ip, metodo, caminho, status) VALUES (?, ?, ?, ?, ?)",
            int(time.time()),
            ip[:64],
            metodo[:16],
            caminho[:200],
            status,
        )

    def acessos(self) -> list[dict]:
        return self._todos("SELECT horario, ip, metodo, caminho, status FROM acessos ORDER BY horario")

    def apagar_acessos_antigos(self, dias: int, agora: float | None = None) -> int:
        """Apaga os registros de acesso com mais de ``dias`` dias. Devolve quantos apagou."""
        limite = int((time.time() if agora is None else agora) - dias * 86400)
        return self._exec("DELETE FROM acessos WHERE horario < ?", limite)
