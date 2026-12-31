"""Onde os arquivos das conversas ficam: a pasta ``arquivos`` da Alice e o banco ``arquivos.db`` ao lado.

O núcleo e o processo das ferramentas (``alice.mcp_server``) abrem o mesmo banco. Cada linha de ``arquivo`` é uma
versão: ``familia`` junta as versões do mesmo arquivo, e a antiga continua onde estava. Uma resposta em curso ainda
não tem mensagem: o que ela lê, monta e pede fica preso a ``resposta`` até ``prender`` ligar tudo à mensagem.
"""

from __future__ import annotations

import base64
import contextlib
import difflib
import hashlib
import json
import os
import shutil
import sqlite3
import threading
import uuid
from collections.abc import Callable, Iterable, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from . import leitura, montar, tipos

RECEBENDO, SENHA, RUIM, PRONTO = "recebendo", "senha", "ruim", "pronto"
MONTANDO, FALHOU, APAGADO = "montando", "falhou", "apagado"
PEDACO = 1024 * 1024
FOLGA_NO_DISCO = 200 * tipos.MB  # abaixo disso não guarda mais nada
QUASE_CHEIO = 1024 * tipos.MB
SEM_DONO = timedelta(hours=24)  # escolhido e nunca mandado: sai sozinho

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS arquivo(
  id TEXT PRIMARY KEY, familia TEXT NOT NULL, versao INTEGER NOT NULL DEFAULT 1,
  conversa_id TEXT NOT NULL, mensagem_id INTEGER, resposta TEXT,
  autor TEXT NOT NULL CHECK(autor IN ('felipe','alice')), nome TEXT NOT NULL, tipo TEXT NOT NULL,
  estado TEXT NOT NULL, caminho TEXT NOT NULL DEFAULT '', tamanho INTEGER NOT NULL DEFAULT 0,
  recebido INTEGER NOT NULL DEFAULT 0, sha256 TEXT NOT NULL DEFAULT '', mtime INTEGER NOT NULL DEFAULT 0,
  info TEXT NOT NULL DEFAULT '{}', motivo TEXT, conteudo TEXT, pasta_id TEXT, de_celular INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL, mudado_em TEXT, apagado_em TEXT);
