"""O que mexe de verdade nos arquivos: conferir, fazer, parar no meio, desfazer e refazer.

Nada aqui decide se pode: quem chama (``mexer.jeito``, pelo portão) já tem o sim dele. Mas tudo é conferido de novo na
hora, arquivo por arquivo, porque entre o plano e o sim o disco muda:

- o caminho de verdade ainda está na pasta liberada, sem atalho em nenhum pedaço;
- o arquivo é o mesmo do plano (tamanho e hora da última mudança);
- nunca passa por cima de outro arquivo;
- apagar é sempre a Lixeira; um disco sem Lixeira fica como está.

Cada passo feito vai para a tabela ``passo`` com o que é preciso para voltar.
"""

from __future__ import annotations

import errno
import hashlib
import json
import os
import shutil
import sys
import threading
import uuid
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from ..arquivos.deposito import Problema
from ..arquivos.pastas import PastaInexistente, Pastas
from . import lixeira, lugares
from .estado import Estado

MOVER, COPIAR, LIXEIRA, CRIAR, MUDAR, PASTA = "mover", "copiar", "lixeira", "criar", "mudar", "criar_pasta"
OPS = (MOVER, COPIAR, LIXEIRA, CRIAR, MUDAR, PASTA)
FEITO, NAO, DESFEITO = "feito", "nao", "desfeito"
MAX_PASSOS = 2000
MAX_TEXTO = 2_000_000
GUARDA = timedelta(days=30)
# criar um destes sempre pergunta, mesmo onde ele deixou criar sem perguntar: um clique roda
QUE_RODAM = {
    ".exe", ".msi", ".bat", ".cmd", ".com", ".ps1", ".psm1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh", ".hta",
    ".scr", ".pif", ".reg", ".lnk", ".url", ".sh", ".bash", ".zsh", ".fish", ".command", ".app", ".scpt", ".desktop",
    ".appimage", ".run", ".jar", ".py", ".pyw", ".rb", ".pl", ".php", ".dll", ".so", ".dylib", ".workflow", ".html",
    ".htm", ".xlsm", ".docm", ".pptm",
}  # fmt: skip

Andar = Callable[[int, int, str], None]


@dataclass
class Passo:
    """Um arquivo do plano. ``de`` e ``para`` são caminhos inteiros, já conferidos."""

    id: str
    op: str
    de: str = ""
    para: str = ""
    raiz_de: str = ""  # a pasta liberada de onde sai ("" com o PC inteiro)
    raiz_para: str = ""
    marca: str = ""  # como o arquivo estava no plano
    tamanho: int = 0
    texto: str | None = None  # criar e mudar
    o_que: str = ""  # como o grupo se chama no plano ("instaladores repetidos")
    origem: str = ""  # criar a partir de um arquivo da conversa


@dataclass
class Saida:
    feitos: int = 0
    total: int = 0
    faltaram: list[dict[str, str]] = field(default_factory=list)  # id, nome, motivo, codigo
    parou: bool = False


def marca(p: Path) -> str:
    try:
        st = p.lstat()
    except OSError:
        return ""
    if p.is_dir():
        return f"d:{st.st_ino}"
    return f"{st.st_size}:{st.st_mtime_ns}"


def novo_lote() -> str:
    return uuid.uuid4().hex[:16]


