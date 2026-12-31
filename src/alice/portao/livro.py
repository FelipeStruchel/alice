"""O livro do portão (``~/.alice/portao.db``): o que ele deixou sem perguntar, tudo o que a Alice fez e como está cada
conector. Fica só neste PC, com 90 dias de histórico.

Vários processos escrevem aqui (a alice-api e o portão de cada conversa), por isso cada mudança é uma instrução só, com
o banco em WAL. Nada entra sem passar por ``limpo``: valor do cofre, senha e chave nunca chegam ao histórico.
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import threading
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from alice_sistema import arquivos

from ..redacao import redigir

GUARDA = timedelta(days=90)
DESFAZ = timedelta(days=30)
TENTATIVAS = 3  # quedas seguidas até o conector ser desligado

# estado de uma ação
FEITO, FAZENDO, EM_PARTE, NAO_DEU, DESFEITO, BARRADO = "feito", "fazendo", "em_parte", "nao_deu", "desfeito", "barrado"
FILTROS = ("tudo", "mudou", "leu", "segredo", "nao_deu")

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS regra(
  id TEXT PRIMARY KEY, conector TEXT NOT NULL, ferramenta TEXT NOT NULL,
  escopo TEXT NOT NULL DEFAULT '',           -- a pasta, o programa ou o site em que vale ('' = a ferramenta toda)
  texto TEXT NOT NULL,                       -- "Mudar eventos que são só seus"
  agora TEXT NOT NULL DEFAULT '',            -- a frase de quando a permissão nasce
  icone TEXT NOT NULL DEFAULT 'plug', titulo TEXT NOT NULL,
  desde TEXT NOT NULL, ate TEXT, usos INTEGER NOT NULL DEFAULT 0, usada_em TEXT, tirada_em TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS regra_unica ON regra(conector, ferramenta, escopo);
CREATE TABLE IF NOT EXISTS padrao(chave TEXT PRIMARY KEY, modo TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS acao(
  id TEXT PRIMARY KEY, em TEXT NOT NULL, atualizada_em TEXT NOT NULL,
  conector TEXT NOT NULL, titulo TEXT NOT NULL, ferramenta TEXT NOT NULL DEFAULT '',
  icone TEXT NOT NULL DEFAULT 'plug',
  mudou INTEGER NOT NULL DEFAULT 0,          -- 0: só leu
  estado TEXT NOT NULL DEFAULT 'feito',
  texto TEXT NOT NULL,                       -- "Mudou a Consulta do Thor para as 11:00"
  sub TEXT NOT NULL DEFAULT '',              -- o complemento da segunda linha ("o Google não respondeu")
  fez TEXT NOT NULL DEFAULT '', onde TEXT NOT NULL DEFAULT '',
  deixou TEXT NOT NULL DEFAULT 'pedido',     -- pedido, sim, regra, padrao, tarefa
  regra TEXT, pedido TEXT, conversa TEXT, tarefa TEXT, resposta TEXT, chave TEXT,
  segredo TEXT,                              -- o nome do que usou do cofre, nunca o valor
  desfazer TEXT, desfazer_ate TEXT, desfeita_em TEXT, progresso TEXT, abrir TEXT);
CREATE INDEX IF NOT EXISTS acao_em ON acao(em);
CREATE INDEX IF NOT EXISTS acao_chave ON acao(resposta, chave);
CREATE INDEX IF NOT EXISTS acao_pedido ON acao(pedido);
CREATE TABLE IF NOT EXISTS origem(        -- de qual conversa veio um pedido que nasceu fora daqui (o navegador)
  chave TEXT PRIMARY KEY, conversa TEXT NOT NULL, celular INTEGER NOT NULL DEFAULT 0, em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS conector(
  id TEXT PRIMARY KEY, falhas INTEGER NOT NULL DEFAULT 0, caiu_em TEXT, ultima_em TEXT, desligado_em TEXT,
  motivo TEXT NOT NULL DEFAULT '');
"""
_JSON = ("desfazer", "progresso", "abrir")


class AcaoInexistente(KeyError):
    pass


class RegraInexistente(KeyError):
    pass


def iso(d: datetime) -> str:
    return d.astimezone(UTC).isoformat(timespec="seconds")


def dt(s: str | None) -> datetime | None:
    if not s:
        return None
    d = datetime.fromisoformat(s)
    return d if d.tzinfo else d.replace(tzinfo=UTC)


def sem_acento(t: str) -> str:
    import unicodedata

    return "".join(c for c in unicodedata.normalize("NFD", t.lower()) if unicodedata.category(c) != "Mn")