CREATE INDEX IF NOT EXISTS arquivo_conversa ON arquivo(conversa_id, mensagem_id);
CREATE INDEX IF NOT EXISTS arquivo_familia ON arquivo(familia, versao);
CREATE INDEX IF NOT EXISTS arquivo_resposta ON arquivo(resposta);
CREATE TABLE IF NOT EXISTS aprendido(
  episodio_id TEXT PRIMARY KEY, arquivo_id TEXT, pasta_id TEXT, leitura_id TEXT, pagina INTEGER,
  trecho TEXT NOT NULL DEFAULT '', assunto TEXT NOT NULL DEFAULT '', em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS aprendido_arquivo ON aprendido(arquivo_id);
CREATE TABLE IF NOT EXISTS andamento(
  id INTEGER PRIMARY KEY AUTOINCREMENT, resposta TEXT NOT NULL, tipo TEXT NOT NULL, dados TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS andamento_resposta ON andamento(resposta, id);
CREATE TABLE IF NOT EXISTS pasta(
  id TEXT PRIMARY KEY, caminho TEXT NOT NULL, nome TEXT NOT NULL, alcance TEXT NOT NULL, conversa_id TEXT,
  volume TEXT NOT NULL DEFAULT '', vistos TEXT, criada_em TEXT NOT NULL, lida_em TEXT, tirada_em TEXT);
CREATE TABLE IF NOT EXISTS pasta_na_mensagem(
  mensagem_id INTEGER NOT NULL, pasta_id TEXT NOT NULL, arquivos INTEGER NOT NULL DEFAULT 0,
  alcance TEXT NOT NULL, PRIMARY KEY(mensagem_id, pasta_id));
CREATE TABLE IF NOT EXISTS leitura(
  id TEXT PRIMARY KEY, resposta TEXT NOT NULL, mensagem_id INTEGER, pasta_id TEXT NOT NULL, pasta_nome TEXT NOT NULL,
  olhados INTEGER NOT NULL DEFAULT 0, lidos TEXT NOT NULL DEFAULT '[]', fora TEXT NOT NULL DEFAULT '[]',
  problema TEXT, novos INTEGER NOT NULL DEFAULT 0, em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS leitura_mensagem ON leitura(mensagem_id);
CREATE TABLE IF NOT EXISTS pergunta(
  id TEXT PRIMARY KEY, resposta TEXT NOT NULL, conversa_id TEXT NOT NULL, mensagem_id INTEGER, tipo TEXT NOT NULL,
  dados TEXT NOT NULL, resolvida TEXT, em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS pergunta_mensagem ON pergunta(mensagem_id);
CREATE TABLE IF NOT EXISTS so_texto(conversa_id TEXT PRIMARY KEY, em TEXT NOT NULL);  -- '' vale para todas
CREATE TABLE IF NOT EXISTS foto_pedida(
  id TEXT PRIMARY KEY, resposta TEXT NOT NULL DEFAULT '', conversa_id TEXT NOT NULL, mensagem_id INTEGER,
  titulo TEXT NOT NULL, onde TEXT NOT NULL,   -- onde: whatsapp (vai para Aprovações) ou pc (fica na conversa)
  dados TEXT NOT NULL DEFAULT '{}', estado TEXT NOT NULL DEFAULT 'esperando', pega_em TEXT,
  arquivo_id TEXT, em TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS foto_pedida_mensagem ON foto_pedida(mensagem_id);
"""


class ArquivoInexistente(KeyError):
    pass


class Problema(ValueError):
    """Não deu, com a frase pronta para a tela. `codigo` diz qual foi."""

    def __init__(self, codigo: str, frase: str, **mais: Any):
        super().__init__(frase)
        self.codigo, self.mais = codigo, mais


def agora() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def novo_id() -> str:
    return uuid.uuid4().hex[:20]


def _sha(caminho: Path) -> str:
    with caminho.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


SEM_ESPACO = "Não há espaço neste computador para guardar o arquivo. Libere um pouco e mande de novo."
ESTRAGADO = "Este arquivo parece estragado. Veja se ele abre no seu computador e mande de novo."


class Arquivos:
    def __init__(self, pasta: str | Path):
        """`pasta`: a da Alice (``~/.alice``)."""
        base = Path(pasta)
        base.mkdir(parents=True, exist_ok=True)
        self.raiz = base / "arquivos"
        self.raiz.mkdir(exist_ok=True)
        if os.name == "posix":
            self.raiz.chmod(0o700)
        self._lock = threading.RLock()
        self._con = sqlite3.connect(
            str(base / "arquivos.db"), check_same_thread=False, isolation_level=None, timeout=20
        )
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.execute("PRAGMA secure_delete=ON")
        self._con.executescript(_ESQUEMA)
        if "oculto" not in {r["name"] for r in self._con.execute("PRAGMA table_info(arquivo)")}:
            # a foto de um gráfico que foi para Aprovações: existe, mas não vira cartão na conversa
            with contextlib.suppress(sqlite3.OperationalError):  # o outro processo pôs primeiro
                self._con.execute("ALTER TABLE arquivo ADD COLUMN oculto INTEGER NOT NULL DEFAULT 0")
        if "modo" not in {r["name"] for r in self._con.execute("PRAGMA table_info(pasta)")}:  # antes ela só lia
            with contextlib.suppress(sqlite3.OperationalError):
                self._con.execute("ALTER TABLE pasta ADD COLUMN modo TEXT NOT NULL DEFAULT 'ler'")
        self.espaco: Callable[[], int] = lambda: shutil.disk_usage(self.raiz).free

    # --- banco ----------------------------------------------------------------------------------
    def q(self, sql: str, args: Iterable[Any] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._con.execute(sql, tuple(args)).fetchall()

    def x(self, sql: str, args: Iterable[Any] = ()) -> int:
        with self._lock:
            return self._con.execute(sql, tuple(args)).rowcount

    def _mudar(self, aid: str, **campos: Any) -> dict[str, Any]:
        if "info" in campos:
            campos["info"] = json.dumps(campos["info"], ensure_ascii=False)
        sets = ", ".join(f"{k}=?" for k in campos)
        self.x(f"UPDATE arquivo SET {sets} WHERE id=?", (*campos.values(), aid))  # noqa: S608 (nomes daqui)
        return self.obter(aid)

    @staticmethod
    def _linha(r: sqlite3.Row) -> dict[str, Any]:
        d = dict(r)
        d["info"] = json.loads(d["info"] or "{}")
        d["de_celular"] = bool(d["de_celular"])
        return d

    def obter(self, aid: str) -> dict[str, Any]:
        r = self.q("SELECT * FROM arquivo WHERE id=?", (aid,))
        if not r:
            raise ArquivoInexistente(aid)
        return self._linha(r[0])

    def caminho(self, a: dict[str, Any]) -> Path:
        p = (self.raiz / a["caminho"]).resolve()
        if not a["caminho"] or not p.is_relative_to(self.raiz.resolve()):
            raise ArquivoInexistente(a["id"])
        return p

    def _livre(self, nome: str) -> Path:
        """Um caminho que ainda não existe, na pasta deste mês: "conta.pdf", "conta (2).pdf"..."""
        pasta = self.raiz / f"{datetime.now():%Y-%m}"
        pasta.mkdir(exist_ok=True)
        nome = tipos.nome_seguro(nome)
        base, ext = os.path.splitext(nome)
        for n in range(1, 10_000):
            p = pasta / (nome if n == 1 else f"{base} ({n}){ext}")
            try:
                with p.open("xb"):
                    return p
            except FileExistsError:
                continue
        raise Problema("nome", "Não consegui guardar o arquivo com esse nome.")

    # --- receber, em pedaços, do PC ou do celular ------------------------------------------------
    def comecar(self, conversa_id: str, nome: str, tamanho: int, *, celular: bool = False) -> dict[str, Any]:
        """Abre um envio. Levanta Problema com a frase de quando o arquivo não entra."""
        nome = tipos.nome_seguro(nome)
        if (fora := tipos.por_que_nao(nome)) is not None:
            raise Problema("tipo", fora)
        if tamanho > (tipos.LIMITE_CELULAR if celular else tipos.LIMITE_PC):
            raise Problema("tamanho", tipos.grande_demais(tamanho, celular))
        if self.espaco() < tamanho + FOLGA_NO_DISCO:
            raise Problema("espaco", SEM_ESPACO)
        soltos = self.q(
            "SELECT count(*) FROM arquivo WHERE conversa_id=? AND mensagem_id IS NULL AND autor='felipe' AND estado!=?",
            (conversa_id, APAGADO),
        )[0][0]
        if soltos >= 40:  # a tela segura em 10; aqui é só para não acumular sem fim
            self.varrer(timedelta(minutes=30))
        aid = novo_id()
        destino = self._livre(nome)
        self.x(
            "INSERT INTO arquivo(id,familia,conversa_id,autor,nome,tipo,estado,caminho,tamanho,de_celular,criado_em)"
            " VALUES (?,?,?,'felipe',?,?,?,?,?,?,?)",
            (aid, aid, conversa_id, nome, tipos.tipo_de(nome), RECEBENDO, self._relativo(destino), tamanho,
             int(celular), agora()),
        )  # fmt: skip
        if tamanho == 0 and tipos.tipo_de(nome) == tipos.TEXTO:
            return self._conferir(self.obter(aid))  # um texto em branco é só um texto em branco
        if tamanho == 0:
            return self._mudar(aid, estado=RUIM, motivo=ESTRAGADO)
        return self.obter(aid)

    def _relativo(self, p: Path) -> str:
        return p.relative_to(self.raiz).as_posix()

    def pedaco(self, aid: str, de: int, dados: bytes) -> dict[str, Any]:
        """Grava um pedaço. Se `de` não é onde parou, não grava nada: quem manda olha `recebido` e continua dali."""
        with self._lock:
            a = self.obter(aid)
            if a["estado"] != RECEBENDO:
                return a
            if de != a["recebido"] or not dados:
                return a
            if len(dados) > PEDACO or de + len(dados) > a["tamanho"]:
                raise Problema("tamanho", "O arquivo mudou de tamanho no meio do envio. Mande de novo.")
            try:
                with self.caminho(a).open("r+b") as f:
                    f.seek(de)
                    f.write(dados)
            except FileNotFoundError:
                raise Problema("sumiu", "O arquivo saiu da pasta da Alice no meio do envio. Mande de novo.") from None
            except OSError:
                self.descartar(aid)
                raise Problema("espaco", SEM_ESPACO) from None
            recebido = de + len(dados)
            a = self._mudar(aid, recebido=recebido)
        return self._conferir(a) if recebido == a["tamanho"] else a

    def _conferir(self, a: dict[str, Any]) -> dict[str, Any]:
        p = self.caminho(a)
        try:
            info = leitura.examinar(p, a["tipo"])
        except leitura.PedeSenha:
            return self._mudar(a["id"], estado=SENHA)
        except leitura.NaoAbriu:
            return self._mudar(a["id"], estado=RUIM, motivo=ESTRAGADO)
        return self._fechar(a["id"], p, info)

    def _fechar(self, aid: str, p: Path, info: dict[str, Any], **campos: Any) -> dict[str, Any]:
        st = p.stat()
        return self._mudar(
            aid,
            estado=PRONTO,
            info=info,
            tamanho=st.st_size,
            sha256=_sha(p),
            mtime=st.st_mtime_ns,
            motivo=None,
            **campos,
        )

    def guardar(
        self, conversa_id: str, nome: str, origem: Path, *, autor: str = "felipe", **campos: Any
    ) -> dict[str, Any]:
        """Guarda uma cópia de um arquivo que já está neste computador (de uma pasta liberada, por exemplo)."""
        tam = origem.stat().st_size
        a = self.comecar(conversa_id, nome, tam)
        shutil.copyfile(origem, self.caminho(a))
        self._mudar(a["id"], recebido=tam, autor=autor, **campos)
        return self._conferir(self.obter(a["id"]))

    def senha(self, aid: str, senha: str) -> dict[str, Any]:
        """Abre o PDF com a senha e guarda ele já aberto. A senha não é gravada em lugar nenhum."""
        a = self.obter(aid)
        if a["estado"] != SENHA:
            return a
        p = self.caminho(a)
        aberto = p.with_name(f".{a['id']}.aberto")
        try:
            leitura.abrir_com_senha(p, senha, aberto)
            os.replace(aberto, p)
        except leitura.PedeSenha:
            raise Problema("senha", "Essa senha não abriu o PDF. Tente de novo.") from None
        except leitura.NaoAbriu:
            return self._mudar(aid, estado=RUIM, motivo=ESTRAGADO)
        finally:
            with contextlib.suppress(OSError):
                aberto.unlink(missing_ok=True)
        return self._conferir(self.obter(aid))

    def descartar(self, aid: str) -> None:
        """O X da caixa de escrever: ainda não foi mandado, então não deixa rastro."""
        a = self.obter(aid)
        if a["mensagem_id"] is not None:
            raise Problema("mandado", "Este arquivo já foi mandado.")
        with contextlib.suppress(OSError, ArquivoInexistente):
            self.caminho(a).unlink(missing_ok=True)
        self.x("DELETE FROM arquivo WHERE id=?", (aid,))

    def varrer(self, idade: timedelta = SEM_DONO) -> int:
        """Tira o que foi escolhido e nunca mandado, e o que ficou no meio."""
        limite = (datetime.now(UTC) - idade).isoformat(timespec="seconds")
        rows = self.q("SELECT id FROM arquivo WHERE mensagem_id IS NULL AND criado_em<?", (limite,))
        for r in rows:
            with contextlib.suppress(Problema, ArquivoInexistente):
                self.descartar(r[0])
        self.x("DELETE FROM andamento WHERE id < (SELECT coalesce(max(id),0) - 2000 FROM andamento)")
        return len(rows)

    # --- ligar à conversa -------------------------------------------------------------------------
    def mandar(self, conversa_id: str, ids: list[str], mensagem_id: int) -> list[dict[str, Any]]:
        out = []
        for aid in ids:
            a = self.obter(aid)
            if a["conversa_id"] == conversa_id and a["estado"] == PRONTO and a["mensagem_id"] is None:
                out.append(self._mudar(aid, mensagem_id=mensagem_id))
        return out

    def por_na_mensagem(self, aid: str, mensagem_id: int, *, oculto: bool = False) -> dict[str, Any]:
        """Uma foto que a tela fez de um cartão ou desenho: é da Alice, e aparece (ou não) embaixo da resposta."""
        return self._mudar(aid, mensagem_id=mensagem_id, autor="alice", oculto=int(oculto))

    def prontos(self, conversa_id: str, ids: list[str]) -> list[dict[str, Any]]:
        """Os escolhidos, na ordem. Levanta Problema se algum não pode ir."""
        out = []
        for aid in dict.fromkeys(ids):
            try:
                a = self.conferir_no_disco(self.obter(aid))
            except ArquivoInexistente:
                raise Problema("sumiu", "Um dos arquivos não está mais aqui. Escolha de novo.") from None
            if a["conversa_id"] != conversa_id or a["mensagem_id"] is not None or a["estado"] != PRONTO or a["sumiu"]:
                raise Problema("estado", "Um dos arquivos ainda não está pronto para mandar.")
            out.append(a)
        if len(out) > tipos.POR_VEZ:
            raise Problema("muitos", "São 10 arquivos por vez.")
        return out

    def prender(self, resposta: str, mensagem_id: int) -> None:
        """A resposta terminou e virou mensagem: o que nasceu nela passa a ser dela."""
        for tabela in ("arquivo", "leitura", "pergunta", "foto_pedida"):
            self.x(f"UPDATE {tabela} SET mensagem_id=? WHERE resposta=? AND mensagem_id IS NULL",  # noqa: S608
                   (mensagem_id, resposta))  # fmt: skip

    def da_mensagem(self, mensagem_id: int) -> list[dict[str, Any]]:
        rows = self.q(
            "SELECT * FROM arquivo WHERE mensagem_id=? AND NOT oculto ORDER BY criado_em, rowid", (mensagem_id,)
        )
        return [self.conferir_no_disco(self._linha(r)) for r in rows]

    def da_conversa(self, conversa_id: str) -> list[dict[str, Any]]:
        rows = self.q(
            "SELECT * FROM arquivo WHERE conversa_id=? AND mensagem_id IS NOT NULL AND NOT oculto"
            " ORDER BY criado_em, rowid",
            (conversa_id,),
        )
        return [self.conferir_no_disco(self._linha(r)) for r in rows]

    def da_resposta(self, resposta: str) -> list[dict[str, Any]]:
        rows = self.q("SELECT * FROM arquivo WHERE resposta=? ORDER BY criado_em, rowid", (resposta,))
        return [self.conferir_no_disco(self._linha(r)) for r in rows]

    def conferir_no_disco(self, a: dict[str, Any]) -> dict[str, Any]:
        """Ele pode ter mudado, movido ou apagado o arquivo por fora: `sumiu`, e `mudado_em` com a versão dele."""
        a["sumiu"] = False
        if a["estado"] != PRONTO:
            return a
        try:
            st = self.caminho(a).stat()
        except (OSError, ArquivoInexistente):
            a["sumiu"] = True
            return a
        if st.st_mtime_ns == a["mtime"] and st.st_size == a["tamanho"]:
            return a
        try:
            sha = _sha(self.caminho(a))
            if sha == a["sha256"]:
                novo = self._mudar(a["id"], mtime=st.st_mtime_ns)
            else:
                mudou = datetime.fromtimestamp(st.st_mtime, UTC).isoformat(timespec="seconds")
                novo = self._fechar(a["id"], self.caminho(a), leitura.examinar(self.caminho(a), a["tipo"]),
                                    mudado_em=mudou)  # fmt: skip
        except (OSError, leitura.NaoAbriu, leitura.PedeSenha):
            return a  # no meio de um salvamento do outro programa: confere na próxima
        novo["sumiu"] = False
        return novo

    def versoes(self, familia: str) -> list[dict[str, Any]]:
        return [self._linha(r) for r in self.q("SELECT * FROM arquivo WHERE familia=? ORDER BY versao", (familia,))]

    # --- o que ela faz ------------------------------------------------------------------------------
    def montar(
        self,
        conversa_id: str,
        resposta: str,
        nome: str,
        tipo: str,
        conteudo: Any,
        *,
        titulo: str = "",
        versao_de: str = "",
    ) -> dict[str, Any]:
        """Faz um arquivo na resposta em curso. `versao_de`: o id do que ele pediu para mudar. Levanta
        ``montar.NaoMontou`` quando falta algo no conteúdo, para o modelo acertar."""
        anterior = None
        if versao_de:
            anterior = self.obter(versao_de)
            if anterior["conversa_id"] != conversa_id or anterior["estado"] == APAGADO:
                raise ArquivoInexistente(versao_de)
            if (tipo == tipos.TEXTO) != montar.e_de_texto(anterior["nome"]):
                raise montar.NaoMontou("esse arquivo é de outro tipo; use a ferramenta que o fez")
            nome, familia = anterior["nome"], anterior["familia"]
            tipo = anterior["tipo"] if anterior["tipo"] in montar.EXTENSAO else tipo
        nome = tipos.nome_seguro(nome)
        if tipo == tipos.TEXTO or montar.e_de_texto(nome) and versao_de:
            if not montar.e_de_texto(nome):
                nome = f"{nome}.txt"
            tipo = tipos.tipo_de(nome) or tipos.TEXTO
        elif tipos.extensao(nome) != (ext := montar.EXTENSAO[tipo]):
            base = nome.rsplit(".", 1)[0] if tipos.tipo_de(nome) else nome
            nome = f"{base}.{ext}"
        aid = novo_id()
        if anterior is None:
            familia, versao = aid, 1
        else:
            versao = self.q("SELECT max(versao) FROM arquivo WHERE familia=?", (familia,))[0][0] + 1
        pedido = json.dumps({"conteudo": conteudo, "titulo": titulo}, ensure_ascii=False)
        self.x(
            "INSERT INTO arquivo(id,familia,versao,conversa_id,resposta,autor,nome,tipo,estado,conteudo,criado_em)"
            " VALUES (?,?,?,?,?,'alice',?,?,?,?,?)",
            (aid, familia, versao, conversa_id, resposta, nome, tipo, MONTANDO, pedido, agora()),
        )
        try:
            return self._montar(self.obter(aid))
        except montar.NaoMontou:
            self.x("DELETE FROM arquivo WHERE id=?", (aid,))
            raise

    def _montar(self, a: dict[str, Any]) -> dict[str, Any]:
        pedido = json.loads(a["conteudo"] or "{}")
        if self.espaco() < FOLGA_NO_DISCO:
            return self._mudar(a["id"], estado=FALHOU, motivo=SEM_ESPACO)
        nome = a["nome"]
        if a["versao"] > 1:
            base, ext = os.path.splitext(nome)
            nome = f"{base} (versão {a['versao']}){ext}"
        p = self._livre(nome)
        try:
            info = montar.montar(a["tipo"], p, pedido.get("conteudo"), pedido.get("titulo") or "", a["nome"])
        except montar.NaoMontou:
            p.unlink(missing_ok=True)
            raise
        except Exception:  # noqa: BLE001 (a biblioteca levanta de tudo; o texto da resposta não se perde)
            p.unlink(missing_ok=True)
            return self._mudar(a["id"], estado=FALHOU, motivo="montar")
        return self._fechar(a["id"], p, info, caminho=self._relativo(p), conteudo=None)

    def tentar(self, aid: str) -> dict[str, Any]:
        """O botão Tentar de novo de um arquivo que não deu para montar."""
        a = self.obter(aid)
        if a["estado"] not in (FALHOU, MONTANDO) or not a["conteudo"]:
            return a
        try:
            return self._montar(a)
        except montar.NaoMontou:
            return a

    # --- o que mudou entre as versões de um texto ----------------------------------------------------------
    def _duas(self, aid: str) -> tuple[dict[str, Any], dict[str, Any]]:
        a = self.conferir_no_disco(self.obter(aid))
        antes = [v for v in self.versoes(a["familia"]) if v["versao"] < a["versao"] and v["estado"] == PRONTO]
        if not antes or not montar.e_de_texto(a["nome"]) or a["estado"] != PRONTO or a["sumiu"]:
            raise Problema("versao", "Não tenho a versão de antes deste arquivo.")
        b = self.conferir_no_disco(antes[-1])
        if b["sumiu"]:
            raise Problema("versao", "Não tenho a versão de antes deste arquivo.")
        return b, a

    def o_que_mudou(self, aid: str) -> dict[str, Any]:
        """As linhas que saíram ("-") e entraram ("+"), com três de cada lado para dar o lugar ("…": um pulo)."""
        antes, a = self._duas(aid)
        x, y = (leitura.texto_de(self.caminho(v)).rstrip("\n").split("\n") for v in (antes, a))
        linhas: list[tuple[str, str]] = []
        for ln in list(difflib.unified_diff(x, y, lineterm="", n=3))[2:]:
            if ln.startswith("@@"):
                if linhas:
                    linhas.append(("…", ""))
            else:
                linhas.append((ln[0].strip(), ln[1:]))
        return {
            "id": a["id"], "nome": a["nome"], "versao": a["versao"], "anterior": antes["versao"],
            "linhas": linhas[:4000],
        }  # fmt: skip

    def voltar(self, aid: str) -> dict[str, Any]:
        """Voltar para a versão de antes: nasce uma versão nova igual a ela, e nenhuma se perde."""
        antes, a = self._duas(aid)
        novo, ultima = novo_id(), self.versoes(a["familia"])[-1]["versao"] + 1
        base, ext = os.path.splitext(a["nome"])
        destino = self._livre(f"{base} (versão {ultima}){ext}")
        shutil.copyfile(self.caminho(antes), destino)
        self.x(
            "INSERT INTO arquivo(id,familia,versao,conversa_id,mensagem_id,resposta,autor,nome,tipo,estado,criado_em)"
            " VALUES (?,?,?,?,?,?,'alice',?,?,?,?)",
            (novo, a["familia"], ultima, a["conversa_id"], a["mensagem_id"], a["resposta"], a["nome"], a["tipo"],
             MONTANDO, agora()),
        )  # fmt: skip
        return self._fechar(novo, destino, leitura.examinar(destino, a["tipo"]), caminho=self._relativo(destino))

    # --- só em texto ------------------------------------------------------------------------------------------
    def por_so_texto(self, conversa_id: str, ligado: bool) -> None:
        if ligado:
            self.x("INSERT OR REPLACE INTO so_texto VALUES (?,?)", (conversa_id, agora()))
        else:  # "pode voltar com os gráficos" vale para esta conversa e para o pedido de sempre
            self.x("DELETE FROM so_texto WHERE conversa_id IN (?, '')", (conversa_id,))

    def so_texto(self, conversa_id: str) -> str | None:
        r = {x[0] for x in self.q("SELECT conversa_id FROM so_texto WHERE conversa_id IN (?, '')", (conversa_id,))}
        return "sempre" if "" in r else "conversa" if r else None

    # --- foto de um cartão, gráfico, tabela ou desenho: quem faz é a tela, que sabe desenhar ----------------------
    def pedir_foto(
        self, conversa_id: str, titulo: str, onde: str, *, resposta: str = "", mensagem_id: int | None = None,
        **dados: Any,
    ) -> dict[str, Any]:  # fmt: skip
        fid = novo_id()
        self.x(
            "INSERT INTO foto_pedida(id,resposta,conversa_id,mensagem_id,titulo,onde,dados,em)"
            " VALUES (?,?,?,?,?,?,?,?)",
            (fid, resposta, conversa_id, mensagem_id, titulo[:200], onde, json.dumps(dados, ensure_ascii=False),
             agora()),
        )  # fmt: skip
        return self.foto(fid)

    @staticmethod
    def _foto(r: sqlite3.Row) -> dict[str, Any]:
        d = dict(r)
        campos = ("id", "conversa_id", "mensagem_id", "titulo", "onde", "estado", "arquivo_id", "em")
        return {**{k: d[k] for k in campos}, **json.loads(d["dados"] or "{}")}

    def foto(self, fid: str) -> dict[str, Any]:
        r = self.q("SELECT * FROM foto_pedida WHERE id=?", (fid,))
        if not r:
            raise ArquivoInexistente(fid)
        return self._foto(r[0])

    def fotos(self, onde: str = "1", args: Iterable[Any] = ()) -> list[dict[str, Any]]:
        rows = self.q(f"SELECT * FROM foto_pedida WHERE {onde} ORDER BY em, rowid", args)  # noqa: S608 (textos daqui)
        return [self._foto(r) for r in rows]

    def pegar_foto(self, fid: str) -> bool:
        """Uma tela por vez faz a foto. Quem pegou e sumiu solta em um minuto."""
        limite = (datetime.now(UTC) - timedelta(minutes=1)).isoformat(timespec="seconds")
        n = self.x(
            "UPDATE foto_pedida SET pega_em=? WHERE id=? AND estado='esperando' AND mensagem_id IS NOT NULL"
            " AND (pega_em IS NULL OR pega_em<?)",
            (agora(), fid, limite),
        )
        return n > 0

    def fechar_foto(self, fid: str, estado: str, arquivo_id: str | None = None, **dados: Any) -> dict[str, Any]:
        atual = json.loads(self.q("SELECT dados FROM foto_pedida WHERE id=?", (fid,))[0][0] or "{}")
        self.x("UPDATE foto_pedida SET estado=?, arquivo_id=?, dados=? WHERE id=?",
               (estado, arquivo_id, json.dumps({**atual, **dados}, ensure_ascii=False), fid))  # fmt: skip
        return self.foto(fid)

    # --- andamento da resposta (do processo das ferramentas para a tela) -------------------------------
    def andar(self, resposta: str, tipo: str, **dados: Any) -> None:
        if resposta:
            self.x("INSERT INTO andamento(resposta,tipo,dados) VALUES (?,?,?)",
                   (resposta, tipo, json.dumps(dados, ensure_ascii=False)))  # fmt: skip

    def andou(self, resposta: str, depois_de: int) -> list[tuple[int, str, dict[str, Any]]]:
        rows = self.q(
            "SELECT id, tipo, dados FROM andamento WHERE resposta=? AND id>? ORDER BY id", (resposta, depois_de)
        )
        return [(r[0], r[1], json.loads(r[2])) for r in rows]

    def largar(self, resposta: str) -> None:
        """A resposta parou ou deu erro: o que nasceu nela não aparece em lugar nenhum."""
        for r in self.q("SELECT id FROM arquivo WHERE resposta=? AND mensagem_id IS NULL", (resposta,)):
            with contextlib.suppress(Problema, ArquivoInexistente):
                self.descartar(r[0])
        self.x("DELETE FROM leitura WHERE resposta=? AND mensagem_id IS NULL", (resposta,))
        self.x("DELETE FROM pergunta WHERE resposta=? AND mensagem_id IS NULL", (resposta,))
        self.x("DELETE FROM foto_pedida WHERE resposta=? AND mensagem_id IS NULL", (resposta,))

    # --- o que ela aprendeu ----------------------------------------------------------------------------
    def aprendeu(
        self,
        episodio_id: str,
        *,
        arquivo_id: str | None = None,
        pasta_id: str | None = None,
        leitura_id: str | None = None,
        pagina: int | None = None,
        trecho: str = "",
        assunto: str = "",
    ) -> None:
        self.x(
            "INSERT OR REPLACE INTO aprendido VALUES (?,?,?,?,?,?,?,?)",
            (episodio_id, arquivo_id, pasta_id, leitura_id, pagina, trecho[:300], assunto[:80], agora()),
        )

    def origem(self, episodio_id: str) -> dict[str, Any] | None:
        """De qual arquivo ou pasta veio uma lembrança (o id é o da primeira versão dela)."""
        r = self.q("SELECT * FROM aprendido WHERE episodio_id=?", (episodio_id,))
        return dict(r[0]) if r else None

    def aprendidos(self, *, familia: str = "", pasta: str = "") -> list[dict[str, Any]]:
        if familia:
            rows = self.q(
                "SELECT a.* FROM aprendido a JOIN arquivo f ON f.id=a.arquivo_id WHERE f.familia=? ORDER BY a.em",
                (familia,),
            )
        else:
            rows = self.q("SELECT * FROM aprendido WHERE pasta_id=? ORDER BY em", (pasta,))
        return [dict(r) for r in rows]

    def esquecer_episodios(self, episodio_ids: list[str]) -> None:
        for e in episodio_ids:
            self.x("DELETE FROM aprendido WHERE episodio_id=?", (e,))

    # --- apagar ------------------------------------------------------------------------------------------
    def apagar(self, aid: str) -> list[str]:
        """Apaga o arquivo e as versões dele deste computador. Sobra na conversa só o aviso de que foi apagado."""
        a = self.obter(aid)
        todas = [v for v in self.versoes(a["familia"]) if v["estado"] != APAGADO]
        movidos: list[tuple[Path, Path]] = []
        try:
            # tira todos do lugar antes de apagar algum: se um está aberto em outro programa, nenhum sai
            for v in todas:
                with contextlib.suppress(ArquivoInexistente, FileNotFoundError):
                    p = self.caminho(v)
                    fora = p.with_name(f".{v['id']}.apagando")
                    os.replace(p, fora)
                    movidos.append((p, fora))
        except OSError:
            for p, fora in movidos:
                with contextlib.suppress(OSError):
                    os.replace(fora, p)
            raise Problema("aberto", "O arquivo está aberto em outro programa. Feche por lá e tente de novo.") from None
        for _, fora in movidos:
            with contextlib.suppress(OSError):
                fora.unlink()
        for v in todas:
            self._mudar(v["id"], estado=APAGADO, apagado_em=agora(), caminho="", sha256="", info={}, conteudo=None)
        return [v["id"] for v in todas]

    def totais(self) -> dict[str, Any]:
        n = tam = 0
        for r in self.q("SELECT * FROM arquivo WHERE mensagem_id IS NOT NULL AND estado=?", (PRONTO,)):
            with contextlib.suppress(OSError, ArquivoInexistente):
                tam += self.caminho(self._linha(r)).stat().st_size
                n += 1
        try:
            livre = self.espaco()
        except OSError:
            livre = QUASE_CHEIO
        return {
            "arquivos": n,
            "bytes": tam,
            "tamanho": tipos.tamanho(tam) if n else "",
            "quase_cheio": livre < QUASE_CHEIO,
        }

    def apagar_todos(self) -> dict[str, Any]:
        """Apaga os das conversas todas. O que está aberto em outro programa fica, e a conta diz quantos."""
        antes = self.totais()
        ficaram = 0
        for r in self.q("SELECT DISTINCT familia FROM arquivo WHERE mensagem_id IS NOT NULL AND estado!=?", (APAGADO,)):
            try:
                self.apagar(self.versoes(r[0])[0]["id"])
            except Problema:
                ficaram += 1
        depois = self.totais()
        return {
            "apagados": antes["arquivos"] - depois["arquivos"],
            "liberei": tipos.tamanho(max(0, antes["bytes"] - depois["bytes"])),
            "ficaram": depois["arquivos"] if ficaram else 0,
        }

    def esquecer_conversa(self, conversa_id: str) -> None:
        for r in self.q("SELECT DISTINCT familia FROM arquivo WHERE conversa_id=?", (conversa_id,)):
            with contextlib.suppress(Problema):
                self.apagar(self.versoes(r[0])[0]["id"])
        self.x("DELETE FROM pasta WHERE conversa_id=? AND alcance='conversa'", (conversa_id,))
        self.x("DELETE FROM so_texto WHERE conversa_id=?", (conversa_id,))
        self.x("DELETE FROM foto_pedida WHERE conversa_id=?", (conversa_id,))

    # --- ler um pedaço, para trazer ao celular ou salvar uma cópia ----------------------------------------
    def ler_pedaco(self, aid: str, de: int, quanto: int) -> dict[str, Any]:
        a = self.conferir_no_disco(self.obter(aid))
        if a["estado"] != PRONTO or a["sumiu"]:
            raise Problema("sumiu", "Não está mais na pasta da Alice")
        with self.caminho(a).open("rb") as f:
            f.seek(max(0, de))
            b = f.read(quanto)
        return {
            "de": de,
            "dados": base64.b64encode(b).decode(),
            "tamanho": a["tamanho"],
            "sha256": a["sha256"],
            "nome": a["nome"],
            "mime": tipos.mime(a["nome"]),
        }

    # --- como a tela recebe ---------------------------------------------------------------------------------
    def publico(self, a: dict[str, Any]) -> dict[str, Any]:
        if "sumiu" not in a:
            a = self.conferir_no_disco(a)
        ultima = self.q("SELECT max(versao) FROM arquivo WHERE familia=?", (a["familia"],))[0][0]
        anterior = None
        if a["versao"] > 1:
            r = self.q(
                "SELECT id, versao FROM arquivo WHERE familia=? AND versao<? AND estado=? ORDER BY versao DESC LIMIT 1",
                (a["familia"], a["versao"], PRONTO),
            )
            anterior = {"id": r[0][0], "versao": r[0][1]} if r else None
        return {
            "id": a["id"],
            "nome": a["nome"],
            "tipo": a["tipo"],
            "selo": tipos.selo(a["nome"]),
            "detalhe": tipos.detalhe(a["tipo"], a["info"], a["autor"]),
            "autor": a["autor"],
            "estado": a["estado"],
            "sumiu": a["sumiu"],
            "motivo": a["motivo"],
            "tamanho": a["tamanho"],
            "recebido": a["recebido"],
            "versao": a["versao"],
            "versoes": ultima,
            "anterior": anterior,
            "paginas": a["info"].get("paginas"),
            "largura": a["info"].get("largura"),
            "altura": a["info"].get("altura"),
            "da_pasta": bool(a["pasta_id"]),
            "criado_em": a["criado_em"],
            "mudado_em": a["mudado_em"],
            "apagado_em": a["apagado_em"],
        }

    def previa(
        self, aid: str, *, pagina: int = 1, lado: int = 1400, resumo: bool = False, original: bool = False
    ) -> dict[str, Any]:
        a = self.conferir_no_disco(self.obter(aid))
        if a["estado"] != PRONTO or a["sumiu"]:
            raise Problema("sumiu", "Não está mais na pasta da Alice")
        try:
            return leitura.previa(
                self.caminho(a), a["tipo"], pagina=pagina, lado=lado, resumo=resumo, original=original
            )
        except (leitura.NaoAbriu, leitura.PedeSenha, OSError):
            raise Problema("previa", "Não consegui mostrar este arquivo aqui.") from None

    def partes(self, a: dict[str, Any], inicio: int = 1, fim: int | None = None) -> Iterator[leitura.Parte]:
        return leitura.partes(self.caminho(a), a["tipo"], inicio, fim)

    def fechar(self) -> None:
        with self._lock:
            self._con.close()