# --- onde pode ---------------------------------------------------------------------------------------------------
class Lugares:
    """Resolve (pasta, caminho dentro dela) para um caminho de verdade, ou recusa."""

    def __init__(self, pastas: Pastas, estado: Estado, conversa: str, *, com_o_sim: bool = False):
        """`com_o_sim`: escrever numa pasta "Só ler" vira um pedido ("Posso escrever em X?") em vez de uma recusa."""
        self.pastas, self.estado, self.conversa, self.com_o_sim = pastas, estado, conversa, com_o_sim

    def raiz(self, pasta: str, *, escrever: bool) -> Path | None:
        """A pasta liberada; None com o PC inteiro ligado e sem pasta."""
        if pasta:
            return self.pastas.onde_mexer(pasta, self.conversa, escrever=escrever and not self.com_o_sim)[1]
        if not self.estado.inteiro()["ligado"]:
            raise Problema("inteiro", "Para mexer fora das pastas liberadas, o PC inteiro precisa estar ligado.")
        return None

    def existe(self, pasta: str, nome: str, *, escrever: bool) -> tuple[Path, Path | None]:
        """Um arquivo ou pasta que já existe."""
        raiz = self.raiz(pasta, escrever=escrever)
        p = self._juntar(raiz, nome)
        try:
            real = p.resolve(strict=True)
        except OSError:
            raise Problema("nao_achei", f"Não achei {p.name}.") from None
        self._conferir(p, real, raiz)
        return real, raiz

    def novo(self, pasta: str, nome: str, *, escrever: bool = True) -> tuple[Path, Path | None]:
        """Um lugar para pôr um arquivo novo. As pastas do meio podem não existir ainda."""
        raiz = self.raiz(pasta, escrever=escrever)
        p = self._juntar(raiz, nome)
        ancora = p.parent
        while not os.path.lexists(ancora):
            ancora = ancora.parent
        self._conferir(ancora, ancora.resolve(), raiz)
        if not ancora.is_dir():
            raise _fora(p.name)
        self._nome_bom(p.relative_to(ancora).parts)
        return p, raiz

    def _juntar(self, raiz: Path | None, nome: str) -> Path:
        if raiz is None:
            p = Path(nome).expanduser()
            if not p.is_absolute() or ".." in p.parts:
                raise _fora(nome)
            return p
        partes = str(nome).replace("\\", "/").removesuffix("/").split("/")
        if not nome or any(x in ("", ".", "..") or ":" in x or "\x00" in x for x in partes):
            raise _fora(nome)
        if any(x.startswith(".") or lugares.pasta_nunca(x) for x in partes) or lugares.arquivo_nunca(partes[-1]):
            raise _fora(nome)
        return raiz.joinpath(*partes)

    def _conferir(self, p: Path, real: Path, raiz: Path | None) -> None:
        if os.path.normcase(real) != os.path.normcase(p):  # um atalho no caminho
            raise _fora(p.name)
        if raiz is not None and not real.is_relative_to(raiz):
            raise _fora(p.name)
        da_alice = self.pastas.da_alice.resolve()
        if real.is_relative_to(da_alice) or lugares.nunca(real) or raiz is None and lugares.recusada(real, da_alice):
            raise Problema("nunca", f"{p.name} fica fora do meu alcance.")

    @staticmethod
    def _nome_bom(partes: tuple[str, ...]) -> None:
        for x in partes:
            if x.startswith(".") or x != x.strip() or x.endswith(".") or any(c in x for c in '<>:"|?*\\\n\r\t'):
                raise Problema("nome", f"Não dá para usar o nome {x!r}.")
            if x.split(".")[0].lower() in {"con", "prn", "aux", "nul", *(f"{a}{n}" for a in ("com", "lpt")
                                                                          for n in range(1, 10))}:  # fmt: skip
                raise Problema("nome", f"O Windows não aceita o nome {x}.")
            if len(x) > 200 or lugares.arquivo_nunca(x) or lugares.pasta_nunca(x):
                raise Problema("nome", f"Não dá para usar o nome {x[:40]!r}.")


def _fora(nome: str) -> Problema:
    return Problema("fora", f"{str(nome).replace(chr(92), '/').rsplit('/', 1)[-1][:80] or 'Isso'} não está na pasta.")


