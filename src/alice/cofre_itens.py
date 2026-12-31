"""O que ele guarda no cofre: logins, chaves, dados protegidos e notas seguras, com pastas, validade e quem pode usar.

- O valor de cada campo fica cifrado com a mesma chave do cofre (``alice.cofre``). Tela e modelo recebem só o que
  ``publico`` devolve: nome, site, usuário, nomes dos campos, datas e quem pode usar.
- **Login e chave** nunca voltam a aparecer: não existe caminho que devolva o valor para uma tela. **Dado** e **nota**
  ele vê de novo (``mostrar``), depois de confirmar que é ele; a Alice, não.
- **Usar** passa sempre por ``entregar``, que confere na hora se há uma liberação valendo para quem pede, para aquele
  campo e naquele site, e se o segredo não venceu. A tela só mostra; quem decide é daqui.
- O que ele colou na conversa e parece segredo fica em ``escondido``, cifrado, por um dia: dá para mandar para o cofre
  sem colar de novo.
"""

from __future__ import annotations

import re
import sqlite3
import unicodedata
import uuid
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from typing import TYPE_CHECKING, Any
from urllib.parse import urlsplit

if TYPE_CHECKING:
    from .cofre import Cofre

LOGIN, CHAVE, DADO, NOTA = "login", "chave", "dado", "nota"
TIPOS = (LOGIN, CHAVE, DADO, NOTA)
MOSTRAVEIS = (DADO, NOTA)  # o que ele consegue ver de novo
UNICO = {LOGIN: "Senha", CHAVE: "Chave", NOTA: "Nota"}  # o campo de quem só tem um
VEZ, FRENTE, DIAS, SEMPRE = "vez", "frente", "dias", "sempre"
PRAZOS = (VEZ, FRENTE, DIAS, SEMPRE)
SETE_DIAS = timedelta(days=7)
DA_VEZ = timedelta(minutes=30)  # "só desta vez" não usado cai sozinho
ESCONDIDO_POR = timedelta(hours=24)
AVISA_ANTES = 7  # dias
MAX_NOME, MAX_VALOR, MAX_CAMPOS = 80, 20_000, 30

ESQUEMA = """
CREATE TABLE IF NOT EXISTS pasta(
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, norma TEXT NOT NULL UNIQUE, criada_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS item(
  id TEXT PRIMARY KEY, tipo TEXT NOT NULL, nome TEXT NOT NULL, norma TEXT NOT NULL UNIQUE,
  pasta_id TEXT, site TEXT NOT NULL DEFAULT '', usuario TEXT NOT NULL DEFAULT '', serve TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL, trocado_em TEXT NOT NULL,
  vence_em TEXT,                             -- o dia (AAAA-MM-DD) em que deixa de valer
  ciclo INTEGER,                             -- de quantos em quantos dias ele troca
  avisado TEXT NOT NULL DEFAULT '');         -- qual aviso de validade já saiu
CREATE TABLE IF NOT EXISTS campo(
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL, nome TEXT NOT NULL, norma TEXT NOT NULL, ordem INTEGER NOT NULL,
  valor BLOB NOT NULL, UNIQUE(item_id, norma));
CREATE TABLE IF NOT EXISTS concessao(
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL, campo TEXT NOT NULL DEFAULT '',   -- '' = o item inteiro
  quem TEXT NOT NULL, quem_titulo TEXT NOT NULL, onde TEXT NOT NULL DEFAULT '', -- o site em que vale
  prazo TEXT NOT NULL, ate TEXT, frente_id TEXT, frente TEXT NOT NULL DEFAULT '', restam INTEGER,
  sem_perguntar INTEGER NOT NULL DEFAULT 0, criada_em TEXT NOT NULL, tirada_em TEXT);
CREATE INDEX IF NOT EXISTS concessao_item ON concessao(item_id);
CREATE TABLE IF NOT EXISTS uso_item(
  id INTEGER PRIMARY KEY AUTOINCREMENT, item_id TEXT NOT NULL, campo TEXT NOT NULL DEFAULT '', quem TEXT NOT NULL,
  texto TEXT NOT NULL, em TEXT NOT NULL, aberto INTEGER NOT NULL DEFAULT 0);  -- aberto = foi ele que olhou
CREATE INDEX IF NOT EXISTS uso_item_item ON uso_item(item_id, id);
CREATE TABLE IF NOT EXISTS escondido(
  id TEXT PRIMARY KEY, conversa TEXT NOT NULL, tipo TEXT NOT NULL, pediu INTEGER NOT NULL DEFAULT 0,
  valor BLOB NOT NULL, em TEXT NOT NULL);
"""

