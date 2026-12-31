"""O cofre: a cifra, a chave mestra, a redação e os segredos que a própria Alice usa.

- O valor fica cifrado (Fernet) em disco; a chave mestra fica FORA do banco: no cofre do sistema
  (Gerenciador de Credenciais, Chaveiro do Mac, Secret Service do Linux) ou, onde ele não existe, num
  arquivo só do seu usuário ao lado do banco (ou em ALICE_CHAVE_MESTRA). Quem tem só o banco não lê nada.
- Quem enxerga metadados (nome, descrição, tipo, datas) é a API e o modelo. O valor só sai por
  `usar`, que é método do núcleo: não existe rota HTTP nem ferramenta de modelo que o devolva.
- Todo valor entra na lista de redação: `mascarar` o troca por [REDIGIDO:cofre:nome] antes de
  qualquer texto chegar ao modelo, à memória ou ao log.

A tabela ``segredo`` é das chaves da Alice (``chave:voyage``, ``conexao:google-agenda``). O que ele guarda (logins,
chaves, dados e notas, com pastas, validade e quem pode usar) fica em ``Cofre.itens`` (``alice.cofre_itens``).
"""

from __future__ import annotations

import contextlib
import logging
import os
import re
import sqlite3
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

from alice_sistema import arquivos, chaveiro

from .cofre_itens import CHAVE, ESQUEMA, Itens, JaExiste, dobrado, padrao_de

log = logging.getLogger(__name__)

TIPOS = ("chave_api", "token", "senha", "outro")

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS segredo(
  nome TEXT PRIMARY KEY, descricao TEXT NOT NULL DEFAULT '', tipo TEXT NOT NULL,
  valor_cifrado BLOB NOT NULL, criado_em TEXT NOT NULL, rotacionado_em TEXT NOT NULL,
  validade TEXT);
CREATE TABLE IF NOT EXISTS uso(
  id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, quem TEXT NOT NULL,
  motivo TEXT NOT NULL, em TEXT NOT NULL);
