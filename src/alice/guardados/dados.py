"""Dados e notas abertos (``~/.alice/dados.db``): placa, medida, número. Ele e a Alice leem, e ela repete igual.

A memória guarda o que foi dito, e um número pode voltar trocado. Aqui fica o valor exato, com de onde veio e as
versões antigas. Um dado que ele passou para o cofre continua na lista só com o nome (``cofre_id``), sem o valor.
"""

from __future__ import annotations

import json
import re
import sqlite3
import threading
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from alice_sistema import arquivos

from ..cofre_itens import JaExiste, normal

MAX_NOME, MAX_VALOR, MAX_NOTA = 80, 500, 20_000
ABERTA, GUARDADA, DISPENSADA = "aberta", "guardada", "dispensada"
SOLTOS = "Outros"

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS dado(
  id TEXT PRIMARY KEY, sobre TEXT NOT NULL, sobre_norma TEXT NOT NULL, nome TEXT NOT NULL, norma TEXT NOT NULL,
  valor TEXT NOT NULL, de TEXT NOT NULL,     -- de: {tipo: aqui|conversa|whatsapp|relatorio, conversa, quem, em, ...}
  cofre_id TEXT,                             -- protegido: o valor está no cofre, e aqui fica só o nome
  criado_em TEXT NOT NULL, mudado_em TEXT NOT NULL, UNIQUE(sobre_norma, norma));