# terminações em que cada nome é de um dono diferente: um login valendo para elas valeria para qualquer site
_COMPARTILHADOS = frozenset(
    "com.br net.br org.br gov.br edu.br co.uk org.uk ac.uk com.pt com.ar com.mx co.jp com.au co.nz github.io gitlab.io "
    "pages.dev workers.dev web.app firebaseapp.com herokuapp.com vercel.app netlify.app blogspot.com wordpress.com "
    "azurewebsites.net cloudfront.net amazonaws.com onrender.com fly.dev".split()
)
_HOST = re.compile(r"^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$")


class ItemInexistente(KeyError):
    pass


class JaExiste(ValueError):
    def __init__(self, mensagem: str, id_: str):
        super().__init__(mensagem)
        self.id = id_


class SemLicenca(PermissionError):
    """Quem pede não tem uma liberação valendo para isto."""


class Vencido(PermissionError):
    def __init__(self, nome: str, dia: str):
        super().__init__(f"{nome} venceu")
        self.nome, self.dia = nome, dia


def normal(t: str) -> str:
    t = unicodedata.normalize("NFD", " ".join(str(t).split()).casefold())
    return "".join(c for c in t if unicodedata.category(c) != "Mn")


def host_de(url: str) -> str:
    """O endereço de um site como o cofre guarda: só o nome, sem www. ValueError se não é um site."""
    u = str(url).strip()
    try:
        host = (urlsplit(u if "://" in u else f"https://{u}").hostname or "").rstrip(".").lower()
        host = host.encode("idna").decode() if host and not host.isascii() else host
    except (ValueError, UnicodeError):
        host = ""
    host = host.removeprefix("www.")
    if not _HOST.match(host) or host in _COMPARTILHADOS:
        raise ValueError("escreva o endereço do site, como contadeluz.com.br")
    return host


def serve_no_site(site: str, host: str) -> bool:
    """Um login vale no endereço dele e no que está embaixo dele (``entrar.site.com``), e em mais nenhum."""
    try:
        aqui = host_de(host)
    except ValueError:
        return False
    return bool(site) and (aqui == site or aqui.endswith("." + site))


def parece_o_site(site: str, host: str) -> bool:
    """Se um endereço diferente imita o do login (``contadeluz-2via.exemplo.net`` para ``contadeluz.com.br``)."""
    try:
        aqui = host_de(host)
    except ValueError:
        return False
    if not site or serve_no_site(site, host):
        return False
    partes = site.split(".")
    corte = 3 if ".".join(partes[-2:]) in _COMPARTILHADOS else 2
    marca = partes[-corte] if len(partes) >= corte else partes[0]
    marcas = {m for m in (marca, partes[0]) if len(m) >= 5}
    junto = aqui.replace("-", "")
    return any(m.replace("-", "") in junto for m in marcas)


def _id() -> str:
    return uuid.uuid4().hex[:16]


def _hoje(agora: datetime) -> date:
    return agora.astimezone().date()


