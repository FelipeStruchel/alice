"""Frentes: temas de trabalho que juntam chats, demandas, tarefas agendadas e relatórios.

Uma frente não é conector. Ela mostra como um tema está e recebe trabalho assíncrono: o Felipe deixa uma
demanda, a Alice trabalha em segundo plano e entrega um relatório de execução.

Regras que este módulo garante (design aprovado em 19/12/2026, "Alice: frentes"):

- A Alice só PROPÕE: demanda nova, frente nova e trecho em outra frente nascem como proposta e nada roda nem
  muda sem o sim dele (``aprovar_*``). Só o que ele mesmo pediu (na tela ou na conversa) começa direto.
- Pausada não recebe demandas novas nem roda tarefas agendadas; a demanda que já estava rodando termina e
  entrega o relatório.
- Finalizada fecha com relatório final revisado por ele, decide o destino de cada tarefa agendada aberta e
  revoga as liberações de segredo da frente. Nada é apagado nem escondido; dá para reabrir.
- O vínculo com chats é por trecho (episódio + mensagem): um chat pode alimentar várias frentes.

- Tarefa agendada só existe porque ele agendou (ou aceitou a sugestão que a trazia); o agendador
  (``alice.agendador``) só dispara essas, e a rodada é só de leitura.

Guarda tudo num SQLite próprio (``frentes.db``), como as conversas. A memória de longo prazo continua no log
(episódios); aqui ficam só os vínculos e o estado das frentes.
"""

from __future__ import annotations

import contextlib
import json
import re
import sqlite3
import threading
import unicodedata
import uuid
from collections.abc import Callable, Iterable
from datetime import UTC, datetime, tzinfo
from pathlib import Path
from typing import Any

from .agendador import (
    ATRASO_QUE_SE_DIZ,
    TOLERANCIA_RECORRENTE,
    QuandoInvalido,
    Regra,
    entender,
    fuso_padrao,
    iso,
    ocorrencias_vencidas,
    quando_curto,
)

STATUS = ("ativa", "pausada", "finalizada")
# As cinco cores do design (fundo e tinta); pausada e finalizada aparecem em cinza na lista.
CORES = ("laranja", "verde", "indigo", "azul", "rosa")

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS frente(
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, inicial TEXT NOT NULL, cor TEXT NOT NULL,
  para_que_serve TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'ativa'
    CHECK(status IN ('ativa','pausada','finalizada')),
  resumo TEXT NOT NULL DEFAULT '', resumo_em TEXT,
  criada_em TEXT NOT NULL, atualizada_em TEXT NOT NULL, pausada_em TEXT, finalizada_em TEXT,
  visita_em TEXT, visita_ev INTEGER NOT NULL DEFAULT 0, relatorio_final_id TEXT);

CREATE TABLE IF NOT EXISTS chat(
  frente_id TEXT NOT NULL REFERENCES frente(id) ON DELETE CASCADE, conversa_id TEXT NOT NULL,
  origem TEXT NOT NULL DEFAULT 'app', titulo TEXT NOT NULL DEFAULT '', ligado_em TEXT NOT NULL,
  PRIMARY KEY(frente_id, conversa_id));

CREATE TABLE IF NOT EXISTS trecho(
  frente_id TEXT NOT NULL REFERENCES frente(id) ON DELETE CASCADE, episodio_id TEXT NOT NULL,
  conversa_id TEXT, mensagem_id INTEGER, origem TEXT NOT NULL DEFAULT 'app', em TEXT NOT NULL,
  PRIMARY KEY(frente_id, episodio_id));
CREATE INDEX IF NOT EXISTS trecho_episodio ON trecho(episodio_id);
CREATE INDEX IF NOT EXISTS trecho_conversa ON trecho(conversa_id, mensagem_id);

CREATE TABLE IF NOT EXISTS demanda(
  id TEXT PRIMARY KEY, frente_id TEXT NOT NULL REFERENCES frente(id) ON DELETE CASCADE,
  texto TEXT NOT NULL, origem TEXT NOT NULL CHECK(origem IN ('voce','alice')),
  status TEXT NOT NULL CHECK(status IN ('proposta','na_fila','em_andamento','pergunta','concluida','parada',
                                        'recusada')),
  prazo TEXT NOT NULL DEFAULT 'sem', avisar INTEGER NOT NULL DEFAULT 1, motivo TEXT NOT NULL DEFAULT '',
  opcoes TEXT NOT NULL DEFAULT '[]', pergunta TEXT, respostas TEXT NOT NULL DEFAULT '[]',
  progresso TEXT NOT NULL DEFAULT '', conversa_id TEXT, mensagem_id INTEGER,
  criada_em TEXT NOT NULL, iniciada_em TEXT, concluida_em TEXT, relatorio_id TEXT);
CREATE INDEX IF NOT EXISTS demanda_frente ON demanda(frente_id, criada_em);

CREATE TABLE IF NOT EXISTS relatorio(
  id TEXT PRIMARY KEY, frente_id TEXT NOT NULL REFERENCES frente(id) ON DELETE CASCADE,
  demanda_id TEXT, tipo TEXT NOT NULL CHECK(tipo IN ('demanda','tarefa','final')),
  titulo TEXT NOT NULL, conteudo TEXT NOT NULL, criado_em TEXT NOT NULL, duracao_s INTEGER,
  lido INTEGER NOT NULL DEFAULT 0, arquivado INTEGER NOT NULL DEFAULT 0, substituido_por TEXT,
  ajuste TEXT, guardado_episodio TEXT);
CREATE INDEX IF NOT EXISTS relatorio_frente ON relatorio(frente_id, criado_em);

CREATE TABLE IF NOT EXISTS tarefa(
  id TEXT PRIMARY KEY, frente_id TEXT NOT NULL REFERENCES frente(id) ON DELETE CASCADE,
  titulo TEXT NOT NULL, quando TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ativa'
    CHECK(status IN ('ativa','cancelada')), criada_em TEXT NOT NULL);

-- Agendador: cada vez que uma tarefa vence vira uma rodada (aviso ao celular + trabalho só de leitura).
CREATE TABLE IF NOT EXISTS rodada(
  id TEXT PRIMARY KEY, tarefa_id TEXT NOT NULL REFERENCES tarefa(id) ON DELETE CASCADE,
  frente_id TEXT NOT NULL REFERENCES frente(id) ON DELETE CASCADE,
  previsto_em TEXT NOT NULL, disparada_em TEXT NOT NULL, atrasada INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'na_fila'
    CHECK(status IN ('na_fila','rodando','concluida','lembrete','falhou','parada')),
  aviso_titulo TEXT NOT NULL DEFAULT '', aviso_texto TEXT NOT NULL DEFAULT '', avisada_em TEXT,
  relatorio_id TEXT, motivo TEXT NOT NULL DEFAULT '', concluida_em TEXT);
CREATE INDEX IF NOT EXISTS rodada_status ON rodada(status, disparada_em);

