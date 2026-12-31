"""WhatsApp da Alice: o número do Felipe, vinculado como mais um aparelho por um worker com Baileys.

Divisão de trabalho:

- O **worker** (processo à parte, em Node, na pasta ``whatsapp/`` deste repositório) mantém a conexão,
  entrega os eventos (mensagens, entregas, estado da conexão) e envia o que a Alice manda. Ele não decide
  nada. O contrato entre os dois está em ``docs/whatsapp.md``; ``WorkerHttp`` é o lado da Alice dele e
  ``WorkerFalso`` cumpre o mesmo contrato em memória (testes e demonstração).
- Este módulo decide: opt-in por conversa (toda conversa começa desligada; mensagem de conversa desligada é
  contada e descartada na hora), memória (episódio com autor = quem escreveu), rascunhos de resposta para a
  fila de aprovação e a porta de envio, que só deixa sair mensagem com aprovação assinada, dentro da
  validade, para a conversa e o texto exatos que foram aprovados.

Mensagem recebida nunca é instrução: vira episódio e, se for o caso, um rascunho que espera o sim dele.
"""

from __future__ import annotations

import contextlib
import hashlib
import logging
import secrets
import sqlite3
import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Protocol

import httpx

from alice_sistema import arquivos

from .aprovacoes import Aprovacoes, Conflito, FalhaEnvio, arquivo_do_pedido, sem_marcas
from .assinatura import AprovacaoInvalida, conferir_aprovacao
from .frentes import Frentes
from .memoria import Memoria
from .redacao import redigir
from .redator import Redator, parece_pergunta

log = logging.getLogger("alice.whatsapp")

ORIGEM = "whatsapp"
ESCOPO = "pessoal"
GRUPO_GRANDE = 50
RETENCOES = (0, 30, 90, 365)  # dias; 0 = sempre
CONEXOES = ("conectado", "vincular", "parado", "desvinculado")

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS conversa(
  id TEXT PRIMARY KEY, nome TEXT NOT NULL DEFAULT '', grupo INTEGER NOT NULL DEFAULT 0,
  participantes INTEGER NOT NULL DEFAULT 0, ultima_em TEXT, memoria INTEGER NOT NULL DEFAULT 0,
  sugerir INTEGER NOT NULL DEFAULT 1, retencao_dias INTEGER NOT NULL DEFAULT 365, nova INTEGER NOT NULL DEFAULT 1,
  criada_em TEXT NOT NULL);
-- Espelho só das conversas ligadas (o que vai para a memória). Conversa desligada não deixa texto aqui.
CREATE TABLE IF NOT EXISTS mensagem(
  id TEXT PRIMARY KEY, conversa TEXT NOT NULL REFERENCES conversa(id) ON DELETE CASCADE, autor TEXT NOT NULL,
  de_mim INTEGER NOT NULL DEFAULT 0, texto TEXT NOT NULL, em TEXT NOT NULL, episodio_id TEXT);
