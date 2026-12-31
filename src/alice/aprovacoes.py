"""Fila de aprovação: tudo que a Alice quer fazer em nome do Felipe espera aqui.

Uma fila só para mensagens em nome dele, ações de ferramenta, pedidos de segredo e sugestões (frente nova,
vínculo de trecho). O ciclo de vida de um pedido:

- ``pendente``: esperando o sim. Vence em 24 h (``vencida``). Se a conversa andou depois do rascunho, ele
  continua pendente, mas marcado como desatualizado (aprovar pede ``mesmo_assim``). Se o Felipe respondeu
  direto no WhatsApp, a Alice descarta o rascunho (``descartada``).
- ``aprovada``: assinada por este PC, vale 30 minutos e vai para a fila de envio.
- ``falhou``: o envio não saiu; volta com o motivo e dá para tentar de novo enquanto a aprovação vale.
  Venceu a aprovação: o pedido volta a ``pendente`` e a Alice pede de novo.
- ``enviada`` (mensagem, com entregue e lida) ou ``feita`` (outros tipos).
- ``recusada`` (por ele, com motivo opcional, ou envio cancelado por ele), ``cancelada`` (a conversa andou
  depois da aprovação e antes do envio: a aprovação cai e ele é avisado). Recusadas, canceladas, descartadas
  e vencidas podem ser reabertas como rascunho.
"""

from __future__ import annotations

import contextlib
import json
import re
import sqlite3
import threading
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from .assinatura import Assinador, canonico, resumo_texto
from .formas import limpar

TIPOS = ("mensagem", "ferramenta", "segredo", "frente", "navegador", "convite")
PENDENTE, APROVADA, FALHOU, ENVIADA, FEITA = "pendente", "aprovada", "falhou", "enviada", "feita"
RECUSADA, CANCELADA, DESCARTADA, VENCIDA = "recusada", "cancelada", "descartada", "vencida"
ABAS = {
    "pendentes": (PENDENTE,),
    "aprovadas": (APROVADA, FALHOU, ENVIADA, FEITA),
    "recusadas": (RECUSADA, CANCELADA, DESCARTADA, VENCIDA),
}
VALIDADE = timedelta(minutes=30)
VENCIMENTO = timedelta(hours=24)
JANELA_HISTORICO = timedelta(days=30)
# Tipos que, aprovados pelo celular, pedem a digital (ou o PIN do aparelho). Outros pedem quando os dados dizem
# (``digital``: uma ação do navegador que envia, compra, posta ou exclui).
PEDEM_DIGITAL = ("mensagem", "segredo", "convite")
# Tipos que, se o envio não sai, voltam a Pendentes com o motivo (o convite da agenda: nada sai pela metade).
VOLTAM_A_PENDENTE = ("convite",)
_SEM_VENCIMENTO = object()
_JSON = ("responde", "lembrancas", "dados", "desatualizado", "aprovacao")
# {{cofre:Plano de saúde/Carteirinha}} numa mensagem: o valor entra só na hora de mandar
LUGAR_DO_COFRE = re.compile(r"\{\{\s*cofre:([^{}|]+?)(?:\|[^{}]*)?\s*\}\}")
_MARCA = re.compile(r"\[\[(.+?)\]\]", re.S)

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS pedido(
  id TEXT PRIMARY KEY,
  tipo TEXT NOT NULL,
  estado TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  resolvido_em TEXT,
  origem TEXT NOT NULL DEFAULT 'alice',      -- alice (ela sugeriu) ou pedido (ele pediu numa conversa)
  por_que TEXT NOT NULL DEFAULT '',
  conversa_origem TEXT,                      -- conversa com a Alice em que ele pediu
  destino TEXT NOT NULL DEFAULT '',          -- para quem (nome)
  conversa_ext TEXT,                         -- conversa do WhatsApp
  trecho TEXT,                               -- mensagem que o rascunho responde
  responde TEXT,                             -- {nome, em, texto}
  base_em TEXT,                              -- última mensagem da conversa quando o rascunho foi escrito
  texto_alice TEXT NOT NULL DEFAULT '',      -- o que a Alice escreveu ([[ ]] = veio da memória)
  texto TEXT NOT NULL DEFAULT '',            -- o que vai sair (a versão dele, se editou)
  editado INTEGER NOT NULL DEFAULT 0,
  versoes INTEGER NOT NULL DEFAULT 1,
  lembrancas TEXT,                           -- o que ela usou da memória
  dados TEXT,                                -- carga de ferramenta, segredo ou sugestão
  desatualizado TEXT,                        -- {nome, em, texto}: a conversa andou depois do rascunho
  aprovado_em TEXT, aprovado_onde TEXT, aparelho TEXT, confirmado_com TEXT,
  aprovacao TEXT,                            -- {dados, assinatura}
  expira_em TEXT,                            -- validade da aprovação
  vence_em TEXT,                             -- vencimento do pendente
  motivo TEXT,                               -- o motivo dele ao recusar
  nota TEXT,                                 -- por que saiu da fila (descarte, cancelamento, vencimento)
  falha TEXT,                                -- por que o envio não saiu
  entrega TEXT,                              -- enviada, entregue, lida
  envio_id TEXT);
