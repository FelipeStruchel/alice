"""SQLite do relay. Nada de conteúdo: contas (nome, e-mail e se o acesso foi aprovado), sessões, nós, aparelhos,
convites, a fila curta de envelopes cifrados e os registros de acesso (IP, horário e endereço pedido), que vencem
no prazo de ``registros_dias``."""

from __future__ import annotations

import hashlib
import json
import secrets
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
CREATE TABLE IF NOT EXISTS entradas (
    pedido TEXT PRIMARY KEY,
    segredo TEXT NOT NULL,
    metodo TEXT NOT NULL,
    nome TEXT,
    email TEXT,
    maquina TEXT,
    sistema TEXT,
    verificador TEXT,
    codigo TEXT,
    enviado_em INTEGER,
    codigo_expira_em INTEGER,
    tentativas INTEGER NOT NULL DEFAULT 0,
    travado_ate INTEGER,
    criada_em INTEGER NOT NULL,
    expira_em INTEGER NOT NULL,
    conta_id TEXT REFERENCES contas(id),
    sessao TEXT,
    erro TEXT
);
CREATE TABLE IF NOT EXISTS sessoes (
    hash TEXT PRIMARY KEY,
    conta_id TEXT NOT NULL REFERENCES contas(id),
    maquina TEXT,
    criada_em INTEGER NOT NULL,
    usada_em INTEGER,
    revogada_em INTEGER
);
"""

# Colunas que chegaram com as contas de verdade (21/12/2026). As contas de antes (criadas por convite) ficam
# aprovadas e sem e-mail.
_COLUNAS_NOVAS = {
    "contas": [
        ("email", "TEXT"),
        ("google_sub", "TEXT"),
        ("metodo", "TEXT"),
        ("situacao", "TEXT NOT NULL DEFAULT 'aprovada'"),
        ("admin", "INTEGER NOT NULL DEFAULT 0"),
        ("pedido_em", "INTEGER"),
        ("pedido_maquina", "TEXT"),
        ("pedido_sistema", "TEXT"),
        ("resposta_em", "INTEGER"),
        ("mensagem", "TEXT"),
        ("usada_em", "INTEGER"),
    ],
    "nos": [("visto_em", "INTEGER")],
}

SITUACOES = ("esperando", "aprovada", "recusada")
_CAMPOS_DA_ENTRADA = {
    "nome",
    "email",
    "codigo",
    "enviado_em",
    "codigo_expira_em",
    "tentativas",
    "travado_ate",
    "conta_id",
    "sessao",
    "erro",
}


def _hash_convite(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _hash(texto: str) -> str:
    return hashlib.sha256(texto.encode()).hexdigest()


def hash_codigo(pedido: str, codigo: str) -> str:
    """O código de 6 números nunca fica guardado como veio: só o hash junto com o pedido."""
    return _hash(f"{pedido}:{codigo}")


class Banco:
    def __init__(self, caminho: str | Path):
        self._con = sqlite3.connect(str(caminho), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.execute("PRAGMA foreign_keys=ON")
        self._con.executescript(_ESQUEMA)
        for tabela, colunas in _COLUNAS_NOVAS.items():
            existentes = {x["name"] for x in self._con.execute(f"PRAGMA table_info({tabela})")}
            for nome, tipo in colunas:
                if nome not in existentes:
                    self._con.execute(f"ALTER TABLE {tabela} ADD COLUMN {nome} {tipo}")
        self._con.execute("CREATE UNIQUE INDEX IF NOT EXISTS contas_email ON contas(email) WHERE email IS NOT NULL")
        self._con.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS contas_google ON contas(google_sub) WHERE google_sub IS NOT NULL"
        )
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

    # --- contas de verdade: entrar com o Google ou com código por e-mail --------------------------------
    def conta(self, conta_id: str) -> dict | None:
        return self._um("SELECT * FROM contas WHERE id = ?", conta_id)

    def conta_por_email(self, email: str) -> dict | None:
        return self._um("SELECT * FROM contas WHERE email = ?", email.lower())

    def conta_por_google(self, sub: str) -> dict | None:
        return self._um("SELECT * FROM contas WHERE google_sub = ?", sub)

    def achar_ou_criar_conta(
        self,
        *,
        email: str,
        nome: str,
        metodo: str,
        maquina: str | None,
        sistema: str | None,
        admin: bool,
        google_sub: str | None = None,
    ) -> dict:
        """A conta desse e-mail (ou desse Google), criada na primeira vez. Conta nova espera aprovação, menos a de
        quem cuida do servidor. Entrar de novo não muda a situação: quem foi recusado continua recusado."""
        email = email.lower()
        agora = int(time.time())
        with self._trava:
            linha = None
            if google_sub:
                linha = self._con.execute("SELECT * FROM contas WHERE google_sub = ?", (google_sub,)).fetchone()
            if not linha:
                linha = self._con.execute("SELECT * FROM contas WHERE email = ?", (email,)).fetchone()
            if linha:
                cid = linha["id"]
                if google_sub and not linha["google_sub"]:
                    self._con.execute("UPDATE contas SET google_sub = ? WHERE id = ?", (google_sub, cid))
                if admin and not (linha["admin"] and linha["situacao"] == "aprovada"):
                    self._con.execute(
                        "UPDATE contas SET admin = 1, situacao = 'aprovada', resposta_em = ? WHERE id = ?", (agora, cid)
                    )
            else:
                cid = novo_id("conta")
                self._con.execute(
                    "INSERT INTO contas (id, nome, criada_em, email, google_sub, metodo, situacao, admin, pedido_em, "
                    "pedido_maquina, pedido_sistema, resposta_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (
                        cid,
                        nome,
                        agora,
                        email,
                        google_sub,
                        metodo,
                        "aprovada" if admin else "esperando",
                        1 if admin else 0,
                        agora,
                        maquina,
                        sistema,
                        agora if admin else None,
                    ),
                )
            return dict(self._con.execute("SELECT * FROM contas WHERE id = ?", (cid,)).fetchone())

    def responder_pedido(self, conta_id: str, situacao: str, mensagem: str | None = None) -> bool:
        if situacao not in SITUACOES:
            raise ValueError("situação inválida")
        return (
            self._exec(
                "UPDATE contas SET situacao = ?, resposta_em = ?, mensagem = ? WHERE id = ? AND email IS NOT NULL",
                situacao,
                int(time.time()),
                mensagem or None,
                conta_id,
            )
            > 0
        )

    def pedidos(self) -> list[dict]:
        """As contas com e-mail, com quantos PCs e celulares cada uma tem e quando usou pela última vez."""
        return self._todos(
            "SELECT c.*, "
            "(SELECT COUNT(*) FROM nos n WHERE n.conta_id = c.id AND n.revogado_em IS NULL) AS pcs, "
            "(SELECT COUNT(*) FROM dispositivos d JOIN nos n ON n.id = d.no_id WHERE n.conta_id = c.id "
            " AND d.revogado_em IS NULL AND n.revogado_em IS NULL) AS celulares, "
            "MAX(COALESCE(c.usada_em, 0), "
            " COALESCE((SELECT MAX(n.visto_em) FROM nos n WHERE n.conta_id = c.id), 0), "
            " COALESCE((SELECT MAX(d.visto_em) FROM dispositivos d JOIN nos n ON n.id = d.no_id "
            "  WHERE n.conta_id = c.id), 0)) AS visto_em "
            "FROM contas c WHERE c.email IS NOT NULL ORDER BY c.pedido_em"
        )

    def conta_aprovada(self, conta_id: str) -> bool:
        linha = self._um("SELECT situacao FROM contas WHERE id = ?", conta_id)
        return bool(linha) and linha["situacao"] == "aprovada"

    # sessões: o PC guarda o token; aqui só o hash.
    def criar_sessao(self, conta_id: str, maquina: str | None) -> str:
        token = b64e(random(32))
        self._exec(
            "INSERT INTO sessoes (hash, conta_id, maquina, criada_em) VALUES (?, ?, ?, ?)",
            _hash(token),
            conta_id,
            maquina,
            int(time.time()),
        )
        return token

    def conta_da_sessao(self, token: str) -> dict | None:
        h = _hash(token)
        linha = self._um("SELECT conta_id FROM sessoes WHERE hash = ? AND revogada_em IS NULL", h)
        if not linha:
            return None
        agora = int(time.time())
        self._exec("UPDATE sessoes SET usada_em = ? WHERE hash = ?", agora, h)
        self._exec("UPDATE contas SET usada_em = ? WHERE id = ?", agora, linha["conta_id"])
        return self.conta(linha["conta_id"])

    def encerrar_sessao(self, token: str) -> None:
        self._exec("UPDATE sessoes SET revogada_em = ? WHERE hash = ?", int(time.time()), _hash(token))

    # entradas: um pedido de entrar em andamento (Google esperando a volta, ou código por e-mail).
    def criar_entrada(self, metodo: str, validade_s: int, **campos: Any) -> tuple[str, str]:
        pedido = novo_id("entrada")
        segredo = b64e(random(24))
        agora = int(time.time())
        self._exec(
            "INSERT INTO entradas (pedido, segredo, metodo, nome, email, maquina, sistema, verificador, criada_em, "
            "expira_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            pedido,
            _hash(segredo),
            metodo,
            campos.get("nome"),
            campos.get("email"),
            campos.get("maquina"),
            campos.get("sistema"),
            campos.get("verificador"),
            agora,
            agora + validade_s,
        )
        return pedido, segredo

    def entrada(self, pedido: str) -> dict | None:
        return self._um("SELECT * FROM entradas WHERE pedido = ?", pedido)

    def entrada_do_dono(self, pedido: str, segredo: str) -> dict | None:
        linha = self.entrada(pedido)
        if not linha or not secrets.compare_digest(linha["segredo"], _hash(segredo)):
            return None
        return linha

    def mudar_entrada(self, pedido: str, **campos: Any) -> None:
        if not campos:
            return
        if not set(campos) <= _CAMPOS_DA_ENTRADA:
            raise ValueError("campo de entrada desconhecido")
        nomes = ", ".join(f"{k} = ?" for k in campos)
        self._exec(f"UPDATE entradas SET {nomes} WHERE pedido = ?", *campos.values(), pedido)  # noqa: S608

    def apagar_entradas_vencidas(self) -> int:
        return self._exec("DELETE FROM entradas WHERE expira_em < ?", int(time.time()) - 3600)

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

    def mudar_conta_do_no(self, no_id: str, conta_id: str, nome: str) -> None:
        """Quem prova ter a chave do nó e entra com uma conta aprovada leva o nó para essa conta (o PC que já
        estava ligado por convite, antes das contas de verdade)."""
        self._exec("UPDATE nos SET conta_id = ?, nome = ? WHERE id = ?", conta_id, nome, no_id)

    def no_visto(self, no_id: str) -> None:
        self._exec("UPDATE nos SET visto_em = ? WHERE id = ?", int(time.time()), no_id)

    def nos_da_conta(self, conta_id: str) -> list[dict]:
        return self._todos("SELECT id FROM nos WHERE conta_id = ? AND revogado_em IS NULL", conta_id)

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