# --- fazer ------------------------------------------------------------------------------------------------------------
class Mao:
    def __init__(self, estado: Estado, pastas: Pastas):
        self.estado, self.pastas = estado, pastas
        self.guardados = estado.pasta / "mexer"

    # --- o plano inteiro --------------------------------------------------------------------------------
    def espaco(self, passos: list[Passo]) -> None:
        """Falta espaço? Diz antes de começar, para nada ficar pela metade."""
        por_disco: dict[Path, int] = {}
        for p in passos:
            if p.op in (LIXEIRA, PASTA):
                continue
            destino = _existe_acima(Path(p.para or p.de).parent)
            if p.op == MOVER and Path(p.de).exists() and _disco(Path(p.de)) == _disco(destino):
                continue
            por_disco[destino] = por_disco.get(destino, 0) + (p.tamanho or len((p.texto or "").encode()))
        discos: dict[int, tuple[Path, int]] = {}
        for d, n in por_disco.items():
            dev = _disco(d)
            discos[dev] = (d, discos.get(dev, (d, 0))[1] + n)
        for d, precisa in discos.values():
            livre = shutil.disk_usage(d).free
            if precisa + 20_000_000 > livre and precisa:
                raise Problema("espaco", f"Faltou espaço no disco. Preciso de {tamanho(precisa)} e há "
                               f"{tamanho(livre)} livres. Nada ficou pela metade.")  # fmt: skip

    def fazer(
        self, lote: str, passos: list[Passo], andar: Andar | None = None, parar: threading.Event | None = None
    ) -> Saida:
        self._varrer()
        self.espaco(passos)
        s = Saida(total=len(passos))
        for n, p in enumerate(passos, 1):
            if parar is not None and parar.is_set():
                s.parou = True
                break
            if andar:
                andar(n, len(passos), Path(p.de or p.para).name)
            try:
                volta = self._um(p, lote, n)
            except Exception as e:  # noqa: BLE001 (um arquivo que não deu não para os outros)
                codigo, frase = motivo(e)
                s.faltaram.append({"id": p.id, "nome": Path(p.de or p.para).name, "motivo": frase, "codigo": codigo})
                self._anotar(lote, n, p, NAO, {"motivo": frase})
                if codigo == "espaco":
                    break
                continue
            s.feitos += 1
            self._anotar(lote, n, p, FEITO, volta)
        return s

    def _anotar(self, lote: str, n: int, p: Passo, estado: str, volta: dict[str, Any]) -> None:
        d = asdict(p)
        d.pop("texto"), d.pop("origem")
        self.estado.x("DELETE FROM passo WHERE lote=? AND json_extract(dados,'$.id')=?", (lote, p.id))
        self.estado.x("INSERT INTO passo(lote,n,dados,estado,em) VALUES (?,?,?,?,?)",
                      (lote, n, json.dumps({**d, "volta": volta}, ensure_ascii=False), estado, _agora()))  # fmt: skip

    def ficou(self, lote: str, n: int, p: Passo, frase: str) -> None:
        """Um do plano que já nem dá para tentar."""
        self._anotar(lote, n, p, NAO, {"motivo": frase})

    def _conferir(self, p: Passo) -> None:
        """De novo, na hora: o lugar continua valendo e o arquivo é o do plano?"""
        for raiz in {p.raiz_de, p.raiz_para} - {""}:
            if not self.pastas.vale(raiz):
                raise Problema("tirada", "você tirou o acesso à pasta")
        da_alice = self.pastas.da_alice.resolve()
        for caminho, raiz, novo in ((p.de, p.raiz_de, False), (p.para, p.raiz_para, True)):
            if not caminho:
                continue
            c = Path(caminho)
            olhar = _existe_acima(c.parent) if novo else c
            real = olhar.resolve(strict=True)
            if os.path.normcase(real) != os.path.normcase(olhar):
                raise _fora(c.name)
            if raiz and not c.is_relative_to(raiz) or c.is_relative_to(da_alice) or lugares.nunca(c):
                raise _fora(c.name)
            if not raiz and (lugares.recusada(real, da_alice) or not self.estado.inteiro()["ligado"]):
                raise _fora(c.name)
        if p.de and p.marca and marca(Path(p.de)) != p.marca:
            raise Problema("mudou", "mudou depois do plano")

    def _um(self, p: Passo, lote: str, n: int) -> dict[str, Any]:
        if not self.estado.ligado:
            raise Problema("parado", "o Mexer no PC foi desligado")
        self._conferir(p)
        de, para = Path(p.de), Path(p.para)
        if p.op == LIXEIRA:
            return {"lixeira": lixeira.mandar(de)}
        criadas = _criar_pastas(para if p.op == PASTA else para.parent)
        try:
            if p.op == PASTA:
                return {"criadas": criadas}
            if p.op == MOVER:
                _mover(de, para)
            elif p.op == COPIAR:
                _copiar(de, para)
            elif p.op == CRIAR:
                if p.origem:
                    _copiar(Path(p.origem), para)
                else:
                    _escrever(para, (p.texto or "").encode("utf-8"), troca=None)
            elif p.op == MUDAR:
                return self._mudar(p, lote, n)
            else:
                raise ValueError(p.op)
        except BaseException:
            _tirar_vazias(criadas)
            raise
        return {"criadas": criadas, "marca": marca(para)}

    def _mudar(self, p: Passo, lote: str, n: int) -> dict[str, Any]:
        alvo = Path(p.de)
        antes = alvo.read_bytes()
        pasta = self.guardados / lote
        pasta.mkdir(parents=True, exist_ok=True)
        guardado = pasta / f"{n}-{uuid.uuid4().hex[:6]}"
        guardado.write_bytes(antes)
        _escrever(alvo, codificar(p.texto or "", antes), troca=p.marca or marca(alvo))
        return {"guardado": str(guardado), "marca": marca(alvo)}

    # --- voltar -----------------------------------------------------------------------------------------------
    def passos(self, lote: str, estado: str | None = None) -> list[dict[str, Any]]:
        rows = self.estado.q("SELECT * FROM passo WHERE lote=? ORDER BY n", (lote,))
        return [{**json.loads(r["dados"]), "estado": r["estado"], "linha": r["id"]} for r in rows
                if estado is None or r["estado"] == estado]  # fmt: skip

    def da_para_voltar(self, lote: str, ids: list[str] | None = None) -> tuple[list[dict[str, Any]], int]:
        """(os que ainda dá, quantos não dão mais), sem mexer em nada."""
        feitos = [p for p in self.passos(lote, FEITO) if ids is None or p["id"] in ids]
        bons = [p for p in feitos if self._volta_possivel(p)]
        return bons, len(feitos) - len(bons)

    def _volta_possivel(self, p: dict[str, Any]) -> bool:
        v = p["volta"]
        if p["op"] == LIXEIRA:
            return lixeira.esta_la(v["lixeira"]) and not os.path.lexists(p["de"])
        if p["op"] == PASTA:
            return True
        if p["op"] == MUDAR:
            return Path(v["guardado"]).exists() and marca(Path(p["de"])) == v["marca"]
        if marca(Path(p["para"])) != v["marca"]:
            return False
        return p["op"] != MOVER or not os.path.lexists(p["de"])

    def desfazer(
        self, lote: str, ids: list[str] | None = None, andar: Andar | None = None, parar: threading.Event | None = None
    ) -> Saida:
        quais = [p for p in self.passos(lote, FEITO) if ids is None or p["id"] in ids]
        s = Saida(total=len(quais))
        criadas: list[str] = []
        for n, p in enumerate(reversed(quais), 1):
            if parar is not None and parar.is_set():
                s.parou = True
                break
            nome = Path(p["de"] or p["para"]).name
            if andar:
                andar(n, len(quais), nome)
            try:
                if not self._volta_possivel(p):
                    raise Problema("nao_volta", "mudou ou saiu do lugar depois")
                self._voltar(p, lote, n)
            except Exception as e:  # noqa: BLE001
                codigo, frase = motivo(e)
                s.faltaram.append({"id": p["id"], "nome": nome, "motivo": frase, "codigo": codigo})
                continue
            criadas += p["volta"].get("criadas") or []
            s.feitos += 1
            self.estado.x("UPDATE passo SET estado=? WHERE id=?", (DESFEITO, p["linha"]))
        s_vazias = _tirar_vazias(criadas)
        if s.feitos:
            self.estado.por(f"vazias:{lote}", [Path(x).name for x in s_vazias])
        return s

    def _voltar(self, p: dict[str, Any], lote: str, n: int) -> None:
        v, de = p["volta"], Path(p["de"]) if p["de"] else None
        if p["op"] == LIXEIRA:
            assert de is not None  # noqa: S101
            de.parent.mkdir(parents=True, exist_ok=True)
            lixeira.tirar(v["lixeira"], de)
        elif p["op"] == MOVER:
            assert de is not None  # noqa: S101
            de.parent.mkdir(parents=True, exist_ok=True)
            _mover(Path(p["para"]), de)
        elif p["op"] in (COPIAR, CRIAR):
            v["lixeira"] = lixeira.mandar(Path(p["para"]))  # nem o que ela criou some de vez
            self._guardar_volta(p)
        elif p["op"] == MUDAR:
            assert de is not None  # noqa: S101
            agora_, guardado = de.read_bytes(), Path(v["guardado"])
            novo = guardado.with_name(f"r{n}-{uuid.uuid4().hex[:6]}")
            novo.write_bytes(agora_)
            _escrever(de, guardado.read_bytes(), troca=v["marca"])
            v |= {"refazer": str(novo), "marca_antes": marca(de)}
            self._guardar_volta(p)

    def _guardar_volta(self, p: dict[str, Any]) -> None:
        d = {k: x for k, x in p.items() if k not in ("estado", "linha")}
        self.estado.x("UPDATE passo SET dados=? WHERE id=?", (json.dumps(d, ensure_ascii=False), p["linha"]))

    def refazer(
        self, lote: str, ids: list[str] | None = None, andar: Andar | None = None, parar: threading.Event | None = None
    ) -> Saida:
        """Depois de desfazer: põe de novo como estava."""
        quais = [p for p in self.passos(lote, DESFEITO) if ids is None or p["id"] in ids]
        s = Saida(total=len(quais))
        for n, p in enumerate(quais, 1):
            if parar is not None and parar.is_set():
                s.parou = True
                break
            nome = Path(p["de"] or p["para"]).name
            if andar:
                andar(n, len(quais), nome)
            try:
                self._de_novo(p)
            except Exception as e:  # noqa: BLE001
                codigo, frase = motivo(e)
                s.faltaram.append({"id": p["id"], "nome": nome, "motivo": frase, "codigo": codigo})
                continue
            s.feitos += 1
            self.estado.x("UPDATE passo SET estado=? WHERE id=?", (FEITO, p["linha"]))
        return s

    def _de_novo(self, p: dict[str, Any]) -> None:
        v = p["volta"]
        x = Passo(**{k: p[k] for k in ("id", "op", "de", "para", "raiz_de", "raiz_para", "tamanho")})
        if not self.estado.ligado:
            raise Problema("parado", "o Mexer no PC foi desligado")
        if p["op"] in (COPIAR, CRIAR):
            x.de = ""
            self._conferir(x)
            v["criadas"] = _criar_pastas(Path(p["para"]).parent)
            lixeira.tirar(v["lixeira"], Path(p["para"]))
            v["marca"] = marca(Path(p["para"]))
        elif p["op"] == MUDAR:
            self._conferir(x)
            _escrever(Path(p["de"]), Path(v["refazer"]).read_bytes(), troca=v["marca_antes"])
            v["marca"] = marca(Path(p["de"]))
        else:
            v |= self._um(x, "", 0)
        self._guardar_volta(p)

    def _varrer(self) -> None:
        limite = (datetime.now(UTC) - GUARDA).isoformat(timespec="seconds")
        velhos = {r[0] for r in self.estado.q("SELECT DISTINCT lote FROM passo WHERE em < ?", (limite,))}
        for lote in velhos:
            if lote and "/" not in lote and "\\" not in lote and ".." not in lote:
                shutil.rmtree(self.guardados / lote, ignore_errors=True)
        self.estado.x("DELETE FROM passo WHERE em < ?", (limite,))