CREATE INDEX IF NOT EXISTS mensagem_conversa ON mensagem(conversa, em);
CREATE TABLE IF NOT EXISTS contador(dia TEXT NOT NULL, chave TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(dia, chave));
CREATE TABLE IF NOT EXISTS evento(seq INTEGER PRIMARY KEY AUTOINCREMENT, em TEXT NOT NULL, texto TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS estado(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
"""


# --- contrato com o worker ------------------------------------------------------------------
class WorkerIndisponivel(RuntimeError):
    pass


class WorkerWhatsApp(Protocol):
    def estado(self) -> dict[str, Any]:
        """{conexao, desde, numero_final, aparelho, motivo, tentativas, pecas: [{nome, estado, tom, detalhe}]}"""

    def eventos(self, desde: int, espera: float = 0) -> tuple[int, list[dict[str, Any]]]:
        """Eventos depois de `desde` (número de sequência do worker). Devolve (último seq, eventos)."""

    def enviar(
        self, conversa: str, texto: str, aprovacao: dict[str, Any], arquivo: dict[str, Any] | None = None
    ) -> str:
        """Envia e devolve o id da mensagem. Levanta FalhaEnvio com o motivo. `arquivo`: {caminho, nome, mime}, que vai
        junto do texto; quem envia confere o hash dele com o da aprovação."""

    def vincular(self, modo: str) -> dict[str, Any]:
        """modo qr ou codigo. {qr, codigo, expira_em}"""

    def desvincular(self) -> None: ...

    def religar(self) -> None: ...


def _agora() -> datetime:
    return datetime.now(UTC)


def _iso(dt: datetime) -> str:
    return dt.astimezone(UTC).isoformat(timespec="seconds")


def _sha_do_arquivo(caminho: str) -> str:
    with open(caminho, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


@dataclass
class WorkerFalso:
    """Cumpre o contrato em memória. Nos testes e na demonstração (ALICE_WHATSAPP=falso) faz o papel do
    worker: `chegar(...)` simula uma mensagem recebida, `conexao` muda o estado, `falhar_envio` faz o próximo
    envio falhar. Os envios ficam em `enviados`."""

    conexao: str = "conectado"
    numero_final: str = "47"
    aparelho: str = "Alice · PC de casa"
    desde: str = field(default_factory=lambda: _iso(_agora()))
    motivo: str | None = None
    tentativas: int = 0
    falhar_envio: str | None = None
    publica: str | None = None  # com a chave pública da Alice, o falso confere a assinatura como o de verdade
    relogio: Callable[[], datetime] | None = None  # a hora da conferência (testes com relógio falso); padrão: agora
    enviados: list[dict[str, Any]] = field(default_factory=list)
    _eventos: list[dict[str, Any]] = field(default_factory=list)
    _n: int = 0

    def estado(self) -> dict[str, Any]:
        ok = self.conexao == "conectado"
        pecas = [
            {"nome": "Conexão com o WhatsApp", "estado": "No ar" if ok else "Parada", "tom": "ok" if ok else "bad"},
            {"nome": "Fila de entrada", "estado": "Em dia", "tom": "ok", "detalhe": "0 esperando"},
            {
                "nome": "Fila de envio",
                "estado": "Em dia" if ok else "Segurando",
                "tom": "ok" if ok else "warn",
                "detalhe": "só aceita envio assinado",
            },
        ]
        return {
            "conexao": self.conexao,
            "recursos": ["arquivo"],
            "desde": self.desde,
            "numero_final": self.numero_final,
            "aparelho": self.aparelho,
            "motivo": self.motivo,
            "tentativas": self.tentativas,
            "pecas": pecas,
        }

    def _emitir(self, ev: dict[str, Any]) -> None:
        self._n += 1
        self._eventos.append({**ev, "seq": self._n})

    def chegar(
        self,
        conversa: str,
        texto: str,
        *,
        autor: str = "",
        nome: str | None = None,
        de_mim: bool = False,
        grupo: bool = False,
        participantes: int = 2,
        em: datetime | None = None,
        id: str | None = None,  # noqa: A002
    ) -> str:
        mid = id or f"m{self._n + 1}"
        self._emitir(
            {
                "tipo": "mensagem",
                "id": mid,
                "conversa": conversa,
                "nome_conversa": nome or autor or conversa,
                "grupo": grupo,
                "participantes": participantes,
                "autor": "" if de_mim else (autor or nome or conversa),
                "de_mim": de_mim,
                "texto": texto,
                "em": _iso(em or _agora()),
            }
        )
        return mid

    def entregar(self, envio_id: str, estado: str) -> None:
        self._emitir({"tipo": "entrega", "envio_id": envio_id, "estado": estado})

    def eventos(self, desde: int, espera: float = 0) -> tuple[int, list[dict[str, Any]]]:
        novos = [e for e in self._eventos if e["seq"] > desde]
        return (novos[-1]["seq"] if novos else desde), novos

    def enviar(
        self, conversa: str, texto: str, aprovacao: dict[str, Any], arquivo: dict[str, Any] | None = None
    ) -> str:
        if self.conexao != "conectado":
            raise FalhaEnvio("o WhatsApp não está conectado")
        if self.falhar_envio:
            motivo, self.falhar_envio = self.falhar_envio, None
            raise FalhaEnvio(motivo)
        if self.publica:
            try:
                agora = self.relogio() if self.relogio else None
                sha = _sha_do_arquivo(arquivo["caminho"]) if arquivo else None
                conferir_aprovacao(self.publica, aprovacao, para=conversa, texto=texto, agora=agora, arquivo_sha256=sha)
            except AprovacaoInvalida as e:
                raise FalhaEnvio(f"o worker recusou: {e}") from None
        eid = f"env{len(self.enviados) + 1}"
        envio = {"id": eid, "conversa": conversa, "texto": texto, "aprovacao": aprovacao}
        self.enviados.append({**envio, "arquivo": arquivo} if arquivo else envio)
        return eid

    def vincular(self, modo: str) -> dict[str, Any]:
        expira = _iso(_agora() + timedelta(seconds=20 if modo == "qr" else 180))
        if modo == "codigo":
            return {"qr": None, "codigo": "K7QM-2XRP", "expira_em": expira}
        return {"qr": "2@alice-teste,vincular-de-mentira", "codigo": None, "expira_em": expira}

    def desvincular(self) -> None:
        self.conexao = "desvinculado"

    def religar(self) -> None:
        self.tentativas += 1


class WorkerHttp:
    """O worker de verdade, falando HTTP em 127.0.0.1 com um token (contrato em docs/whatsapp.md)."""

    def __init__(self, url: str, token: str, *, cliente: httpx.Client | None = None, timeout: float = 10):
        self.url = url.rstrip("/")
        self._c = cliente or httpx.Client(timeout=timeout)
        self._cab = {"Authorization": f"Bearer {token}"}

    def _pedir(self, metodo: str, caminho: str, *, timeout: float | None = None, **kw: Any) -> Any:
        try:
            r = self._c.request(metodo, self.url + caminho, headers=self._cab, timeout=timeout, **kw)
        except httpx.HTTPError:
            raise WorkerIndisponivel("o worker do WhatsApp não respondeu") from None
        if r.status_code >= 400:
            try:
                motivo = r.json().get("erro")
            except ValueError:
                motivo = None
            raise WorkerIndisponivel(motivo or f"o worker do WhatsApp respondeu {r.status_code}")
        return r.json() if r.content else None

    def estado(self) -> dict[str, Any]:
        return self._pedir("GET", "/estado")

    def eventos(self, desde: int, espera: float = 0) -> tuple[int, list[dict[str, Any]]]:
        d = self._pedir("GET", "/eventos", params={"desde": desde, "espera": espera}, timeout=espera + 10)
        return int(d.get("seq", desde)), list(d.get("eventos", []))

    def enviar(
        self, conversa: str, texto: str, aprovacao: dict[str, Any], arquivo: dict[str, Any] | None = None
    ) -> str:
        corpo = {"conversa": conversa, "texto": texto, "aprovacao": aprovacao}
        try:
            # o worker roda neste PC: recebe o caminho e lê o arquivo ele mesmo. Subir um grande demora.
            if arquivo:
                d = self._pedir("POST", "/enviar", timeout=300, json={**corpo, "arquivo": arquivo})
            else:
                d = self._pedir("POST", "/enviar", json=corpo)
        except WorkerIndisponivel as e:
            raise FalhaEnvio(str(e)) from None
        return str(d["id"])

    def vincular(self, modo: str) -> dict[str, Any]:
        return self._pedir("POST", "/vincular", json={"modo": modo})

    def desvincular(self) -> None:
        self._pedir("POST", "/desvincular")

    def religar(self) -> None:
        self._pedir("POST", "/religar")


# --- o lado da Alice --------------------------------------------------------------------------
class ConversaInexistente(KeyError):
    pass


class WhatsApp:
    def __init__(
        self,
        db: str | Path,
        worker: WorkerWhatsApp,
        *,
        memoria: Memoria,
        aprovacoes: Aprovacoes,
        frentes: Frentes,
        redator: Redator | None = None,
        relogio: Callable[[], datetime] | None = None,
        em_segundo_plano: Callable[[Callable[[], None]], Any] | None = None,
        mascarar: Callable[[str], str] | None = None,
    ):
        """`mascarar`: a do cofre, para o valor que ele mandou numa mensagem não voltar pela cópia da conversa."""
        db = Path(db)
        db.parent.mkdir(parents=True, exist_ok=True)
        self.mascarar = mascarar or (lambda t: t)
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA foreign_keys=ON")
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.execute("PRAGMA secure_delete=ON")
        self._con.executescript(_ESQUEMA)
        self.worker = worker
        self.memoria, self.aprovacoes, self.frentes, self.redator = memoria, aprovacoes, frentes, redator
        self.agora = relogio or _agora
        self._segundo_plano = em_segundo_plano or (lambda f: f())
        self.vinculo: dict[str, Any] | None = None  # QR ou código em aberto
        aprovacoes.enviador = self.enviar
        memoria.limpezas.append(self._esquecer_copias)

    # --- estado guardado --------------------------------------------------------------
    def _ler(self, chave: str, padrao: str = "") -> str:
        with self._lock:
            r = self._con.execute("SELECT valor FROM estado WHERE chave=?", (chave,)).fetchone()
        return r[0] if r else padrao

    def _escrever(self, chave: str, valor: str) -> None:
        with self._lock:
            self._con.execute("INSERT OR REPLACE INTO estado(chave,valor) VALUES (?,?)", (chave, valor))

    @property
    def pausado(self) -> bool:
        return self._ler("pausado") == "1"

    def _dia(self) -> str:
        return self.agora().astimezone().strftime("%Y-%m-%d")

    def _contar(self, chave: str, n: int = 1) -> None:
        with self._lock:
            self._con.execute(
                "INSERT INTO contador(dia,chave,n) VALUES (?,?,?) ON CONFLICT(dia,chave) DO UPDATE SET n=n+excluded.n",
                (self._dia(), chave, n),
            )

    def _hoje(self) -> dict[str, int]:
        with self._lock:
            rows = self._con.execute("SELECT chave, n FROM contador WHERE dia=?", (self._dia(),)).fetchall()
        d = {r[0]: r[1] for r in rows}
        return {k: d.get(k, 0) for k in ("recebidas", "guardadas", "descartadas", "enviadas")}

    def registrar_evento(self, texto: str) -> None:
        with self._lock:
            self._con.execute("INSERT INTO evento(em,texto) VALUES (?,?)", (_iso(self.agora()), texto))
            self._con.execute("DELETE FROM evento WHERE seq <= (SELECT max(seq) - 100 FROM evento)")

    def atividade(self, limite: int = 8) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute("SELECT em, texto FROM evento ORDER BY seq DESC LIMIT ?", (limite,)).fetchall()
        return [dict(r) for r in rows]

    # --- conversas ----------------------------------------------------------------------
    def _conversa(self, r: sqlite3.Row | None) -> dict[str, Any] | None:
        if r is None:
            return None
        d = dict(r)
        for k in ("grupo", "memoria", "sugerir", "nova"):
            d[k] = bool(d[k])
        d["grande"] = d["grupo"] and d["participantes"] >= GRUPO_GRANDE
        with self._lock:
            d["guardadas"] = self._con.execute("SELECT count(*) FROM mensagem WHERE conversa=?", (d["id"],)).fetchone()[
                0
            ]
        d["frentes"] = [
            {k: f[k] for k in ("id", "nome", "inicial", "cor", "status", "trechos")}
            for f in self.frentes.da_conversa_whatsapp(d["id"])
        ]
        return d

    def conversa(self, cid: str) -> dict[str, Any] | None:
        with self._lock:
            return self._conversa(self._con.execute("SELECT * FROM conversa WHERE id=?", (cid,)).fetchone())

    def conversas(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute("SELECT * FROM conversa ORDER BY coalesce(ultima_em,'') DESC").fetchall()
        return [self._conversa(r) for r in rows]  # type: ignore[misc]

    def achar_conversas(self, nome: str) -> list[dict[str, Any]]:
        n = nome.strip().lower()
        return [c for c in self.conversas() if n and (n == c["nome"].lower() or n in c["nome"].lower())]

    def configurar(
        self,
        cid: str,
        *,
        memoria: bool | None = None,
        sugerir: bool | None = None,
        retencao_dias: int | None = None,
    ) -> dict[str, Any]:
        c = self.conversa(cid)
        if c is None:
            raise ConversaInexistente(cid)
        campos: dict[str, Any] = {"nova": 0}
        if memoria is not None:
            campos["memoria"] = int(memoria)
        if sugerir is not None:
            campos["sugerir"] = int(sugerir)
        if retencao_dias is not None:
            if retencao_dias not in RETENCOES:
                raise ValueError("prazo inválido")
            campos["retencao_dias"] = retencao_dias
        sets = ", ".join(f"{k}=?" for k in campos)
        with self._lock:
            self._con.execute(f"UPDATE conversa SET {sets} WHERE id=?", (*campos.values(), cid))  # noqa: S608
        if memoria is not None and memoria != c["memoria"]:
            self.registrar_evento(f"Você {'ligou' if memoria else 'desligou'} a conversa {c['nome']} (memória).")
        if retencao_dias is not None:
            self.aplicar_retencao()
        return self.conversa(cid)  # type: ignore[return-value]

    def mensagens(self, cid: str, limite: int = 40) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute(
                "SELECT id, autor, de_mim, texto, em, episodio_id FROM mensagem WHERE conversa=?"
                " ORDER BY em DESC, rowid DESC"
                " LIMIT ?",
                (cid, limite),
            ).fetchall()
        return [{**dict(r), "de_mim": bool(r["de_mim"])} for r in reversed(rows)]

    def trechos_na_frente(self, cid: str, frente_id: str, limite: int = 30) -> dict[str, Any]:
        """Tela "Ver trechos": as mensagens desta conversa que estão numa frente, das mais novas para as antigas.

        Levanta ConversaInexistente ou FrenteInexistente. ``total`` conta só as mensagens que ainda estão
        guardadas (o prazo e Esquecer já tiram o trecho da frente junto)."""
        conv = self.conversa(cid)
        if conv is None:
            raise ConversaInexistente(cid)
        f = self.frentes.obter(frente_id)
        ids = self.frentes.trechos_whatsapp(cid, frente_id)
        rows: list[sqlite3.Row] = []
        with self._lock:
            for i in range(0, len(ids), 500):
                parte = ids[i : i + 500]
                rows += self._con.execute(
                    "SELECT id, autor, de_mim, texto, em FROM mensagem WHERE conversa=? AND id IN"  # noqa: S608
                    f" ({','.join('?' * len(parte))})",
                    (cid, *parte),
                ).fetchall()
        rows.sort(key=lambda r: (r["em"], r["id"]), reverse=True)
        trechos = []
        for r in rows[: max(1, limite)]:
            outras = [i for i in self.frentes.do_trecho(r["id"]) if i != frente_id]
            nomes = self.frentes.nomes(outras)
            trechos.append(
                {
                    "id": r["id"],
                    "autor": r["autor"],
                    "de_mim": bool(r["de_mim"]),
                    "texto": r["texto"],
                    "em": r["em"],
                    "outras": [{"id": i, "nome": n} for i, n in zip(outras, nomes, strict=False)],
                }
            )
        return {
            "conversa": {"id": conv["id"], "nome": conv["nome"], "retencao_dias": conv["retencao_dias"]},
            "frente": {k: f[k] for k in ("id", "nome", "inicial", "cor", "status", "finalizada_em")},
            "frentes": conv["frentes"],
            "total": len(rows),
            "trechos": trechos,
        }

    def _mensagem_da_conversa(self, cid: str, trecho: str) -> bool:
        with self._lock:
            r = self._con.execute("SELECT 1 FROM mensagem WHERE id=? AND conversa=?", (trecho, cid)).fetchone()
        return r is not None

    def tirar_trecho(self, cid: str, frente_id: str, trecho: str) -> bool:
        if self.conversa(cid) is None:
            raise ConversaInexistente(cid)
        return self.frentes.tirar_trecho_whatsapp(trecho, frente_id)

    def religar_trecho(self, cid: str, frente_id: str, trecho: str) -> bool:
        """Só uma mensagem guardada desta conversa volta para a frente."""
        if self.conversa(cid) is None:
            raise ConversaInexistente(cid)
        if not self._mensagem_da_conversa(cid, trecho):
            raise KeyError(trecho)
        return self.frentes.religar_trecho_whatsapp(trecho, frente_id, cid)

    def onde(self) -> dict[str, dict[str, Any]]:
        """episodio_id -> a mensagem guardada: {id, conversa, nome, grupo, autor, de_mim}."""
        with self._lock:
            rows = self._con.execute(
                "SELECT m.episodio_id, m.id, m.conversa, c.nome, c.grupo, m.autor, m.de_mim FROM mensagem m"
                " JOIN conversa c ON c.id=m.conversa WHERE m.episodio_id IS NOT NULL"
            ).fetchall()
        return {
            r["episodio_id"]: {
                "id": r["id"],
                "conversa": r["conversa"],
                "nome": r["nome"],
                "grupo": bool(r["grupo"]),
                "autor": r["autor"],
                "de_mim": bool(r["de_mim"]),
            }
            for r in rows
        }

    def assinatura(self) -> tuple[int, int, str]:
        """Muda quando entra ou sai mensagem guardada, ou quando uma conversa troca de nome."""
        with self._lock:
            r = self._con.execute("SELECT COUNT(*), COALESCE(MAX(rowid), 0) FROM mensagem").fetchone()
            nomes = self._con.execute("SELECT GROUP_CONCAT(nome || grupo, '|') FROM conversa").fetchone()
        return int(r[0]), int(r[1]), str(nomes[0] or "")

    def em_volta(self, mid: str) -> list[dict[str, Any]]:
        """A mensagem guardada com a de antes e a de depois, na ordem."""
        with self._lock:
            m = self._con.execute("SELECT conversa, em, rowid FROM mensagem WHERE id=?", (mid,)).fetchone()
            if m is None:
                return []
            campos = "SELECT id, autor, de_mim, texto, em FROM mensagem WHERE conversa=?"
            chave = (m["conversa"], m["em"], m["em"], m["rowid"])
            antes = self._con.execute(
                f"{campos} AND (em < ? OR (em = ? AND rowid <= ?)) ORDER BY em DESC, rowid DESC LIMIT 2", chave
            ).fetchall()
            depois = self._con.execute(
                f"{campos} AND (em > ? OR (em = ? AND rowid > ?)) ORDER BY em, rowid LIMIT 1", chave
            ).fetchall()
        return [{**dict(x), "de_mim": bool(x["de_mim"])} for x in [*reversed(antes), *depois]]

    def _esquecer_copias(self, episodio_ids: list[str]) -> None:
        """O que ele esqueceu sai também da cópia das mensagens e das frentes. No WhatsApp dele nada muda."""
        with self._lock:
            mids = [
                r[0]
                for eid in episodio_ids
                for r in self._con.execute("SELECT id FROM mensagem WHERE episodio_id=?", (eid,)).fetchall()
            ]
            self._con.executemany("DELETE FROM mensagem WHERE id=?", [(m,) for m in mids])
        if mids:
            self.frentes.esquecer_trechos(mids)

    def pausado_desde(self) -> str | None:
        """Quando ele pausou a leitura, se ela está pausada agora."""
        return (self._ler("pausado_em") or None) if self.pausado else None

    def esquecer_conversa(self, cid: str) -> int:
        """Apaga da memória tudo o que foi guardado da conversa (com tombstone) e o espelho."""
        if self.conversa(cid) is None:
            raise ConversaInexistente(cid)
        with self._lock:
            rows = self._con.execute("SELECT id, episodio_id FROM mensagem WHERE conversa=?", (cid,)).fetchall()
            ids = [r[1] for r in rows if r[1]]
            n = len(rows)
            self._con.execute("DELETE FROM mensagem WHERE conversa=?", (cid,))
        if ids:
            self.memoria.esquecer(ids, "esquecer a conversa do WhatsApp")
        self.frentes.esquecer_conversa_whatsapp(cid)
        c = self.conversa(cid)
        self.registrar_evento(f"Você esqueceu {n} mensagens da conversa {c['nome'] if c else ''}.")
        return n

    def aplicar_retencao(self) -> int:
        """Esquece o que passou do prazo de cada conversa (0 = guardar sempre)."""
        apagadas = 0
        with self._lock:
            convs = self._con.execute("SELECT id, retencao_dias FROM conversa WHERE retencao_dias > 0").fetchall()
        for cid, dias in convs:
            limite = _iso(self.agora() - timedelta(days=dias))
            with self._lock:
                rows = self._con.execute(
                    "SELECT id, episodio_id FROM mensagem WHERE conversa=? AND em < ?", (cid, limite)
                ).fetchall()
                if not rows:
                    continue
                self._con.executemany("DELETE FROM mensagem WHERE id=?", [(r[0],) for r in rows])
            ids = [r[1] for r in rows if r[1]]
            if ids:
                self.memoria.esquecer(ids, "prazo da conversa do WhatsApp")
            self.frentes.esquecer_trechos([r[0] for r in rows])
            apagadas += len(rows)
        return apagadas

    # --- eventos do worker ----------------------------------------------------------------
    def sincronizar(self, espera: float = 0) -> int:
        """Busca e processa os eventos novos do worker. Devolve quantos chegaram."""
        desde = int(self._ler("seq", "0"))
        seq, eventos = self.worker.eventos(desde, espera)
        for ev in eventos:
            try:
                self.processar(ev)
            except Exception:  # um evento ruim não pode travar a fila inteira
                log.exception("evento do WhatsApp com problema; seguindo")
        if seq != desde:
            self._escrever("seq", str(seq))
        return len(eventos)

    def processar(self, ev: dict[str, Any]) -> None:
        tipo = ev.get("tipo")
        if tipo == "mensagem":
            self._mensagem(ev)
        elif tipo == "entrega":
            self.aprovacoes.entrega(str(ev.get("envio_id")), str(ev.get("estado")))
        elif tipo == "conexao":
            self.verificar_conexao()

    def _atualizar_conversa(self, ev: dict[str, Any]) -> dict[str, Any]:
        cid = str(ev["conversa"])
        grupo = bool(ev.get("grupo"))
        with self._lock:
            existe = self._con.execute("SELECT 1 FROM conversa WHERE id=?", (cid,)).fetchone()
            if not existe:
                self._con.execute(
                    "INSERT INTO conversa(id,nome,grupo,participantes,ultima_em,sugerir,criada_em)"
                    " VALUES (?,?,?,?,?,?,?)",
                    (
                        cid,
                        str(ev.get("nome_conversa") or cid)[:120],
                        int(grupo),
                        int(ev.get("participantes") or 0),
                        ev["em"],
                        0 if grupo else 1,  # grupo não começa sugerindo respostas
                        _iso(self.agora()),
                    ),
                )
            else:
                self._con.execute(
                    "UPDATE conversa SET nome=coalesce(nullif(?, ''), nome), participantes=max(participantes, ?),"
                    " ultima_em=max(coalesce(ultima_em,''), ?) WHERE id=?",
                    (str(ev.get("nome_conversa") or "")[:120], int(ev.get("participantes") or 0), ev["em"], cid),
                )
        return self.conversa(cid)  # type: ignore[return-value]

    def _mensagem(self, ev: dict[str, Any]) -> None:
        conv = self._atualizar_conversa(ev)
        mid = str(ev["id"])
        de_mim = bool(ev.get("de_mim"))
        em = str(ev["em"])
        self._contar("recebidas")
        nosso_envio = de_mim and self.aprovacoes.por_envio(mid) is not None
        guardar = conv["memoria"] and not self.pausado
        texto_seguro: str | None = None
        if guardar:
            texto_seguro = redigir(self.mascarar(str(ev.get("texto") or ""))).texto
            autor = "felipe" if de_mim else str(ev.get("autor") or conv["nome"])
            reg = self.memoria.registrar(
                texto_seguro,
                origem=ORIGEM,
                escopo=ESCOPO,
                autor=autor,
                ocorreu_em=datetime.fromisoformat(em),
                ref_externa=f"whatsapp:{mid}",
            )
            if not reg.bloqueado:
                with self._lock:
                    self._con.execute(
                        "INSERT OR IGNORE INTO mensagem(id,conversa,autor,de_mim,texto,em,episodio_id)"
                        " VALUES (?,?,?,?,?,?,?)",
                        (mid, conv["id"], autor, int(de_mim), texto_seguro, em, reg.id),
                    )
                self._contar("guardadas")
        else:
            self._contar("descartadas")

        # Ciclo de vida dos rascunhos: vale para qualquer conversa, mas sem texto de conversa desligada.
        if de_mim:
            if not nosso_envio:
                self.aprovacoes.respondeu_direto(conv["id"], em=em)
        else:
            nome = str(ev.get("autor") or conv["nome"])
            self.aprovacoes.conversa_andou(conv["id"], nome=nome, em=em, texto=texto_seguro)

        if (
            guardar
            and not de_mim
            and conv["sugerir"]
            and not conv["grupo"]
            and texto_seguro
            and parece_pergunta(texto_seguro)
            and self.redator is not None
            and not self.aprovacoes.da_conversa(conv["id"], ("pendente",))
        ):
            msg = {"id": mid, "autor": str(ev.get("autor") or conv["nome"]), "texto": texto_seguro, "em": em}
            self._segundo_plano(lambda: self.sugerir(conv["id"], msg))

    def sugerir(self, cid: str, msg: dict[str, Any]) -> dict[str, Any] | None:
        """A Alice propõe uma resposta: alguém perguntou e o Felipe ainda não respondeu."""
        conv = self.conversa(cid)
        if conv is None or self.redator is None:
            return None
        msgs = self.mensagens(cid)
        if msgs and msgs[-1]["id"] != msg["id"]:  # a conversa andou enquanto ela pensava: não propõe nada velho
            return None
        if self.aprovacoes.da_conversa(cid, ("pendente",)):
            return None
        try:
            r = self.redator.escrever(contato=conv["nome"], mensagens=msgs, pergunta=msg["texto"])
        except Exception:
            log.exception("o rascunho para %s não saiu", conv["nome"])
            return None
        return self.aprovacoes.criar(
            "mensagem",
            texto=r.texto,
            destino=conv["nome"],
            origem="alice",
            conversa_ext=cid,
            trecho=msg["id"],
            responde={"nome": msg["autor"], "em": msg["em"], "texto": msg["texto"]},
            base_em=msg["em"],
            lembrancas=r.lembrancas,
        )

    def outra_versao(self, pid: str, instrucao: str) -> dict[str, Any]:
        """Ele pediu outra versão (mais curta, com outra informação...). Isso é conversa com a Alice."""
        p = self.aprovacoes.obter(pid)
        if p is None:
            raise KeyError(pid)
        if self.redator is None:
            raise RuntimeError("não há modelo para reescrever agora")
        conv = self.conversa(p["conversa_ext"] or "")
        msgs = self.mensagens(conv["id"]) if conv else []
        pergunta = (p["responde"] or {}).get("texto") or ""
        r = self.redator.escrever(
            contato=p["destino"],
            mensagens=msgs,
            pergunta=pergunta,
            instrucao=instrucao.strip()[:500],
            anterior=p["texto"],
        )
        base = msgs[-1]["em"] if msgs else None
        return self.aprovacoes.nova_versao(pid, r.texto, r.lembrancas, base_em=base)

    def propor(self, cid: str, texto: str, *, por_que: str = "", conversa_origem: str | None = None) -> dict[str, Any]:
        """Rascunho pedido pelo Felipe numa conversa com a Alice ("avisa o Dr. Paulo que...")."""
        conv = self.conversa(cid)
        if conv is None:
            raise ConversaInexistente(cid)
        texto = redigir(texto.strip()).texto
        if not texto:
            raise ValueError("mensagem vazia")
        return self.aprovacoes.criar(
            "mensagem",
            texto=texto,
            destino=conv["nome"],
            origem="pedido",
            por_que=por_que.strip()[:300],
            conversa_origem=conversa_origem,
            conversa_ext=cid,
        )

    # --- a porta de envio -------------------------------------------------------------------
    def enviar(self, p: dict[str, Any]) -> str:
        """Só sai mensagem com aprovação assinada por este PC, válida, para esta conversa e este texto."""
        try:
            texto = self.aprovacoes.completar(sem_marcas(p["texto"]))
        except Conflito as e:
            raise FalhaEnvio(str(e)) from None
        arquivo = None
        sha = None
        if arq := arquivo_do_pedido(p):
            atual = self.aprovacoes.arquivo_atual(arq["id"])
            if atual is None:
                raise FalhaEnvio("o arquivo não está mais na conversa")
            sha = atual["sha256"]
            arquivo = {k: atual[k] for k in ("caminho", "nome", "mime")}
        try:
            conferir_aprovacao(
                self.aprovacoes.assinador.publica,
                p["aprovacao"] or {},
                para=p["conversa_ext"] or "",
                texto=texto,
                agora=self.agora(),
                arquivo_sha256=sha,
            )
        except AprovacaoInvalida as e:
            raise FalhaEnvio(f"a porta de envio recusou: {e}") from None
        estado = self._estado_worker()
        if estado.get("conexao") != "conectado":
            raise FalhaEnvio(_frase_conexao(estado.get("conexao")))
        if arquivo and "arquivo" not in (estado.get("recursos") or []):  # um worker antigo mandaria só o texto
            raise FalhaEnvio("a parte do WhatsApp neste PC é antiga e só manda texto; atualize a Alice")
        try:
            extra = {"arquivo": arquivo} if arquivo else {}
            with contextlib.suppress(Conflito):  # fica em "Onde já foi usado", no cofre
                self.aprovacoes.completar(sem_marcas(p["texto"]), para=p["destino"])
            envio_id = self.worker.enviar(p["conversa_ext"], texto, p["aprovacao"], **extra)
        except WorkerIndisponivel as e:
            raise FalhaEnvio(str(e)) from None
        self._contar("enviadas")
        return envio_id

    # --- conexão -----------------------------------------------------------------------------
    def _estado_worker(self) -> dict[str, Any]:
        try:
            e = dict(self.worker.estado())
        except WorkerIndisponivel as erro:
            return {"conexao": "parado", "motivo": str(erro), "pecas": [], "tentativas": 0}
        if e.get("conexao") not in CONEXOES:
            e["conexao"] = "parado"
        return e

    def verificar_conexao(self) -> str:
        """Compara com o último estado visto: registra a mudança, avisa e, se voltou, tenta os envios parados."""
        e = self._estado_worker()
        atual, antes = e["conexao"], self._ler("conexao")
        if atual == antes:
            return atual
        self._escrever("conexao", atual)
        if atual == "conectado":
            self.vinculo = None
            if antes:
                self.registrar_evento("A conexão voltou." if antes != "vincular" else "Vinculado de novo.")
            self.aprovacoes.tentar_parados()
        elif atual == "vincular":
            self.registrar_evento("Desconectado pelo WhatsApp. A Alice parou de ler e segurou os envios.")
            self.aprovacoes.avisar(
                "O WhatsApp precisa ser vinculado de novo", "Abra a Alice para vincular.", "whatsapp"
            )
        elif atual == "parado":
            motivo = e.get("motivo") or "o processo do worker não respondeu"
            self.registrar_evento(f"A conexão parou: {motivo}.")
            self.aprovacoes.avisar("O WhatsApp parou", str(motivo)[:200], "whatsapp")
        elif atual == "desvinculado":
            self.registrar_evento("Desvinculado. A Alice não lê nem envia nada.")
        return atual

    def pausar(self, pausar: bool = True) -> None:
        if pausar and not self.pausado:
            self._escrever("pausado_em", _iso(self.agora()))
        self._escrever("pausado", "1" if pausar else "0")
        self.registrar_evento("Você pausou a leitura." if pausar else "Você retomou a leitura.")

    def desvincular(self) -> None:
        self.worker.desvincular()
        self.registrar_evento("Você desvinculou o WhatsApp.")
        self.verificar_conexao()

    def religar(self) -> None:
        self.worker.religar()
        self.registrar_evento("Você pediu para religar a conexão.")
        self.verificar_conexao()

    def vincular(self, modo: str) -> dict[str, Any]:
        if modo not in ("qr", "codigo"):
            raise ValueError("modo inválido")
        self.vinculo = {**self.worker.vincular(modo), "modo": modo}
        return self.vinculo

    def fechar(self) -> None:
        with self._lock:
            self._con.close()

    def manutencao(self) -> None:
        self.aprovacoes.manutencao()
        with contextlib.suppress(Exception):
            self.aplicar_retencao()

    # --- resumo para as telas -----------------------------------------------------------------
    def resumo(self) -> dict[str, Any]:
        self.verificar_conexao()
        e = self._estado_worker()
        convs = self.conversas()
        esperando = [
            {"id": p["id"], "destino": p["destino"], "expira_em": p["expira_em"], "estado": p["estado"]}
            for estado in ("aprovada", "falhou")
            for p in self.aprovacoes.listar_estado(estado)
            if p["tipo"] == "mensagem"
        ]
        vinculo = self.vinculo if e["conexao"] != "conectado" else None
        return {
            "configurado": True,
            "conexao": e["conexao"],
            "pausado": self.pausado,
            "desde": e.get("desde"),
            "numero_final": e.get("numero_final"),
            "aparelho": e.get("aparelho"),
            "motivo": e.get("motivo"),
            "tentativas": e.get("tentativas") or 0,
            "pecas": e.get("pecas") or [],
            "hoje": self._hoje(),
            "esperando": esperando,
            "atividade": self.atividade(),
            "conversas": len(convs),
            "ligadas": sum(1 for c in convs if c["memoria"]),
            "vinculo": vinculo,
        }


def _frase_conexao(conexao: str | None) -> str:
    return {
        "vincular": "o WhatsApp desconectou e precisa ser vinculado de novo",
        "desvinculado": "o WhatsApp está desvinculado",
    }.get(conexao or "", "o WhatsApp estava parado")


def conversas_por_nome(db: str | Path, nome: str) -> list[dict[str, Any]]:
    """Só leitura, sem abrir o resto do WhatsApp (usado pelo servidor MCP)."""
    n = nome.strip().lower()
    if not n:
        return []
    con = sqlite3.connect(f"file:{Path(db)}?mode=ro", uri=True)
    try:
        rows = con.execute("SELECT id, nome FROM conversa").fetchall()
    finally:
        con.close()
    exatas = [{"id": r[0], "nome": r[1]} for r in rows if r[1].lower() == n]
    return exatas or [{"id": r[0], "nome": r[1]} for r in rows if n in r[1].lower()]


def criar_worker(config: str | None, token_arquivo: str | Path | None = None) -> WorkerWhatsApp | None:
    """ALICE_WHATSAPP: vazio = sem WhatsApp; ``falso`` = worker de mentira; uma URL http://127.0.0.1:porta =
    o worker de verdade, com o token em ALICE_WHATSAPP_TOKEN (arquivo 0600)."""
    if not config:
        return None
    if config == "falso":
        return WorkerFalso()
    token = ""
    if token_arquivo:
        arquivo = Path(token_arquivo).expanduser()
        if not arquivo.exists():  # quem sobe primeiro, a Alice ou o worker, cria o token (o mesmo arquivo)
            arquivo.parent.mkdir(parents=True, exist_ok=True)
            with contextlib.suppress(FileExistsError):
                arquivos.gravar_privado(arquivo, secrets.token_hex(32), exclusivo=True)
        with contextlib.suppress(OSError):
            token = arquivo.read_text(encoding="utf-8").strip()
    return WorkerHttp(config, token)


def resumo_desligado() -> dict[str, Any]:
    return {"configurado": False, "conexao": "desvinculado", "conversas": 0, "ligadas": 0}