CREATE INDEX IF NOT EXISTS pedido_estado ON pedido(estado, atualizado_em);
CREATE INDEX IF NOT EXISTS pedido_conversa ON pedido(conversa_ext, estado);
CREATE INDEX IF NOT EXISTS pedido_envio ON pedido(envio_id);
CREATE TABLE IF NOT EXISTS aviso(
  seq INTEGER PRIMARY KEY AUTOINCREMENT, em TEXT NOT NULL, titulo TEXT NOT NULL, texto TEXT NOT NULL,
  caminho TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT '',             -- lembrete, lembretes, relatorio... ou mudou (não é aviso: ver avisos)
  ref TEXT NOT NULL DEFAULT '');             -- do que se trata, em JSON (o lembrete e a vez dele)
"""


class PedidoInexistente(KeyError):
    pass


class Conflito(RuntimeError):
    """O pedido não está num estado que permita isso (já resolvido, desatualizado, aprovação vencida)."""


class ConfirmacaoNecessaria(PermissionError):
    """Aprovar pelo celular uma mensagem em nome dele ou um segredo pede a digital (ou o PIN)."""


class FalhaEnvio(RuntimeError):
    """O envio não saiu. A mensagem é o motivo, em português, para mostrar ao Felipe."""


@dataclass(frozen=True)
class Origem:
    onde: str = "pc"  # pc ou celular
    aparelho: str | None = None
    confirmado_com: str | None = None  # digital ou pin, quando aprovado pelo celular


def sem_marcas(texto: str) -> str:
    """O texto que sai de verdade: sem as marcas [[ ]] de memória."""
    return _MARCA.sub(lambda m: m.group(1), texto)


def _iso(dt: datetime) -> str:
    return dt.astimezone(UTC).isoformat(timespec="seconds")


def _dt(iso: str | None) -> datetime | None:
    if not iso:
        return None
    d = datetime.fromisoformat(iso)
    return d if d.tzinfo else d.replace(tzinfo=UTC)


class Aprovacoes:
    # O que um executor devolve quando a ação continua em segundo plano: o pedido fica aprovado até ``terminou``.
    EM_ANDAMENTO = object()

    def __init__(
        self,
        db: str | Path,
        assinador: Assinador | None,
        *,
        relogio: Callable[[], datetime] | None = None,
        validade: timedelta = VALIDADE,
        vencimento: timedelta = VENCIMENTO,
    ):
        db = Path(db)
        db.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.executescript(_ESQUEMA)
        tem = {r["name"] for r in self._con.execute("PRAGMA table_info(aviso)")}
        for col in ("tipo", "ref"):  # entraram com os lembretes
            if col not in tem:
                self._con.execute(f"ALTER TABLE aviso ADD COLUMN {col} TEXT NOT NULL DEFAULT ''")
        self.assinador = assinador
        self.agora = relogio or (lambda: datetime.now(UTC))
        self.validade, self.vencimento = validade, vencimento
        # Quem envia uma mensagem aprovada (o WhatsApp) e quem executa os outros tipos (frente, ferramenta...).
        self.completar: Callable[..., str] = lambda texto, para="": texto  # ver alice.guardados.pedidos
        self.enviador: Callable[[dict[str, Any]], str] | None = None
        self.executores: dict[str, Callable[[dict[str, Any]], Any]] = {}
        # Chamado depois de cada mudança (por exemplo, para a tela atualizar o número na barra).
        self.ao_mudar: Callable[[], None] | None = None
        # O arquivo que vai junto de uma mensagem, como está agora: {sha256, nome, ...}, ou None se não existe mais.
        self.arquivo_atual: Callable[[str], dict[str, Any] | None] = lambda _aid: None
        # Avisado quando ele recusa um pedido de um tipo (o navegador desiste da ação do lado de lá).
        self.ao_recusar: dict[str, Callable[[dict[str, Any]], None]] = {}
        # Avisado depois de cada pedido feito (ou que não deu), para o histórico do que a Alice fez.
        self.ao_fazer: Callable[[dict[str, Any]], None] | None = None

    # --- leitura -------------------------------------------------------------------------
    def _linha(self, r: sqlite3.Row | None) -> dict[str, Any] | None:
        if r is None:
            return None
        d = dict(r)
        for k in _JSON:
            d[k] = json.loads(d[k]) if d[k] else None
        d["editado"] = bool(d["editado"])
        d["aba"] = next(a for a, es in ABAS.items() if d["estado"] in es)
        return d

    def obter(self, pid: str) -> dict[str, Any] | None:
        with self._lock:
            return self._linha(self._con.execute("SELECT * FROM pedido WHERE id=?", (pid,)).fetchone())

    def _exigir(self, pid: str) -> dict[str, Any]:
        p = self.obter(pid)
        if p is None:
            raise PedidoInexistente(pid)
        return p

    def listar(self, aba: str = "pendentes") -> list[dict[str, Any]]:
        if aba not in ABAS:
            raise ValueError("aba inválida")
        estados = ABAS[aba]
        q = ",".join("?" * len(estados))
        args: list[Any] = list(estados)
        filtro = ""
        if aba != "pendentes":  # o histórico mostra os últimos 30 dias
            filtro = " AND atualizado_em >= ?"
            args.append(_iso(self.agora() - JANELA_HISTORICO))
        # Falha de envio primeiro: é a única coisa de Aprovadas que pede atenção.
        ordem = "CASE estado WHEN 'falhou' THEN 0 ELSE 1 END, " if aba == "aprovadas" else ""
        with self._lock:
            rows = self._con.execute(
                f"SELECT * FROM pedido WHERE estado IN ({q}){filtro} ORDER BY {ordem}atualizado_em DESC, rowid DESC",  # noqa: S608
                args,
            ).fetchall()
        return [self._linha(r) for r in rows]  # type: ignore[misc]

    def contar(self, aba: str = "pendentes") -> int:
        return len(self.listar(aba))

    def resolvidas_hoje(self) -> int:
        """Quantos saíram da fila hoje (hora local), por qualquer caminho."""
        inicio = self.agora().astimezone().replace(hour=0, minute=0, second=0, microsecond=0)
        with self._lock:
            return self._con.execute("SELECT count(*) FROM pedido WHERE resolvido_em >= ?", (_iso(inicio),)).fetchone()[
                0
            ]

    def da_conversa(self, conversa_ext: str, estados: tuple[str, ...]) -> list[dict[str, Any]]:
        q = ",".join("?" * len(estados))
        with self._lock:
            rows = self._con.execute(
                f"SELECT * FROM pedido WHERE conversa_ext=? AND estado IN ({q}) ORDER BY criado_em",  # noqa: S608
                (conversa_ext, *estados),
            ).fetchall()
        return [self._linha(r) for r in rows]  # type: ignore[misc]

    def pedidos_desde(self, conversa: str, desde: str) -> list[str]:
        """Os de ferramenta que o portão já criou ligados à conversa, na ordem em que nasceram."""
        with self._lock:
            rows = self._con.execute(
                "SELECT id FROM pedido WHERE tipo='ferramenta' AND conversa_origem=? AND criado_em >= ? ORDER BY rowid",
                (conversa, desde),
            ).fetchall()
        return [r[0] for r in rows]

    def da_origem(self, conversa: str, estados: tuple[str, ...]) -> list[dict[str, Any]]:
        """Os pedidos que nasceram nesta conversa com a Alice e já foram resolvidos nos últimos 7 dias."""
        q = ",".join("?" * len(estados))
        with self._lock:
            rows = self._con.execute(
                f"SELECT * FROM pedido WHERE conversa_origem=? AND atualizado_em >= ? AND estado IN ({q})"  # noqa: S608
                " ORDER BY atualizado_em, rowid",
                (conversa, _iso(self.agora() - timedelta(days=7)), *estados),
            ).fetchall()
        return [self._linha(r) for r in rows]  # type: ignore[misc]

    def por_envio(self, envio_id: str) -> dict[str, Any] | None:
        with self._lock:
            return self._linha(self._con.execute("SELECT * FROM pedido WHERE envio_id=?", (envio_id,)).fetchone())

    # --- escrita -------------------------------------------------------------------------
    def _gravar(self, pid: str, **campos: Any) -> dict[str, Any]:
        campos["atualizado_em"] = _iso(self.agora())
        for k in _JSON:
            if k in campos and campos[k] is not None:
                campos[k] = json.dumps(campos[k], ensure_ascii=False)
        sets = ", ".join(f"{k}=?" for k in campos)
        with self._lock:
            self._con.execute(f"UPDATE pedido SET {sets} WHERE id=?", (*campos.values(), pid))  # noqa: S608
        if self.ao_mudar:
            self.ao_mudar()
        return self._exigir(pid)

    def criar(
        self,
        tipo: str,
        *,
        texto: str = "",
        destino: str = "",
        origem: str = "alice",
        por_que: str = "",
        conversa_origem: str | None = None,
        conversa_ext: str | None = None,
        trecho: str | None = None,
        responde: dict[str, Any] | None = None,
        base_em: str | None = None,
        lembrancas: list[dict[str, Any]] | None = None,
        dados: dict[str, Any] | None = None,
        avisar: bool = True,
        vence_em: Any = _SEM_VENCIMENTO,
    ) -> dict[str, Any]:
        """``vence_em``: quando o pendente vence (padrão: 24 h). ``None`` = não vence (um passo dele no navegador)."""
        if tipo not in TIPOS:
            raise ValueError("tipo inválido")
        agora = self.agora()
        pid = uuid.uuid4().hex[:16]
        linha = {
            "id": pid,
            "tipo": tipo,
            "estado": PENDENTE,
            "criado_em": _iso(agora),
            "atualizado_em": _iso(agora),
            "origem": origem,
            "por_que": por_que,
            "conversa_origem": conversa_origem,
            "destino": destino,
            "conversa_ext": conversa_ext,
            "trecho": trecho,
            "responde": json.dumps(responde, ensure_ascii=False) if responde else None,
            "base_em": base_em or _iso(agora),
            "texto_alice": texto,
            "texto": texto,
            "lembrancas": json.dumps(lembrancas or [], ensure_ascii=False),
            "dados": json.dumps(dados, ensure_ascii=False) if dados else None,
            "vence_em": _iso(agora + self.vencimento) if vence_em is _SEM_VENCIMENTO else vence_em,
        }
        cols = ",".join(linha)
        with self._lock:
            marcas = ",".join("?" * len(linha))
            self._con.execute(f"INSERT INTO pedido({cols}) VALUES ({marcas})", tuple(linha.values()))  # noqa: S608
        p = self._exigir(pid)
        if avisar:
            self.avisar_pedido(p)
        if self.ao_mudar:
            self.ao_mudar()
        return p

    def avisar_pedido(self, p: dict[str, Any]) -> None:
        if p["tipo"] == "navegador":
            d = p["dados"] or {}
            titulo = "Login no navegador" if d.get("pedido") == "hand_off" else "Ação no navegador"
            self.avisar(f"{titulo}: {d.get('dominio') or 'site'}", resumo_pedido(p), f"aprovacoes/{p['id']}")
        elif p["tipo"] == "mensagem":
            self.avisar(f"Aprovar mensagem para {p['destino']}?", resumo_pedido(p), f"aprovacoes/{p['id']}")
        elif p["tipo"] == "convite":
            self.avisar(f"Convite para {p['destino']}?", resumo_pedido(p), f"aprovacoes/{p['id']}")
        elif (tela := (p["dados"] or {}).get("tela")) and p["tipo"] == "ferramenta":
            d = p["dados"]
            quem = (
                f"A tarefa agendada {d['tarefa']} pediu"
                if d.get("tarefa")
                else f"Você pediu {'pelo celular' if d.get('celular') else 'agora há pouco'}"
            )
            titulo = str(tela.get("titulo") or resumo_pedido(p)).rstrip(".?")
            self.avisar(
                titulo,
                f"{quem}. Nada mudou ainda.",
                f"aprovacoes/{p['id']}",
                "mexer_pedido",
                str(tela.get("tipo") or ""),
            )
        else:
            self.avisar("Um pedido espera a sua aprovação", resumo_pedido(p), f"aprovacoes/{p['id']}")

    def esquecer_lembrancas(self, episodio_ids: list[str]) -> None:
        """Os pedidos mostram o que ela usou da memória: o que ele esqueceu sai de lá também."""
        ids = set(episodio_ids)
        with self._lock:
            rows = self._con.execute(
                "SELECT id, lembrancas FROM pedido WHERE lembrancas LIKE '%episodio_id%'"
            ).fetchall()
            for r in rows:
                todas = json.loads(r[1] or "[]")
                ficam = [x for x in todas if x.get("episodio_id") not in ids]
                if len(ficam) != len(todas):
                    self._con.execute(
                        "UPDATE pedido SET lembrancas=? WHERE id=?", (json.dumps(ficam, ensure_ascii=False), r[0])
                    )

    def nova_versao(self, pid: str, texto: str, lembrancas: list[dict[str, Any]], *, base_em: str | None = None):
        """A Alice reescreveu o rascunho (outra versão pedida por ele). Volta limpo: sem edição nem aviso de
        conversa que andou, porque a versão nova já leva em conta o que chegou."""
        p = self._exigir(pid)
        if p["estado"] not in (PENDENTE, CANCELADA, RECUSADA, VENCIDA, DESCARTADA):
            raise Conflito("este pedido não aceita outra versão agora")
        return self._gravar(
            pid,
            estado=PENDENTE,
            texto_alice=texto,
            texto=texto,
            editado=0,
            versoes=p["versoes"] + 1,
            lembrancas=lembrancas,
            desatualizado=None,
            base_em=base_em or _iso(self.agora()),
            vence_em=_iso(self.agora() + self.vencimento),
            resolvido_em=None,
            nota=None,
            motivo=None,
            falha=None,
            aprovacao=None,
            expira_em=None,
        )

    def _assinar(self, p: dict[str, Any], texto: str, origem: Origem) -> tuple[dict[str, Any], str, str]:
        if self.assinador is None:
            raise Conflito("só a Alice do PC aprova pedidos")
        agora = self.agora()
        expira = agora + self.validade
        conteudo = texto if p["tipo"] == "mensagem" else canonico({"texto": texto, "dados": p["dados"]}).decode()
        dados = {
            "pedido": p["id"],
            "tipo": p["tipo"],
            "para": p["conversa_ext"] or "",
            "texto_sha256": resumo_texto(conteudo),
            "aprovado_em": _iso(agora),
            "expira_em": _iso(expira),
            "onde": origem.onde,
        }
        if arq := arquivo_do_pedido(p):  # a porta de envio e o worker conferem que sai exatamente este arquivo
            dados["arquivo_sha256"], dados["arquivo_nome"] = arq["sha256"], arq["nome"]
        return {"dados": dados, "assinatura": self.assinador.assinar(dados)}, _iso(agora), _iso(expira)

    @staticmethod
    def conferir_digital(p: dict[str, Any], origem: Origem | None) -> None:
        digital = p["tipo"] in PEDEM_DIGITAL or bool((p["dados"] or {}).get("digital"))
        if origem and origem.onde == "celular" and digital and origem.confirmado_com not in ("digital", "pin"):
            raise ConfirmacaoNecessaria("confirme com a digital ou o PIN do celular")

    def aprovar(
        self,
        pid: str,
        *,
        texto: str | None = None,
        mesmo_assim: bool = False,
        origem: Origem | None = None,
        arquivo_visto: str | None = None,
    ) -> dict[str, Any]:
        """`arquivo_visto`: o hash do arquivo que a tela mostrou. Se ele mudou depois do pedido, só vale o sim de quem
        viu a versão nova."""
        origem = origem or Origem()
        p = self._exigir(pid)
        if p["estado"] != PENDENTE:
            raise Conflito("este pedido já foi resolvido")
        if p["desatualizado"] and not mesmo_assim:
            raise Conflito("a conversa andou depois deste rascunho")
        self.conferir_digital(p, origem)
        if p["tipo"] != "mensagem" and p["tipo"] not in self.executores:
            raise Conflito("ainda não há quem faça este tipo de pedido neste PC")
        editado = p["editado"]
        if texto is not None:
            texto = texto.strip()
            if not texto:
                raise ValueError("a mensagem não pode ficar vazia")
            if texto != sem_marcas(p["texto_alice"]).strip():
                editado = True
        if arq := arquivo_do_pedido(p):
            atual = self.arquivo_atual(arq["id"])
            if atual is None:
                raise Conflito("o arquivo não está mais na conversa")
            if atual["sha256"] != (arquivo_visto or arq["sha256"]):
                raise Conflito("o arquivo mudou depois deste pedido")
            p = self._gravar(pid, dados={**p["dados"], "arquivo": {**arq, "sha256": atual["sha256"]}})
        final = texto if texto is not None else p["texto"]
        # numa mensagem, a assinatura é do texto que vai chegar; o pedido guarda só o nome do que veio do cofre
        completo = self.completar(sem_marcas(final)) if p["tipo"] == "mensagem" else sem_marcas(final)
        aprovacao, em, expira = self._assinar(p, completo, origem)
        p = self._gravar(
            pid,
            estado=APROVADA,
            texto=final,
            editado=int(editado),
            aprovado_em=em,
            aprovado_onde=origem.onde,
            aparelho=origem.aparelho,
            confirmado_com=origem.confirmado_com,
            aprovacao=aprovacao,
            expira_em=expira,
            falha=None,
        )
        return self._executar(p)

    def _executar(self, p: dict[str, Any]) -> dict[str, Any]:
        p = self._fazer(p)
        if self.ao_fazer is not None:
            with contextlib.suppress(Exception):  # o histórico nunca atrapalha o que já foi feito
                self.ao_fazer(p)
        return p

    def _fazer(self, p: dict[str, Any]) -> dict[str, Any]:
        if p["tipo"] != "mensagem":
            try:
                extra = self.executores[p["tipo"]](p)
            except Exception as e:  # noqa: BLE001 (o motivo vai para a tela, sem detalhes internos)
                if p["tipo"] in VOLTAM_A_PENDENTE:
                    # Nada saiu: o pedido volta a Pendentes com o motivo e o que fazer, e o sim cai.
                    dados = {**(p["dados"] or {}), "erro": getattr(e, "codigo", "erro")}
                    return self._gravar(
                        p["id"],
                        estado=PENDENTE,
                        falha=str(e) or "não deu certo",
                        dados=dados,
                        aprovacao=None,
                        aprovado_em=None,
                        aprovado_onde=None,
                        aparelho=None,
                        confirmado_com=None,
                        expira_em=None,
                    )
                return self._gravar(p["id"], estado=FALHOU, falha=str(e) or "não deu certo")
            if extra is self.EM_ANDAMENTO:
                return self._exigir(p["id"])
            campos: dict[str, Any] = {}
            if isinstance(extra, dict) or p["tipo"] in VOLTAM_A_PENDENTE:
                dados = {**(p["dados"] or {}), **(extra if isinstance(extra, dict) else {})}
                dados.pop("erro", None)
                campos = {"dados": dados, "falha": None}
            return self._gravar(p["id"], estado=FEITA, resolvido_em=_iso(self.agora()), **campos)
        if self.enviador is None:
            return self._gravar(p["id"], estado=FALHOU, falha="o WhatsApp não está configurado neste PC")
        try:
            envio_id = self.enviador(p)
        except FalhaEnvio as e:
            return self._gravar(p["id"], estado=FALHOU, falha=str(e))
        return self._gravar(
            p["id"], estado=ENVIADA, envio_id=envio_id, entrega="enviada", falha=None, resolvido_em=_iso(self.agora())
        )

    def terminou(self, pid: str, feito: dict[str, Any] | None, erro: str | None) -> dict[str, Any]:
        """A ação que tinha ficado em segundo plano acabou."""
        p = self._exigir(pid)
        if p["estado"] != APROVADA:
            return p
        if erro or feito is None:
            return self._gravar(pid, estado=FALHOU, falha=erro or "não deu certo")
        dados = {**(p["dados"] or {}), **feito}
        return self._gravar(pid, estado=FEITA, resolvido_em=_iso(self.agora()), dados=dados, falha=None)

    def tentar(self, pid: str) -> dict[str, Any]:
        """Tenta de novo um envio que falhou, enquanto a aprovação vale."""
        p = self._exigir(pid)
        if p["estado"] != FALHOU:
            raise Conflito("este envio não está parado")
        if p["tipo"] == "navegador":
            raise Conflito("a ação do navegador já acabou do lado de lá; peça de novo na conversa")
        expira = _dt(p["expira_em"])
        if expira is None or self.agora() >= expira:
            self._reabrir_vencida(p)
            raise Conflito("a aprovação venceu; aprove de novo")
        return self._executar(p)

    def tentar_parados(self) -> list[dict[str, Any]]:
        """O WhatsApp voltou: tenta sair com o que foi aprovado e ainda vale. Só mensagem: o resto não esperava por
        ele, e repetir sozinho uma ação que falhou pode fazê-la duas vezes."""
        return [self.tentar(p["id"]) for p in self.listar_estado(FALHOU) if self._vale(p) and p["tipo"] == "mensagem"]

    def listar_estado(self, estado: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute("SELECT * FROM pedido WHERE estado=? ORDER BY criado_em", (estado,)).fetchall()
        return [self._linha(r) for r in rows]  # type: ignore[misc]

    def _vale(self, p: dict[str, Any]) -> bool:
        expira = _dt(p["expira_em"])
        return bool(expira and self.agora() < expira)

    def cancelar_envio(self, pid: str) -> dict[str, Any]:
        p = self._exigir(pid)
        if p["estado"] not in (APROVADA, FALHOU):
            raise Conflito("não há envio esperando para cancelar")
        if p["tipo"] != "mensagem" and p["estado"] == APROVADA:
            raise Conflito("isto já está sendo feito")
        return self._gravar(
            pid,
            estado=RECUSADA,
            nota="Você cancelou o envio antes de a mensagem sair. Nada foi enviado."
            if p["tipo"] == "mensagem"
            else "Não deu certo, e você deixou assim.",
            aprovacao=None,
            resolvido_em=_iso(self.agora()),
        )

    def recusar(self, pid: str, motivo: str = "") -> dict[str, Any]:
        p = self._exigir(pid)
        if p["estado"] != PENDENTE:
            raise Conflito("este pedido já foi resolvido")
        p = self._gravar(pid, estado=RECUSADA, motivo=motivo.strip()[:300] or None, resolvido_em=_iso(self.agora()))
        avisar = self.ao_recusar.get(p["tipo"])
        if avisar:
            # do lado de lá o pedido vence ou cai sozinho; nada é feito
            with contextlib.suppress(Exception):
                avisar(p)
        return p

    def encerrar(self, pid: str, estado: str, nota: str, *, dados: dict[str, Any] | None = None) -> dict[str, Any]:
        """Algo de fora resolveu o pedido (o navegador venceu, cancelou ou outro caminho fez). Só mexe em pendente."""
        if estado not in (FEITA, RECUSADA, CANCELADA, VENCIDA):
            raise ValueError("estado inválido")
        p = self._exigir(pid)
        if p["estado"] != PENDENTE:
            return p
        extra: dict[str, Any] = {"dados": {**(p["dados"] or {}), **dados}} if dados else {}
        p = self._gravar(pid, estado=estado, nota=nota, resolvido_em=_iso(self.agora()), **extra)
        if estado == FEITA and self.ao_fazer is not None:
            with contextlib.suppress(Exception):
                self.ao_fazer(p)
        return p

    def por_dado(self, tipo: str, chave: str, valor: str) -> dict[str, Any] | None:
        """O pedido de um tipo com ``dados[chave] == valor`` (o id do pedido no navegador, por exemplo)."""
        if not re.fullmatch(r"[a-z_]+", chave):
            raise ValueError("chave inválida")
        with self._lock:
            r = self._con.execute(
                f"SELECT * FROM pedido WHERE tipo=? AND json_extract(dados, '$.{chave}')=? ORDER BY rowid DESC LIMIT 1",  # noqa: S608
                (tipo, valor),
            ).fetchone()
        return self._linha(r)

    def reabrir(self, pid: str) -> dict[str, Any]:
        p = self._exigir(pid)
        if p["estado"] not in ABAS["recusadas"]:
            raise Conflito("só dá para reabrir o que saiu da fila sem ser feito")
        if p["tipo"] == "navegador":
            raise Conflito("a ação do navegador já acabou do lado de lá; peça de novo na conversa")
        return self._gravar(
            pid,
            estado=PENDENTE,
            resolvido_em=None,
            motivo=None,
            nota=None,
            aprovacao=None,
            expira_em=None,
            aprovado_em=None,
            falha=None,
            vence_em=_iso(self.agora() + self.vencimento),
        )

    def mudar(self, pid: str, *, texto: str | None = None, dados: dict[str, Any] | None = None) -> dict[str, Any]:
        """Editar um pedido que não é mensagem (o nome da frente sugerida, por exemplo). Mensagem se edita ao
        aprovar, porque a versão dele só existe quando ele aprova."""
        p = self._exigir(pid)
        if p["estado"] != PENDENTE:
            raise Conflito("este pedido já foi resolvido")
        campos: dict[str, Any] = {}
        if texto is not None:
            campos["texto"] = texto.strip()
            campos["editado"] = 1
        if dados is not None:
            campos["dados"] = {**(p["dados"] or {}), **dados}
            campos["editado"] = 1
        return self._gravar(pid, **campos) if campos else p

    def atualizar_dados(
        self, pid: str, dados: dict[str, Any], *, texto: str | None = None, editado: bool = False,
        resolvido: bool = False,
    ) -> dict[str, Any]:  # fmt: skip
        """O portão acerta o que o pedido mostra (mudou depois do pedido, foi editado por ele). ``resolvido``: só junta
        dados a um pedido que já saiu de Pendentes."""
        p = self._exigir(pid)
        if p["estado"] != PENDENTE and not resolvido:
            raise Conflito("este pedido já foi resolvido")
        campos: dict[str, Any] = {"dados": {**(p["dados"] or {}), **dados}}
        if texto is not None:
            campos["texto"] = texto
        if editado:
            campos["editado"] = 1
        return self._gravar(pid, **campos)

    # --- o que vem do WhatsApp ------------------------------------------------------------
    def conversa_andou(self, conversa_ext: str, *, nome: str, em: str, texto: str | None) -> list[str]:
        """Chegou mensagem de outra pessoa depois do rascunho. Pendente fica desatualizado; aprovado e ainda não
        enviado perde a aprovação (regra do Felipe) e ele é avisado."""
        afetados: list[str] = []
        quando = _dt(em)
        info = {"nome": nome, "em": em, "texto": texto}
        for p in self.da_conversa(conversa_ext, (PENDENTE, APROVADA, FALHOU)):
            if p["tipo"] != "mensagem" or (quando and _dt(p["base_em"]) and quando <= _dt(p["base_em"])):  # type: ignore[operator]
                continue
            if p["estado"] == PENDENTE:
                self._gravar(p["id"], desatualizado=info)
            else:
                self._cancelar_aprovacao(p, info)
            afetados.append(p["id"])
        return afetados

    def _cancelar_aprovacao(self, p: dict[str, Any], info: dict[str, Any]) -> None:
        self._gravar(
            p["id"],
            estado=CANCELADA,
            desatualizado=info,
            aprovacao=None,
            nota="A conversa andou antes do envio. A Alice cancelou a aprovação e não enviou nada.",
            resolvido_em=_iso(self.agora()),
        )
        self.avisar(
            f"Cancelei o envio para {p['destino']}",
            f"{info['nome']} escreveu antes de a mensagem sair. Nada foi enviado; dá para pedir outra versão.",
            f"aprovacoes/{p['id']}",
        )

    def respondeu_direto(self, conversa_ext: str, *, em: str) -> list[str]:
        """O Felipe respondeu pelo próprio WhatsApp: o rascunho perde o sentido e sai da fila."""
        afetados: list[str] = []
        quando = _dt(em)
        for p in self.da_conversa(conversa_ext, (PENDENTE, APROVADA, FALHOU)):
            if p["tipo"] != "mensagem" or (quando and _dt(p["base_em"]) and quando <= _dt(p["base_em"])):  # type: ignore[operator]
                continue
            if p["estado"] == PENDENTE:
                self._gravar(
                    p["id"],
                    estado=DESCARTADA,
                    nota=(
                        "Você respondeu direto pelo WhatsApp antes de aprovar, então a Alice tirou o rascunho da fila."
                    ),
                    resolvido_em=_iso(self.agora()),
                )
            else:
                self._cancelar_aprovacao(p, {"nome": "Você", "em": em, "texto": None})
            afetados.append(p["id"])
        return afetados

    def entrega(self, envio_id: str, estado: str) -> None:
        ordem = ["enviada", "entregue", "lida"]
        p = self.por_envio(envio_id)
        if p is None or estado not in ordem:
            return
        if ordem.index(estado) > ordem.index(p["entrega"] or "enviada"):
            self._gravar(p["id"], entrega=estado)

    # --- tempo ---------------------------------------------------------------------------
    def _reabrir_vencida(self, p: dict[str, Any]) -> None:
        self._gravar(
            p["id"],
            estado=PENDENTE,
            aprovacao=None,
            expira_em=None,
            nota="A aprovação venceu antes de a mensagem sair. Aprove de novo se ainda fizer sentido."
            if p["tipo"] == "mensagem"
            else "O seu sim venceu antes de dar certo. Aprove de novo se ainda fizer sentido.",
            vence_em=_iso(self.agora() + self.vencimento),
        )
        if p["tipo"] != "mensagem":
            return
        self.avisar(
            f"A mensagem para {p['destino']} não saiu",
            "A aprovação venceu antes de o WhatsApp voltar. Ela voltou para a sua fila.",
            f"aprovacoes/{p['id']}",
        )

    def manutencao(self) -> None:
        """Vence pendentes de 24 h e devolve à fila as aprovações que venceram sem sair."""
        agora = self.agora()
        for p in self.listar_estado(PENDENTE):
            vence = _dt(p["vence_em"])
            if vence and agora >= vence:
                self._gravar(
                    p["id"],
                    estado=VENCIDA,
                    nota="Ficou 24 horas sem resposta e venceu. Ninguém recebeu nada."
                    if p["tipo"] == "convite"
                    else "Ficou 24 horas sem resposta e venceu. Nada foi enviado."
                    if p["tipo"] != "navegador"
                    else "Ficou sem resposta até o prazo e venceu. Nada foi feito no navegador.",
                    resolvido_em=_iso(agora),
                )
        for estado in (APROVADA, FALHOU):
            for p in self.listar_estado(estado):
                # ferramenta: a que está sendo feita continua, e a que não deu espera ele decidir
                if not self._vale(p) and p["tipo"] != "ferramenta":
                    self._reabrir_vencida(p)

    # --- avisos para o celular -------------------------------------------------------------
    def avisar(self, titulo: str, texto: str, caminho: str = "", tipo: str = "", ref: str = "") -> None:
        with self._lock:
            self._con.execute(
                "INSERT INTO aviso(em,titulo,texto,caminho,tipo,ref) VALUES (?,?,?,?,?,?)",
                (_iso(self.agora()), limpar(titulo)[:120], limpar(texto)[:300], caminho, tipo, ref),
            )
            # Guarda só os últimos 200: o nó lê em poucos segundos.
            self._con.execute("DELETE FROM aviso WHERE seq <= (SELECT max(seq) - 200 FROM aviso)")

    def lembrete_mudou(self, lembrete_id: str) -> None:
        """Um lembrete foi criado, feito, adiado, editado ou apagado: não é aviso, é o sinal para o app de PC tirar
        da tela o que já resolveu e para o celular buscar a lista de novo."""
        self.avisar("", "", "", "mudou", lembrete_id)

    def avisos(self, desde: int = 0) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute(
                "SELECT * FROM aviso WHERE seq > ? AND tipo != 'mudou' ORDER BY seq LIMIT 50", (desde,)
            ).fetchall()
        return [dict(r) for r in rows]

    def mudancas(self, desde: int = 0) -> list[dict[str, Any]]:
        """Os lembretes que mudaram depois de `desde`: [{seq, lembrete}]."""
        with self._lock:
            rows = self._con.execute(
                "SELECT seq, ref FROM aviso WHERE seq > ? AND tipo = 'mudou' ORDER BY seq", (desde,)
            ).fetchall()
        return [{"seq": r["seq"], "lembrete": r["ref"]} for r in rows]

    def ultimo_aviso(self) -> int:
        with self._lock:
            return self._con.execute("SELECT coalesce(max(seq),0) FROM aviso").fetchone()[0]

    def associar_conversa(self, conversa_origem: str, desde: str) -> list[str]:
        """Pedidos que a Alice criou durante uma resposta ("pede pro Dr. Paulo...") ficam ligados à conversa.
        Devolve os ids, na ordem em que nasceram."""
        soltos = "origem='pedido' AND conversa_origem IS NULL AND criado_em >= ?"
        with self._lock:
            rows = self._con.execute(f"SELECT id FROM pedido WHERE {soltos} ORDER BY rowid", (desde,)).fetchall()  # noqa: S608
            self._con.execute(f"UPDATE pedido SET conversa_origem=? WHERE {soltos}", (conversa_origem, desde))  # noqa: S608
        return [r[0] for r in rows]

    def fechar(self) -> None:
        with self._lock:
            self._con.close()


def arquivo_do_pedido(p: dict[str, Any]) -> dict[str, Any] | None:
    """O arquivo que vai junto de uma mensagem, ou None."""
    arq = (p["dados"] or {}).get("arquivo") if p["tipo"] == "mensagem" else None
    return arq if isinstance(arq, dict) and arq.get("sha256") else None


def resumo_pedido(p: dict[str, Any]) -> str:
    """Uma linha para o aviso. No resumo de ações e sugestões, **nome** é negrito na tela; no aviso sai sem."""
    if p["tipo"] == "mensagem":
        return LUGAR_DO_COFRE.sub(lambda m: m.group(1).replace("/", ", "), sem_marcas(p["texto"]))
    d = p["dados"] or {}
    return str(d.get("resumo") or p["texto"] or "Pedido da Alice").replace("**", "")


def no_cartao(p: dict[str, Any]) -> dict[str, Any]:
    """O pedido como o cartão da conversa mostra: o que é, para quem, o texto que sairia e, se já saiu da fila, como
    terminou ("Mensagem para Marina: enviada")."""
    nome = {"mensagem": "Mensagem", "convite": "Convite"}.get(p["tipo"])
    g = "a" if p["tipo"] == "mensagem" else "o"
    fim = {
        APROVADA: f"aprovad{g}", ENVIADA: f"enviad{g}", FEITA: f"feit{g}", FALHOU: "não saiu",
        RECUSADA: "você não aprovou", CANCELADA: f"cancelad{g}", DESCARTADA: f"descartad{g}",
        VENCIDA: "venceu sem resposta",
    }.get(p["estado"], "")  # fmt: skip
    return {
        "id": p["id"],
        "titulo": f"{nome} para {p['destino']}"
        if nome and p["destino"]
        else str((p["dados"] or {}).get("acao") or "Pedido da Alice"),
        "texto": resumo_pedido(p),
        "estado": p["estado"],
        "fim": fim,
        **(
            {"arquivo": arq["nome"], "para": p["destino"], "em": p["resolvido_em"], "falha": p["falha"]}
            if (arq := arquivo_do_pedido(p))
            else {}
        ),
    }