class Itens:
    def __init__(self, cofre: Cofre, *, relogio: Callable[[], datetime] | None = None):
        self._c = cofre
        self.agora = relogio or (lambda: datetime.now(UTC))
        # se uma frente ainda está aberta ("enquanto durar a frente"); quem sabe é o núcleo
        self.frente_aberta: Callable[[str], bool] = lambda _fid: True

    # --- banco ----------------------------------------------------------------------------------------
    def _q(self, sql: str, args: tuple[Any, ...] = ()) -> list[sqlite3.Row]:
        with self._c._lock:
            return self._c._con.execute(sql, args).fetchall()

    def _x(self, sql: str, args: tuple[Any, ...] = ()) -> int:
        with self._c._lock:
            return self._c._con.execute(sql, args).rowcount

    def _iso(self, d: datetime | None = None) -> str:
        return (d or self.agora()).astimezone(UTC).isoformat(timespec="seconds")

    def _cifra(self, valor: str) -> bytes:
        return self._c._fernet.encrypt(valor.encode())

    def _abre(self, cifrado: bytes) -> str:
        return self._c._abrir(cifrado)

    # --- pastas ---------------------------------------------------------------------------------------
    def pastas(self) -> list[dict[str, Any]]:
        return [dict(r) for r in self._q(
            "SELECT p.id, p.nome, (SELECT COUNT(*) FROM item i WHERE i.pasta_id=p.id) AS n FROM pasta p"
            " ORDER BY p.criada_em, p.rowid")]  # fmt: skip

    def _nome_livre(self, tabela: str, nome: str, menos: str = "") -> tuple[str, str]:
        nome = " ".join(str(nome).split())[:MAX_NOME]
        if not nome:
            raise ValueError("escreva um nome")
        norma = normal(nome)
        if r := self._q(f"SELECT id, nome FROM {tabela} WHERE norma=? AND id<>?", (norma, menos)):  # noqa: S608
            o_que = "uma pasta" if tabela == "pasta" else "um item"
            raise JaExiste(f"Você já tem {o_que} {r[0]['nome']}.", r[0]["id"])
        return nome, norma

    def criar_pasta(self, nome: str) -> dict[str, Any]:
        nome, norma = self._nome_livre("pasta", nome)
        pid = _id()
        self._x("INSERT INTO pasta(id,nome,norma,criada_em) VALUES (?,?,?,?)", (pid, nome, norma, self._iso()))
        return {"id": pid, "nome": nome, "n": 0}

    def _pasta(self, pid: str) -> sqlite3.Row:
        r = self._q("SELECT * FROM pasta WHERE id=?", (pid,))
        if not r:
            raise ItemInexistente(pid)
        return r[0]

    def pasta_chamada(self, nome: str) -> dict[str, Any]:
        """A pasta com esse nome, criada se ainda não existe."""
        r = self._q("SELECT id, nome FROM pasta WHERE norma=?", (normal(nome),))
        return dict(r[0]) if r else self.criar_pasta(nome)

    def renomear_pasta(self, pid: str, nome: str) -> dict[str, Any]:
        self._pasta(pid)
        nome, norma = self._nome_livre("pasta", nome, pid)
        self._x("UPDATE pasta SET nome=?, norma=? WHERE id=?", (nome, norma, pid))
        return next(p for p in self.pastas() if p["id"] == pid)

    def apagar_pasta(self, pid: str) -> None:
        """Os itens ficam, sem pasta, e quem podia usar continua podendo."""
        self._pasta(pid)
        self._x("UPDATE item SET pasta_id=NULL WHERE pasta_id=?", (pid,))
        self._x("DELETE FROM pasta WHERE id=?", (pid,))

    def mover(self, ids: list[str], pasta_id: str | None) -> int:
        if pasta_id:
            self._pasta(pasta_id)
        return sum(self._x("UPDATE item SET pasta_id=? WHERE id=?", (pasta_id or None, i)) for i in ids)

    # --- o que a tela vê ------------------------------------------------------------------------------
    def _linha(self, iid: str) -> sqlite3.Row:
        r = self._q("SELECT * FROM item WHERE id=?", (iid,))
        if not r:
            raise ItemInexistente(iid)
        return r[0]

    def _campos(self, iid: str) -> list[sqlite3.Row]:
        return self._q("SELECT id, nome, norma FROM campo WHERE item_id=? ORDER BY ordem", (iid,))

    def _validade(self, r: sqlite3.Row) -> dict[str, Any]:
        if not r["vence_em"]:
            return {"vence_em": None, "dias": None, "situacao": "ok"}
        dias = (date.fromisoformat(r["vence_em"]) - _hoje(self.agora())).days
        situacao = "venceu" if dias <= 0 else "vence_logo" if dias <= AVISA_ANTES else "ok"
        return {"vence_em": r["vence_em"], "dias": dias, "situacao": situacao}

    def _publico(self, r: sqlite3.Row) -> dict[str, Any]:
        pasta = self._q("SELECT id, nome FROM pasta WHERE id=?", (r["pasta_id"],)) if r["pasta_id"] else []
        return {
            **{k: r[k] for k in ("id", "tipo", "nome", "site", "usuario", "serve", "criado_em", "trocado_em", "ciclo")},
            "pasta": dict(pasta[0]) if pasta else None,
            "campos": [c["nome"] for c in self._campos(r["id"])],
            **self._validade(r),
            "quem": self.quem_pode(r["id"]),
        }

    def listar(self) -> list[dict[str, Any]]:
        return [self._publico(r) for r in self._q("SELECT * FROM item ORDER BY criado_em, rowid")]

    def obter(self, iid: str) -> dict[str, Any]:
        return {**self._publico(self._linha(iid)), "acabaram": self.quem_pode(iid, acabaram=True),
                "usos": self.usos(iid), "abertas": self.usos(iid, aberto=True)}  # fmt: skip

    def achar(self, nome: str) -> dict[str, Any] | None:
        r = self._q("SELECT * FROM item WHERE norma=?", (normal(nome),))
        return self._publico(r[0]) if r else None

    def usos(self, iid: str, *, aberto: bool = False, limite: int = 30) -> list[dict[str, Any]]:
        return [dict(r) for r in self._q(
            "SELECT campo, quem, texto, em FROM uso_item WHERE item_id=? AND aberto=? ORDER BY id DESC LIMIT ?",
            (iid, int(aberto), limite))]  # fmt: skip

    # --- guardar e mudar ------------------------------------------------------------------------------
    def _conferir_campos(self, tipo: str, campos: list[tuple[str, str]]) -> list[tuple[str, str]]:
        if tipo != DADO:
            valor = campos[0][1] if campos else ""
            if not valor.strip():
                raise ValueError(f"falta {'a nota' if tipo == NOTA else 'a ' + UNICO[tipo].lower()}")
            campos = [(UNICO[tipo], valor)]
        if not campos or len(campos) > MAX_CAMPOS:
            raise ValueError("escreva pelo menos um campo")
        vistos: set[str] = set()
        out = []
        for nome, valor in campos:
            nome = " ".join(str(nome).split())[:MAX_NOME]
            if not nome:
                raise ValueError("diga o que é cada valor")
            if not str(valor).strip():
                raise ValueError(f"Escreva o valor de {nome} ou tire este campo.")
            if len(valor) > MAX_VALOR:
                raise ValueError(f"{nome} é grande demais para o cofre")
            if normal(nome) in vistos:
                raise ValueError(f"há dois campos chamados {nome}")
            vistos.add(normal(nome))
            out.append((nome, valor if tipo == NOTA else valor.strip()))
        return out

    @staticmethod
    def _dia(vence_em: str | None) -> str | None:
        if not vence_em:
            return None
        try:
            return date.fromisoformat(str(vence_em)[:10]).isoformat()
        except ValueError:
            raise ValueError("não entendi a data em que vence") from None

    def guardar(
        self, tipo: str, nome: str, campos: list[tuple[str, str]], *, site: str = "", usuario: str = "",
        serve: str = "", pasta_id: str | None = None, vence_em: str | None = None, ciclo: int | None = None,
    ) -> dict[str, Any]:  # fmt: skip
        if tipo not in TIPOS:
            raise ValueError("tipo desconhecido")
        nome, norma = self._nome_livre("item", nome)
        site = host_de(site) if tipo == LOGIN else ""
        prontos = self._conferir_campos(tipo, campos)
        if pasta_id:
            self._pasta(pasta_id)
        iid, agora = _id(), self._iso()
        self._x(
            "INSERT INTO item(id,tipo,nome,norma,pasta_id,site,usuario,serve,criado_em,trocado_em,vence_em,ciclo)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (iid, tipo, nome, norma, pasta_id or None, site, usuario.strip()[:200] if tipo == LOGIN else "",
             serve.strip()[:300], agora, agora, self._dia(vence_em), ciclo),
        )  # fmt: skip
        self._por_campos(iid, prontos)
        return self.obter(iid)

    def _por_campos(self, iid: str, campos: list[tuple[str, str]]) -> None:
        for n, (nome, valor) in enumerate(campos):
            self._x(
                "INSERT INTO campo(id,item_id,nome,norma,ordem,valor) VALUES (?,?,?,?,?,?)"
                " ON CONFLICT(item_id,norma) DO UPDATE SET nome=excluded.nome, ordem=excluded.ordem,"
                " valor=excluded.valor",
                (_id(), iid, nome, normal(nome), n, self._cifra(valor)),
            )

    def editar(self, iid: str, **m: Any) -> dict[str, Any]:
        """Nome, site, usuário, para que serve, pasta, data. Num dado, ``campos``: [{nome, antes, valor}], em que um
        campo sem valor fica como estava e o que não veio sai. Numa nota, ``nota``."""
        r = self._linha(iid)
        if m.get("nome") is not None:
            nome, norma = self._nome_livre("item", m["nome"], iid)
            self._x("UPDATE item SET nome=?, norma=? WHERE id=?", (nome, norma, iid))
        if m.get("site") is not None and r["tipo"] == LOGIN:
            novo = host_de(m["site"])
            if novo != r["site"]:  # quem podia usar era no outro endereço
                self._x("UPDATE concessao SET tirada_em=? WHERE item_id=? AND tirada_em IS NULL", (self._iso(), iid))
            self._x("UPDATE item SET site=? WHERE id=?", (novo, iid))
        if m.get("usuario") is not None and r["tipo"] == LOGIN:
            self._x("UPDATE item SET usuario=? WHERE id=?", (m["usuario"].strip()[:200], iid))
        if m.get("serve") is not None:
            self._x("UPDATE item SET serve=? WHERE id=?", (m["serve"].strip()[:300], iid))
        if "pasta_id" in m:
            self.mover([iid], m["pasta_id"])
        if "vence_em" in m:
            self._por_validade(iid, m["vence_em"], m.get("ciclo"))
        if m.get("nota") is not None and r["tipo"] == NOTA:
            self._por_campos(iid, self._conferir_campos(NOTA, [("Nota", m["nota"])]))
            self._x("UPDATE item SET trocado_em=? WHERE id=?", (self._iso(), iid))
        if m.get("campos") is not None and r["tipo"] == DADO:
            self._editar_campos(iid, m["campos"])
        return self.obter(iid)

    def _por_validade(self, iid: str, vence_em: str | None, ciclo: int | None) -> None:
        self._x("UPDATE item SET vence_em=?, ciclo=?, avisado='' WHERE id=?", (self._dia(vence_em), ciclo, iid))

    def _editar_campos(self, iid: str, campos: list[dict[str, Any]]) -> None:
        tem = {r["norma"]: r for r in self._q("SELECT * FROM campo WHERE item_id=?", (iid,))}
        prontos = []
        for c in campos:
            antigo = tem.get(normal(c.get("antes") or c["nome"]))
            valor = c.get("valor") or (self._abre(antigo["valor"]) if antigo is not None else "")
            prontos.append((c["nome"], valor))
        prontos = self._conferir_campos(DADO, prontos)
        ficam = {normal(n) for n, _ in prontos}
        for norma, r in tem.items():
            if norma not in ficam:
                self._x("DELETE FROM campo WHERE id=?", (r["id"],))
                self._x("UPDATE concessao SET tirada_em=? WHERE item_id=? AND campo=? AND tirada_em IS NULL",
                        (self._iso(), iid, norma))  # fmt: skip
        self._por_campos(iid, prontos)
        self._x("UPDATE item SET trocado_em=? WHERE id=?", (self._iso(), iid))

    def por_campo(self, iid: str, nome: str, valor: str) -> dict[str, Any]:
        """Mais um campo num dado que já existe ("Guardar em Plano de saúde")."""
        if self._linha(iid)["tipo"] != DADO:
            raise ValueError("só um dado protegido tem mais de um campo")
        n = len(self._campos(iid))
        ((nome, valor),) = self._conferir_campos(DADO, [(nome, valor)])
        self._x(
            "INSERT INTO campo(id,item_id,nome,norma,ordem,valor) VALUES (?,?,?,?,?,?)"
            " ON CONFLICT(item_id,norma) DO UPDATE SET valor=excluded.valor",
            (_id(), iid, nome, normal(nome), n, self._cifra(valor)),
        )
        return self.obter(iid)

    def trocar(
        self, iid: str, valor: str, *, vence_em: str | None = None, ciclo: int | None = None,
        testar: Callable[[], str | None] | None = None,
    ) -> dict[str, Any]:  # fmt: skip
        """Troca a senha ou a chave. ``testar`` devolve o motivo se a nova não funcionou; aí a antiga volta e
        ValueError sobe com o motivo. Quem já usava passa a usar a nova."""
        r = self._linha(iid)
        if r["tipo"] not in (LOGIN, CHAVE):
            raise ValueError("isto se muda em Editar")
        ((nome, valor),) = self._conferir_campos(r["tipo"], [("", valor)])
        antigo = self._q("SELECT valor FROM campo WHERE item_id=?", (iid,))[0]["valor"]
        validade = (r["vence_em"], r["ciclo"], r["avisado"])
        self._por_campos(iid, [(nome, valor)])
        self._por_validade(iid, vence_em, ciclo)
        if testar is not None and (motivo := testar()):
            self._x("UPDATE campo SET valor=? WHERE item_id=?", (antigo, iid))
            self._x("UPDATE item SET vence_em=?, ciclo=?, avisado=? WHERE id=?", (*validade, iid))
            raise NaoFuncionou(motivo)
        self._x("UPDATE item SET trocado_em=? WHERE id=?", (self._iso(), iid))
        return self.obter(iid)

    def apagar(self, iid: str) -> None:
        self._linha(iid)
        for t in ("campo", "concessao", "uso_item"):
            self._x(f"DELETE FROM {t} WHERE item_id=?", (iid,))  # noqa: S608
        self._x("DELETE FROM item WHERE id=?", (iid,))
        self._x("VACUUM")

    # --- ele vê de novo (dado e nota) -----------------------------------------------------------------
    def mostrar(self, iid: str, campo: str = "", *, onde: str = "pc", copiar: bool = False) -> str:
        """O valor, para ele ler ou copiar. Quem chama já conferiu a digital ou a senha."""
        r = self._linha(iid)
        if r["tipo"] not in MOSTRAVEIS:
            raise SemLicenca("a senha e a chave não aparecem de novo, nem para você")
        c = self._um_campo(r, campo)
        self._usou(r["id"], c["nome"], "voce", f"{'copiou' if copiar else 'abriu'}, no {onde}", aberto=True)
        return self._abre(c["valor"])

    def valor_para_ele(self, iid: str, campo: str) -> str:
        """Sem anotar que foi aberto: a prévia da mensagem que ele vai aprovar e a conta da assinatura."""
        r = self._linha(iid)
        if r["tipo"] != DADO:
            raise SemLicenca("só um dado protegido entra numa mensagem")
        return self._abre(self._um_campo(r, campo)["valor"])

    def _um_campo(self, r: sqlite3.Row, campo: str) -> sqlite3.Row:
        cs = self._q("SELECT * FROM campo WHERE item_id=? ORDER BY ordem", (r["id"],))
        if not campo and len(cs) == 1:
            return cs[0]
        achado = next((c for c in cs if c["norma"] == normal(campo)), None)
        if achado is None:
            raise ItemInexistente(campo or r["nome"])
        return achado

    def _usou(self, iid: str, campo: str, quem: str, texto: str, *, aberto: bool = False) -> None:
        self._x("INSERT INTO uso_item(item_id,campo,quem,texto,em,aberto) VALUES (?,?,?,?,?,?)",
                (iid, campo, quem, texto[:300], self._iso(), int(aberto)))  # fmt: skip

    # --- quem pode usar -------------------------------------------------------------------------------
    def liberar(
        self, iid: str, *, quem: str, quem_titulo: str, prazo: str, campo: str = "", onde: str = "",
        frente: dict[str, str] | None = None, sem_perguntar: bool = False,
    ) -> dict[str, Any]:  # fmt: skip
        r = self._linha(iid)
        if r["tipo"] == NOTA:
            raise SemLicenca("nota segura só você abre")
        if prazo not in PRAZOS or prazo == FRENTE and not frente:
            raise ValueError("prazo desconhecido")
        norma = ""
        if campo:
            norma = self._um_campo(r, campo)["norma"]
        elif r["tipo"] == DADO:
            raise ValueError("cada campo é liberado separado")
        onde = r["site"] if r["tipo"] == LOGIN else host_de(onde) if onde else ""
        agora = self.agora()
        ate = {DIAS: agora + SETE_DIAS, VEZ: agora + DA_VEZ}.get(prazo)
        # a nova substitui a que valia para o mesmo uso
        self._x("UPDATE concessao SET tirada_em=? WHERE item_id=? AND campo=? AND quem=? AND onde=?"
                " AND tirada_em IS NULL", (self._iso(), iid, norma, quem, onde))  # fmt: skip
        cid = _id()
        self._x(
            "INSERT INTO concessao(id,item_id,campo,quem,quem_titulo,onde,prazo,ate,frente_id,frente,restam,"
            "sem_perguntar,criada_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (cid, iid, norma, quem, quem_titulo, onde, prazo, self._iso(ate) if ate else None,
             (frente or {}).get("id"), (frente or {}).get("nome", ""), 1 if prazo == VEZ else None,
             int(sem_perguntar and prazo != VEZ), self._iso(agora)),
        )  # fmt: skip
        return self._concessao(self._q("SELECT * FROM concessao WHERE id=?", (cid,))[0])

    def _concessao(self, r: sqlite3.Row) -> dict[str, Any]:
        d = {k: r[k] for k in ("id", "quem", "quem_titulo", "onde", "prazo", "ate", "frente", "criada_em")}
        campo = self._q("SELECT nome FROM campo WHERE item_id=? AND norma=?", (r["item_id"], r["campo"]))
        return {**d, "campo": campo[0]["nome"] if campo else "", "sem_perguntar": bool(r["sem_perguntar"])}

    def _vale(self, r: sqlite3.Row) -> bool:
        if r["tirada_em"] or r["restam"] == 0 or r["ate"] and datetime.fromisoformat(r["ate"]) <= self.agora():
            return False
        return not r["frente_id"] or r["prazo"] != FRENTE or self.frente_aberta(r["frente_id"])

    def quem_pode(self, iid: str, *, acabaram: bool = False) -> list[dict[str, Any]]:
        """As liberações valendo ("só desta vez" não entra na lista) ou, com ``acabaram``, as que venceram sozinhas."""
        rows = self._q("SELECT * FROM concessao WHERE item_id=? AND prazo<>? ORDER BY criada_em DESC", (iid, VEZ))
        if not acabaram:
            return [self._concessao(r) for r in rows if self._vale(r)]
        valem = {(r["quem"], r["campo"], r["onde"]) for r in rows if self._vale(r)}
        out = [r for r in rows if not r["tirada_em"] and not self._vale(r)]
        return [self._concessao(r) for r in out if (r["quem"], r["campo"], r["onde"]) not in valem][:3]

    def tirar(self, cid: str) -> tuple[dict[str, Any], str]:
        """Vale na hora. Devolve o item e quem perdeu o acesso."""
        r = self._q("SELECT * FROM concessao WHERE id=?", (cid,))
        if not r:
            raise ItemInexistente(cid)
        self._x("UPDATE concessao SET tirada_em=? WHERE id=? AND tirada_em IS NULL", (self._iso(), cid))
        return self.obter(r[0]["item_id"]), r[0]["quem"]

    def valendo(self, iid: str, *, quem: str, campo: str = "", onde: str = "") -> dict[str, Any] | None:
        """A liberação que permite este uso agora, ou None."""
        r = self._licenca(self._linha(iid), quem, campo, onde)
        return self._concessao(r) if r is not None else None

    def _licenca(self, item: sqlite3.Row, quem: str, campo: str, onde: str) -> sqlite3.Row | None:
        if item["tipo"] == NOTA:
            return None
        norma = normal(campo) if item["tipo"] == DADO else ""
        for r in self._q("SELECT * FROM concessao WHERE item_id=? AND quem=? AND campo=? ORDER BY criada_em DESC",
                         (item["id"], quem, norma)):  # fmt: skip
            if self._vale(r) and (not r["onde"] or serve_no_site(r["onde"], onde)):
                return r
        return None

    def entregar(
        self, iid: str, *, quem: str, campo: str = "", onde: str = "", texto: str = "", aprovado: bool = False
    ) -> str:
        """O valor, para o núcleo pôr no lugar. ``aprovado``: o sim dele foi para este uso (o pedido que ele acabou de
        aprovar). Sem isso, precisa de uma liberação valendo. Nunca encaminhe o retorno ao modelo."""
        r = self._linha(iid)
        if r["tipo"] == NOTA:
            raise SemLicenca("nota segura só você abre")
        if self._validade(r)["situacao"] == "venceu":
            raise Vencido(r["nome"], r["vence_em"])
        if r["tipo"] == LOGIN and not serve_no_site(r["site"], onde):
            raise SemLicenca(f"este login só vale em {r['site']}")
        c = self._um_campo(r, campo if r["tipo"] == DADO else "")
        if not aprovado:
            lic = self._licenca(r, quem, campo, onde)
            if lic is None:
                raise SemLicenca(f"{r['nome']} não está liberado para isto")
            if lic["restam"] is not None and not self._x(
                "UPDATE concessao SET restam=restam-1 WHERE id=? AND restam>0", (lic["id"],)
            ):
                raise SemLicenca(f"{r['nome']} já foi usado desta vez")
        valor = self._abre(c["valor"])
        self._usou(iid, c["nome"], quem, texto)
        return valor

    # --- validade -------------------------------------------------------------------------------------
    def para_avisar(self) -> list[dict[str, Any]]:
        """O que vence em 7 dias ou venceu e ainda não foi avisado. Marca como avisado."""
        out = []
        for r in self._q("SELECT * FROM item WHERE vence_em IS NOT NULL"):
            v = self._validade(r)
            fase = {"venceu": "venceu", "vence_logo": "logo"}.get(v["situacao"], "")
            marca = f"{fase}:{r['vence_em']}"
            if self._adiado(r):
                continue
            if fase and r["avisado"] != marca:
                self._x("UPDATE item SET avisado=? WHERE id=?", (marca, r["id"]))
                out.append({**self._publico(r), "fase": fase})
        return out

    def _adiado(self, r: sqlite3.Row) -> bool:
        return r["avisado"].startswith("ate:") and _hoje(self.agora()).isoformat() < r["avisado"][4:]

    def adiar(self, iid: str) -> None:
        """ "Amanhã": não aparece hoje, e amanhã avisa de novo."""
        self._linha(iid)
        amanha = (_hoje(self.agora()) + timedelta(days=1)).isoformat()
        self._x("UPDATE item SET avisado=? WHERE id=?", (f"ate:{amanha}", iid))

    def vencendo(self) -> list[dict[str, Any]]:
        rows = self._q("SELECT * FROM item WHERE vence_em IS NOT NULL ORDER BY vence_em")
        return [self._publico(r) for r in rows if self._validade(r)["situacao"] != "ok" and not self._adiado(r)]

    # --- o que ele colou na conversa ------------------------------------------------------------------
    def esconder(self, conversa: str, tipo: str, valor: str, *, pediu: bool = False) -> str:
        eid = _id()
        self._x("DELETE FROM escondido WHERE em<?", (self._iso(self.agora() - ESCONDIDO_POR),))
        self._x("INSERT INTO escondido(id,conversa,tipo,pediu,valor,em) VALUES (?,?,?,?,?,?)",
                (eid, conversa, tipo, int(pediu), self._cifra(valor), self._iso()))  # fmt: skip
        return eid

    def escondido(self, eid: str) -> dict[str, Any] | None:
        r = self._q("SELECT id, conversa, tipo, pediu FROM escondido WHERE id=? AND em>=?",
                    (eid, self._iso(self.agora() - ESCONDIDO_POR)))  # fmt: skip
        return dict(r[0]) if r else None

    def escondidos(self, conversa: str) -> list[dict[str, Any]]:
        return [dict(r) for r in self._q("SELECT id, tipo, pediu FROM escondido WHERE conversa=? ORDER BY em, rowid",
                                         (conversa,))]  # fmt: skip

    def abrir_escondido(self, eid: str) -> str:
        """O valor colado, para guardar (no cofre, ou aberto, se ele escolheu isso). Nunca encaminhe ao modelo."""
        if self.escondido(eid) is None:
            raise ItemInexistente(eid)
        return self._abre(self._q("SELECT valor FROM escondido WHERE id=?", (eid,))[0]["valor"])

    def largar_escondido(self, eid: str) -> None:
        self._x("DELETE FROM escondido WHERE id=?", (eid,))

    # --- redação --------------------------------------------------------------------------------------
    def valores(self) -> list[tuple[str, str]]:
        """(nome que aparece no lugar, valor), de tudo que não pode chegar ao modelo, ao log nem à memória."""
        out = []
        for r in self._q("SELECT i.nome AS item, i.tipo, c.nome AS campo, c.valor FROM campo c JOIN item i"
                         " ON i.id=c.item_id"):  # fmt: skip
            try:
                valor = self._abre(r["valor"])
            except Exception:  # noqa: BLE001, S112 (um valor ilegível não tem como aparecer num texto)
                continue
            nome = f"{r['item']}, {r['campo']}" if r["tipo"] == DADO else r["item"]
            if r["tipo"] == NOTA:  # linha a linha: ela pode ser citada em parte
                out += [(nome, li) for x in valor.splitlines() if len(li := x.strip()) >= 8]
            elif len(valor) >= 4:
                out.append((nome, valor))
        for r in self._q("SELECT valor FROM escondido"):
            out.append(("escondido", self._abre(r["valor"])))
        return out