class Livro:
    def __init__(
        self,
        pasta: str | Path,
        *,
        mascarar: Callable[[str], str] | None = None,
        relogio: Callable[[], datetime] | None = None,
    ):
        """`mascarar`: a do cofre, para o valor de um segredo nunca entrar no histórico."""
        pasta = Path(pasta)
        pasta.mkdir(parents=True, exist_ok=True)
        db = pasta / "portao.db"
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None, timeout=15)
        self._con.row_factory = sqlite3.Row
        self._con.create_function("sem_acento", 1, sem_acento, deterministic=True)
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.executescript(_ESQUEMA)
        arquivos.restringir(db)
        self._mascarar = mascarar or (lambda t: t)
        self.agora = relogio or (lambda: datetime.now(UTC))

    def limpo(self, texto: str, limite: int = 400) -> str:
        return redigir(self._mascarar(str(texto))).texto[:limite]

    def _q(self, sql: str, args: tuple[Any, ...] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._con.execute(sql, args).fetchall()

    def _x(self, sql: str, args: tuple[Any, ...] = ()) -> int:
        with self._lock:
            return self._con.execute(sql, args).rowcount

    # --- o que ele deixou sem perguntar -----------------------------------------------------------------
    def liberar(
        self, conector: str, ferramenta: str, escopo: str = "", *, texto: str, titulo: str, icone: str = "plug",
        agora: str = "", ate: str | None = None,
    ) -> dict[str, Any]:  # fmt: skip
        """Quem chama já conferiu que dá para liberar (``Portao.liberar``). Liberar de novo zera a contagem."""
        rid = uuid.uuid4().hex[:16]
        self._x(
            "INSERT INTO regra(id,conector,ferramenta,escopo,texto,agora,icone,titulo,desde,ate)"
            " VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(conector,ferramenta,escopo) DO UPDATE SET texto=excluded.texto,"
            " agora=excluded.agora, icone=excluded.icone, titulo=excluded.titulo, desde=excluded.desde,"
            " ate=excluded.ate, usos=0, usada_em=NULL, tirada_em=NULL",
            (rid, conector, ferramenta, escopo, self.limpo(texto, 200), self.limpo(agora, 300), icone, titulo,
             iso(self.agora()), ate),
        )  # fmt: skip
        r = self._q(
            "SELECT * FROM regra WHERE conector=? AND ferramenta=? AND escopo=?", (conector, ferramenta, escopo)
        )
        return dict(r[0])

    def regra(self, rid: str) -> dict[str, Any]:
        r = self._q("SELECT * FROM regra WHERE id=?", (rid,))
        if not r:
            raise RegraInexistente(rid)
        return dict(r[0])

    def regras(self) -> list[dict[str, Any]]:
        """As que valem agora, a mais nova primeiro."""
        rows = self._q("SELECT * FROM regra WHERE tirada_em IS NULL ORDER BY desde DESC, rowid DESC")
        return [dict(r) for r in rows if self._vale(r)]

    def _vale(self, r: Any) -> bool:
        ate = dt(r["ate"])
        return r["tirada_em"] is None and (ate is None or self.agora() < ate)

    def regra_que_vale(self, conector: str, ferramenta: str, escopo: str = "") -> dict[str, Any] | None:
        r = self._q("SELECT * FROM regra WHERE conector=? AND ferramenta=? AND escopo=?",
                    (conector, ferramenta, escopo))  # fmt: skip
        return dict(r[0]) if r and self._vale(r[0]) else None

    def usou(self, rid: str) -> None:
        self._x("UPDATE regra SET usos=usos+1, usada_em=? WHERE id=?", (iso(self.agora()), rid))

    def tirar_regra(self, rid: str) -> dict[str, Any]:
        self.regra(rid)
        self._x("UPDATE regra SET tirada_em=? WHERE id=?", (iso(self.agora()), rid))
        return self.regra(rid)

    def voltar_regra(self, rid: str) -> dict[str, Any]:
        """O Desfazer de quem acabou de tirar."""
        self.regra(rid)
        self._x("UPDATE regra SET tirada_em=NULL WHERE id=?", (rid,))
        return self.regra(rid)

    def tirar_do_conector(self, conector: str, escopo: str | None = None) -> None:
        """O conector saiu (ou a pasta perdeu o acesso): a permissão não fica para outro com o mesmo nome."""
        em = iso(self.agora())
        if escopo is None:
            self._x("UPDATE regra SET tirada_em=? WHERE conector=? AND tirada_em IS NULL", (em, conector))
        else:
            self._x("UPDATE regra SET tirada_em=? WHERE conector=? AND escopo=? AND tirada_em IS NULL",
                    (em, conector, escopo))  # fmt: skip

    def modo(self, chave: str) -> str | None:
        r = self._q("SELECT modo FROM padrao WHERE chave=?", (chave,))
        return r[0][0] if r else None

    def por_modo(self, chave: str, modo: str) -> None:
        self._x("INSERT INTO padrao VALUES (?,?) ON CONFLICT(chave) DO UPDATE SET modo=excluded.modo", (chave, modo))

    # --- o que ela fez ---------------------------------------------------------------------------------------
    def anotar(self, conector: str, titulo: str, texto: str, *, chave: str = "", **c: Any) -> str:
        """Uma linha do histórico. Com ``chave``, a mesma coisa na mesma resposta vira uma linha só, que se atualiza
        ("Leu 3 notas da pasta RPG")."""
        chave = hashlib.sha256(chave.encode()).hexdigest()[:24] if chave else ""  # pode trazer o que foi procurado
        campos = self._campos({"conector": conector, "titulo": titulo, "texto": texto, "chave": chave or None, **c})
        em = iso(self.agora())
        if chave and c.get("resposta"):
            r = self._q("SELECT id FROM acao WHERE resposta=? AND chave=? AND conector=?",
                        (c["resposta"], chave, conector))  # fmt: skip
            if r:
                self.mudar(r[0][0], **{k: v for k, v in c.items() if k != "resposta"}, texto=texto)
                return r[0][0]
        aid = uuid.uuid4().hex[:16]
        campos |= {"id": aid, "em": em, "atualizada_em": em}
        cols, marcas = ",".join(campos), ",".join("?" * len(campos))
        self._x(f"INSERT INTO acao({cols}) VALUES ({marcas})", tuple(campos.values()))  # noqa: S608 (nomes daqui)
        self._varrer()
        return aid

    _LIMPAR = {"texto": 200, "sub": 200, "fez": 400, "onde": 400}

    def _campos(self, c: dict[str, Any]) -> dict[str, Any]:
        out = {}
        for k, v in c.items():
            if k in self._LIMPAR:
                v = self.limpo(v or "", self._LIMPAR[k])
            elif k in _JSON:
                v = json.dumps(v, ensure_ascii=False) if v is not None else None
                if k == "desfazer" and v is not None:
                    out["desfazer_ate"] = iso(self.agora() + DESFAZ)
            elif isinstance(v, bool):
                v = int(v)
            out[k] = v
        return out

    def mudar(self, aid: str, **c: Any) -> dict[str, Any]:
        campos = self._campos(c) | {"atualizada_em": iso(self.agora())}
        sets = ", ".join(f"{k}=?" for k in campos)
        if not self._x(f"UPDATE acao SET {sets} WHERE id=?", (*campos.values(), aid)):  # noqa: S608 (nomes daqui)
            raise AcaoInexistente(aid)
        return self.acao(aid)

    def veio_de(self, chave: str, conversa: str, celular: bool) -> None:
        self._x("INSERT OR IGNORE INTO origem VALUES (?,?,?,?)", (chave, conversa, int(celular), iso(self.agora())))

    def origem(self, chave: str) -> dict[str, Any] | None:
        r = self._q("SELECT conversa, celular FROM origem WHERE chave=?", (chave,))
        return {"conversa": r[0][0], "celular": bool(r[0][1])} if r else None

    def contar(self, pedido: str, estado: str) -> bool:
        """True só na primeira vez: a conversa fica sabendo uma vez de cada desfecho."""
        return bool(self._x("INSERT OR IGNORE INTO origem VALUES (?,?,0,?)",
                            (f"contado:{pedido}:{estado}", "", iso(self.agora()))))  # fmt: skip

    def _varrer(self) -> None:
        agora = self.agora()
        self._x("DELETE FROM acao WHERE em < ?", (iso(agora - GUARDA),))
        self._x("DELETE FROM origem WHERE em < ?", (iso(agora - GUARDA),))
        self._x("UPDATE acao SET desfazer=NULL WHERE desfazer IS NOT NULL AND desfazer_ate < ?", (iso(agora),))

    def acao(self, aid: str) -> dict[str, Any]:
        r = self._q("SELECT * FROM acao WHERE id=?", (aid,))
        if not r:
            raise AcaoInexistente(aid)
        return self._linha(r[0])

    def fazendo(self, conector: str) -> str | None:
        """A ação que está sendo feita agora por um conector, se há uma."""
        r = self._q("SELECT id FROM acao WHERE conector=? AND estado=? LIMIT 1", (conector, FAZENDO))
        return r[0][0] if r else None

    def do_pedido(self, pid: str) -> dict[str, Any] | None:
        r = self._q("SELECT * FROM acao WHERE pedido=? ORDER BY rowid DESC LIMIT 1", (pid,))
        return self._linha(r[0]) if r else None

    def _linha(self, r: sqlite3.Row) -> dict[str, Any]:
        d = dict(r)
        for k in _JSON:
            d[k] = json.loads(d[k]) if d[k] else None
        d["mudou"] = bool(d["mudou"])
        ate = dt(d["desfazer_ate"])
        d["pode_desfazer"] = bool(
            d["desfazer"] and d["estado"] in (FEITO, EM_PARTE) and not d["desfeita_em"] and ate and self.agora() < ate
        )
        return d

    def historico(
        self, *, q: str = "", conector: str = "", dias: int = 30, filtro: str = "tudo", antes: str = "",
        limite: int = 30,
    ) -> dict[str, Any]:  # fmt: skip
        """As ações, da mais nova para a mais velha. ``antes``: o cursor da página anterior."""
        if filtro not in FILTROS:
            raise ValueError("filtro")
        onde, args = ["em >= ?"], [iso(self.agora() - min(timedelta(days=max(1, dias)), GUARDA))]
        if conector:
            onde.append("conector = ?")
            args.append(conector)
        quais = {
            "mudou": f"mudou = 1 AND estado NOT IN ('{NAO_DEU}', '{BARRADO}')",
            "leu": f"mudou = 0 AND estado = '{FEITO}'",
            "segredo": "segredo IS NOT NULL",
            "nao_deu": f"estado IN ('{NAO_DEU}', '{BARRADO}', '{EM_PARTE}')",
        }
        if filtro in quais:
            onde.append(quais[filtro])
        for p in re.findall(r"\w+", sem_acento(q))[:8]:
            onde.append("sem_acento(texto || ' ' || sub || ' ' || fez || ' ' || titulo) LIKE ?")
            args.append(f"%{p}%")
        base = " AND ".join(onde)
        fim, fargs = base, list(args)
        if antes:
            em, _, linha = antes.partition("|")
            fim += " AND (em < ? OR (em = ? AND rowid < ?))"
            fargs += [em, em, int(linha) if linha.isdigit() else 0]
        rows = self._q(
            f"SELECT rowid AS linha, * FROM acao WHERE {fim} ORDER BY em DESC, rowid DESC LIMIT ?",  # noqa: S608
            (*fargs, limite + 1),
        )
        dias_ = self._q(f"SELECT em FROM acao WHERE {base}", tuple(args))  # noqa: S608 (condições daqui)
        por_dia: dict[str, int] = {}
        for r in dias_:  # o dia é o dele (hora local), não o de Greenwich
            d = dt(r[0]).astimezone().date().isoformat()  # type: ignore[union-attr]
            por_dia[d] = por_dia.get(d, 0) + 1
        tem_mais = len(rows) > limite
        rows = rows[:limite]
        return {
            "itens": [self._linha(r) for r in rows],
            "por_dia": por_dia,
            "mais": f"{rows[-1]['em']}|{rows[-1]['linha']}" if tem_mais else None,
            "conectores": [
                dict(r) for r in self._q("SELECT DISTINCT conector AS id, titulo FROM acao ORDER BY titulo")
            ],
            "vazio": not self._q("SELECT 1 FROM acao LIMIT 1"),
        }

    # --- como está cada conector -------------------------------------------------------------------------------
    def situacao(self, cid: str) -> dict[str, Any]:
        r = self._q("SELECT * FROM conector WHERE id=?", (cid,))
        return dict(r[0]) if r else {"id": cid, "falhas": 0, "caiu_em": None, "ultima_em": None, "desligado_em": None,
                                     "motivo": ""}  # fmt: skip

    def caiu(self, cid: str, motivo: str = "") -> dict[str, Any]:
        """Mais uma queda seguida. Na terceira, o conector é desligado até ele ligar de novo."""
        em = iso(self.agora())
        self._x(
            "INSERT INTO conector(id,falhas,caiu_em,ultima_em,motivo) VALUES (?,1,?,?,?) ON CONFLICT(id) DO UPDATE SET"
            " falhas=falhas+1, caiu_em=coalesce(caiu_em, excluded.caiu_em), ultima_em=excluded.ultima_em,"
            " motivo=excluded.motivo",
            (cid, em, em, self.limpo(motivo, 200)),
        )
        self._x("UPDATE conector SET desligado_em=? WHERE id=? AND falhas>=? AND desligado_em IS NULL",
                (em, cid, TENTATIVAS))  # fmt: skip
        return self.situacao(cid)

    def respondeu(self, cid: str) -> None:
        """Voltou a funcionar: a conta das quedas zera."""
        self._x("DELETE FROM conector WHERE id=?", (cid,))

    def fechar(self) -> None:
        with self._lock:
            self._con.close()