# --- as peças ---------------------------------------------------------------------------
def _agora() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _existe_acima(p: Path) -> Path:
    while not os.path.lexists(p):
        p = p.parent
    return p


def _disco(p: Path) -> int:
    return _existe_acima(p).stat().st_dev


def _criar_pastas(p: Path) -> list[str]:
    """Cria as que faltam e diz quais foram, a mais de dentro por último."""
    faltam = []
    while not os.path.lexists(p):
        faltam.append(p)
        p = p.parent
    if not p.is_dir():
        raise FileExistsError(p)
    for x in reversed(faltam):
        x.mkdir()
    return [str(x) for x in reversed(faltam)]


def _tirar_vazias(pastas: list[str]) -> list[str]:
    """As pastas que ela criou e que ficaram sem nada."""
    out = []
    for x in sorted(set(pastas), key=len, reverse=True):
        try:
            os.rmdir(x)
            out.append(x)
        except OSError:
            continue
    return out


def _mover(de: Path, para: Path) -> None:
    so_a_caixa = os.path.normcase(de) != os.path.normcase(para) and str(de).lower() == str(para).lower()
    if os.path.lexists(para) and not (so_a_caixa and _mesmo(de, para)):
        raise FileExistsError(para)
    if so_a_caixa and _mesmo(de, para):  # "foto.jpg" para "Foto.jpg" num disco que não liga para maiúscula
        os.rename(de, para)
        return
    try:
        lixeira.sem_trocar(de, para)
    except OSError as e:
        if e.errno != errno.EXDEV and getattr(e, "winerror", None) != 17:
            raise
        if de.is_dir():
            raise Problema("disco", "uma pasta inteira não muda de disco; mova os arquivos dela") from None
        _copiar(de, para)  # outro disco: copia, confere e só então tira o original
        os.unlink(de)


