"""As pastas do PC que ele mostrou para a Alice.

Ela só entra na pasta liberada: atalho, link simbólico e junção para fora não valem. As pastas do sistema e a da própria
Alice são recusadas; uma muito grande (o usuário inteiro) avisa e ele decide. Senha de navegador, chave e credencial
ficam de fora mesmo dentro de uma pasta liberada (``mexer.lugares``). O acesso vale "só nesta conversa" ou "em qualquer
conversa", para ler ou para ler e escrever, e é conferido a cada vez, no banco, então tirar vale na hora. Quem escreve
é ``mexer.fazer``; daqui sai só a permissão.
"""

from __future__ import annotations

import json
import os
import stat
import sys
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from ..mexer import lugares
from ..mexer.estado import Estado
from . import tipos
from .deposito import Arquivos, Problema, agora, novo_id

MAX_NOMES = 20_000
MAX_NIVEIS = 10
CONVERSA, SEMPRE = "conversa", "sempre"

LER, ESCREVER = "ler", "escrever"

SISTEMA = "Aqui ficam as peças que fazem o computador funcionar. A Alice não lê nem muda nada nela."
DA_ALICE = "Esta é a pasta da própria Alice. Ela não lê nem muda nada aqui."
GRANDE = "Essa pasta tem quase tudo do seu computador."
NOMES = {
    "documents": "Documentos",
    "desktop": "Área de Trabalho",
    "pictures": "Imagens",
    "music": "Músicas",
    "videos": "Vídeos",
    "movies": "Vídeos",
}


class PastaInexistente(KeyError):
    pass


@dataclass(frozen=True)
class NaPasta:
    """Um arquivo da pasta, sem abrir."""

    nome: str  # o caminho dentro da pasta, com /
    tamanho: int
    mudado_em: str
    tipo: str | None  # None: ela não abre
    na_nuvem: bool = False


def _volume(p: Path) -> str:
    """O disco que se liga e desliga em que a pasta está ("" se é o do computador)."""
    if sys.platform == "win32":
        return p.anchor if p.anchor.lower() != (os.environ.get("SYSTEMDRIVE", "C:") + "\\").lower() else ""
    for pai in (Path("/Volumes"), Path("/media"), Path("/run/media"), Path("/mnt")):
        if p.is_relative_to(pai) and len(p.parts) > len(pai.parts) + 1:
            for v in p.parents:
                if os.path.ismount(v) and v != Path("/"):
                    return str(v)
    return ""


def _na_nuvem(st: os.stat_result) -> bool:
    """O OneDrive e o iCloud mostram arquivos que ainda não baixaram: abrir faria baixar sem ele pedir."""
    if getattr(st, "st_file_attributes", 0) & (0x400000 | 0x40000 | 0x1000):
        return True
    return sys.platform == "darwin" and bool(getattr(st, "st_flags", 0) & 0x40000000)


def onde(caminho: Path) -> str:
    """ "Em Documentos", para Ajustes."""
    pai = caminho.parent
    if pai == lugares.casa():
        return "Na sua pasta de usuário"
    return "Em " + NOMES.get(pai.name.lower(), pai.name or str(pai))