def frase_da_validade(i: dict[str, Any]) -> tuple[str, str]:
    """O aviso de um item que vence logo ou venceu: ("A senha de Conta de luz vence em 7 dias", "Troque no site...")."""
    o_que = {LOGIN: "A senha de ", CHAVE: ""}.get(i["tipo"], "")
    if i["situacao"] == "venceu":
        titulo = f"{o_que}{i['nome']} venceu"
    else:
        titulo = f"{o_que}{i['nome']} vence " + ({1: "amanhã"}.get(i["dias"]) or f"em {i['dias']} dias")
    if i["tipo"] == LOGIN:
        quem = "para a Alice continuar entrando" if i["quem"] else "para não perder o acesso"
        return titulo, f"Troque no site e depois aqui, {quem}."
    if i["tipo"] == CHAVE:
        usa = " e ".join(dict.fromkeys(q["quem_titulo"] for q in i["quem"]))
        return titulo, f"{usa} só volta a responder com a chave nova." if usa and i["situacao"] == "venceu" else (
            f"Troque a chave para {usa} não parar." if usa else "Troque a chave no cofre."
        )
    return titulo, "Confira se ainda vale e mude no cofre."


class NaoFuncionou(ValueError):
    """A senha ou a chave nova não foi aceita; a antiga continua valendo."""


def dobrado(valor: str) -> str | None:
    """Um valor só de números, sem os separadores: "0421 7788 1200" também é "042177881200". None se não é o caso."""
    so = re.sub(r"[\s.\-/]", "", valor)
    return so if len(so) >= 6 and so.isdigit() else None


def padrao_de(valor: str) -> re.Pattern[str]:
    if (so := dobrado(valor)) is not None:
        return re.compile(r"(?<!\d)" + r"[\s.\-/]*".join(so) + r"(?!\d)")
    return re.compile(re.escape(valor))