def _mesmo(a: Path, b: Path) -> bool:
    try:
        return a.samefile(b)
    except OSError:
        return False


def _temporario(perto: Path) -> Path:
    return perto.parent / f".alice-{uuid.uuid4().hex[:10]}.tmp"


def _copiar(de: Path, para: Path) -> None:
    if os.path.lexists(para):
        raise FileExistsError(para)
    tmp = _temporario(para)
    if de.is_dir():
        try:
            shutil.copytree(de, tmp, symlinks=True, ignore=_fica_de_fora)
            lixeira.sem_trocar(tmp, para)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        return
    try:
        shutil.copy2(de, tmp, follow_symlinks=False)
        if tmp.stat().st_size != de.stat().st_size:
            raise OSError(errno.EIO, "a cópia saiu diferente")
        lixeira.sem_trocar(tmp, para)
    finally:
        tmp.unlink(missing_ok=True)


def _fica_de_fora(pasta: str, nomes: list[str]) -> set[str]:
    """O que não vai na cópia de uma pasta: escondido, atalho, senha e chave."""
    return {n for n in nomes if n.startswith(".") or lugares.arquivo_nunca(n) or lugares.pasta_nunca(n)
            or os.path.islink(os.path.join(pasta, n))}  # fmt: skip


def _escrever(para: Path, dados: bytes, *, troca: str | None) -> None:
    """``troca=None``: arquivo novo, que não pode existir. Senão, a marca do que está sendo trocado."""
    tmp = _temporario(para)
    try:
        with open(tmp, "xb") as f:
            f.write(dados)
            f.flush()
            os.fsync(f.fileno())
        if troca is None:
            lixeira.sem_trocar(tmp, para)
            return
        shutil.copymode(para, tmp)
        if marca(para) != troca:
            raise Problema("mudou", "mudou depois do plano")
        os.replace(tmp, para)
    finally:
        tmp.unlink(missing_ok=True)