CREATE TABLE IF NOT EXISTS dado_versao(
  id INTEGER PRIMARY KEY AUTOINCREMENT, dado_id TEXT NOT NULL, valor TEXT NOT NULL, de TEXT NOT NULL, em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS nota(
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, norma TEXT NOT NULL UNIQUE, texto TEXT NOT NULL, de TEXT NOT NULL,
  criada_em TEXT NOT NULL, mudada_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS nota_versao(
  id INTEGER PRIMARY KEY AUTOINCREMENT, nota_id TEXT NOT NULL, nome TEXT NOT NULL, texto TEXT NOT NULL,
  o_que TEXT NOT NULL, em TEXT NOT NULL);     -- o_que: criou, mudou, completou
CREATE TABLE IF NOT EXISTS uso_da_nota(
  nota_id TEXT NOT NULL, conversa TEXT NOT NULL DEFAULT '', arquivo TEXT NOT NULL DEFAULT '', em TEXT NOT NULL,
  PRIMARY KEY(nota_id, conversa, arquivo));
CREATE TABLE IF NOT EXISTS sugestao(
  id TEXT PRIMARY KEY, tipo TEXT NOT NULL,   -- nota ou dado
  nome TEXT NOT NULL, sobre TEXT NOT NULL DEFAULT '', norma TEXT NOT NULL,
  linhas TEXT NOT NULL,                      -- [[nome, valor], ...]; numa nota de texto corrido, [["", texto]]
  de TEXT NOT NULL, conversa TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL, em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sugestao_conversa ON sugestao(conversa, estado);
CREATE TABLE IF NOT EXISTS ajuste(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
"""


class DadoInexistente(KeyError):
    pass


class JaTem(ValueError):
    """Já existe um dado com esse nome, com outro valor."""

    def __init__(self, dado: dict[str, Any]):
        super().__init__(f"{dado['sobre']} já tem uma {dado['nome']}: {dado['valor']}.")
        self.dado = dado


def _id() -> str:
    return uuid.uuid4().hex[:16]


def uma_linha(t: Any, limite: int) -> str:
    return " ".join(str(t).split())[:limite].strip()


def texto_da_nota(linhas: list[list[str]]) -> str:
    return "\n".join(f"{n}: {v}" if n else v for n, v in linhas)


class Dados:
    def __init__(self, pasta: str | Path, *, relogio: Callable[[], datetime] | None = None):
        pasta = Path(pasta)
        pasta.mkdir(parents=True, exist_ok=True)
        self.pasta = pasta
        db = pasta / "dados.db"
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None, timeout=15)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.execute("PRAGMA secure_delete=ON")
        self._con.executescript(_ESQUEMA)
        arquivos.restringir(db)
        self.agora = relogio or (lambda: datetime.now(UTC))

    def _q(self, sql: str, args: tuple[Any, ...] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._con.execute(sql, args).fetchall()

    def _x(self, sql: str, args: tuple[Any, ...] = ()) -> int:
        with self._lock:
            return self._con.execute(sql, args).rowcount

    def _iso(self) -> str:
        return self.agora().astimezone(UTC).isoformat(timespec="seconds")

    def fechar(self) -> None:
        with self._lock:
            self._con.close()

    # --- dados --------------------------------------------------------------------------------------
    def _dado(self, r: sqlite3.Row) -> dict[str, Any]:
        campos = ("id", "sobre", "nome", "valor", "cofre_id", "criado_em", "mudado_em")
        return {**{k: r[k] for k in campos}, "de": json.loads(r["de"])}

    def dado(self, did: str) -> dict[str, Any]:
        r = self._q("SELECT * FROM dado WHERE id=?", (did,))
        if not r:
            raise DadoInexistente(did)
        antes = self._q("SELECT valor, em FROM dado_versao WHERE dado_id=? ORDER BY id DESC LIMIT 20", (did,))
        return {**self._dado(r[0]), "versoes": [dict(v) for v in antes]}

    def achar(self, sobre: str, nome: str) -> dict[str, Any] | None:
        r = self._q("SELECT * FROM dado WHERE sobre_norma=? AND norma=?", (normal(sobre or SOLTOS), normal(nome)))
        return self._dado(r[0]) if r else None

    def guardar(
        self, sobre: str, nome: str, valor: str, *, de: dict[str, Any] | None = None, trocar: bool = False
    ) -> dict[str, Any]:
        """Um dado novo. Se já existe um com outro valor, só troca com ``trocar`` (senão, ``JaTem``)."""
        sobre, nome = uma_linha(sobre, MAX_NOME) or SOLTOS, uma_linha(nome, MAX_NOME)
        valor = uma_linha(valor, MAX_VALOR)
        if not nome:
            raise ValueError("diga o que é")
        if not valor:
            raise ValueError(f"escreva o valor de {nome}")
        de = {"tipo": "aqui", **(de or {})}
        existe = self.achar(sobre, nome)
        agora = self._iso()
        if existe is None:
            did = _id()
            # o grupo aparece como ele escreveu da primeira vez
            g = self._q("SELECT sobre FROM dado WHERE sobre_norma=? LIMIT 1", (normal(sobre),))
            self._x("INSERT INTO dado(id,sobre,sobre_norma,nome,norma,valor,de,criado_em,mudado_em)"
                    " VALUES (?,?,?,?,?,?,?,?,?)", (did, g[0]["sobre"] if g else sobre, normal(sobre), nome,
                    normal(nome), valor, json.dumps(de, ensure_ascii=False), agora, agora))  # fmt: skip
            return self.dado(did)
        if existe["cofre_id"]:
            raise JaExiste(f"{existe['sobre']}, {existe['nome']} está protegido, no cofre.", existe["cofre_id"])
        if existe["valor"] == valor:
            return self.dado(existe["id"])
        if not trocar:
            raise JaTem(existe)
        return self._por_valor(existe["id"], valor, de)

    def _por_valor(self, did: str, valor: str, de: dict[str, Any]) -> dict[str, Any]:
        self._x("INSERT INTO dado_versao(dado_id,valor,de,em) SELECT id, valor, de, mudado_em FROM dado WHERE id=?",
                (did,))  # fmt: skip
        self._x("UPDATE dado SET valor=?, de=?, mudado_em=? WHERE id=?",
                (valor, json.dumps(de, ensure_ascii=False), self._iso(), did))  # fmt: skip
        return self.dado(did)

    def nome_livre(self, sobre: str, nome: str) -> str:
        """ "Placa 2", quando já há uma Placa."""
        n = 2
        while self.achar(sobre, f"{nome} {n}") is not None:
            n += 1
        return f"{nome} {n}"

    def editar(self, did: str, *, sobre: str | None = None, nome: str | None = None, valor: str | None = None
               ) -> dict[str, Any]:  # fmt: skip
        d = self.dado(did)
        novo_sobre = uma_linha(sobre if sobre is not None else d["sobre"], MAX_NOME) or SOLTOS
        novo_nome = uma_linha(nome if nome is not None else d["nome"], MAX_NOME)
        if not novo_nome:
            raise ValueError("diga o que é")
        outro = self.achar(novo_sobre, novo_nome)
        if outro is not None and outro["id"] != did:
            raise JaTem(outro)
        self._x("UPDATE dado SET sobre=?, sobre_norma=?, nome=?, norma=? WHERE id=?",
                (novo_sobre, normal(novo_sobre), novo_nome, normal(novo_nome), did))  # fmt: skip
        if valor is not None and not d["cofre_id"]:
            valor = uma_linha(valor, MAX_VALOR)
            if not valor:
                raise ValueError(f"escreva o valor de {novo_nome}")
            if valor != d["valor"]:
                return self._por_valor(did, valor, {"tipo": "aqui"})
        return self.dado(did)

    def renomear_grupo(self, sobre: str, novo: str) -> None:
        novo = uma_linha(novo, MAX_NOME)
        if not novo:
            raise ValueError("escreva um nome")
        if normal(novo) != normal(sobre):
            for r in self._q("SELECT norma FROM dado WHERE sobre_norma=?", (normal(sobre),)):
                if (outro := self.achar(novo, r["norma"])) is not None:
                    raise JaTem(outro)
        if not self._x("UPDATE dado SET sobre=?, sobre_norma=? WHERE sobre_norma=?",
                       (novo, normal(novo), normal(sobre))):  # fmt: skip
            raise DadoInexistente(sobre)

    def apagar(self, did: str) -> None:
        self.dado(did)
        self._x("DELETE FROM dado_versao WHERE dado_id=?", (did,))
        self._x("DELETE FROM dado WHERE id=?", (did,))

    def proteger(self, did: str, cofre_id: str) -> None:
        """O valor foi para o cofre: aqui fica só o nome, e as versões antigas saem junto."""
        self.dado(did)
        self._x("DELETE FROM dado_versao WHERE dado_id=?", (did,))
        self._x("UPDATE dado SET valor='', de='{}', cofre_id=?, mudado_em=? WHERE id=?", (cofre_id, self._iso(), did))

    def desproteger(self, sobre: str, nome: str, valor: str) -> dict[str, Any]:
        """Saiu do cofre: ele deixou a Alice ler."""
        d = self.achar(sobre, nome)
        if d is not None and d["cofre_id"]:
            self._x("UPDATE dado SET cofre_id=NULL, valor=?, de=?, mudado_em=? WHERE id=?",
                    (uma_linha(valor, MAX_VALOR), json.dumps({"tipo": "aqui"}), self._iso(), d["id"]))  # fmt: skip
            return self.dado(d["id"])
        return self.guardar(sobre, nome, valor, trocar=True)

    def saiu_do_cofre(self, cofre_id: str) -> None:
        """Ele apagou o item no cofre: a linha "Protegido, no cofre" sai junto."""
        self._x("DELETE FROM dado WHERE cofre_id=?", (cofre_id,))

    # --- notas --------------------------------------------------------------------------------------
    def _nota(self, nid: str) -> sqlite3.Row:
        r = self._q("SELECT * FROM nota WHERE id=?", (nid,))
        if not r:
            raise DadoInexistente(nid)
        return r[0]

    @staticmethod
    def _resumo(texto: str) -> str:
        return " ".join(texto.replace("**", "").split())[:140]

    def nota(self, nid: str) -> dict[str, Any]:
        r = self._nota(nid)
        versoes = self._q("SELECT id, o_que, em FROM nota_versao WHERE nota_id=? ORDER BY id DESC LIMIT 30", (nid,))
        usos = self._q("SELECT conversa, arquivo, em FROM uso_da_nota WHERE nota_id=? ORDER BY em DESC LIMIT 5", (nid,))
        return {
            **{k: r[k] for k in ("id", "nome", "texto", "criada_em", "mudada_em")}, "de": json.loads(r["de"]),
            "resumo": self._resumo(r["texto"]), "versoes": [dict(v) for v in versoes], "usos": [dict(u) for u in usos],
        }  # fmt: skip

    def nota_chamada(self, nome: str) -> dict[str, Any] | None:
        r = self._q("SELECT id FROM nota WHERE norma=?", (normal(nome),))
        return self.nota(r[0]["id"]) if r else None

    def versao(self, nid: str, vid: int) -> dict[str, Any]:
        r = self._q("SELECT id, nome, texto, o_que, em FROM nota_versao WHERE nota_id=? AND id=?", (nid, vid))
        if not r:
            raise DadoInexistente(str(vid))
        return dict(r[0])

    def _conferir_nota(self, nome: str, texto: str, menos: str = "") -> tuple[str, str]:
        nome, texto = uma_linha(nome, MAX_NOME), str(texto).strip()
        if not nome:
            raise ValueError("escreva um nome para a nota")
        if not texto:
            raise ValueError("escreva a nota")
        if len(texto) > MAX_NOTA:
            raise ValueError("a nota é grande demais")
        if r := self._q("SELECT id, nome FROM nota WHERE norma=? AND id<>?", (normal(nome), menos)):
            raise JaExiste(f"Você já tem uma nota {r[0]['nome']}.", r[0]["id"])
        return nome, texto

    def criar_nota(self, nome: str, texto: str, *, de: dict[str, Any] | None = None) -> dict[str, Any]:
        nome, texto = self._conferir_nota(nome, texto)
        nid, agora = _id(), self._iso()
        self._x("INSERT INTO nota(id,nome,norma,texto,de,criada_em,mudada_em) VALUES (?,?,?,?,?,?,?)",
                (nid, nome, normal(nome), texto, json.dumps({"tipo": "aqui", **(de or {})}, ensure_ascii=False),
                 agora, agora))  # fmt: skip
        self._versionar(nid, "criou")
        return self.nota(nid)

    def _versionar(self, nid: str, o_que: str) -> None:
        self._x("INSERT INTO nota_versao(nota_id,nome,texto,o_que,em) SELECT id, nome, texto, ?, mudada_em FROM nota"
                " WHERE id=?", (o_que, nid))  # fmt: skip

    def editar_nota(self, nid: str, *, nome: str | None = None, texto: str | None = None, o_que: str = "mudou"
                    ) -> dict[str, Any]:  # fmt: skip
        r = self._nota(nid)
        nome, texto = self._conferir_nota(r["nome"] if nome is None else nome, r["texto"] if texto is None else texto,
                                          nid)  # fmt: skip
        if (nome, texto) != (r["nome"], r["texto"]):
            self._x("UPDATE nota SET nome=?, norma=?, texto=?, mudada_em=? WHERE id=?",
                    (nome, normal(nome), texto, self._iso(), nid))  # fmt: skip
            self._versionar(nid, o_que)
        return self.nota(nid)

    def completar_nota(self, nid: str, mais: str) -> dict[str, Any]:
        return self.editar_nota(nid, texto=self._nota(nid)["texto"].rstrip() + "\n" + mais.strip(), o_que="completou")

    def apagar_nota(self, nid: str) -> None:
        self._nota(nid)
        for t in ("nota_versao", "uso_da_nota"):
            self._x(f"DELETE FROM {t} WHERE nota_id=?", (nid,))  # noqa: S608
        self._x("DELETE FROM nota WHERE id=?", (nid,))

    def usou_nota(self, nid: str, *, conversa: str = "", arquivo: str = "") -> None:
        if conversa or arquivo:
            self._x("INSERT INTO uso_da_nota(nota_id,conversa,arquivo,em) VALUES (?,?,?,?)"
                    " ON CONFLICT DO UPDATE SET em=excluded.em", (nid, conversa, arquivo, self._iso()))  # fmt: skip

    # --- a lista e a busca -----------------------------------------------------------------------------
    @staticmethod
    def _bate(termos: list[str], *partes: str) -> bool:
        junto = normal(" ".join(partes))
        solto = re.sub(r"[^a-z0-9]", "", junto)
        return all(t in junto or (len(t) >= 4 and re.sub(r"[^a-z0-9]", "", t) in solto) for t in termos)

    def listar(self, q: str = "") -> dict[str, Any]:
        termos = normal(q).split()
        grupos: dict[str, dict[str, Any]] = {}
        for r in self._q("SELECT * FROM dado ORDER BY criado_em, rowid"):
            if self._bate(termos, r["sobre"], r["nome"], r["valor"]):
                g = grupos.setdefault(r["sobre_norma"], {"sobre": r["sobre"], "itens": []})
                g["itens"].append(self._dado(r))
        notas = [
            {"id": r["id"], "nome": r["nome"], "resumo": self._resumo(r["texto"]), "mudada_em": r["mudada_em"]}
            for r in self._q("SELECT * FROM nota ORDER BY mudada_em DESC, rowid DESC")
            if self._bate(termos, r["nome"], r["texto"])
        ]
        return {"grupos": list(grupos.values()), "notas": notas}

    def consultar(self, q: str, limite: int = 20) -> dict[str, Any]:
        """Para a Alice: o que tem alguma das palavras, do que bate mais para o que bate menos."""
        termos = [t for t in re.findall(r"\w+", normal(q)) if len(t) > 2] or normal(q).split()

        def pontos(*partes: str) -> int:
            junto = normal(" ".join(partes))
            return sum(t in junto or (len(t) > 4 and t[:-1] in junto) for t in termos)

        achados = [(pontos(r["sobre"], r["nome"], r["valor"]), r) for r in self._q("SELECT * FROM dado")]
        notas = [(pontos(r["nome"], r["texto"]), r) for r in self._q("SELECT * FROM nota")]
        return {
            "dados": [self._dado(r) for p, r in sorted(achados, key=lambda x: -x[0]) if p][:limite],
            "notas": [{"id": r["id"], "nome": r["nome"], "texto": r["texto"], "mudada_em": r["mudada_em"]}
                      for p, r in sorted(notas, key=lambda x: -x[0]) if p][:3],
        }  # fmt: skip

    def indice(self, limite: int = 60) -> str:
        """Só os nomes, para o prompt: ela sabe o que há e consulta o valor."""
        linhas = []
        for g in self.listar()["grupos"][:limite]:
            nomes = [i["nome"] + (" (no cofre)" if i["cofre_id"] else "") for i in g["itens"][:20]]
            linhas.append(f"- {g['sobre']}: {', '.join(nomes)}")
        if notas := [r["nome"] for r in self._q("SELECT nome FROM nota ORDER BY mudada_em DESC LIMIT ?", (limite,))]:
            linhas.append(f"- Notas: {'; '.join(notas)}")
        return "\n".join(linhas)

    # --- sugestões --------------------------------------------------------------------------------------
    def sugerir_ligado(self) -> bool:
        r = self._q("SELECT valor FROM ajuste WHERE chave='sugerir'")
        return not r or r[0]["valor"] == "1"

    def ligar_sugestoes(self, ligado: bool) -> None:
        self._x("INSERT INTO ajuste(chave,valor) VALUES ('sugerir',?) ON CONFLICT DO UPDATE SET valor=excluded.valor",
                ("1" if ligado else "0",))  # fmt: skip

    def ja_sugeriu(self, conversa: str) -> bool:
        return bool(conversa and self._q("SELECT 1 FROM sugestao WHERE conversa=? LIMIT 1", (conversa,)))

    def sugerir(
        self, tipo: str, nome: str, linhas: list[list[str]], *, sobre: str = "", de: dict[str, Any] | None = None,
        conversa: str = "",
    ) -> dict[str, Any] | None:  # fmt: skip
        """Deixa uma sugestão. None se está desligado, se ele já dispensou esta, ou se já está guardado."""
        nome, sobre = uma_linha(nome, MAX_NOME), uma_linha(sobre, MAX_NOME)
        limpas = [[uma_linha(n, MAX_NOME), str(v).strip()[:MAX_NOTA]] for n, v in linhas if str(v).strip()][:40]
        if not self.sugerir_ligado() or not nome or not limpas:
            return None
        norma = normal(f"{sobre} {nome}")
        ja = self._q("SELECT * FROM sugestao WHERE norma=? ORDER BY em DESC LIMIT 1", (norma,))
        if ja and ja[0]["estado"] == DISPENSADA:
            return None
        if ja and ja[0]["estado"] == ABERTA:
            self._x("UPDATE sugestao SET linhas=?, em=? WHERE id=?",
                    (json.dumps(limpas, ensure_ascii=False), self._iso(), ja[0]["id"]))  # fmt: skip
            return self.sugestao(ja[0]["id"])
        sid = _id()
        self._x("INSERT INTO sugestao(id,tipo,nome,sobre,norma,linhas,de,conversa,estado,em)"
                " VALUES (?,?,?,?,?,?,?,?,?,?)",
                (sid, tipo, nome, sobre, norma, json.dumps(limpas, ensure_ascii=False),
                 json.dumps(de or {}, ensure_ascii=False), conversa, ABERTA, self._iso()))  # fmt: skip
        return self.sugestao(sid)

    def sugestao(self, sid: str) -> dict[str, Any]:
        r = self._q("SELECT * FROM sugestao WHERE id=?", (sid,))
        if not r:
            raise DadoInexistente(sid)
        r = r[0]
        return {**{k: r[k] for k in ("id", "tipo", "nome", "sobre", "conversa", "estado", "em")},
                "linhas": json.loads(r["linhas"]), "de": json.loads(r["de"])}  # fmt: skip

    def sugestoes(self) -> list[dict[str, Any]]:
        if not self.sugerir_ligado():
            return []
        return [self.sugestao(r["id"]) for r in
                self._q("SELECT id FROM sugestao WHERE estado=? ORDER BY em DESC LIMIT 20", (ABERTA,))]  # fmt: skip

    def guardar_sugestao(self, sid: str, *, nome: str | None = None, texto: str | None = None) -> dict[str, Any]:
        """O sim dele. ``nome`` e ``texto``: como ele deixou, se editou antes."""
        s = self.sugestao(sid)
        if s["estado"] == GUARDADA:
            raise ValueError("isto já está guardado")
        if s["tipo"] == "dado":
            r = self.guardar(s["sobre"], nome or s["nome"], texto or s["linhas"][0][1], de=s["de"])
        else:
            r = self.criar_nota(nome or s["nome"], texto or texto_da_nota(s["linhas"]), de=s["de"])
        self._x("UPDATE sugestao SET estado=? WHERE id=?", (GUARDADA, sid))
        return {"tipo": s["tipo"], **r}

    def marcar_sugestao(self, sid: str, estado: str) -> dict[str, Any]:
        self.sugestao(sid)
        self._x("UPDATE sugestao SET estado=? WHERE id=?", (estado, sid))
        return self.sugestao(sid)

    # --- esquecer ---------------------------------------------------------------------------------------
    def conversa_apagada(self, conversa: str) -> None:
        """O dado fica (ele guardou), sem apontar para uma conversa que não existe mais."""
        self._x("DELETE FROM uso_da_nota WHERE conversa=? AND arquivo=''", (conversa,))
        self._x("DELETE FROM sugestao WHERE conversa=? AND estado=?", (conversa, ABERTA))