class Pastas:
    def __init__(self, arquivos: Arquivos, da_alice: str | Path, estado: Estado | None = None):
        self.a = arquivos
        self.da_alice = Path(da_alice)
        self.estado = estado or Estado(da_alice)
        # avisado quando ela perde o acesso ou o direito de escrever, para as permissões daquela pasta caírem juntas
        self.ao_perder: Callable[[str], None] | None = None

    # --- mostrar e liberar (só no PC) ------------------------------------------------------------------
    def _conferir_caminho(self, caminho: str) -> Path:
        try:
            p = Path(caminho).expanduser()
            if not p.is_absolute():
                raise Problema("sumiu", "Não achei essa pasta.")
            p = p.resolve(strict=True)
            if not p.is_dir():
                raise Problema("sumiu", "Isso não é uma pasta.")
            if lugares.recusada(p, self.da_alice):
                raise Problema("sistema", DA_ALICE if p.is_relative_to(self.da_alice.resolve()) else SISTEMA,
                               nome=p.name or str(p), onde=lugares.trilha(p))  # fmt: skip
            with os.scandir(p) as it:
                next(iter(it), None)
        except PermissionError:
            raise self._sem_permissao() from None
        except OSError:
            raise Problema("sumiu", "Não achei essa pasta.") from None
        return p

    @staticmethod
    def _sem_permissao() -> Problema:
        if sys.platform == "darwin":
            return Problema("mac", "O Mac não me deixou abrir essa pasta.")
        return Problema("outro_usuario", "Não consegui abrir essa pasta.")

    def olhar(self, caminho: str, conversa_id: str | None = None) -> dict[str, Any]:
        """O que o pedido mostra antes do sim: o nome e quantos arquivos. Não abre nenhum."""
        p = self._conferir_caminho(caminho)
        n, mais = self.contar(p)
        ja = next((x for x in self.podem(conversa_id) if x["caminho"] == str(p)), None)
        dentro = next((x for x in self.podem(conversa_id) if x is not ja and p.is_relative_to(x["caminho"])), None)
        return {"caminho": str(p), "nome": p.name or str(p), "onde": lugares.trilha(p), "arquivos": n, "mais": mais,
                "grande": lugares.muito_grande(p, self.da_alice), "ja_pode": ja["id"] if ja else None,
                "alcance": ja["alcance"] if ja else None, "modo": ja["modo"] if ja else None,
                "dentro_de": dentro["nome"] if dentro else None}  # fmt: skip

    def liberar(
        self, caminho: str, alcance: str, conversa_id: str | None, *, modo: str = LER, assim_mesmo: bool = False
    ) -> dict[str, Any]:
        p = self._conferir_caminho(caminho)
        if lugares.muito_grande(p, self.da_alice) and not assim_mesmo:  # a tela avisou e ele quis assim mesmo?
            raise Problema("grande", GRANDE)
        if modo not in (LER, ESCREVER):
            raise ValueError("modo")
        if alcance not in (CONVERSA, SEMPRE):
            raise ValueError("alcance")
        if alcance == CONVERSA and not conversa_id:
            raise ValueError("falta a conversa")
        dono = conversa_id if alcance == CONVERSA else None
        with self.a._lock:
            igual = self.a.q(
                "SELECT id FROM pasta WHERE caminho=? AND alcance=? AND conversa_id IS ?", (str(p), alcance, dono)
            )
            if igual:
                pid = igual[0][0]
                self.a.x("UPDATE pasta SET tirada_em=NULL, nome=?, volume=?, modo=? WHERE id=?",
                         (p.name or str(p), _volume(p), modo, pid))  # fmt: skip
            else:
                pid = novo_id()
                self.a.x(
                    "INSERT INTO pasta(id,caminho,nome,alcance,conversa_id,volume,criada_em,modo)"
                    " VALUES (?,?,?,?,?,?,?,?)",
                    (pid, str(p), p.name or str(p), alcance, dono, _volume(p), agora(), modo),
                )
        return self._perdeu(pid) if modo == LER else self.obter(pid)

    def tirar(self, pid: str) -> dict[str, Any]:
        self.obter(pid)
        self.a.x("UPDATE pasta SET tirada_em=? WHERE id=?", (agora(), pid))
        return self._perdeu(pid)

    def _perdeu(self, pid: str) -> dict[str, Any]:
        if self.ao_perder is not None:
            self.ao_perder(pid)
        return self.obter(pid)

    def mudar_modo(self, pid: str, modo: str) -> dict[str, Any]:
        self.obter(pid)
        if modo not in (LER, ESCREVER):
            raise ValueError("modo")
        self.a.x("UPDATE pasta SET modo=? WHERE id=?", (modo, pid))
        return self._perdeu(pid) if modo == LER else self.obter(pid)

    def voltar(self, pid: str) -> dict[str, Any]:
        """Desfazer, e "Deixar ler de novo": o mesmo acesso de antes."""
        self.obter(pid)
        self.a.x("UPDATE pasta SET tirada_em=NULL WHERE id=?", (pid,))
        return self.obter(pid)

    def achar(self, pid: str, caminho: str) -> dict[str, Any]:
        """Ele mostrou onde a pasta foi parar."""
        self.obter(pid)
        p = self._conferir_caminho(caminho)
        self.a.x("UPDATE pasta SET caminho=?, nome=?, volume=?, tirada_em=NULL WHERE id=?",
                 (str(p), p.name, _volume(p), pid))  # fmt: skip
        return self.obter(pid)

    # --- o que ela pode ----------------------------------------------------------------------------------
    def obter(self, pid: str) -> dict[str, Any]:
        r = self.a.q("SELECT * FROM pasta WHERE id=?", (pid,))
        if not r:
            raise PastaInexistente(pid)
        return dict(r[0])

    def podem(self, conversa_id: str | None = None, *, todas: bool = False) -> list[dict[str, Any]]:
        """As que ela pode ler nesta conversa (ou `todas`, para o painel). Com a peça desligada, nenhuma."""
        if not todas and not self.estado.ligado:
            return []
        rows = self.a.q("SELECT * FROM pasta WHERE tirada_em IS NULL ORDER BY criada_em, rowid")
        return [dict(r) for r in rows if todas or r["alcance"] == SEMPRE or r["conversa_id"] == conversa_id]

    def problema(self, p: dict[str, Any]) -> Problema | None:
        """Por que não dá para ler agora: tirou o acesso, sumiu, o disco está desligado, o sistema não deixou."""
        if p["tirada_em"]:
            return Problema("tirada", f"Não posso mais ler {p['nome']}, você tirou o acesso.")
        if not self.estado.ligado:
            return Problema("parado", "O Mexer no PC está desligado, em Conectores.")
        c = Path(p["caminho"])
        try:
            if c.resolve(strict=True) != c or not c.is_dir():  # trocada por um atalho: o acesso não passa sozinho
                raise FileNotFoundError
            with os.scandir(c) as it:
                next(iter(it), None)
        except PermissionError:
            return self._sem_permissao()
        except OSError:
            if p["volume"] and not (os.path.ismount(p["volume"]) or Path(p["volume"]).exists() and os.name == "nt"):
                return Problema("desligado", f"A pasta {p['nome']} está no HD externo.")
            return Problema("sumiu", f"Não achei mais a pasta {p['nome']}.")
        return None

    def _exigir(self, pid: str, conversa_id: str) -> tuple[dict[str, Any], Path]:
        p = self.obter(pid)
        if p["alcance"] == CONVERSA and p["conversa_id"] != conversa_id:
            raise PastaInexistente(pid)
        if (erro := self.problema(p)) is not None:
            raise erro
        return p, Path(p["caminho"])

    def onde_mexer(self, pid: str, conversa_id: str, *, escrever: bool) -> tuple[dict[str, Any], Path]:
        """A pasta, conferida agora, para ``mexer.fazer``. Em "Só ler", escrever levanta ``Problema("so_ler")``."""
        p, raiz = self._exigir(pid, conversa_id)
        if escrever and p["modo"] != ESCREVER:
            raise Problema("so_ler", f"Em {p['nome']} eu só posso ler.", pasta=pid, nome=p["nome"])
        return p, raiz

    def vale(self, raiz: str) -> bool:
        """Se uma pasta liberada continua liberada, conferido a cada arquivo de um plano."""
        return bool(self.a.q("SELECT 1 FROM pasta WHERE caminho=? AND tirada_em IS NULL", (raiz,)))

    # --- ler ------------------------------------------------------------------------------------------------
    def contar(self, raiz: Path, *, limite: int = 300_000, espera: float = 2.0) -> tuple[int, bool]:
        """Quantos arquivos, e se são mais do que deu para contar sem deixar ele esperando."""
        fim, n = time.monotonic() + espera, 0
        for _ in self._andar(raiz, limite):
            n += 1
            if n % 500 == 0 and time.monotonic() > fim:
                return n, True
        return n, n >= limite

    @staticmethod
    def _andar(raiz: Path, limite: int = MAX_NOMES) -> Iterator[tuple[str, os.stat_result]]:
        """Os arquivos da pasta e das de dentro, sem seguir atalho nenhum e sem os escondidos."""
        fila = [(raiz, "", 0)]
        grande = lugares.casa().is_relative_to(raiz)
        n = 0
        while fila:
            pasta, rel, nivel = fila.pop(0)
            try:
                with os.scandir(pasta) as it:
                    itens = sorted(it, key=lambda e: e.name.lower())
            except OSError:
                continue
            for e in itens:
                if e.name.startswith((".", "~$")) or e.name.lower() in ("thumbs.db", "desktop.ini"):
                    continue
                if lugares.pasta_nunca(e.name) or lugares.arquivo_nunca(e.name):
                    continue
                try:
                    st = e.stat(follow_symlinks=False)
                except OSError:
                    continue
                junta = getattr(st, "st_file_attributes", 0) & 0x400 and not _na_nuvem(st)
                if stat.S_ISLNK(st.st_mode) or (junta and stat.S_ISDIR(st.st_mode)):
                    continue
                if stat.S_ISDIR(st.st_mode):
                    if nivel < MAX_NIVEIS and not (grande and lugares.do_sistema_ou_escondida(e.path)):
                        fila.append((Path(e.path), f"{rel}{e.name}/", nivel + 1))
                elif stat.S_ISREG(st.st_mode):
                    yield f"{rel}{e.name}", st
                    n += 1
                    if n >= MAX_NOMES:
                        return

    def nomes(self, pid: str, conversa_id: str) -> list[NaPasta]:
        _, raiz = self._exigir(pid, conversa_id)
        return [
            NaPasta(
                nome,
                st.st_size,
                datetime.fromtimestamp(st.st_mtime, UTC).astimezone().strftime("%d/%m/%Y"),
                tipos.tipo_de(nome),
                _na_nuvem(st),
            )
            for nome, st in self._andar(raiz)
        ]

    def dentro(self, pid: str, conversa_id: str, nome: str) -> Path:
        """O caminho de um arquivo da pasta. Recusa o que sai dela, por ".." ou por atalho em qualquer parte."""
        _, raiz = self._exigir(pid, conversa_id)
        fora = Problema("fora", "Esse arquivo não está na pasta.")
        partes = nome.replace("\\", "/").split("/")
        if not nome or any(x in ("", ".", "..") or ":" in x or "\x00" in x for x in partes):
            raise fora
        if any(x.startswith(".") or lugares.pasta_nunca(x) for x in partes) or lugares.arquivo_nunca(partes[-1]):
            raise fora  # escondido, senha ou chave: nem pedindo pelo nome certo
        p = raiz.joinpath(*partes)
        try:
            real = p.resolve(strict=True)
            st = p.lstat()
        except PermissionError:
            raise self._sem_permissao() from None
        except OSError:
            raise fora from None
        if real != p and os.path.normcase(real) != os.path.normcase(p):
            raise fora
        if not real.is_relative_to(raiz) or not stat.S_ISREG(st.st_mode):
            raise fora
        if _na_nuvem(st):
            raise Problema("nuvem", "Ainda está só na nuvem")
        if st.st_size > tipos.LIMITE_PC:
            raise Problema("tamanho", f"Tem {tipos.tamanho(st.st_size)}")
        return real

    # --- registro do que ela leu ------------------------------------------------------------------------------
    def leitura(self, resposta: str, p: dict[str, Any]) -> dict[str, Any]:
        """O registro desta pasta nesta resposta (um só, que vai crescendo)."""
        r = self.a.q("SELECT * FROM leitura WHERE resposta=? AND pasta_id=?", (resposta, p["id"]))
        if not r:
            self.a.x(
                "INSERT INTO leitura(id,resposta,pasta_id,pasta_nome,em) VALUES (?,?,?,?,?)",
                (novo_id(), resposta, p["id"], p["nome"], agora()),
            )
            r = self.a.q("SELECT * FROM leitura WHERE resposta=? AND pasta_id=?", (resposta, p["id"]))
        return _leitura(r[0])

    def anotar(self, lid: str, **campos: Any) -> dict[str, Any]:
        for k in ("lidos", "fora"):
            if k in campos:
                campos[k] = json.dumps(campos[k], ensure_ascii=False)
        sets = ", ".join(f"{k}=?" for k in campos)
        self.a.x(f"UPDATE leitura SET {sets} WHERE id=?", (*campos.values(), lid))  # noqa: S608 (nomes daqui)
        return _leitura(self.a.q("SELECT * FROM leitura WHERE id=?", (lid,))[0])

    def leituras_da_mensagem(self, mensagem_id: int) -> list[dict[str, Any]]:
        return [
            _leitura(r) for r in self.a.q("SELECT * FROM leitura WHERE mensagem_id=? ORDER BY rowid", (mensagem_id,))
        ]

    def leituras_da_resposta(self, resposta: str) -> list[dict[str, Any]]:
        return [_leitura(r) for r in self.a.q("SELECT * FROM leitura WHERE resposta=? ORDER BY rowid", (resposta,))]

    def fechar_leituras(self, resposta: str) -> None:
        """Marca a última leitura da pasta e quantos dos lidos são novos desde a vez anterior."""
        for lt in self.leituras_da_resposta(resposta):
            try:
                p = self.obter(lt["pasta_id"])
            except PastaInexistente:
                continue
            if lt["problema"]:
                continue
            antes = set(json.loads(p["vistos"])) if p["vistos"] else None
            if antes is not None:
                self.anotar(lt["id"], novos=sum(1 for n in lt["lidos"] if n not in antes))
            try:
                nomes = [n for n, _ in self._andar(Path(p["caminho"]))]
            except OSError:
                nomes = lt["lidos"]
            self.a.x("UPDATE pasta SET lida_em=?, vistos=? WHERE id=?",
                     (agora(), json.dumps(nomes, ensure_ascii=False), p["id"]))  # fmt: skip

    # --- na conversa e em Ajustes --------------------------------------------------------------------------------
    def por_na_mensagem(self, mensagem_id: int, ids: list[str], conversa_id: str) -> list[dict[str, Any]]:
        for p in self.podem(conversa_id):
            if p["id"] in ids:
                n = sum(1 for _ in self._andar(Path(p["caminho"])))
                self.a.x("INSERT OR IGNORE INTO pasta_na_mensagem VALUES (?,?,?,?)",
                         (mensagem_id, p["id"], n, p["alcance"]))  # fmt: skip
        return self.da_mensagem(mensagem_id)

    def da_mensagem(self, mensagem_id: int) -> list[dict[str, Any]]:
        rows = self.a.q(
            "SELECT p.id, p.nome, m.arquivos, m.alcance FROM pasta_na_mensagem m JOIN pasta p ON p.id=m.pasta_id"
            " WHERE m.mensagem_id=? ORDER BY m.rowid",
            (mensagem_id,),
        )
        return [dict(r) for r in rows]

    def em_ajustes(self, titulo: Any = lambda _cid: None) -> list[dict[str, Any]]:
        out = []
        for p in self.podem(todas=True):  # aparecem mesmo com a peça desligada
            erro = self.problema(p)
            out.append(
                {
                    "id": p["id"],
                    "nome": p["nome"],
                    "onde": onde(Path(p["caminho"])),
                    "trilha": lugares.trilha(Path(p["caminho"])),
                    "modo": p["modo"],
                    "alcance": p["alcance"],
                    "conversa": titulo(p["conversa_id"]) if p["conversa_id"] else None,
                    "lida_em": p["lida_em"],
                    "problema": erro.codigo if erro else None,
                }
            )
        return out


def _leitura(r: Any) -> dict[str, Any]:
    d = dict(r)
    d["lidos"], d["fora"] = json.loads(d["lidos"]), json.loads(d["fora"])
    return d