def decodificar(b: bytes) -> str:
    """O texto como está, com o fim de linha normalizado (``codificar`` devolve igual)."""
    for enc in ("utf-8-sig", "cp1252"):
        try:
            return b.decode(enc).replace("\r\n", "\n")
        except UnicodeDecodeError:
            continue
    raise Problema("texto", "Este arquivo não é de texto.")


def codificar(texto: str, antes: bytes) -> bytes:
    """No mesmo jeito do arquivo: codificação, BOM e fim de linha."""
    if antes.count(b"\r\n") > antes.count(b"\n") / 2:
        texto = texto.replace("\n", "\r\n")
    if antes.startswith(b"\xef\xbb\xbf"):
        return texto.encode("utf-8-sig")
    try:
        antes.decode("utf-8")
    except UnicodeDecodeError:
        try:
            return texto.encode("cp1252")
        except UnicodeEncodeError:
            pass
    return texto.encode("utf-8")


def resumo_do_texto(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def tamanho(n: int) -> str:
    from ..arquivos.tipos import tamanho as t

    return t(n)


def motivo(e: BaseException) -> tuple[str, str]:
    """(código, a frase curta que vai depois do nome do arquivo)."""
    if isinstance(e, Problema):
        return e.codigo, str(e)
    if isinstance(e, PastaInexistente):
        return "tirada", "você tirou o acesso à pasta"
    if isinstance(e, lixeira.SemLixeira):
        return "sem_lixeira", "está num disco sem Lixeira, e eu não apago de vez"
    win = getattr(e, "winerror", None)
    if win in (32, 33) or isinstance(e, OSError) and e.errno in (getattr(errno, "ETXTBSY", -1), errno.EBUSY):
        return "aberto", "está aberto em outro programa"
    if isinstance(e, PermissionError):
        return "admin", "pede permissão de administrador, que eu não uso"
    if isinstance(e, FileNotFoundError):
        return "sumiu", "não está mais lá"
    if isinstance(e, FileExistsError):
        return "ja_existe", "já existe um com esse nome lá, e eu não troco um pelo outro"
    if isinstance(e, OSError) and (e.errno in (errno.ENOSPC, getattr(errno, "EDQUOT", -1)) or win == 112):
        return "espaco", "faltou espaço no disco"
    if sys.platform == "win32" and win == 5:
        return "admin", "pede permissão de administrador, que eu não uso"
    return "erro", "não deu certo"
