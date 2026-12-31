"""Se o Mexer no PC está ligado e até quando vale o PC inteiro (``~/.alice/mexer.db``).

Vários processos leem daqui a cada chamada: desligar vale na hora, em todos. Ligar o PC inteiro só acontece neste
computador, depois da digital ou da senha; o banco só guarda o resultado.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from collections.abc import Callable
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from alice_sistema import arquivos

HORA, DIA, SEMPRE = "hora", "dia", "sempre"
PRAZOS = (HORA, DIA, SEMPRE)

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS config(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS passo(   -- cada arquivo que ela mexeu, para desfazer (ver mexer.fazer)
  id INTEGER PRIMARY KEY AUTOINCREMENT, lote TEXT NOT NULL, n INTEGER NOT NULL, dados TEXT NOT NULL,
  estado TEXT NOT NULL, em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS passo_lote ON passo(lote, n);
"""


class Estado:
    def __init__(self, pasta: str | Path, *, relogio: Callable[[], datetime] | None = None):
        self.pasta = Path(pasta)
        self.pasta.mkdir(parents=True, exist_ok=True)
        db = self.pasta / "mexer.db"
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None, timeout=15)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.executescript(_ESQUEMA)
        arquivos.restringir(db)
        self.agora = relogio or (lambda: datetime.now().astimezone())

    def q(self, sql: str, args: tuple[Any, ...] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._con.execute(sql, args).fetchall()

    def x(self, sql: str, args: tuple[Any, ...] = ()) -> int:
        with self._lock:
            return self._con.execute(sql, args).rowcount

    def ler(self, chave: str) -> Any:
        r = self.q("SELECT valor FROM config WHERE chave=?", (chave,))
        return json.loads(r[0][0]) if r else None

    def por(self, chave: str, valor: Any) -> None:
        self.x("INSERT INTO config VALUES (?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor",
               (chave, json.dumps(valor, ensure_ascii=False)))  # fmt: skip

    # --- a peça toda ------------------------------------------------------------------------------------
    @property
    def ligado(self) -> bool:
        """Vem ligado: sem pasta liberada ela não vê nada. Desligar guarda as pastas para depois."""
        return self.ler("ligado") is not False

    def ligar(self, sim: bool) -> None:
        self.por("ligado", sim)
        if not sim:
            self.desligar_inteiro()

    # --- o PC inteiro --------------------------------------------------------------------------------------
    def _fim(self, prazo: str) -> datetime | None:
        agora = self.agora()
        if prazo == HORA:
            return agora + timedelta(hours=1)
        if prazo == DIA:
            return (agora + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        return None

    def ligar_inteiro(self, prazo: str) -> dict[str, Any]:
        """Quem chama já conferiu que é ele, neste computador."""
        if prazo not in PRAZOS:
            raise ValueError("prazo")
        ate = self._fim(prazo)
        self.por("ligado", True)
        self.por("inteiro", {"prazo": prazo, "desde": self.agora().isoformat(timespec="seconds"),
                             "ate": ate.isoformat(timespec="seconds") if ate else None})  # fmt: skip
        self.por("desligou_sozinho", None)
        return self.inteiro()

    def mudar_prazo(self, prazo: str) -> dict[str, Any]:
        """Com ele já ligado: só o prazo muda, contando de agora."""
        i = self.ler("inteiro")
        if not self.inteiro()["ligado"] or prazo not in PRAZOS:
            raise ValueError("prazo")
        ate = self._fim(prazo)
        self.por("inteiro", {**i, "prazo": prazo, "ate": ate.isoformat(timespec="seconds") if ate else None})
        return self.inteiro()

    def desligar_inteiro(self) -> None:
        self.por("inteiro", None)
        self.por("desligou_sozinho", None)

    def inteiro(self) -> dict[str, Any]:
        i = self.ler("inteiro")
        if i and i["ate"] and self.agora() >= datetime.fromisoformat(i["ate"]):
            self.por("inteiro", None)
            self.por("desligou_sozinho", i)
            i = None
        ultimo = self.ler("desligou_sozinho")
        return {
            "ligado": bool(i) and self.ligado,
            "prazo": i["prazo"] if i else None,
            "desde": i["desde"] if i else None,
            "ate": i["ate"] if i else None,
            "desligou_sozinho": ({"em": ultimo["ate"], "prazo": ultimo["prazo"]} if ultimo else None),
        }

    def ja_vi(self) -> None:
        self.por("desligou_sozinho", None)

    def fechar(self) -> None:
        with self._lock:
            self._con.close()

    close = fechar