"""


class SegredoInexistente(KeyError):
    pass


class ChaveMestraInvalida(RuntimeError):
    pass


def _agora() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _um_segredo(db: Path) -> bytes | None:
    """Um valor cifrado qualquer do banco, para conferir uma chave; None se ainda não há nenhum."""
    if not db.exists():
        return None
    try:
        con = sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)
        try:
            r = con.execute("SELECT valor_cifrado FROM segredo LIMIT 1").fetchone()
            if r is None:
                r = con.execute("SELECT valor FROM campo LIMIT 1").fetchone()
        finally:
            con.close()
    except sqlite3.Error:
        return None
    return r[0] if r else None


def _abre(chave: bytes, db: Path) -> bool:
    """Se a chave abre o cofre que já existe (ou se ainda não há nada para abrir)."""
    cifrado = _um_segredo(db)
    if cifrado is None:
        return True
    try:
        Fernet(chave).decrypt(cifrado)
    except (InvalidToken, ValueError):
        return False
    return True


def _carregar_chave(arquivo: Path, db: Path) -> bytes:
    """A chave mestra: ALICE_CHAVE_MESTRA, o cofre do sistema ou o arquivo de reserva, nessa ordem.

    Uma chave que ainda está no arquivo (instalação antiga, ou um sistema que ganhou cofre depois) passa para o
    cofre do sistema: guarda, lê de volta, confere que abre o banco e só então apaga o arquivo. Sem cofre do
    sistema, o arquivo fica, só para o seu usuário.
    """
    env = os.environ.get("ALICE_CHAVE_MESTRA")
    if env:
        return env.encode()
    base, nome = arquivo.parent, f"chave-do-cofre:{arquivo.name}"
    try:
        no_sistema = chaveiro.ler(base, nome)
    except chaveiro.ChaveiroSemResposta as e:
        # Pode haver uma chave lá que só não respondeu agora: criar outra deixaria o cofre ilegível.
        if not arquivo.exists() and _um_segredo(db) is not None:
            raise ChaveMestraInvalida(f"não consegui ler a chave do cofre: {e}; tente de novo") from None
        log.warning("cofre: %s; uso o arquivo de reserva", e)
        no_sistema, sistema_ok = None, False
    except chaveiro.ChaveiroIndisponivel as e:
        log.debug("cofre: %s; uso o arquivo de reserva", e)
        no_sistema, sistema_ok = None, False
    else:
        sistema_ok = True
    if not arquivo.exists() and no_sistema is None:
        with contextlib.suppress(FileExistsError):  # outra parte da Alice pode estar criando a mesma chave agora
            arquivos.gravar_privado(arquivo, Fernet.generate_key(), exclusivo=True)
    if not arquivo.exists():
        return no_sistema.encode()  # type: ignore[union-attr]
    no_arquivo = arquivo.read_bytes().strip()
    if no_sistema is not None and no_sistema.encode() != no_arquivo:
        # Não deveria acontecer. Fica a que abre o banco, e o arquivo não é apagado.
        if _abre(no_sistema.encode(), db):
            return no_sistema.encode()
        return no_arquivo
    if not sistema_ok or not _abre(no_arquivo, db):
        with contextlib.suppress(OSError):
            if not arquivos.e_privado(arquivo):
                arquivos.restringir(arquivo)
        return no_arquivo
    try:
        chaveiro.gravar(base, nome, no_arquivo.decode())
    except (chaveiro.ChaveiroIndisponivel, UnicodeDecodeError) as e:
        log.warning("cofre: a chave fica no arquivo de reserva (%s)", e)
        return no_arquivo
    with contextlib.suppress(FileNotFoundError):
        arquivo.unlink()
    log.info("cofre: chave mestra guardada no cofre do sistema")
    return no_arquivo


class Cofre:
    def __init__(self, db: str | Path, chave_arquivo: str | Path | None = None):
        db = Path(db)
        db.parent.mkdir(parents=True, exist_ok=True)
        arq = Path(chave_arquivo) if chave_arquivo else db.parent / "cofre.key"
        try:
            self._fernet = Fernet(_carregar_chave(arq, db))
        except ValueError as e:
            raise ChaveMestraInvalida("chave mestra inválida") from e
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(db), check_same_thread=False, isolation_level=None, timeout=15)
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA secure_delete=ON")
        self._con.executescript(_ESQUEMA + ESQUEMA)
        arquivos.restringir(db)
        self._lidos: tuple[tuple[int, int], list[tuple[str, str]]] | None = None
        self.itens = Itens(self)

    def trazer_os_antigos(self) -> None:
        """O que ele tinha cadastrado na tela antiga vira item. As chaves da própria Alice (com ":") ficam."""
        for r in self._con.execute("SELECT * FROM segredo WHERE instr(nome, ':')=0").fetchall():
            with contextlib.suppress(InvalidToken, JaExiste, ValueError):
                valor = self._fernet.decrypt(r["valor_cifrado"]).decode()
                novo = self.itens.guardar(CHAVE, r["nome"], [("", valor)],
                                          serve=r["descricao"], vence_em=r["validade"])  # fmt: skip
                self._con.execute("UPDATE item SET criado_em=?, trocado_em=? WHERE id=?",
                                  (r["criado_em"], r["rotacionado_em"], novo["id"]))  # fmt: skip
                self._con.execute("DELETE FROM segredo WHERE nome=?", (r["nome"],))

    # --- gestão (UI) -------------------------------------------------------------------
    def cadastrar(
        self, nome: str, valor: str, *, descricao: str = "", tipo: str = "outro", validade: str | None = None
    ) -> dict[str, Any]:
        nome = nome.strip()
        if not nome or not valor:
            raise ValueError("nome e valor são obrigatórios")
        if tipo not in TIPOS:
            raise ValueError(f"tipo deve ser um de {TIPOS}")
        agora = _agora()
        with self._lock:
            try:
                self._con.execute(
                    "INSERT INTO segredo(nome,descricao,tipo,valor_cifrado,criado_em,rotacionado_em,validade)"
                    " VALUES (?,?,?,?,?,?,?)",
                    (nome, descricao, tipo, self._fernet.encrypt(valor.encode()), agora, agora, validade),
                )
            except sqlite3.IntegrityError as e:
                raise ValueError(f"já existe um segredo chamado '{nome}'; use rotacionar") from e
        return self.metadados(nome)

    def rotacionar(self, nome: str, novo_valor: str) -> dict[str, Any]:
        if not novo_valor:
            raise ValueError("valor é obrigatório")
        with self._lock:
            n = self._con.execute(
                "UPDATE segredo SET valor_cifrado=?, rotacionado_em=? WHERE nome=?",
                (self._fernet.encrypt(novo_valor.encode()), _agora(), nome),
            ).rowcount
        if not n:
            raise SegredoInexistente(nome)
        return self.metadados(nome)

    def editar(self, nome: str, *, descricao: str | None = None, validade: str | None = None) -> dict[str, Any]:
        self.metadados(nome)
        with self._lock:
            if descricao is not None:
                self._con.execute("UPDATE segredo SET descricao=? WHERE nome=?", (descricao, nome))
            if validade is not None:
                self._con.execute("UPDATE segredo SET validade=? WHERE nome=?", (validade or None, nome))
        return self.metadados(nome)

    def apagar(self, nome: str) -> None:
        with self._lock:
            n = self._con.execute("DELETE FROM segredo WHERE nome=?", (nome,)).rowcount
            self._con.execute("VACUUM")
        if not n:
            raise SegredoInexistente(nome)

    # --- o que a UI e o modelo podem ver -----------------------------------------------
    _CAMPOS = "nome, descricao, tipo, criado_em, rotacionado_em, validade"

    def listar(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._con.execute(f"SELECT {self._CAMPOS} FROM segredo ORDER BY nome").fetchall()  # noqa: S608 (_CAMPOS é constante da classe)
        return [dict(r) for r in rows]

    def metadados(self, nome: str) -> dict[str, Any]:
        with self._lock:
            r = self._con.execute(f"SELECT {self._CAMPOS} FROM segredo WHERE nome=?", (nome,)).fetchone()  # noqa: S608 (_CAMPOS é constante)
        if r is None:
            raise SegredoInexistente(nome)
        return dict(r)

    def historico(self, nome: str | None = None, limite: int = 50) -> list[dict[str, Any]]:
        sql, args = "SELECT nome, quem, motivo, em FROM uso", []
        if nome:
            sql += " WHERE nome=?"
            args.append(nome)
        sql += " ORDER BY id DESC LIMIT ?"
        args.append(limite)
        with self._lock:
            return [dict(r) for r in self._con.execute(sql, args).fetchall()]

    # --- uso pelo núcleo ---------------------------------------------------------------
    def usar(self, nome: str, *, quem: str, motivo: str) -> str:
        """Devolve o valor. Só código do núcleo chama isto; nunca encaminhe o retorno ao modelo."""
        with self._lock:
            r = self._con.execute("SELECT valor_cifrado FROM segredo WHERE nome=?", (nome,)).fetchone()  # noqa: S608 (_CAMPOS é constante)
            if r is None:
                raise SegredoInexistente(nome)
            self._con.execute("INSERT INTO uso(nome,quem,motivo,em) VALUES (?,?,?,?)", (nome, quem, motivo, _agora()))
        return self._abrir(r["valor_cifrado"])

    def _abrir(self, cifrado: bytes) -> str:
        try:
            return self._fernet.decrypt(cifrado).decode()
        except InvalidToken as e:
            raise ChaveMestraInvalida("a chave mestra não abre este cofre") from e

    # --- redação -----------------------------------------------------------------------
    def _valores(self) -> list[tuple[str, str]]:
        with self._lock:
            # outro processo pode ter mudado o banco: a conta das mudanças diz se dá para usar o que já foi lido
            conta = (self._con.execute("PRAGMA data_version").fetchone()[0], self._con.total_changes)
            if self._lidos is not None and self._lidos[0] == conta:
                return self._lidos[1]
            rows = self._con.execute("SELECT nome, valor_cifrado FROM segredo").fetchall()
            out = []
            for r in rows:
                try:
                    out.append((r["nome"], self._fernet.decrypt(r["valor_cifrado"]).decode()))
                except InvalidToken:
                    continue
            # mais longos primeiro: um valor que contém outro é mascarado inteiro
            out = sorted((x for x in out + self.itens.valores() if x[1]), key=lambda t: -len(t[1]))
            self._lidos = (conta, out)
            return out

    def mascarar(self, texto: str) -> str:
        for nome, valor in self._valores():
            if valor in texto or dobrado(valor) is not None:
                marca = f"[REDIGIDO:cofre:{nome}]"
                texto = padrao_de(valor).sub(lambda _m, marca=marca: marca, texto)
        return texto

    def mascarador(self) -> MascaradorFluxo:
        return MascaradorFluxo(self)

    def fechar(self) -> None:
        with self._lock:
            self._con.close()


class MascaradorFluxo:
    """Máscara em streaming: segura só o final do texto que ainda pode ser o começo de um valor do cofre
    cortado entre dois pedaços. O resto sai na hora, para a resposta aparecer enquanto chega."""

    def __init__(self, cofre: Cofre):
        self._cofre = cofre
        self._resto = ""

    def alimentar(self, pedaco: str) -> str:
        valores = [v for _, v in self._cofre._valores() if v]
        buf = self._cofre.mascarar(self._resto + pedaco)
        retem = _maior_comeco(buf, valores)
        if retem == 0:
            self._resto = ""
            return buf
        self._resto = buf[-retem:]
        return buf[:-retem]

    def terminar(self) -> str:
        buf, self._resto = self._cofre.mascarar(self._resto), ""
        return buf


def _maior_comeco(texto: str, valores: list[str]) -> int:
    """Tamanho do maior final de `texto` que é começo (próprio) de algum valor. 0 se nenhum."""
    maior = 0
    # um número com ou sem espaços e pontos: vale o final feito só de dígitos e separadores
    fim = re.search(r"\d[\d\s.\-/]*$", texto)
    for v in valores:
        so = dobrado(v)
        if so is not None:
            if fim is not None:
                for i in range(fim.start(), len(texto) - maior):
                    if texto[i].isdigit() and so.startswith(re.sub(r"\D", "", texto[i:])):
                        maior = len(texto) - i
                        break
            continue
        for n in range(min(len(v) - 1, len(texto)), maior, -1):
            if v.startswith(texto[-n:]):
                maior = n
                break
    return maior