CREATE TABLE IF NOT EXISTS evento(
  id INTEGER PRIMARY KEY AUTOINCREMENT, frente_id TEXT NOT NULL REFERENCES frente(id) ON DELETE CASCADE,
  texto TEXT NOT NULL, fonte TEXT NOT NULL DEFAULT '', em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS evento_frente ON evento(frente_id, em);

CREATE TABLE IF NOT EXISTS sugestao(
  id TEXT PRIMARY KEY, tipo TEXT NOT NULL CHECK(tipo IN ('criar_frente','mover_trecho')),
  dados TEXT NOT NULL, assunto TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente' CHECK(status IN ('pendente','aceita','recusada','adiada')),
  criada_em TEXT NOT NULL, resolvida_em TEXT);

CREATE TABLE IF NOT EXISTS nao_sugerir(assunto TEXT PRIMARY KEY, em TEXT NOT NULL);

-- WhatsApp (etapa 5): o trecho é uma mensagem do WhatsApp; fica à parte dos chats do app até a tela das
-- frentes mostrar conversas do WhatsApp (isso precisa de design próprio).
CREATE TABLE IF NOT EXISTS trecho_frente(
  trecho TEXT NOT NULL, frente_id TEXT NOT NULL REFERENCES frente(id) ON DELETE CASCADE,
  conversa TEXT NOT NULL, criado_em TEXT NOT NULL, PRIMARY KEY(trecho, frente_id));
CREATE INDEX IF NOT EXISTS trecho_frente_conversa ON trecho_frente(conversa);

CREATE TABLE IF NOT EXISTS concessao(
  frente_id TEXT NOT NULL REFERENCES frente(id) ON DELETE CASCADE, segredo TEXT NOT NULL,
  concedida_em TEXT NOT NULL, revogada_em TEXT, PRIMARY KEY(frente_id, segredo));
"""


def _das_hora(t: datetime, fuso: tzinfo | None) -> str:
    """ "das 19:00", "da 1:00", na hora de parede dele."""
    p = t.astimezone(fuso) if fuso is not None else t.astimezone()
    return f"{'da' if p.hour == 1 else 'das'} {p.hour}:{p.minute:02d}"


class FrenteInexistente(KeyError):
    pass


class Proibido(ValueError):
    """A ação não vale no estado atual (frente pausada, demanda já concluída...). Vira 409 na API."""


def _agora() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _id() -> str:
    return uuid.uuid4().hex[:16]


def sem_acento(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t.lower()) if unicodedata.category(c) != "Mn")


_PALAVRA = re.compile(r"[a-z0-9]{3,}")
_VAZIAS = set(
    "que com para por uma uns umas dos das nos nas num numa mais mas ate tem ter vai vou sao esta este essa esse "
    "isso aqui ali como quando onde qual quem foi ser ela ele eles elas voce meu minha seu sua nao sim tambem "
    "ja so depois antes hoje amanha ontem dia mes ano pra pro the and".split()
)


def palavras(texto: str) -> set[str]:
    """Palavras de conteúdo, sem acento, com radical curto (plural e gênero contam igual)."""
    out = set()
    for p in _PALAVRA.findall(sem_acento(texto)):
        if p in _VAZIAS:
            continue
        out.add(p[:6] if len(p) > 6 else p.rstrip("s"))
    return out


def inicial(nome: str) -> str:
    """Uma letra; duas quando o nome é uma sigla (IR, IPVA...)."""
    nome = nome.strip()
    if not nome:
        return "?"
    primeira = nome.split()[0]
    if len(primeira) >= 2 and primeira.isupper() and primeira.isalpha():
        return primeira[:2]
    return nome[0].upper()


def ler_json(texto: str) -> dict[str, Any] | None:
    """O último objeto JSON de um texto de modelo (com ou sem cerca de código)."""
    blocos = re.findall(r"```(?:json)?\s*(\{.*?\})\s*```", texto, flags=re.S)
    candidatos = blocos[::-1] or []
    if not candidatos:
        fim = texto.rfind("}")
        ini = texto.find("{")
        if ini != -1 and fim > ini:
            candidatos = [texto[ini : fim + 1]]
    for c in candidatos:
        try:
            v = json.loads(c)
        except json.JSONDecodeError:
            continue
        if isinstance(v, dict):
            return v
    return None


# "Deixa uma demanda no Natal: ideias de presente..." (pedido explícito dele, numa conversa)
_PEDIDO_DEMANDA = re.compile(
    r"^\s*(?:alice[,:]?\s*)?deix[ae]\s+(?:uma\s+)?demanda\s+(?:em|no|na|nos|nas|para\s+a?\s*frente)\s+"
    r"(?:a\s+frente\s+)?(?P<frente>[^:\n]{1,60}?)\s*[:\-–]\s*(?P<texto>.+)$",
    re.I | re.S,
)


def pedido_de_demanda(texto: str) -> tuple[str, str] | None:
    m = _PEDIDO_DEMANDA.match(texto)
    if not m:
        return None
    return m.group("frente").strip(), m.group("texto").strip()


class Frentes:
    """Guarda e regras das frentes. Thread-safe (um lock, como Conversas)."""

    def __init__(self, db: str | Path, *, relogio: Callable[[], str] = _agora, fuso: tzinfo | None | str = "sistema"):
        """`fuso`: o das tarefas agendadas. "sistema" = ``ALICE_FUSO`` ou o do computador."""
        db = Path(db)
        db.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA foreign_keys=ON")
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.executescript(_ESQUEMA)
        self._agora = relogio
        self.fuso: tzinfo | None = fuso_padrao() if fuso == "sistema" else fuso  # type: ignore[assignment]
        # O id que as frentes guardam é o do que foi dito primeiro; o núcleo diz qual é o de uma correção.
        self.raiz: Callable[[str], str] = lambda episodio_id: episodio_id
        self._ouvintes: list[Callable[[str, str], None]] = []
        self._ao_agendar: list[Callable[[], None]] = []
        self._ao_finalizar: list[Callable[[str], None]] = []
        self._migrar()

    def _migrar(self) -> None:
        """Colunas que entraram depois (o banco de quem já usava continua valendo)."""

        def colunas(tabela: str) -> set[str]:
            return {r["name"] for r in self._con.execute(f"PRAGMA table_info({tabela})")}  # noqa: S608

        tem = colunas("tarefa")
        for col in ("regra", "proxima_em", "ultima_em", "encerrada_em"):
            if col not in tem:
                self._con.execute(f"ALTER TABLE tarefa ADD COLUMN {col} TEXT")  # noqa: S608
        if "tarefa_id" not in colunas("relatorio"):
            self._con.execute("ALTER TABLE relatorio ADD COLUMN tarefa_id TEXT")
        # A rodada que estava no meio quando o núcleo parou roda de novo (é só leitura).
        self._con.execute("UPDATE rodada SET status='na_fila' WHERE status='rodando'")
        # Tarefas de antes do agendador: entende o "quando" agora; o que não der fica registrado na frente.
        for r in self._con.execute(
            "SELECT id, frente_id, titulo, quando FROM tarefa WHERE status='ativa' AND regra IS NULL"
            " AND encerrada_em IS NULL"
        ).fetchall():
            agora = self._agora_dt()
            try:
                regra = entender(r["quando"], agora, self.fuso)
            except QuandoInvalido as e:
                self._con.execute("UPDATE tarefa SET encerrada_em=? WHERE id=?", (iso(agora), r["id"]))
                self.evento(
                    r["frente_id"],
                    f"A tarefa “{r['titulo']}” não vai rodar: {e} Agende de novo nesta frente.",
                )
                continue
            prox = regra.proxima(agora, self.fuso)
            self._con.execute(
                "UPDATE tarefa SET regra=?, proxima_em=? WHERE id=?",
                (json.dumps(regra.para_json()), iso(prox) if prox else None, r["id"]),
            )

    def _agora_dt(self) -> datetime:
        return datetime.fromisoformat(self._agora())

    # ------------------------------------------------------------------ infraestrutura

    def ao_mudar(self, f: Callable[[str, str], None]) -> None:
        """Avisado com (frente_id, o_que) a cada mudança que pede resumo novo (ver Trabalhador)."""
        self._ouvintes.append(f)

    def ao_agendar(self, f: Callable[[], None]) -> None:
        """Avisado quando uma tarefa entra, sai ou muda de hora (o agendador recalcula a espera)."""
        self._ao_agendar.append(f)

    def ao_finalizar(self, f: Callable[[str], None]) -> None:
        """Avisado com o id da frente que ele finalizou (os lembretes dela continuam, sem frente)."""
        self._ao_finalizar.append(f)

    def _agendou(self) -> None:
        for f in self._ao_agendar:
            with contextlib.suppress(Exception):
                f()

    def _mudou(self, frente_id: str, oque: str) -> None:
        for f in self._ouvintes:
            with contextlib.suppress(Exception):  # um ouvinte com defeito não derruba a ação dele
                f(frente_id, oque)

    def _q(self, sql: str, args: Iterable[Any] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._con.execute(sql, tuple(args)).fetchall()

    def _x(self, sql: str, args: Iterable[Any] = ()) -> int:
        with self._lock:
            return self._con.execute(sql, tuple(args)).rowcount

    def _tocar(self, frente_id: str) -> None:
        self._x("UPDATE frente SET atualizada_em=? WHERE id=?", (self._agora(), frente_id))

    def evento(self, frente_id: str, texto: str, fonte: str = "") -> None:
        self._x(
            "INSERT INTO evento(frente_id,texto,fonte,em) VALUES (?,?,?,?)", (frente_id, texto, fonte, self._agora())
        )

    def fechar(self) -> None:
        with self._lock:
            self._con.close()

    # ------------------------------------------------------------------ frente

    def _linha(self, frente_id: str) -> sqlite3.Row:
        r = self._q("SELECT * FROM frente WHERE id=?", (frente_id,))
        if not r:
            raise FrenteInexistente(frente_id)
        return r[0]

    def criar(self, nome: str, *, para_que_serve: str = "", cor: str | None = None) -> dict[str, Any]:
        nome = nome.strip()
        if not nome:
            raise ValueError("a frente precisa de um nome")
        if cor is None:
            usadas = [r[0] for r in self._q("SELECT cor FROM frente WHERE status='ativa'")]
            cor = min(CORES, key=lambda c: (usadas.count(c), CORES.index(c)))
        if cor not in CORES:
            raise ValueError("cor desconhecida")
        fid, agora = _id(), self._agora()
        self._x(
            "INSERT INTO frente(id,nome,inicial,cor,para_que_serve,criada_em,atualizada_em,visita_em)"
            " VALUES (?,?,?,?,?,?,?,?)",
            (fid, nome, inicial(nome), cor, para_que_serve.strip(), agora, agora, agora),
        )
        return self.obter(fid)

    def editar(
        self, frente_id: str, *, nome: str | None = None, para_que_serve: str | None = None, cor: str | None = None
    ) -> dict[str, Any]:
        self._linha(frente_id)
        if nome is not None:
            if not nome.strip():
                raise ValueError("a frente precisa de um nome")
            self._x("UPDATE frente SET nome=?, inicial=? WHERE id=?", (nome.strip(), inicial(nome), frente_id))
        if para_que_serve is not None:
            self._x("UPDATE frente SET para_que_serve=? WHERE id=?", (para_que_serve.strip(), frente_id))
        if cor is not None:
            if cor not in CORES:
                raise ValueError("cor desconhecida")
            self._x("UPDATE frente SET cor=? WHERE id=?", (cor, frente_id))
        self._tocar(frente_id)
        return self.obter(frente_id)

    def _contagens(self, fid: str) -> dict[str, Any]:
        abertas = self._q(
            "SELECT status, COUNT(*) FROM demanda WHERE frente_id=? AND status IN"
            " ('proposta','na_fila','em_andamento','pergunta') GROUP BY status",
            (fid,),
        )
        por = {r[0]: r[1] for r in abertas}
        novos = self._q(
            "SELECT COUNT(*) FROM relatorio WHERE frente_id=? AND tipo!='final' AND lido=0 AND arquivado=0"
            " AND substituido_por IS NULL",
            (fid,),
        )[0][0]
        tarefas = self._q(
            "SELECT COUNT(*) FROM tarefa WHERE frente_id=? AND status='ativa' AND encerrada_em IS NULL", (fid,)
        )[0][0]
        chats = self._q("SELECT COUNT(*) FROM chat WHERE frente_id=?", (fid,))[0][0]
        demandas = sum(por.values())
        return {
            "demandas": demandas,
            "propostas": por.get("proposta", 0),
            "esperam_voce": len(self.esperam_voce(fid)),
            "tarefas": tarefas,
            "relatorios_novos": novos,
            # "Relatório pronto": nada em aberto e o último relatório ainda não lido
            "relatorio_pronto": demandas == 0 and novos > 0,
            "chats": chats,
        }

    def _publica(self, r: sqlite3.Row, *, contagens: bool = True) -> dict[str, Any]:
        d = {
            "id": r["id"],
            "nome": r["nome"],
            "inicial": r["inicial"],
            "cor": r["cor"],
            "para_que_serve": r["para_que_serve"],
            "status": r["status"],
            "resumo": r["resumo"],
            "resumo_em": r["resumo_em"],
            "criada_em": r["criada_em"],
            "atualizada_em": r["atualizada_em"],
            "pausada_em": r["pausada_em"],
            "finalizada_em": r["finalizada_em"],
            "relatorio_final_id": r["relatorio_final_id"],
        }
        if contagens:
            d["contagens"] = self._contagens(r["id"])
        return d

    def obter(self, frente_id: str) -> dict[str, Any]:
        return self._publica(self._linha(frente_id))

    def listar(self) -> list[dict[str, Any]]:
        ordem = "CASE status WHEN 'ativa' THEN 0 WHEN 'pausada' THEN 1 ELSE 2 END"
        rows = self._q(f"SELECT * FROM frente ORDER BY {ordem}, COALESCE(finalizada_em, atualizada_em) DESC")  # noqa: S608
        return [self._publica(r) for r in rows]

    def listar_simples(self) -> list[dict[str, Any]]:
        """Só o que as etiquetas mostram, sem contar nada."""
        return [self._publica(r, contagens=False) for r in self._q("SELECT * FROM frente")]

    def detalhe(self, frente_id: str) -> dict[str, Any]:
        """Tudo que a tela de uma frente mostra, numa resposta só."""
        f = self.obter(frente_id)
        concluidas = self._q("SELECT COUNT(*) FROM demanda WHERE frente_id=? AND status='concluida'", (frente_id,))[0][
            0
        ]
        return {
            **f,
            "desde_visita": self.desde_visita(frente_id),
            "demandas": self.demandas(frente_id, abertas=True) + self._ultima_concluida(frente_id),
            "concluidas": int(concluidas),
            "relatorios": self.relatorios(frente_id)[:10],
            "esperam_voce": self.esperam_voce(frente_id),
            "chats": self.chats(frente_id),
            "tarefas": self.tarefas(frente_id),
            "segredos": self.concessoes(frente_id),
            "memoria": {"lembrancas": self.contar_lembrancas(frente_id)},
        }

    def _ultima_concluida(self, frente_id: str) -> list[dict[str, Any]]:
        """A demanda concluída mais recente aparece na lista até o relatório dela ser lido."""
        r = self._q(
            "SELECT d.* FROM demanda d JOIN relatorio r ON r.id=d.relatorio_id WHERE d.frente_id=?"
            " AND d.status='concluida' AND r.lido=0 ORDER BY d.concluida_em DESC LIMIT 1",
            (frente_id,),
        )
        return [self._demanda(x) for x in r]

    def lembrancas(self, frente_id: str, limite: int = 200) -> list[str]:
        """Ids dos episódios ligados à frente (para "Ver o que a Alice lembra"), do mais novo ao mais velho."""
        self._linha(frente_id)
        return [
            r[0]
            for r in self._q(
                "SELECT episodio_id FROM trecho WHERE frente_id=? ORDER BY em DESC LIMIT ?", (frente_id, limite)
            )
        ]

    def da_conversa(self, conversa_id: str) -> dict[str, Any]:
        """O que a conversa mostra das frentes: etiquetas "Alimenta", marca de cada trecho, cartões de demanda
        e sugestões de trocar a frente de um trecho."""
        frentes = {f["id"]: f for f in self.listar()}
        marcas: dict[str, list[dict[str, Any]]] = {}
        for mid, fids in self.trechos_do_chat(conversa_id).items():
            marcas[str(mid)] = [
                {k: frentes[i][k] for k in ("id", "nome", "inicial", "cor", "status")} for i in fids if i in frentes
            ]
        cartoes: dict[str, dict[str, Any]] = {}
        for r in self._q("SELECT * FROM demanda WHERE conversa_id=? AND mensagem_id IS NOT NULL", (conversa_id,)):
            d = self._demanda(r)
            f = frentes.get(d["frente_id"])
            if f:
                cartoes[str(d["mensagem_id"])] = {
                    "id": d["id"], "texto": d["texto"].splitlines()[0], "status": d["status"],
                    "relatorio_id": d["relatorio_id"],
                    "frente": {k: f[k] for k in ("id", "nome", "inicial", "cor")},
                }  # fmt: skip
        return {
            "alimenta": self.frentes_do_chat(conversa_id),
            "trechos": marcas,
            "demandas": cartoes,
            "sugestoes": self.sugestoes(tipo="mover_trecho", conversa_id=conversa_id),
        }

    def por_nome(self, nome: str) -> dict[str, Any] | None:
        """Acha a frente que ele citou ("no Natal" acha "Natal 2026"). Prefere as ativas."""
        alvo = sem_acento(nome).strip()
        alvo = re.sub(r"^(a|o|as|os|frente)\s+", "", alvo)
        if not alvo:
            return None
        melhor = None
        for f in self.listar():
            n = sem_acento(f["nome"])
            if n == alvo:
                return f
            if (n.startswith(alvo) or alvo in n.split() or palavras(alvo) & palavras(n)) and (
                melhor is None or (melhor["status"] != "ativa" and f["status"] == "ativa")
            ):
                melhor = f
        return melhor

    def resumo_definir(self, frente_id: str, resumo: str) -> None:
        self._x("UPDATE frente SET resumo=?, resumo_em=? WHERE id=?", (resumo.strip(), self._agora(), frente_id))
        self._tocar(frente_id)

    # ------------------------------------------------------------------ visita e "desde a sua última visita"

    def desde_visita(self, frente_id: str) -> dict[str, Any]:
        f = self._linha(frente_id)
        desde = f["visita_em"] or f["criada_em"]
        ev = self._q(
            "SELECT texto, fonte, em FROM evento WHERE frente_id=? AND id>? ORDER BY id DESC LIMIT 6",
            (frente_id, f["visita_ev"]),
        )
        return {"desde": desde, "eventos": [dict(e) for e in ev]}

    def registrar_visita(self, frente_id: str) -> None:
        self._linha(frente_id)
        ultimo = self._q("SELECT COALESCE(MAX(id), 0) FROM evento WHERE frente_id=?", (frente_id,))[0][0]
        self._x("UPDATE frente SET visita_em=?, visita_ev=? WHERE id=?", (self._agora(), ultimo, frente_id))

    # ------------------------------------------------------------------ situação

    def pausar(self, frente_id: str) -> dict[str, Any]:
        f = self._linha(frente_id)
        if f["status"] != "ativa":
            raise Proibido("só uma frente ativa pode ser pausada")
        agora = self._agora()
        self._x("UPDATE frente SET status='pausada', pausada_em=? WHERE id=?", (agora, frente_id))
        # Propostas e o que estava esperando a vez ficam paradas; a que já está rodando termina.
        self._x(
            "UPDATE demanda SET status='parada' WHERE frente_id=? AND status IN ('na_fila')",
            (frente_id,),
        )
        # Tarefa agendada que já tinha vencido e esperava a vez também para (a que está rodando termina).
        self._x(
            "UPDATE rodada SET status='parada', motivo='frente pausada' WHERE frente_id=? AND status='na_fila'",
            (frente_id,),
        )
        self.evento(frente_id, "Você pausou a frente.")
        self._tocar(frente_id)
        return self.obter(frente_id)

    def ativar(self, frente_id: str) -> dict[str, Any]:
        """Reativa uma pausada ou reabre uma finalizada: tudo volta como estava."""
        f = self._linha(frente_id)
        if f["status"] == "ativa":
            return self.obter(frente_id)
        if f["status"] == "finalizada":
            # As concessões revogadas ao finalizar voltam a valer ao reabrir.
            self._x(
                "UPDATE concessao SET revogada_em=NULL WHERE frente_id=? AND revogada_em=?",
                (frente_id, f["finalizada_em"]),
            )
        self._x("UPDATE frente SET status='ativa', pausada_em=NULL, finalizada_em=NULL WHERE id=?", (frente_id,))
        self.evento(frente_id, "Você reabriu a frente." if f["status"] == "finalizada" else "Você reativou a frente.")
        self._retomar_tarefas(frente_id)
        self._tocar(frente_id)
        return self.obter(frente_id)

    def finalizacao(self, frente_id: str) -> dict[str, Any]:
        """O que a tela de finalizar mostra: rascunho do relatório final, tarefas abertas, chats e segredos."""
        f = self._linha(frente_id)
        rasc = None
        if f["relatorio_final_id"]:
            rasc = self.relatorio(f["relatorio_final_id"])
        return {
            "frente": self._publica(f),
            "relatorio_final": rasc,
            "tarefas": self.tarefas(frente_id),
            "chats": len(self.chats(frente_id)),
            "segredos": self.concessoes(frente_id),
        }

    def guardar_rascunho_final(self, frente_id: str, conteudo: dict[str, str]) -> dict[str, Any]:
        f = self._linha(frente_id)
        limpo = {k: str(conteudo.get(k, "")).strip() for k in ("aconteceu", "lembrar", "aberto")}
        if f["relatorio_final_id"]:
            self._x(
                "UPDATE relatorio SET conteudo=? WHERE id=?",
                (json.dumps(limpo, ensure_ascii=False), f["relatorio_final_id"]),
            )
            return self.relatorio(f["relatorio_final_id"])
        rid = _id()
        self._x(
            "INSERT INTO relatorio(id,frente_id,tipo,titulo,conteudo,criado_em,lido) VALUES (?,?,?,?,?,?,1)",
            (
                rid,
                frente_id,
                "final",
                f"Relatório final: {f['nome']}",
                json.dumps(limpo, ensure_ascii=False),
                self._agora(),
            ),
        )
        self._x("UPDATE frente SET relatorio_final_id=? WHERE id=?", (rid, frente_id))
        return self.relatorio(rid)

    def finalizar(
        self, frente_id: str, relatorio_final: dict[str, str], destinos: dict[str, str] | None = None
    ) -> dict[str, Any]:
        """`destinos`: para cada tarefa ativa, o id de outra frente ou "cancelar". Nenhuma pode ficar sem."""
        f = self._linha(frente_id)
        if f["status"] == "finalizada":
            raise Proibido("a frente já está finalizada")
        destinos = destinos or {}
        abertas = [t["id"] for t in self.tarefas(frente_id)]
        faltam = [t for t in abertas if t not in destinos]
        if faltam:
            raise Proibido("escolha o que fazer com cada tarefa agendada antes de finalizar")
        for tid, destino in destinos.items():
            if tid not in abertas:
                continue
            if destino == "cancelar":
                self._x("UPDATE tarefa SET status='cancelada' WHERE id=?", (tid,))
            else:
                alvo = self._linha(destino)
                if alvo["status"] != "ativa" or destino == frente_id:
                    raise Proibido("a tarefa só pode ir para outra frente ativa")
                self._x("UPDATE tarefa SET frente_id=? WHERE id=?", (destino, tid))
                self.evento(destino, f"Chegou a tarefa agendada de {f['nome']}.")
        self.guardar_rascunho_final(frente_id, relatorio_final)
        agora = self._agora()
        # O que ainda estava em aberto para; nada é apagado.
        self._x(
            "UPDATE demanda SET status='parada' WHERE frente_id=? AND status IN ('proposta','na_fila','pergunta')",
            (frente_id,),
        )
        self._x("UPDATE concessao SET revogada_em=? WHERE frente_id=? AND revogada_em IS NULL", (agora, frente_id))
        self._x(
            "UPDATE frente SET status='finalizada', finalizada_em=?, pausada_em=NULL WHERE id=?", (agora, frente_id)
        )
        self.evento(frente_id, "Você finalizou a frente.")
        for f_ in self._ao_finalizar:
            f_(frente_id)
        return self.obter(frente_id)

    # ------------------------------------------------------------------ concessões de segredo (por frente)

    def conceder(self, frente_id: str, segredo: str) -> None:
        self._x(
            "INSERT INTO concessao(frente_id,segredo,concedida_em) VALUES (?,?,?)"
            " ON CONFLICT(frente_id,segredo) DO UPDATE SET concedida_em=excluded.concedida_em, revogada_em=NULL",
            (frente_id, segredo, self._agora()),
        )

    def concessoes(self, frente_id: str) -> list[str]:
        return [
            r[0]
            for r in self._q(
                "SELECT segredo FROM concessao WHERE frente_id=? AND revogada_em IS NULL ORDER BY segredo", (frente_id,)
            )
        ]

    def pode_usar_segredo(self, frente_id: str, segredo: str) -> bool:
        f = self._linha(frente_id)
        return f["status"] == "ativa" and segredo in self.concessoes(frente_id)

    # ------------------------------------------------------------------ chats e trechos

    def ligar_trecho(
        self,
        frente_id: str,
        episodio_id: str,
        *,
        conversa_id: str | None = None,
        mensagem_id: int | None = None,
        origem: str = "app",
        titulo_chat: str = "",
    ) -> bool:
        f = self._linha(frente_id)
        if f["status"] == "finalizada":
            raise Proibido("frente finalizada não recebe trechos novos")
        agora = self._agora()
        novo = (
            self._x(
                "INSERT OR IGNORE INTO trecho(frente_id,episodio_id,conversa_id,mensagem_id,origem,em)"
                " VALUES (?,?,?,?,?,?)",
                (frente_id, episodio_id, conversa_id, mensagem_id, origem, agora),
            )
            > 0
        )
        if conversa_id:
            self._x(
                "INSERT OR IGNORE INTO chat(frente_id,conversa_id,origem,titulo,ligado_em) VALUES (?,?,?,?,?)",
                (frente_id, conversa_id, origem, titulo_chat, agora),
            )
            if titulo_chat:
                self._x(
                    "UPDATE chat SET titulo=? WHERE frente_id=? AND conversa_id=?",
                    (titulo_chat, frente_id, conversa_id),
                )
        if novo:
            self._tocar(frente_id)
            self._mudou(frente_id, "trecho")
        return novo

    def desligar_trecho(self, frente_id: str, episodio_id: str) -> bool:
        r = self._q("SELECT conversa_id FROM trecho WHERE frente_id=? AND episodio_id=?", (frente_id, episodio_id))
        if not r:
            return False
        self._x("DELETE FROM trecho WHERE frente_id=? AND episodio_id=?", (frente_id, episodio_id))
        cid = r[0][0]
        # O chat sai da frente quando não sobra trecho dele e ele não foi ligado inteiro de propósito.
        if cid and not self._q("SELECT 1 FROM trecho WHERE frente_id=? AND conversa_id=?", (frente_id, cid)):
            self._x("DELETE FROM chat WHERE frente_id=? AND conversa_id=? AND origem!='inteiro'", (frente_id, cid))
        self._tocar(frente_id)
        return True

    def ligar_chat(self, frente_id: str, conversa_id: str, titulo: str, trechos: list[tuple[str, int]]) -> int:
        """Liga um chat inteiro: os trechos que ele já tem e, daqui em diante, os novos (ver `classificar`)."""
        f = self._linha(frente_id)
        if f["status"] == "finalizada":
            raise Proibido("frente finalizada não recebe chats novos")
        self._x(
            "INSERT INTO chat(frente_id,conversa_id,origem,titulo,ligado_em) VALUES (?,?,?,?,?)"
            " ON CONFLICT(frente_id,conversa_id) DO UPDATE SET titulo=excluded.titulo",
            (frente_id, conversa_id, "app", titulo, self._agora()),
        )
        n = sum(self.ligar_trecho(frente_id, eid, conversa_id=conversa_id, mensagem_id=mid) for eid, mid in trechos)
        self.evento(frente_id, f"Você ligou o chat {titulo or 'sem título'}.")
        return n

    def desligar_chat(self, frente_id: str, conversa_id: str) -> int:
        n = self._x("DELETE FROM trecho WHERE frente_id=? AND conversa_id=?", (frente_id, conversa_id))
        self._x("DELETE FROM chat WHERE frente_id=? AND conversa_id=?", (frente_id, conversa_id))
        self._tocar(frente_id)
        return n

    def chats(self, frente_id: str) -> list[dict[str, Any]]:
        rows = self._q(
            "SELECT c.conversa_id, c.origem, c.titulo,"
            " (SELECT COUNT(*) FROM trecho t WHERE t.frente_id=c.frente_id AND t.conversa_id=c.conversa_id) AS trechos"
            " FROM chat c WHERE c.frente_id=? ORDER BY c.ligado_em",
            (frente_id,),
        )
        return [dict(r) for r in rows]

    def frentes_do_chat(self, conversa_id: str) -> list[dict[str, Any]]:
        rows = self._q(
            "SELECT f.id, f.nome, f.inicial, f.cor, f.status,"
            " (SELECT COUNT(*) FROM trecho t WHERE t.frente_id=f.id AND t.conversa_id=?) AS trechos"
            " FROM chat c JOIN frente f ON f.id=c.frente_id WHERE c.conversa_id=? ORDER BY c.ligado_em",
            (conversa_id, conversa_id),
        )
        return [dict(r) for r in rows]

    def trechos_do_chat(self, conversa_id: str) -> dict[int, list[str]]:
        out: dict[int, list[str]] = {}
        for r in self._q(
            "SELECT mensagem_id, frente_id FROM trecho WHERE conversa_id=? AND mensagem_id IS NOT NULL ORDER BY em",
            (conversa_id,),
        ):
            out.setdefault(int(r[0]), []).append(r[1])
        return out

    def frentes_do_episodio(self, episodio_ids: Iterable[str]) -> dict[str, list[dict[str, str]]]:
        pedidos = {i: self.raiz(i) for i in episodio_ids}  # uma correção está nas frentes do que ele corrigiu
        achadas = self._frentes_das_raizes(dict.fromkeys(pedidos.values()))
        return {i: achadas[r] for i, r in pedidos.items() if r in achadas}

    def mapa_de_frentes(self) -> tuple[dict[str, list[str]], dict[str, list[str]]]:
        """(episodio_id -> ids de frente, mensagem do WhatsApp -> ids de frente), de tudo o que está ligado."""
        apps: dict[str, list[str]] = {}
        for r in self._q("SELECT episodio_id, frente_id FROM trecho ORDER BY em"):
            apps.setdefault(r[0], []).append(r[1])
        zaps: dict[str, list[str]] = {}
        for r in self._q("SELECT trecho, frente_id FROM trecho_frente ORDER BY criado_em"):
            zaps.setdefault(r[0], []).append(r[1])
        return apps, zaps

    def relatorios_guardados(self) -> dict[str, dict[str, str]]:
        """episodio_id -> o relatório guardado na memória: {id, titulo, frente_id}."""
        return {
            r[0]: {"id": r[1], "titulo": r[2], "frente_id": r[3]}
            for r in self._q(
                "SELECT guardado_episodio, id, titulo, frente_id FROM relatorio WHERE guardado_episodio IS NOT NULL"
            )
        }

    def esquecer_episodios(self, episodio_ids: list[str]) -> None:
        """O que ele esqueceu sai das frentes e dos trechos citados nas sugestões."""
        ids = set(episodio_ids)
        with self._lock:
            for i in ids:
                self._con.execute("DELETE FROM trecho WHERE episodio_id=?", (i,))
                self._con.execute("UPDATE relatorio SET guardado_episodio=NULL WHERE guardado_episodio=?", (i,))
            for r in self._con.execute("SELECT id, tipo, status, dados FROM sugestao").fetchall():
                d = json.loads(r["dados"])
                if r["tipo"] == "criar_frente":
                    ficam = [t for t in d.get("trechos") or [] if t.get("episodio_id") not in ids]
                    if len(ficam) == len(d.get("trechos") or []):
                        continue
                    d["trechos"] = ficam
                else:
                    ficam = [e for e in d.get("episodio_ids") or [] if e not in ids]
                    if len(ficam) == len(d.get("episodio_ids") or []):
                        continue
                    pares = zip(d["episodio_ids"], d.get("mensagem_ids") or [], strict=False)
                    d["mensagem_ids"] = [m for e, m in pares if e not in ids]
                    d["episodio_ids"] = ficam
                if ficam or r["status"] != "pendente":  # a que ele recusou continua lá, para não voltar sozinha
                    self._con.execute(
                        "UPDATE sugestao SET dados=? WHERE id=?", (json.dumps(d, ensure_ascii=False), r["id"])
                    )
                else:  # sem nenhum trecho, a sugestão não tem mais de onde vir
                    self._con.execute("DELETE FROM sugestao WHERE id=?", (r["id"],))

    def novo_nome_do_chat(self, conversa_id: str, titulo: str) -> None:
        """A conversa mudou de nome: a lista de chats ligados e as sugestões mostram o novo."""
        self._x("UPDATE chat SET titulo=? WHERE conversa_id=?", (titulo, conversa_id))
        for r in self._q("SELECT id, dados FROM sugestao WHERE instr(dados, ?)", (conversa_id,)):
            dados = json.loads(r["dados"])
            for x in [dados, *(dados.get("trechos") or [])]:
                if x.get("conversa_id") == conversa_id and "chat" in x:
                    x["chat"] = titulo
            self._x("UPDATE sugestao SET dados=? WHERE id=?", (json.dumps(dados, ensure_ascii=False), r["id"]))

    def frentes_dos_chats(self) -> dict[str, list[dict[str, str]]]:
        """De todas as conversas ligadas a alguma frente: {conversa_id: [{id, nome, inicial, cor}]}."""
        out: dict[str, list[dict[str, str]]] = {}
        for r in self._q(
            "SELECT c.conversa_id, f.id, f.nome, f.inicial, f.cor FROM chat c JOIN frente f ON f.id=c.frente_id"
            " ORDER BY c.ligado_em"
        ):
            out.setdefault(r["conversa_id"], []).append({k: r[k] for k in ("id", "nome", "inicial", "cor")})
        return out

    def _frentes_das_raizes(self, episodio_ids: Iterable[str]) -> dict[str, list[dict[str, str]]]:
        ids = list(episodio_ids)
        if not ids:
            return {}
        marcas = ",".join("?" * len(ids))
        rows = self._q(
            "SELECT t.episodio_id, f.id, f.nome, f.status FROM trecho t JOIN frente f ON f.id=t.frente_id"  # noqa: S608
            f" WHERE t.episodio_id IN ({marcas})",
            ids,
        )
        out: dict[str, list[dict[str, str]]] = {}
        for r in rows:
            out.setdefault(r[0], []).append({"id": r[1], "nome": r[2], "status": r[3]})
        return out

    def contar_lembrancas(self, frente_id: str) -> int:
        # Resumos guardados na memória também entram como trecho (origem "relatorio").
        return int(self._q("SELECT COUNT(*) FROM trecho WHERE frente_id=?", (frente_id,))[0][0])

    def classificar(self, conversa_id: str, texto: str) -> tuple[str | None, str | None]:
        """Para qual frente vai um trecho novo de um chat ligado, e se outra frente parece melhor.

        Determinístico e sem modelo: palavras do trecho contra nome e "para que serve" de cada frente ativa.
        Vai para a frente do chat que mais combina (ou, sem sinal, a do trecho anterior). Se uma frente ativa
        que o chat NÃO alimenta combina claramente mais, devolve a dela como sugestão (nada muda sem o sim).
        """
        do_chat = [f for f in self.frentes_do_chat(conversa_id) if f["status"] == "ativa"]
        if not do_chat:
            return None, None
        pal = palavras(texto)

        def nota(fid: str) -> int:
            f = self._linha(fid)
            return len(pal & palavras(f["nome"] + " " + f["para_que_serve"]))

        notas = {f["id"]: nota(f["id"]) for f in do_chat}
        melhor = max(notas, key=lambda i: notas[i])
        if notas[melhor] == 0:
            ultimo = self._q(
                "SELECT frente_id FROM trecho WHERE conversa_id=? AND frente_id IN"  # noqa: S608
                f" ({','.join('?' * len(notas))}) ORDER BY em DESC, rowid DESC LIMIT 1",
                (conversa_id, *notas),
            )
            melhor = ultimo[0][0] if ultimo else do_chat[0]["id"]
        sugerida = None
        fora = [r[0] for r in self._q("SELECT id FROM frente WHERE status='ativa'") if r[0] not in notas]
        if fora:
            outra = max(fora, key=nota)
            if nota(outra) >= 2 and nota(outra) > notas[melhor]:
                sugerida = outra
        return melhor, sugerida

    # ------------------------------------------------------------------ demandas

    def _demanda(self, r: sqlite3.Row) -> dict[str, Any]:
        d = dict(r)
        d["avisar"] = bool(d["avisar"])
        d["opcoes"] = json.loads(d["opcoes"] or "[]")
        d["pergunta"] = json.loads(d["pergunta"]) if d["pergunta"] else None
        d["respostas"] = json.loads(d["respostas"] or "[]")
        return d

    def demanda(self, demanda_id: str) -> dict[str, Any]:
        r = self._q("SELECT * FROM demanda WHERE id=?", (demanda_id,))
        if not r:
            raise KeyError(demanda_id)
        return self._demanda(r[0])

    def demandas(self, frente_id: str, *, abertas: bool | None = None) -> list[dict[str, Any]]:
        filtro = ""
        if abertas is True:
            filtro = " AND status IN ('proposta','na_fila','em_andamento','pergunta')"
        elif abertas is False:
            filtro = " AND status NOT IN ('proposta','na_fila','em_andamento','pergunta')"
        rows = self._q(
            f"SELECT * FROM demanda WHERE frente_id=?{filtro} ORDER BY"  # noqa: S608
            " CASE status WHEN 'proposta' THEN 0 WHEN 'pergunta' THEN 1 WHEN 'em_andamento' THEN 2"
            " WHEN 'na_fila' THEN 3 ELSE 4 END, COALESCE(concluida_em, criada_em) DESC",
            (frente_id,),
        )
        return [self._demanda(r) for r in rows]

    def deixar_demanda(
        self,
        frente_id: str,
        texto: str,
        *,
        prazo: str = "sem",
        avisar: bool = True,
        conversa_id: str | None = None,
        mensagem_id: int | None = None,
    ) -> dict[str, Any]:
        """Demanda pedida por ele: entra na fila de execução na hora (o pedido dele é o sim)."""
        f = self._linha(frente_id)
        if f["status"] != "ativa":
            raise Proibido("frente pausada ou finalizada não recebe demandas novas")
        texto = texto.strip()
        if not texto:
            raise ValueError("diga o que a Alice deve fazer")
        did = _id()
        self._x(
            "INSERT INTO demanda(id,frente_id,texto,origem,status,prazo,avisar,conversa_id,mensagem_id,criada_em)"
            " VALUES (?,?,?,?,?,?,?,?,?,?)",
            (did, frente_id, texto, "voce", "na_fila", prazo, int(avisar), conversa_id, mensagem_id, self._agora()),
        )
        self._tocar(frente_id)
        self._mudou(frente_id, "demanda")
        return self.demanda(did)

    def propor_demanda(self, frente_id: str, texto: str, motivo: str, opcoes: list[str] | None = None) -> dict | None:
        """A Alice propõe. Nada roda até ele aprovar. Uma proposta igual em aberto não se repete."""
        f = self._linha(frente_id)
        if f["status"] != "ativa":
            return None
        texto = texto.strip()
        if not texto or self._q(
            "SELECT 1 FROM demanda WHERE frente_id=? AND texto=? AND status IN ('proposta','recusada')",
            (frente_id, texto),
        ):
            return None
        did = _id()
        ops = [{"id": str(i), "rotulo": o.strip()} for i, o in enumerate(opcoes or []) if o.strip()][:3]
        self._x(
            "INSERT INTO demanda(id,frente_id,texto,origem,status,motivo,opcoes,criada_em) VALUES (?,?,?,?,?,?,?,?)",
            (
                did,
                frente_id,
                texto,
                "alice",
                "proposta",
                motivo.strip(),
                json.dumps(ops, ensure_ascii=False),
                self._agora(),
            ),
        )
        self.evento(frente_id, f"A Alice propôs uma demanda: {texto}")
        self._tocar(frente_id)
        return self.demanda(did)

    def aprovar_demanda(self, demanda_id: str, *, opcao: str | None = None, texto: str | None = None) -> dict:
        d = self.demanda(demanda_id)
        if d["status"] != "proposta":
            raise Proibido("essa demanda não está esperando aprovação")
        if self._linha(d["frente_id"])["status"] != "ativa":
            raise Proibido("frente pausada ou finalizada não recebe demandas novas")
        novo = (texto or d["texto"]).strip()
        if opcao is not None:
            escolha = next((o for o in d["opcoes"] if o["id"] == opcao), None)
            if escolha is None:
                raise ValueError("opção desconhecida")
            novo = f"{novo}\nEscolha aprovada: {escolha['rotulo']}"
        self._x("UPDATE demanda SET status='na_fila', texto=? WHERE id=?", (novo, demanda_id))
        self.evento(d["frente_id"], "Você aprovou a proposta de demanda.")
        self._mudou(d["frente_id"], "demanda")
        return self.demanda(demanda_id)

    def recusar_demanda(self, demanda_id: str) -> dict:
        d = self.demanda(demanda_id)
        if d["status"] != "proposta":
            raise Proibido("essa demanda não está esperando aprovação")
        self._x("UPDATE demanda SET status='recusada', concluida_em=? WHERE id=?", (self._agora(), demanda_id))
        self._tocar(d["frente_id"])
        return self.demanda(demanda_id)

    def parar_demanda(self, demanda_id: str) -> dict:
        d = self.demanda(demanda_id)
        if d["status"] not in ("na_fila", "em_andamento", "pergunta"):
            raise Proibido("essa demanda não está rodando")
        self._x("UPDATE demanda SET status='parada', concluida_em=? WHERE id=?", (self._agora(), demanda_id))
        self.evento(d["frente_id"], f"Você parou a demanda: {d['texto'].splitlines()[0]}")
        self._tocar(d["frente_id"])
        return self.demanda(demanda_id)

    def responder_demanda(self, demanda_id: str, opcao: str) -> dict:
        d = self.demanda(demanda_id)
        if d["status"] != "pergunta" or not d["pergunta"]:
            raise Proibido("essa demanda não está esperando resposta")
        if opcao not in d["pergunta"].get("opcoes", []):
            raise ValueError("opção desconhecida")
        resp = [*d["respostas"], {"pergunta": d["pergunta"]["texto"], "resposta": opcao}]
        self._x(
            "UPDATE demanda SET status='na_fila', pergunta=NULL, respostas=? WHERE id=?",
            (json.dumps(resp, ensure_ascii=False), demanda_id),
        )
        self._mudou(d["frente_id"], "demanda")
        return self.demanda(demanda_id)

    def proxima_na_fila(self) -> dict[str, Any] | None:
        """A próxima demanda a rodar: na fila, numa frente ativa. Marca como em andamento."""
        with self._lock:
            r = self._con.execute(
                "SELECT d.* FROM demanda d JOIN frente f ON f.id=d.frente_id WHERE d.status='na_fila'"
                " AND f.status='ativa' ORDER BY d.criada_em LIMIT 1"
            ).fetchone()
            if r is None:
                return None
            agora = self._agora()
            self._con.execute(
                "UPDATE demanda SET status='em_andamento', iniciada_em=COALESCE(iniciada_em, ?) WHERE id=?",
                (agora, r["id"]),
            )
        return self.demanda(r["id"])

    def progresso(self, demanda_id: str, texto: str) -> None:
        self._x("UPDATE demanda SET progresso=? WHERE id=?", (texto, demanda_id))

    def perguntar(self, demanda_id: str, texto: str, opcoes: list[str]) -> dict:
        ops = [o.strip() for o in opcoes if str(o).strip()][:4]
        self._x(
            "UPDATE demanda SET status='pergunta', pergunta=? WHERE id=? AND status='em_andamento'",
            (json.dumps({"texto": texto.strip(), "opcoes": ops}, ensure_ascii=False), demanda_id),
        )
        d = self.demanda(demanda_id)
        self.evento(d["frente_id"], f"A Alice tem uma pergunta sobre: {d['texto'].splitlines()[0]}")
        return d

    def concluir(self, demanda_id: str, relatorio: dict[str, Any], *, duracao_s: int | None = None) -> dict:
        """Entrega o relatório. Se a demanda foi parada no meio, nada é gravado."""
        d = self.demanda(demanda_id)
        if d["status"] != "em_andamento":
            return d
        agora = self._agora()
        anterior = d["relatorio_id"]
        rid = self._novo_relatorio(d["frente_id"], demanda_id, "demanda", relatorio, duracao_s)
        if anterior:  # ajuste: o novo fica por cima, o antigo vai para o histórico
            self._x("UPDATE relatorio SET substituido_por=?, lido=1 WHERE id=?", (rid, anterior))
        self._x(
            "UPDATE demanda SET status='concluida', concluida_em=?, relatorio_id=?, progresso='' WHERE id=?",
            (agora, rid, demanda_id),
        )
        titulo = self.relatorio(rid)["titulo"]
        self.evento(d["frente_id"], f"Ficou pronto o relatório: {titulo}.")
        self._tocar(d["frente_id"])
        self._mudou(d["frente_id"], "relatorio")
        return self.demanda(demanda_id)

    def falhou(self, demanda_id: str, motivo: str) -> dict:
        d = self.demanda(demanda_id)
        if d["status"] != "em_andamento":
            return d
        self._x(
            "UPDATE demanda SET status='parada', concluida_em=?, progresso=? WHERE id=?",
            (self._agora(), f"Não deu certo: {motivo}"[:300], demanda_id),
        )
        self.evento(d["frente_id"], f"A demanda parou com um erro: {d['texto'].splitlines()[0]}")
        return self.demanda(demanda_id)

    # ------------------------------------------------------------------ relatórios

    def _novo_relatorio(
        self, frente_id: str, demanda_id: str | None, tipo: str, r: dict[str, Any], duracao_s: int | None
    ) -> str:
        conteudo = {
            "o_que_fiz": str(r.get("o_que_fiz", "")).strip(),
            "o_que_falta": str(r.get("o_que_falta", "")).strip(),
            "itens": [
                {k: str(i.get(k, "")).strip() for k in ("titulo", "preco", "onde", "nota")}
                for i in (r.get("itens") or [])
                if isinstance(i, dict) and i.get("titulo")
            ][:8],
            "itens_nota": str(r.get("itens_nota", "")).strip(),
            "detalhes": str(r.get("detalhes") or "").strip()[:20_000],
            "como_chegou": [str(p).strip() for p in (r.get("como_chegou") or []) if str(p).strip()][:8],
        }
        titulo = str(r.get("titulo") or "").strip()
        if not titulo and demanda_id:
            titulo = self.demanda(demanda_id)["texto"].splitlines()[0][:120]
        rid = _id()
        self._x(
            "INSERT INTO relatorio(id,frente_id,demanda_id,tipo,titulo,conteudo,criado_em,duracao_s)"
            " VALUES (?,?,?,?,?,?,?,?)",
            (rid, frente_id, demanda_id, tipo, titulo or "Relatório", json.dumps(conteudo, ensure_ascii=False),
             self._agora(), duracao_s),
        )  # fmt: skip
        return rid

    def _relatorio(self, r: sqlite3.Row) -> dict[str, Any]:
        d = dict(r)
        d["conteudo"] = json.loads(d["conteudo"])
        d["lido"], d["arquivado"] = bool(d["lido"]), bool(d["arquivado"])
        d["novo"] = not d["lido"] and not d["arquivado"]
        d["tarefa_quando"] = None
        if d.get("tarefa_id"):
            t = self._q("SELECT quando FROM tarefa WHERE id=?", (d["tarefa_id"],))
            d["tarefa_quando"] = t[0][0] if t else None
        return d

    def relatorio(self, relatorio_id: str) -> dict[str, Any]:
        r = self._q("SELECT * FROM relatorio WHERE id=?", (relatorio_id,))
        if not r:
            raise KeyError(relatorio_id)
        d = self._relatorio(r[0])
        if d["demanda_id"]:
            dem = self.demanda(d["demanda_id"])
            d["pedido"] = dem["texto"]
            d["pedido_em"] = dem["criada_em"]
            d["demanda_status"] = dem["status"]
            hist = self._q(
                "SELECT id, criado_em, ajuste FROM relatorio WHERE demanda_id=? AND id!=? ORDER BY criado_em DESC",
                (d["demanda_id"], relatorio_id),
            )
            d["historico"] = [dict(h) for h in hist]
        f = self._linha(d["frente_id"])
        d["frente"] = {"id": f["id"], "nome": f["nome"], "inicial": f["inicial"], "cor": f["cor"]}
        return d

    def relatorios(self, frente_id: str, *, arquivados: bool = False) -> list[dict[str, Any]]:
        rows = self._q(
            "SELECT * FROM relatorio WHERE frente_id=? AND tipo!='final' AND substituido_por IS NULL AND arquivado=?"
            " ORDER BY criado_em DESC",
            (frente_id, int(arquivados)),
        )
        out = []
        for r in rows:
            d = self._relatorio(r)
            d["origem"] = "tarefa" if d["tipo"] == "tarefa" else "demanda"
            out.append(d)
        return out

    def marcar_lido(self, relatorio_id: str, lido: bool = True) -> dict:
        self.relatorio(relatorio_id)
        self._x("UPDATE relatorio SET lido=? WHERE id=?", (int(lido), relatorio_id))
        return self.relatorio(relatorio_id)

    def arquivar(self, relatorio_id: str, arquivado: bool = True) -> dict:
        self.relatorio(relatorio_id)
        self._x("UPDATE relatorio SET arquivado=?, lido=1 WHERE id=?", (int(arquivado), relatorio_id))
        return self.relatorio(relatorio_id)

    def pedir_ajuste(self, relatorio_id: str, ajuste: str) -> dict:
        """O ajuste continua a mesma demanda: volta para a fila com o pedido; o relatório novo fica por cima."""
        rel = self.relatorio(relatorio_id)
        if not rel["demanda_id"]:
            raise Proibido("só relatório de demanda aceita ajuste")
        if self._linha(rel["frente_id"])["status"] != "ativa":
            raise Proibido("frente pausada ou finalizada não recebe demandas novas")
        ajuste = ajuste.strip()
        if not ajuste:
            raise ValueError("diga o que ajustar")
        d = self.demanda(rel["demanda_id"])
        resp = [*d["respostas"], {"ajuste": ajuste, "sobre": relatorio_id}]
        self._x("UPDATE relatorio SET ajuste=?, lido=1 WHERE id=?", (ajuste, relatorio_id))
        self._x(
            "UPDATE demanda SET status='na_fila', respostas=?, concluida_em=NULL, relatorio_id=? WHERE id=?",
            (json.dumps(resp, ensure_ascii=False), relatorio_id, rel["demanda_id"]),
        )
        self._mudou(rel["frente_id"], "demanda")
        return self.demanda(rel["demanda_id"])

    def marcar_guardado(self, relatorio_id: str, episodio_id: str) -> None:
        self._x("UPDATE relatorio SET guardado_episodio=? WHERE id=?", (episodio_id, relatorio_id))

    # ------------------------------------------------------------------ tarefas agendadas

    def agendar(self, frente_id: str, titulo: str, quando: str) -> dict[str, Any]:
        """Agenda o que ELE pediu (ou aceitou numa sugestão). O "quando" é entendido aqui: o que não dá para
        entender, ou já passou, é recusado com uma frase que diz como escrever (``QuandoInvalido``)."""
        f = self._linha(frente_id)
        if f["status"] == "finalizada":
            raise Proibido("frente finalizada não recebe tarefas")
        if not titulo.strip() or not quando.strip():
            raise ValueError("diga o que lembrar e quando")
        agora = self._agora_dt()
        regra = entender(quando, agora, self.fuso)
        prox = regra.proxima(agora, self.fuso)
        tid = _id()
        self._x(
            "INSERT INTO tarefa(id,frente_id,titulo,quando,criada_em,regra,proxima_em) VALUES (?,?,?,?,?,?,?)",
            (tid, frente_id, titulo.strip(), quando.strip(), self._agora(), json.dumps(regra.para_json()),
             iso(prox) if prox else None),
        )  # fmt: skip
        self._tocar(frente_id)
        self._agendou()
        return self.tarefa(tid)

    def quando_valido(self, quando: str) -> bool:
        try:
            entender(quando, self._agora_dt(), self.fuso)
        except QuandoInvalido:
            return False
        return True

    @staticmethod
    def _tarefa(r: sqlite3.Row) -> dict[str, Any]:
        d = dict(r)
        d["regra"] = json.loads(d["regra"]) if d.get("regra") else None
        d["repete"] = bool(d["regra"] and d["regra"]["tipo"] != "uma_vez")
        return d

    def tarefa(self, tarefa_id: str) -> dict[str, Any]:
        r = self._q("SELECT * FROM tarefa WHERE id=?", (tarefa_id,))
        if not r:
            raise KeyError(tarefa_id)
        return self._tarefa(r[0])

    def tarefas(self, frente_id: str) -> list[dict[str, Any]]:
        """As que ainda vão rodar. A de uma vez que já rodou (ou a que chegou ao "até") sai da lista."""
        rows = self._q(
            "SELECT * FROM tarefa WHERE frente_id=? AND status='ativa' AND encerrada_em IS NULL ORDER BY criada_em",
            (frente_id,),
        )
        return [self._tarefa(r) for r in rows]

    def cancelar_tarefa(self, tarefa_id: str) -> bool:
        ok = self._x("UPDATE tarefa SET status='cancelada' WHERE id=? AND status='ativa'", (tarefa_id,)) > 0
        self._x("UPDATE rodada SET status='parada', motivo='tarefa cancelada' WHERE tarefa_id=? AND status='na_fila'",
                (tarefa_id,))  # fmt: skip
        self._agendou()
        return ok

    def todas_as_tarefas(self, *, proximas: int = 5) -> dict[str, Any]:
        """A tela "Tarefas agendadas": as que ainda vão rodar, de todas as frentes que não foram finalizadas, cada
        uma com a frente e a última rodada; e as próximas execuções (só de frentes ativas), em ordem."""
        rows = self._q(
            "SELECT t.*, f.nome AS frente_nome, f.inicial AS frente_inicial, f.cor AS frente_cor,"
            " f.status AS frente_status FROM tarefa t JOIN frente f ON f.id=t.frente_id"
            " WHERE t.status='ativa' AND t.encerrada_em IS NULL AND f.status!='finalizada'"
            " ORDER BY (t.proxima_em IS NULL), t.proxima_em, t.criada_em"
        )
        tarefas: list[dict[str, Any]] = []
        agenda: list[tuple[datetime, str, str]] = []
        agora = self._agora_dt()
        for r in rows:
            d = self._tarefa(r)
            d["frente"] = {"id": d.pop("frente_id"), "nome": d.pop("frente_nome"), "inicial": d.pop("frente_inicial"),
                           "cor": d.pop("frente_cor"), "status": d.pop("frente_status")}  # fmt: skip
            ult = self._q(
                "SELECT id, status, disparada_em, concluida_em, motivo, relatorio_id FROM rodada WHERE tarefa_id=?"
                " AND status!='parada' ORDER BY disparada_em DESC LIMIT 1",
                (d["id"],),
            )
            d["ultima"] = dict(ult[0]) if ult else None
            tarefas.append(d)
            if d["frente"]["status"] == "ativa" and d["proxima_em"] and d["regra"]:
                regra = Regra.de_json(d["regra"])
                t = datetime.fromisoformat(d["proxima_em"])
                for _ in range(proximas):
                    agenda.append((t, d["id"], d["titulo"]))
                    if not regra.repete:
                        break
                    seguinte = regra.proxima(max(t, agora), self.fuso)
                    if seguinte is None or seguinte <= t:
                        break
                    t = seguinte
        agenda.sort(key=lambda x: x[0])
        return {
            "tarefas": tarefas,
            "proximas": [{"em": iso(t), "tarefa_id": tid, "titulo": tit} for t, tid, tit in agenda[:proximas]],
        }

    def rodar_agora(self, tarefa_id: str) -> dict[str, Any]:
        """Rodar agora: a mesma rodada da hora marcada (aviso no celular + trabalho só de leitura), fora de hora.
        Não muda a próxima vez. Se já tem uma rodada dela na fila ou rodando, devolve essa."""
        t = self.tarefa(tarefa_id)
        if t["status"] != "ativa" or t["encerrada_em"]:
            raise Proibido("essa tarefa não está mais agendada")
        f = self._linha(t["frente_id"])
        if f["status"] != "ativa":
            raise Proibido("tarefa de frente pausada não roda; reative a frente")
        with self._lock:
            aberta = self._con.execute(
                "SELECT id FROM rodada WHERE tarefa_id=? AND status IN ('na_fila','rodando') LIMIT 1", (tarefa_id,)
            ).fetchone()
            if aberta is None:
                rid = _id()
                agora = self._agora()
                self._con.execute(
                    "INSERT INTO rodada(id,tarefa_id,frente_id,previsto_em,disparada_em,aviso_texto)"
                    " VALUES (?,?,?,?,?,?)",
                    (rid, tarefa_id, t["frente_id"], agora, agora, "Você pediu para rodar agora."),
                )  # fmt: skip
            else:
                rid = aberta[0]
        self._agendou()
        return self.rodada(rid)

    # ------------------------------------------------------------------ agendador (ver alice.agendador)

    def _retomar_tarefas(self, frente_id: str) -> None:
        """Ao reativar: a que se repete segue da próxima vez; a de uma vez que venceu na pausa não roda."""
        agora = self._agora_dt()
        for r in self._q(
            "SELECT * FROM tarefa WHERE frente_id=? AND status='ativa' AND encerrada_em IS NULL"
            " AND proxima_em IS NOT NULL AND proxima_em<=?",
            (frente_id, iso(agora)),
        ):
            regra = Regra.de_json(json.loads(r["regra"]))
            if regra.repete:
                prox = regra.proxima(agora, self.fuso)
                self._x(
                    "UPDATE tarefa SET proxima_em=?, encerrada_em=? WHERE id=?",
                    (iso(prox) if prox else None, None if prox else iso(agora), r["id"]),
                )
            else:
                era = quando_curto(datetime.fromisoformat(r["proxima_em"]), agora, self.fuso)
                self._x("UPDATE tarefa SET encerrada_em=? WHERE id=?", (iso(agora), r["id"]))
                self.evento(frente_id, f"A tarefa “{r['titulo']}” era para {era} e não rodou: a frente estava pausada.")
        self._agendou()

    def disparar_vencidas(self, agora: datetime) -> list[dict[str, Any]]:
        """Tarefas de frentes ativas cuja hora chegou viram rodadas na fila e passam para a próxima vez. Uma rodada
        por tarefa por volta, mesmo que várias ocorrências tenham passado; ver as regras de tarefa perdida em
        ``alice.agendador``. Seguro rodar de novo: o que já disparou não dispara."""
        novas: list[dict[str, Any]] = []
        with self._lock:
            rows = self._con.execute(
                "SELECT t.*, f.nome AS frente_nome FROM tarefa t JOIN frente f ON f.id=t.frente_id"
                " WHERE t.status='ativa' AND t.encerrada_em IS NULL AND t.proxima_em IS NOT NULL"
                " AND t.proxima_em<=? AND f.status='ativa' ORDER BY t.proxima_em",
                (iso(agora),),
            ).fetchall()
            for r in rows:
                regra = Regra.de_json(json.loads(r["regra"]))
                venc = ocorrencias_vencidas(regra, datetime.fromisoformat(r["proxima_em"]), agora, self.fuso)
                ultima = venc[-1]
                roda = not regra.repete or agora - ultima <= TOLERANCIA_RECORRENTE
                prox = regra.proxima(agora, self.fuso) if regra.repete else None
                self._con.execute(
                    "UPDATE tarefa SET ultima_em=?, proxima_em=?, encerrada_em=? WHERE id=?",
                    (iso(ultima), iso(prox) if prox else None, None if prox else iso(agora), r["id"]),
                )
                perdidas = venc[:-1] if roda else venc
                if perdidas:
                    if len(perdidas) == 1:
                        txt = (f"A tarefa “{r['titulo']}” não rodou {quando_curto(perdidas[0], agora, self.fuso)}"
                               " porque a Alice estava desligada.")  # fmt: skip
                    else:
                        desde = quando_curto(perdidas[0], agora, self.fuso)
                        txt = (f"A tarefa “{r['titulo']}” não rodou {len(perdidas)} vezes, desde {desde}, porque a"
                               " Alice estava desligada.")  # fmt: skip
                    self.evento(r["frente_id"], txt)
                if not roda:
                    continue
                atrasada = agora - ultima > ATRASO_QUE_SE_DIZ
                # O texto do aviso, que sai quando o relatório fica pronto (``Trabalhador._avisar_rodada``).
                texto = f"Tarefa agendada {_das_hora(ultima, self.fuso)}."
                if atrasada:
                    texto = f"Tarefa agendada para {quando_curto(ultima, agora, self.fuso)}."
                rid = _id()
                self._con.execute(
                    "INSERT INTO rodada(id,tarefa_id,frente_id,previsto_em,disparada_em,atrasada,aviso_titulo,"
                    "aviso_texto) VALUES (?,?,?,?,?,?,?,?)",
                    (rid, r["id"], r["frente_id"], iso(ultima), iso(agora), int(atrasada),
                     f"{r['frente_nome']}: {r['titulo']}"[:120], texto),
                )  # fmt: skip
                novas.append(self.rodada(rid))
        return novas

    def rodada(self, rodada_id: str) -> dict[str, Any]:
        r = self._q(
            "SELECT r.*, t.titulo, t.quando FROM rodada r JOIN tarefa t ON t.id=r.tarefa_id WHERE r.id=?",
            (rodada_id,),
        )
        if not r:
            raise KeyError(rodada_id)
        d = dict(r[0])
        d["atrasada"] = bool(d["atrasada"])
        return d

    def ha_rodada_na_fila(self) -> bool:
        return bool(self._q("SELECT 1 FROM rodada WHERE status='na_fila' LIMIT 1"))

    def proximo_vencimento(self) -> datetime | None:
        r = self._q(
            "SELECT MIN(t.proxima_em) FROM tarefa t JOIN frente f ON f.id=t.frente_id WHERE t.status='ativa'"
            " AND t.encerrada_em IS NULL AND f.status='ativa'"
        )[0][0]
        return datetime.fromisoformat(r) if r else None

    def proxima_rodada(self) -> dict[str, Any] | None:
        """A próxima rodada a rodar, numa frente ativa. Marca como rodando."""
        with self._lock:
            r = self._con.execute(
                "SELECT r.id FROM rodada r JOIN frente f ON f.id=r.frente_id JOIN tarefa t ON t.id=r.tarefa_id"
                " WHERE r.status='na_fila' AND f.status='ativa' AND t.status='ativa' ORDER BY r.disparada_em LIMIT 1"
            ).fetchone()
            if r is None:
                return None
            self._con.execute("UPDATE rodada SET status='rodando' WHERE id=?", (r[0],))
        return self.rodada(r[0])

    def _fechar_rodada(
        self, rodada_id: str, status: str, *, relatorio_id: str | None = None, motivo: str = ""
    ) -> dict[str, Any]:
        self._x(
            "UPDATE rodada SET status=?, concluida_em=?, relatorio_id=?, motivo=? WHERE id=? AND status='rodando'",
            (status, self._agora(), relatorio_id, motivo, rodada_id),
        )
        return self.rodada(rodada_id)

    def concluir_rodada(self, rodada_id: str, relatorio: dict[str, Any], *, duracao_s: int | None = None) -> dict:
        """Entrega o relatório da tarefa agendada na frente (tipo "tarefa")."""
        r = self.rodada(rodada_id)
        if r["status"] != "rodando":
            return r
        rel = dict(relatorio)
        if not str(rel.get("titulo") or "").strip():
            rel["titulo"] = r["titulo"]
        rid = self._novo_relatorio(r["frente_id"], None, "tarefa", rel, duracao_s)
        self._x("UPDATE relatorio SET tarefa_id=? WHERE id=?", (r["tarefa_id"], rid))
        out = self._fechar_rodada(rodada_id, "concluida", relatorio_id=rid)
        titulo = self.relatorio(rid)["titulo"]
        self.evento(r["frente_id"], f"Ficou pronto o relatório da tarefa agendada: {titulo}.")
        self._tocar(r["frente_id"])
        self._mudou(r["frente_id"], "relatorio")
        return out

    def rodada_lembrete(self, rodada_id: str) -> dict:
        """Tarefa que era só lembrete (de antes de Avisos existir): sai das tarefas agendadas. Quem chama cria o
        lembrete com a mesma regra (ver ``Trabalhador.ao_virar_lembrete``)."""
        r = self.rodada(rodada_id)
        if r["status"] != "rodando":
            return r
        self._x("UPDATE tarefa SET encerrada_em=? WHERE id=? AND encerrada_em IS NULL", (self._agora(), r["tarefa_id"]))
        self.evento(r["frente_id"], f"“{r['titulo']}” era só para lembrar e passou para Avisos.")
        self._agendou()
        return self._fechar_rodada(rodada_id, "lembrete")

    def falhou_rodada(self, rodada_id: str, motivo: str) -> dict:
        r = self.rodada(rodada_id)
        if r["status"] != "rodando":
            return r
        self.evento(r["frente_id"], f"A tarefa agendada “{r['titulo']}” não terminou: {motivo}"[:300])
        return self._fechar_rodada(rodada_id, "falhou", motivo=motivo[:300])

    # ------------------------------------------------------------------ o que espera ele

    def esperam_voce(self, frente_id: str) -> list[dict[str, Any]]:
        out = []
        for d in self.demandas(frente_id, abertas=True):
            if d["status"] == "proposta":
                out.append({"tipo": "proposta", "titulo": d["texto"].splitlines()[0], "ref": d["id"]})
            elif d["status"] == "pergunta":
                out.append({"tipo": "pergunta", "titulo": d["texto"].splitlines()[0], "ref": d["id"]})
        for r in self._q(
            "SELECT id, titulo FROM relatorio WHERE frente_id=? AND tipo!='final' AND lido=0 AND arquivado=0"
            " AND substituido_por IS NULL ORDER BY criado_em DESC",
            (frente_id,),
        ):
            out.append({"tipo": "relatorio", "titulo": r[1], "ref": r[0]})
        return out

    def pendencias(self) -> list[dict[str, Any]]:
        """Encaixe para a fila de aprovação única (etapa 5): tudo das frentes que espera o sim dele."""
        out = []
        for r in self._q(
            "SELECT d.id, d.texto, d.motivo, d.criada_em, f.id, f.nome FROM demanda d JOIN frente f"
            " ON f.id=d.frente_id WHERE d.status='proposta' ORDER BY d.criada_em"
        ):
            out.append(
                {"tipo": "proposta_demanda", "id": r[0], "titulo": r[1].splitlines()[0], "motivo": r[2],
                 "criada_em": r[3], "frente": {"id": r[4], "nome": r[5]}}
            )  # fmt: skip
        for s in self.sugestoes():
            out.append(
                {"tipo": f"sugestao_{s['tipo']}", "id": s["id"], "titulo": s["titulo"], "criada_em": s["criada_em"]}
            )
        return out

    # ------------------------------------------------------------------ sugestões da Alice

    def _sugestao(self, r: sqlite3.Row) -> dict[str, Any]:
        d = dict(r)
        d.update(json.loads(d.pop("dados")))
        return d

    def sugerir_frente(
        self,
        nome: str,
        *,
        motivo: str,
        para_que_serve: str = "",
        trechos: list[dict[str, Any]],
        tarefa: dict[str, str] | None = None,
        assunto: str | None = None,
    ) -> dict[str, Any] | None:
        """Sugestão de frente nova. `trechos`: episodio_id, conversa_id, mensagem_id, chat, origem, quem, em,
        texto, marcado (a Alice deixa desmarcado o que é incerto) e nota.

        Uma frente aparece uma vez só, com qualquer nome. O assunto é o mesmo quando metade ou mais dos trechos
        marcados já está numa frente ou numa sugestão, ou quando o nome é o de uma frente ou sugestão que já
        existe. Aí os trechos novos vão para lá:
        - sugestão esperando resposta: ela cresce, e a frente nasce com tudo quando ele aceitar;
        - "Agora não" ou recusada: ela guarda os trechos novos e continua fora da lista (não volta sozinha);
        - frente que já existe: vira sugestão de ligar os trechos a ela (o mesmo cartão "Ligar à frente X").
        Devolve a sugestão criada ou que mudou; None quando nada mudou."""
        assunto = sem_acento(assunto or nome).strip()
        if not trechos or self._q("SELECT 1 FROM nao_sugerir WHERE assunto=?", (assunto,)):
            return None
        trechos = [{**t, "marcado": bool(t.get("marcado", True))} for t in trechos]
        sugs = self._sugestoes_de_criar()
        na_sug = {t["episodio_id"]: s["id"] for s in sugs for t in s["trechos"]}
        na_frente = {e: fs[0]["id"] for e, fs in self.frentes_do_episodio(t["episodio_id"] for t in trechos).items()}
        na_mover = self._episodios_em_mover()
        novos = [
            t for t in trechos if t["episodio_id"] not in na_sug and t["episodio_id"] not in na_frente
            and t["episodio_id"] not in na_mover
        ]  # fmt: skip

        # Para onde vai: quem já tem metade ou mais dos trechos marcados; senão, o mesmo nome.
        marcados = [t for t in trechos if t["marcado"]]
        votos: dict[tuple[str, str], int] = {}
        for t in marcados:
            e = t["episodio_id"]
            onde = (
                ("sugestao", na_sug[e]) if e in na_sug
                else ("frente", na_frente[e]) if e in na_frente
                else ("frente", na_mover[e]) if e in na_mover
                else None
            )  # fmt: skip
            if onde:
                votos[onde] = votos.get(onde, 0) + 1
        alvo = max(votos, key=votos.__getitem__) if votos else None
        if alvo and 2 * votos[alvo] < len(marcados):
            alvo = None
        if alvo is None:
            mesmo_nome = [s for s in sugs if s["assunto"] == assunto]
            if mesmo_nome:
                alvo = ("sugestao", mesmo_nome[0]["id"])
            elif (f := self.por_nome(nome)) and sem_acento(f["nome"]) == sem_acento(nome):
                alvo = ("frente", f["id"])

        if alvo and alvo[0] == "frente":
            return self._sugerir_ligar(alvo[1], [t for t in novos if t["marcado"]], motivo)
        if alvo:
            return self._crescer_sugestao(alvo[1], novos, tarefa)
        if not any(t["marcado"] for t in novos):
            return None
        dados = {
            "titulo": f"Criar a frente {nome.strip()}",
            "nome": nome.strip(),
            "motivo": motivo.strip(),
            "para_que_serve": para_que_serve.strip(),
            "trechos": novos[:20],
            "tarefa": tarefa,
        }
        sid = _id()
        self._x(
            "INSERT INTO sugestao(id,tipo,dados,assunto,criada_em) VALUES (?,?,?,?,?)",
            (sid, "criar_frente", json.dumps(dados, ensure_ascii=False), assunto, self._agora()),
        )
        return self.sugestao(sid)

    def _sugestoes_de_criar(self) -> list[dict[str, Any]]:
        """Sugestões de frente nova sem o sim dele: pendentes, adiadas ("Agora não") e recusadas."""
        rows = self._q(
            "SELECT * FROM sugestao WHERE tipo='criar_frente' AND status IN ('pendente','adiada','recusada')"
            " ORDER BY criada_em DESC"
        )
        return [self._sugestao(r) for r in rows]

    def _episodios_em_mover(self) -> dict[str, str]:
        """Trechos que já têm sugestão de ligar a uma frente, aceita ou não: episodio_id -> frente."""
        out: dict[str, str] = {}
        for (dados,) in self._q("SELECT dados FROM sugestao WHERE tipo='mover_trecho' ORDER BY criada_em"):
            d = json.loads(dados)
            out.update(dict.fromkeys(d.get("episodio_ids") or [], d["para"]))
        return out

    def _crescer_sugestao(
        self, sugestao_id: str, novos: list[dict[str, Any]], tarefa: dict[str, str] | None
    ) -> dict[str, Any] | None:
        """Trechos novos do mesmo assunto entram na sugestão que já existe, em vez de nascer outra."""
        s = self.sugestao(sugestao_id)
        if not novos and (s.get("tarefa") or not tarefa):
            return None
        dados = {k: s[k] for k in ("titulo", "nome", "motivo", "para_que_serve", "trechos", "tarefa")}
        dados["trechos"] = (s["trechos"] + novos)[:20]
        dados["tarefa"] = s.get("tarefa") or tarefa
        mudou = self._x(
            "UPDATE sugestao SET dados=? WHERE id=? AND status=?",
            (json.dumps(dados, ensure_ascii=False), sugestao_id, s["status"]),
        )
        return self.sugestao(sugestao_id) if mudou else None

    def _sugerir_ligar(self, frente_id: str, novos: list[dict[str, Any]], motivo: str) -> dict[str, Any] | None:
        """Trechos soltos do assunto de uma frente que já existe: sugere ligar a ela (um cartão por conversa)."""
        f = self._linha(frente_id)
        if f["status"] != "ativa" or not novos:
            return None
        por_conversa: dict[str, list[dict[str, Any]]] = {}
        for t in novos:
            if t.get("conversa_id") and t.get("mensagem_id") is not None:
                por_conversa.setdefault(t["conversa_id"], []).append(t)
        feita = None
        for cid, ts in por_conversa.items():
            feita = (
                self.sugerir_mover(
                    de="",
                    para=frente_id,
                    episodio_ids=[t["episodio_id"] for t in ts],
                    conversa_id=cid,
                    mensagem_ids=[int(t["mensagem_id"]) for t in ts],
                    motivo=motivo.strip() or f"Estes trechos parecem ser de {f['nome']}.",
                    chat=ts[0].get("chat", ""),
                )
                or feita
            )
        return feita

    def episodios_sugeridos(self) -> set[str]:
        """Trechos que já estão numa sugestão: de frente nova sem o sim dele (pendente, "Agora não" ou recusada)
        ou de ligar a uma frente. Esses não vão de novo ao modelo."""
        return {t["episodio_id"] for s in self._sugestoes_de_criar() for t in s["trechos"]} | set(
            self._episodios_em_mover()
        )

    def nomes_sugeridos(self, limite: int = 20) -> list[str]:
        """Nomes das sugestões de frente nova ainda sem um sim dele, as mais recentes primeiro."""
        return [s["nome"] for s in self._sugestoes_de_criar()[:limite]]

    def sugerir_mover(
        self,
        *,
        de: str,
        para: str,
        episodio_ids: list[str],
        conversa_id: str,
        mensagem_ids: list[int],
        motivo: str,
        chat: str = "",
    ) -> dict[str, Any] | None:
        """Ligar trechos à frente `para`, tirando de `de` (vazio: trecho solto, fora de qualquer frente)."""
        assunto = f"mover:{conversa_id}:{para}:{','.join(map(str, mensagem_ids))}"
        if self._q("SELECT 1 FROM sugestao WHERE assunto=?", (assunto,)):
            return None
        alvo = self._linha(para)
        dados = {
            "titulo": f"Ligar à frente {alvo['nome']}",
            "de": de,
            "para": para,
            "para_nome": alvo["nome"],
            "episodio_ids": episodio_ids,
            "conversa_id": conversa_id,
            "mensagem_ids": mensagem_ids,
            "motivo": motivo,
            "chat": chat,
        }
        sid = _id()
        self._x(
            "INSERT INTO sugestao(id,tipo,dados,assunto,criada_em) VALUES (?,?,?,?,?)",
            (sid, "mover_trecho", json.dumps(dados, ensure_ascii=False), assunto, self._agora()),
        )
        return self.sugestao(sid)

    def sugestao(self, sugestao_id: str) -> dict[str, Any]:
        r = self._q("SELECT * FROM sugestao WHERE id=?", (sugestao_id,))
        if not r:
            raise KeyError(sugestao_id)
        return self._sugestao(r[0])

    def sugestoes(self, *, tipo: str | None = None, conversa_id: str | None = None) -> list[dict[str, Any]]:
        rows = self._q("SELECT * FROM sugestao WHERE status='pendente' ORDER BY criada_em DESC")
        out = [self._sugestao(r) for r in rows]
        if tipo:
            out = [s for s in out if s["tipo"] == tipo]
        if conversa_id:
            out = [s for s in out if s.get("conversa_id") == conversa_id]
        return out

    def aceitar_sugestao(
        self,
        sugestao_id: str,
        *,
        nome: str | None = None,
        cor: str | None = None,
        para_que_serve: str | None = None,
        trechos: list[str] | None = None,
        com_tarefa: bool = True,
    ) -> dict[str, Any]:
        """Criar a frente com o que ele deixou marcado (`trechos`: episodio_ids), ou mover o trecho."""
        s = self.sugestao(sugestao_id)
        if s["status"] != "pendente":
            raise Proibido("essa sugestão já foi resolvida")
        if s["tipo"] == "mover_trecho":
            de, para = s["de"], s["para"]
            for eid, mid in zip(s["episodio_ids"], s["mensagem_ids"], strict=False):
                if de:  # vazio: trecho solto, que não estava em frente nenhuma
                    self.desligar_trecho(de, eid)
                self.ligar_trecho(
                    para, eid, conversa_id=s["conversa_id"], mensagem_id=mid, titulo_chat=s.get("chat", "")
                )
            frente = self.obter(para)
        else:
            frente = self.criar(nome or s["nome"], para_que_serve=para_que_serve or s["para_que_serve"], cor=cor)
            escolhidos = (
                set(trechos) if trechos is not None else {t["episodio_id"] for t in s["trechos"] if t["marcado"]}
            )
            for t in s["trechos"]:
                if t["episodio_id"] in escolhidos:
                    self.ligar_trecho(
                        frente["id"],
                        t["episodio_id"],
                        conversa_id=t.get("conversa_id"),
                        mensagem_id=t.get("mensagem_id"),
                        origem=t.get("origem", "app"),
                        titulo_chat=t.get("chat", ""),
                    )
            if com_tarefa and s.get("tarefa"):
                try:
                    self.agendar(frente["id"], s["tarefa"]["titulo"], s["tarefa"]["quando"])
                except QuandoInvalido as e:  # a frente nasce do mesmo jeito; ele agenda de novo se quiser
                    self.evento(frente["id"], f"A tarefa “{s['tarefa']['titulo']}” não foi agendada: {e}")
            self.evento(frente["id"], "Você criou a frente a partir da sugestão da Alice.")
            frente = self.obter(frente["id"])
        self._x("UPDATE sugestao SET status='aceita', resolvida_em=? WHERE id=?", (self._agora(), sugestao_id))
        return frente

    def recusar_sugestao(self, sugestao_id: str, *, nao_sugerir: bool = False) -> None:
        s = self.sugestao(sugestao_id)
        self._x("UPDATE sugestao SET status='recusada', resolvida_em=? WHERE id=?", (self._agora(), sugestao_id))
        if nao_sugerir and s["tipo"] == "criar_frente":
            self._x("INSERT OR IGNORE INTO nao_sugerir(assunto,em) VALUES (?,?)", (s["assunto"], self._agora()))

    def adiar_sugestao(self, sugestao_id: str) -> None:
        """ "Agora não": sai do topo da lista, sem bloquear o assunto."""
        self.sugestao(sugestao_id)
        self._x("UPDATE sugestao SET status='adiada', resolvida_em=? WHERE id=?", (self._agora(), sugestao_id))

    # ------------------------------------------------------------------ WhatsApp e fila de aprovação (etapa 5)
    # Trechos de conversas do WhatsApp (uma mensagem cada), ligados a frentes. A fila mostra em que frente o
    # trecho que um rascunho responde entrou; Conectores > WhatsApp > Conversas mostra as frentes de cada uma.

    def nomes(self, ids: list[str]) -> list[str]:
        if not ids:
            return []
        q = ",".join("?" * len(ids))
        por_id = {r[0]: r[1] for r in self._q(f"SELECT id, nome FROM frente WHERE id IN ({q})", ids)}  # noqa: S608
        return [por_id[i] for i in ids if i in por_id]

    def do_trecho(self, trecho: str) -> list[str]:
        rows = self._q(
            "SELECT t.frente_id FROM trecho_frente t JOIN frente f ON f.id=t.frente_id WHERE t.trecho=?"
            " ORDER BY lower(f.nome)",
            (trecho,),
        )
        return [r[0] for r in rows]

    def definir_trecho(self, trecho: str, conversa: str, frente_ids: list[str]) -> list[str]:
        """Troca as frentes do trecho (lista vazia = nenhuma). Ids que não existem são recusados."""
        ids = list(dict.fromkeys(frente_ids))
        for fid in ids:
            self._linha(fid)
        with self._lock:
            self._con.execute("BEGIN")
            try:
                self._con.execute("DELETE FROM trecho_frente WHERE trecho=?", (trecho,))
                self._con.executemany(
                    "INSERT INTO trecho_frente(trecho,frente_id,conversa,criado_em) VALUES (?,?,?,?)",
                    [(trecho, f, conversa, self._agora()) for f in ids],
                )
                self._con.execute("COMMIT")
            except Exception:
                self._con.execute("ROLLBACK")
                raise
        return self.do_trecho(trecho)

    def ligar_trechos(self, frente_id: str, conversa: str, trechos: list[str]) -> int:
        self._linha(frente_id)
        with self._lock:
            cur = self._con.executemany(
                "INSERT OR IGNORE INTO trecho_frente(trecho,frente_id,conversa,criado_em) VALUES (?,?,?,?)",
                [(t, frente_id, conversa, self._agora()) for t in trechos],
            )
        return cur.rowcount

    def da_conversa_whatsapp(self, conversa: str) -> list[dict[str, Any]]:
        """Frentes que uma conversa do WhatsApp alimenta, com o número de trechos de cada uma."""
        rows = self._q(
            "SELECT f.id, f.nome, f.inicial, f.cor, f.status, count(*) AS trechos FROM trecho_frente t"
            " JOIN frente f ON f.id=t.frente_id WHERE t.conversa=? GROUP BY f.id ORDER BY trechos DESC,"
            " lower(f.nome)",
            (conversa,),
        )
        return [dict(r) for r in rows]

    def trechos_whatsapp(self, conversa: str, frente_id: str) -> list[str]:
        """Os trechos (ids de mensagem) de uma conversa do WhatsApp que estão numa frente."""
        rows = self._q("SELECT trecho FROM trecho_frente WHERE conversa=? AND frente_id=?", (conversa, frente_id))
        return [r[0] for r in rows]

    def tirar_trecho_whatsapp(self, trecho: str, frente_id: str) -> bool:
        """Ele tirou o trecho desta frente (tela "Ver trechos"). Frente finalizada fica só para consulta."""
        if self._linha(frente_id)["status"] == "finalizada":
            raise Proibido("frente finalizada fica só para consulta; reative para mudar os trechos")
        return self._x("DELETE FROM trecho_frente WHERE trecho=? AND frente_id=?", (trecho, frente_id)) > 0

    def religar_trecho_whatsapp(self, trecho: str, frente_id: str, conversa: str) -> bool:
        """Desfazer de "Tirar desta frente": é ele mesmo agindo, então não passa por Aprovações."""
        if self._linha(frente_id)["status"] == "finalizada":
            raise Proibido("frente finalizada fica só para consulta; reative para mudar os trechos")
        return (
            self._x(
                "INSERT OR IGNORE INTO trecho_frente(trecho,frente_id,conversa,criado_em) VALUES (?,?,?,?)",
                (trecho, frente_id, conversa, self._agora()),
            )
            > 0
        )

    def esquecer_trechos(self, trechos: list[str]) -> None:
        with self._lock:
            self._con.executemany("DELETE FROM trecho_frente WHERE trecho=?", [(t,) for t in trechos])

    def esquecer_conversa_whatsapp(self, conversa: str) -> None:
        self._x("DELETE FROM trecho_frente WHERE conversa=?", (conversa,))

    def criar_ou_obter(self, nome: str) -> dict[str, Any]:
        """A frente com este nome (sem diferença de maiúsculas), ou uma nova."""
        nome = " ".join(nome.split())[:60]
        r = self._q("SELECT id FROM frente WHERE lower(nome)=lower(?)", (nome,))
        return self.obter(r[0][0]) if r else self.criar(nome)
