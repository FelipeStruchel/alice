"""Log das conversas (o que o frontend mostra). A memória de longo prazo NÃO depende dele:
vive na memória (episódios); aqui só ficam as telas e o id da sessão do provedor."""

from __future__ import annotations

import contextlib
import json
import re
import sqlite3
import threading
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from .achar import Achado, Busca, busca_de, nas_mensagens, para_indice, quantas, tem_todas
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
CREATE VIRTUAL TABLE IF NOT EXISTS mensagem_fts USING fts5(texto, tokenize="unicode61 remove_diacritics 2");
CREATE TRIGGER IF NOT EXISTS mensagem_fora AFTER DELETE ON mensagem BEGIN
  DELETE FROM mensagem_fts WHERE rowid=old.id; END;
"""

LETRAS_DO_NOME = 80
TENTATIVAS_DO_NOME = 3
ACHADAS_POR_VEZ = 30
NOME_DE = ("comeco", "alice", "dele")  # o começo da primeira mensagem, a Alice (uma vez) ou ele, que vale sempre


def _trilha(bruto: str | None) -> list[str]:
    try:
        v = json.loads(bruto) if bruto else []
    except ValueError:
        return []
    return [str(x) for x in v] if isinstance(v, list) else []


def _agora() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _nome_saiu_dela(titulo: str, nome_de: str, texto: str) -> bool:
    if not titulo or nome_de == "dele":
        return False
    if nome_de == "alice":
        return any(len(p) >= 4 and quantas(texto, busca_de(p)) for p in busca_de(titulo).fortes)
    # o nome já saía da mensagem antes de a formatação ser tirada dele
    return titulo in (titulo_de(texto), texto.strip()[:60])


def _como_apareceu(achado: Achado | None, titulo: str, frentes: list[str], b: Busca) -> dict[str, Any]:
    """O que a tela mostra embaixo do nome: o pedaço em que as palavras aparecem ou, se não estão escritas em lugar
    nenhum, a frente que trouxe a conversa."""
    trecho = {"mensagem_id": achado.mensagem_id, "papel": achado.papel, "texto": achado.texto} if achado else None
    pela_frente = None
    if achado is None and not quantas(titulo, b):
        pela_frente = next((n for n in frentes if quantas(n, b)), None)
    return {"trecho": trecho, "vezes": achado.vezes if achado else 0, "pela_frente": pela_frente}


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
        colunas = {r["name"] for r in self._con.execute("PRAGMA table_info(conversa)")}
        if "fixada" not in colunas:  # a posição entre as fixadas; vazio: não está fixada
            self._con.execute("ALTER TABLE conversa ADD COLUMN fixada INTEGER")
        if "nome_de" not in colunas:
            self._con.execute("ALTER TABLE conversa ADD COLUMN nome_de TEXT NOT NULL DEFAULT 'comeco'")
        if "nome_tentativas" not in colunas:
            self._con.execute("ALTER TABLE conversa ADD COLUMN nome_tentativas INTEGER NOT NULL DEFAULT 0")
        self._con.execute("PRAGMA secure_delete=ON")
        with contextlib.suppress(sqlite3.Error):  # um SQLite antigo não conhece: aí vale o optimize ao apagar
            self._con.execute("INSERT INTO mensagem_fts(mensagem_fts, rank) VALUES ('secure-delete', 1)")
        self._completar_indice()
        self._con.execute("CREATE INDEX IF NOT EXISTS mensagem_episodio ON mensagem(episodio_id)")
        self._con.execute("CREATE INDEX IF NOT EXISTS lembranca_episodio ON lembranca(episodio_id)")
        self._con.execute("CREATE INDEX IF NOT EXISTS conversa_quando ON conversa(atualizada_em)")
        self._recomecos = 0  # quantas vezes as sessões do modelo recomeçaram (ver recomecar_sessoes)

    def _completar_indice(self) -> None:
        """Põe no índice da busca o que ainda não está: as conversas de antes dele, ou as escritas por uma versão
        anterior do núcleo depois de voltar de versão."""
        faltam = self._con.execute(
            "SELECT id, papel, texto FROM mensagem WHERE id NOT IN (SELECT rowid FROM mensagem_fts)"
        ).fetchall()
        if not faltam:
            return
        with self._de_uma_vez():
            self._con.executemany(
                "INSERT INTO mensagem_fts(rowid,texto) VALUES (?,?)",
                [(r["id"], para_indice(r["papel"], r["texto"])) for r in faltam],
            )

    @contextlib.contextmanager
    def _de_uma_vez(self) -> Iterator[None]:
        """Tudo ou nada: se um passo falha, nenhum vale."""
        self._con.execute("BEGIN")
        try:
            yield
        except BaseException:
            self._con.execute("ROLLBACK")
            raise
        self._con.execute("COMMIT")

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

    # `ultima`: a mensagem mais recente, para a lista do celular mostrar onde a conversa parou. `apagadas`: quantas
    # ele mandou apagar, para o celular largar a cópia que guardou da conversa.
    _LINHA = (
        "SELECT c.id, c.titulo, c.criada_em, c.atualizada_em, c.fixada, c.nome_de,"
        " (SELECT COUNT(*) FROM mensagem m WHERE m.conversa_id=c.id AND m.apagada) AS apagadas,"
        " (SELECT CASE WHEN m.apagada THEN 'Você apagou esta mensagem' ELSE substr(m.texto, 1, 2000) END"
        " FROM mensagem m WHERE m.conversa_id=c.id ORDER BY m.id DESC LIMIT 1) AS ultima"
        " FROM conversa c WHERE EXISTS (SELECT 1 FROM mensagem m WHERE m.conversa_id=c.id)"
    )

    @staticmethod
    def _na_lista(r: sqlite3.Row) -> dict[str, Any]:
        return {**dict(r), "fixada": r["fixada"] is not None, "ultima": limpar(r["ultima"] or "")[:300]}

    def listar(self, limite: int | None = None) -> list[dict[str, Any]]:
        """As fixadas, na ordem dele, e depois as outras, da mais recente para a mais antiga. `limite`: quantas das
        outras; as fixadas vêm sempre todas."""
        with self._lock:
            fixadas = self._con.execute(f"{self._LINHA} AND c.fixada IS NOT NULL ORDER BY c.fixada").fetchall()
            outras = self._con.execute(
                f"{self._LINHA} AND c.fixada IS NULL ORDER BY c.atualizada_em DESC, c.rowid DESC LIMIT ?",
                (-1 if limite is None else limite,),
            ).fetchall()
        return [self._na_lista(r) for r in [*fixadas, *outras]]

    def uma(self, cid: str) -> dict[str, Any] | None:
        """Uma só, como na lista. None: não existe, ou ainda não tem mensagem."""
        with self._lock:
            r = self._con.execute(f"{self._LINHA} AND c.id=?", (cid,)).fetchone()
        return self._na_lista(r) if r else None

    # ---- o nome

    def renomear(self, cid: str, titulo: str, nome_de: str = "dele") -> dict[str, Any] | None:
        with self._lock:
            self._con.execute("UPDATE conversa SET titulo=?, nome_de=? WHERE id=?", (titulo, nome_de, cid))
        return self.obter(cid)

    def precisa_de_nome(self, cid: str) -> bool:
        """Se é a hora de a Alice dar o nome: ainda é o começo da mensagem, e ela já respondeu duas vezes."""
        with self._lock:
            r = self._con.execute(
                "SELECT 1 FROM conversa c WHERE c.id=? AND c.nome_de='comeco' AND c.nome_tentativas<?"
                " AND (SELECT COUNT(*) FROM mensagem m WHERE m.conversa_id=c.id AND m.papel='alice')>=2",
                (cid, TENTATIVAS_DO_NOME),
            ).fetchone()
        return r is not None

    def nome_da_alice(self, cid: str, nome: str) -> bool:
        """Troca o nome automático pelo dela. Nunca por cima de um nome que ele deu enquanto ela pensava."""
        with self._lock:
            return (
                self._con.execute(
                    "UPDATE conversa SET titulo=?, nome_de='alice' WHERE id=? AND nome_de='comeco'", (nome, cid)
                ).rowcount
                > 0
            )

    def nome_falhou(self, cid: str) -> None:
        with self._lock:
            self._con.execute("UPDATE conversa SET nome_tentativas=nome_tentativas+1 WHERE id=?", (cid,))

    # ---- fixar

    def fixar(self, cid: str, fixada: bool, posicao: int | None = None) -> None:
        """Fixa no fim das fixadas, ou em `posicao` (a partir de zero), ou tira de lá."""
        with self._lock:
            ordem = [
                r[0] for r in self._con.execute("SELECT id FROM conversa WHERE fixada IS NOT NULL ORDER BY fixada")
            ]
            if fixada and posicao is None and cid in ordem:
                return
            ordem = [x for x in ordem if x != cid]
            if fixada:
                ordem.insert(len(ordem) if posicao is None else max(0, posicao), cid)
            with self._de_uma_vez():
                self._con.execute("UPDATE conversa SET fixada=NULL WHERE id=?", (cid,))
                self._con.executemany("UPDATE conversa SET fixada=? WHERE id=?", [(i, x) for i, x in enumerate(ordem)])

    # ---- procurar

    def procurar(self, q: str, nomes_das_frentes: dict[str, list[str]] | None = None) -> dict[str, Any]:
        """As conversas que têm todas as palavras de `q`, no nome, no que foi escrito ou no nome de uma frente a que
        estão ligadas (`nomes_das_frentes`: conversa -> nomes). Primeiro as que têm no nome, depois as mais recentes."""
        b = busca_de(q)
        if not b:
            return {"total": 0, "itens": []}
        frentes = nomes_das_frentes or {}
        with self._lock:
            titulos = {
                r["id"]: r["titulo"]
                for r in self._con.execute(
                    "SELECT id, titulo FROM conversa c WHERE EXISTS (SELECT 1 FROM mensagem m WHERE m.conversa_id=c.id)"
                )
            }
            restam = set(titulos)
            for p in b.fortes:
                no_texto = {
                    r[0]
                    for r in self._con.execute(
                        "SELECT DISTINCT m.conversa_id FROM mensagem m WHERE m.id IN"
                        " (SELECT rowid FROM mensagem_fts WHERE mensagem_fts MATCH ?)",
                        (f'"{p}"*',),
                    )
                }
                so_ela = busca_de(p)
                restam = {
                    c
                    for c in restam
                    if c in no_texto
                    or tem_todas(titulos[c], so_ela)
                    or any(tem_todas(n, so_ela) for n in frentes.get(c, []))
                }
            if not restam:
                return {"total": 0, "itens": []}
            no_nome = {c for c in restam if tem_todas(titulos[c], b)}
            rows = self._con.execute(
                f"{self._LINHA} AND c.id IN (SELECT value FROM json_each(?))"  # noqa: S608
                " ORDER BY c.atualizada_em DESC, c.rowid DESC",
                (json.dumps(list(restam)),),
            ).fetchall()
            linhas = [self._na_lista(r) for r in rows]
            linhas.sort(key=lambda c: c["id"] not in no_nome)
            itens = []
            for c in linhas[:ACHADAS_POR_VEZ]:
                msgs = self._con.execute(
                    "SELECT id, papel, texto FROM mensagem WHERE conversa_id=? AND apagada=0 ORDER BY id", (c["id"],)
                ).fetchall()
                achado = nas_mensagens([(m["id"], m["papel"], m["texto"]) for m in msgs], b)
                itens.append({**c, **_como_apareceu(achado, c["titulo"], frentes.get(c["id"], []), b)})
        return {"total": len(linhas), "itens": itens}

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
            self._con.execute(
                "INSERT INTO mensagem_fts(rowid,texto) VALUES (?,?)", (cur.lastrowid, para_indice(papel, texto))
            )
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
        passa a ser o da próxima mensagem dele, e o que a Alice deu com palavras dela também (na próxima resposta ela dá
        outro). O nome que ele deu fica. Devolve {conversa_id: (título de antes, título novo)}."""
        mudou: dict[str, tuple[str, str]] = {}
        with self._lock:
            for eid in episodio_ids:
                for r in self._con.execute(
                    "SELECT m.id, m.texto, m.conversa_id, c.titulo, c.nome_de FROM mensagem m JOIN conversa c"
                    " ON c.id=m.conversa_id WHERE m.episodio_id=?",
                    (eid,),
                ).fetchall():
                    self._con.execute(
                        "UPDATE mensagem SET texto='', apagada=1, episodio_id=NULL WHERE id=?", (r["id"],)
                    )
                    self._con.execute("UPDATE mensagem_fts SET texto='' WHERE rowid=?", (r["id"],))
                    if _nome_saiu_dela(r["titulo"], r["nome_de"], r["texto"]):
                        p = self._con.execute(
                            "SELECT texto FROM mensagem WHERE conversa_id=? AND papel='felipe' AND apagada=0"
                            " ORDER BY id LIMIT 1",
                            (r["conversa_id"],),
                        ).fetchone()
                        novo = titulo_de(p[0]) if p else ""
                        self._con.execute(
                            "UPDATE conversa SET titulo=?, nome_de='comeco', nome_tentativas=0 WHERE id=?",
                            (novo, r["conversa_id"]),
                        )
                        mudou[r["conversa_id"]] = (r["titulo"], novo)
            with contextlib.suppress(sqlite3.Error):  # tira do índice também o que sobrou das palavras apagadas
                self._con.execute("INSERT INTO mensagem_fts(mensagem_fts) VALUES ('optimize')")
        return mudou

    def que_dizem(self, padrao: re.Pattern[str]) -> list[dict[str, Any]]:
        """As mensagens dele, ainda na memória, em que o padrão aparece. Da mais nova para a mais velha."""
        with self._lock:
            rows = self._con.execute(
                "SELECT id, conversa_id, texto, episodio_id, em FROM mensagem WHERE papel='felipe' AND apagada=0"
                " AND episodio_id IS NOT NULL ORDER BY id DESC"
            ).fetchall()
        return [
            {k: r[k] for k in ("id", "conversa_id", "episodio_id", "em")} for r in rows if padrao.search(r["texto"])
        ]

    def desfazer_escondido(self, mensagem_id: int, marca: str, valor: str) -> bool:
        """Ele disse que não era segredo: o valor volta para a mensagem dele de antes desta resposta."""
        with self._lock:
            r = self._con.execute(
                "SELECT m.id, m.texto FROM mensagem m JOIN mensagem a ON a.conversa_id=m.conversa_id WHERE a.id=?"
                " AND m.id<a.id AND m.papel='felipe' AND m.apagada=0 ORDER BY m.id DESC LIMIT 1",
                (mensagem_id,),
            ).fetchone()
            if r is None or marca not in r["texto"]:
                return False
            texto = r["texto"].replace(marca, valor, 1)
            self._con.execute("UPDATE mensagem SET texto=? WHERE id=?", (texto, r["id"]))
            self._con.execute("UPDATE mensagem_fts SET texto=? WHERE rowid=?", (para_indice("felipe", texto), r["id"]))
        return True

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
