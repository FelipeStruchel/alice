"""Rotas do Mexer no PC: o painel, o que cada ação mudou, e o que se liga e desliga.

Dar poder é só neste computador (``/api/no-pc/mexer``): liberar pasta, deixar escrever, criar sem perguntar e o PC
inteiro, que ainda pede a digital ou a senha do sistema. O celular só tira: passa uma pasta para "Só ler", tira o acesso
e desliga o PC inteiro. As duas metades leem o mesmo banco, então desligar vale na hora para quem estiver no meio.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

from alice_sistema import presenca

from .api_arquivos import _so_no_pc, e_celular
from .api_portao import PeloPortao
from .arquivos.deposito import Problema
from .arquivos.pastas import ESCREVER, LER
from .mexer import ID, TITULO, lugares, programas
from .mexer.estado import DIA, HORA, SEMPRE, Estado
from .mexer.jeito import Mexer
from .nucleo import Nucleo
from .portao.livro import BARRADO, FAZENDO, AcaoInexistente
from .portao.portao import AcaoFalhou

FOLGA = 60.0  # logo depois de confirmar, não pede a digital de novo
ATE = {HORA: "Por 1 hora", DIA: "Até meia-noite", SEMPRE: "Até você desligar"}

Modo = Literal["ler", "escrever"]


class MudarModo(BaseModel):
    modo: Modo


class UmaPasta(BaseModel):
    caminho: str = Field(min_length=1, max_length=4096)
    modo: Modo = "ler"
    criar: bool = False
    assim_mesmo: bool = False


class VariasPastas(BaseModel):
    pastas: list[UmaPasta] = Field(min_length=1, max_length=50)


class Prazo(BaseModel):
    prazo: Literal["hora", "dia", "sempre"]
    mesmo_assim: bool = False  # só vale num computador que não tem como perguntar


class Sim(BaseModel):
    sim: bool


class PeloMexer:
    def __init__(self, n: Nucleo, pp: PeloPortao, *, pedir: Callable[[str], str] = presenca.pedir):
        assert n.pastas is not None and n.arquivos is not None  # noqa: S101
        self.n, self.pp, self.livro, self.pastas = n, pp, pp.livro, n.pastas
        self.estado: Estado = n.pastas.estado
        self._pedir, self._confirmado = pedir, -1e9
        self._parado: Mexer | None = None
        # sem a pasta, ou só com leitura, a permissão de criar sem perguntar não vale mais
        n.pastas.ao_perder = lambda pid: self.livro.tirar_do_conector(ID, pid)

    # --- o jeito -------------------------------------------------------------------------------------------
    def jeito(self) -> Mexer:
        try:
            return self.pp.p.jeito(ID)  # type: ignore[return-value]
        except RuntimeError:  # desligado: não mexe em nada, mas ele ainda vê o que foi feito
            if self._parado is None:
                self._parado = Mexer(self.pp.p.pasta)
                self._parado.portao = self.pp.p
            return self._parado

    # --- o painel --------------------------------------------------------------------------------------------
    def painel(self) -> dict[str, Any]:
        regras = [r for r in self.livro.regras() if r["conector"] == ID]
        criar = {r["escopo"]: r["id"] for r in regras if r["ferramenta"] == "criar_arquivo"}
        n = self.n

        def titulo(cid: str) -> str | None:
            c = n.conversas.obter(cid)
            return (c["titulo"] or "Conversa") if c else None

        pastas = [{**p, "criar": criar.get(p["id"])} for p in self.pastas.em_ajustes(titulo)]
        ultimas = self.livro.historico(conector=ID, dias=30, limite=12)["itens"]
        rodando = self.livro._q("SELECT id FROM acao WHERE conector=? AND estado=? LIMIT 1", (ID, FAZENDO))
        campos = ("id", "em", "texto", "sub", "estado", "mudou", "abrir", "conversa", "icone", "fez", "ferramenta")
        return {
            "ligado": self.estado.ligado,
            "pastas": pastas,
            "inteiro": self.estado.inteiro(),
            "programas": [{"id": r["id"], "nome": r["texto"].removeprefix("Abrir o "), "desde": r["desde"]}
                          for r in regras if r["ferramenta"] == "abrir_programa"],
            "ultimas": [{**{k: a[k] for k in campos}, "celular": self._do_celular(a)} for a in ultimas
                        if a["mudou"] or a["estado"] == BARRADO][:3],
            "rodando": rodando[0][0] if rodando else None,
        }  # fmt: skip

    def _do_celular(self, a: dict[str, Any]) -> bool:
        p = self.n.aprovacoes.obter(a["pedido"]) if a["pedido"] and self.n.aprovacoes is not None else None
        return bool(p and (p["dados"] or {}).get("celular"))

    # --- uma ação, por dentro ---------------------------------------------------------------------------------
    def acao(self, aid: str) -> dict[str, Any]:
        a = self.livro.acao(aid)
        if a["conector"] != ID:
            raise AcaoInexistente(aid)
        j, lote = self.jeito(), str((a["abrir"] or {}).get("lote") or "")
        r = j.resultado(lote) if lote else {"grupos": [], "ficaram": [], "voltaram": [], "saida": None}
        saida = r.pop("saida")
        campos = ("id", "em", "atualizada_em", "ferramenta", "estado", "texto", "sub", "fez", "onde", "progresso",
                  "abrir", "deixou", "conversa", "pode_desfazer", "desfeita_em", "pedido")  # fmt: skip
        out = {k: a[k] for k in campos} | r
        for g in out["grupos"] + out["voltaram"]:
            g["abre"] = bool(g.pop("caminho"))
        p = self.n.aprovacoes.obter(a["pedido"]) if a["pedido"] and self.n.aprovacoes is not None else None
        out["aprovado_em"] = p["aprovado_em"] if p else None
        out["aprovado_onde"] = p["aprovado_onde"] if p else None
        out["confirmado_com"] = p["confirmado_com"] if p else None
        out["saida"] = saida and {k: saida[k] for k in ("saida", "codigo", "parou", "parou_em", "demorou", "feitos",
                                                        "total")}  # fmt: skip
        if a["pode_desfazer"] and lote:
            bons, perdidos = j.mao.da_para_voltar(lote)
            out["voltam"], out["nao_voltam"] = len(bons), perdidos
        out["obsidian"] = self._obsidian(a) is not None
        return out

    def caminho(self, aid: str, grupo: int) -> Path:
        """Onde abrir: a pasta de um grupo do resultado, ou a pasta em que o comando rodou."""
        a = self.livro.acao(aid)
        lote = str((a["abrir"] or {}).get("lote") or "")
        if a["conector"] != ID or not lote:
            raise AcaoInexistente(aid)
        r = self.jeito().resultado(lote)
        if r["saida"]:
            return Path(r["saida"]["pasta"])
        lugares_ = [g["caminho"] for g in r["grupos"]]
        if not 0 <= grupo < len(lugares_) or not lugares_[grupo]:
            raise AcaoInexistente(aid)
        return Path(lugares_[grupo])

    def _obsidian(self, a: dict[str, Any]) -> Path | None:
        """A nota que ela criou ou mudou, se mora num cofre do Obsidian."""
        d = a["abrir"] or {}
        if not str(d.get("nome") or "").lower().endswith(".md") or not d.get("pasta"):
            return None
        try:
            p = self.pastas.dentro(d["pasta"], a["conversa"] or "", d["nome"])
        except (Problema, KeyError, OSError):
            return None
        return p if any((x / ".obsidian").is_dir() for x in p.parents) else None

    def abrir_no_obsidian(self, aid: str) -> None:
        p = self._obsidian(self.livro.acao(aid))
        if p is None:
            raise Problema("sumiu", "Não achei mais essa nota.")
        programas.abrir_nota(p)

    # --- pastas ------------------------------------------------------------------------------------------------
    def liberar(self, itens: list[UmaPasta]) -> dict[str, Any]:
        """Várias de uma vez: a que não deu não para as outras."""
        ok, nao = [], []
        for i in itens:
            try:
                p = self.pastas.liberar(i.caminho, "sempre", None, modo=i.modo, assim_mesmo=i.assim_mesmo)
            except Problema as e:
                nao.append({"caminho": i.caminho, "nome": Path(i.caminho).name or i.caminho, "codigo": e.codigo,
                            "motivo": str(e)})  # fmt: skip
                continue
            if i.criar and i.modo == ESCREVER:
                self.criar_sem_perguntar(p["id"], True)
            ok.append({"id": p["id"], "nome": p["nome"]})
        return {"liberadas": ok, "faltaram": nao}

    def criar_sem_perguntar(self, pid: str, sim: bool) -> None:
        p = self.pastas.obter(pid)
        if not sim:
            self.livro.tirar_do_conector(ID, pid)
            return
        if p["tirada_em"] or p["modo"] != ESCREVER:
            raise Problema("so_ler", f"Em {p['nome']} eu só posso ler.")
        lib = self.pp.p.conector(ID).acao("criar_arquivo")["liberar"]
        self.livro.liberar(ID, "criar_arquivo", pid, texto=f"Criar arquivo em {p['nome']}", agora=lib["agora"],
                           titulo=TITULO, icone="pasta")  # fmt: skip

    def sugestoes(self) -> list[dict[str, Any]]:
        """As pastas de sempre deste usuário, com quantos arquivos há em cada uma."""
        ja = {p["caminho"]: p["id"] for p in self.pastas.podem(todas=True) if p["alcance"] == "sempre"}
        out = [{"caminho": str(p), "nome": n, "ja_pode": ja.get(str(p)), "arquivos": None, "mais": False}
               for n, p in lugares.de_sempre()]  # fmt: skip

        def contar(x: dict[str, Any]) -> None:
            x["arquivos"], x["mais"] = self.pastas.contar(Path(x["caminho"]), espera=1.5)

        ts = [threading.Thread(target=contar, args=(x,), daemon=True) for x in out]
        for t in ts:
            t.start()
        for t in ts:
            t.join(3)
        return out

    # --- ligar e desligar ---------------------------------------------------------------------------------------
    def ligar(self, sim: bool) -> None:
        self.estado.ligar(sim)
        if not sim:
            self.parar_tudo()
        self.pp.p.soltar(ID)
        self.pp.recarregar()

    def parar_tudo(self) -> None:
        for r in self.livro._q("SELECT id FROM acao WHERE conector=? AND estado=?", (ID, FAZENDO)):
            self.pp.p.parar(r[0])

    def _confirmar(self, mesmo_assim: bool) -> None:
        if time.monotonic() - self._confirmado < FOLGA:
            return
        r = self._pedir("ligar o PC inteiro para a Alice")
        if r == presenca.NAO:
            raise Problema("nao_confirmou", "Não confirmei que é você. O PC inteiro continua desligado.")
        if r == presenca.INDISPONIVEL and not mesmo_assim:
            raise Problema("sem_digital", "Este computador não tem digital nem senha para eu pedir.")
        self._confirmado = time.monotonic()

    def ligar_inteiro(self, prazo: str, mesmo_assim: bool) -> None:
        self._confirmar(mesmo_assim)
        self.estado.ligar_inteiro(prazo)
        self.livro.anotar(ID, TITULO, "O PC inteiro foi ligado", icone="pasta", mudou=True, deixou="sim",
                          sub=ATE[prazo].lower())  # fmt: skip
        if self.n.aprovacoes is not None:
            self.n.aprovacoes.avisar("O PC inteiro foi ligado", f"{ATE[prazo]}. Se não foi você, toque para desligar.",
                                     "conectores/mexer", "mexer")  # fmt: skip

    def mudar_prazo(self, prazo: str, mesmo_assim: bool) -> None:
        ordem = (HORA, DIA, SEMPRE)
        antes = self.estado.inteiro()["prazo"]
        if antes is None:
            raise Problema("inteiro", "O PC inteiro está desligado.")
        if ordem.index(prazo) >= ordem.index(antes):  # mais tempo é mais poder
            self._confirmar(mesmo_assim)
        self.estado.mudar_prazo(prazo)

    def desligar_inteiro(self) -> None:
        """Para o que estiver rodando. O que já foi feito fica."""
        ligado = self.estado.inteiro()["ligado"]
        self.estado.desligar_inteiro()
        for r in self.livro._q("SELECT id FROM acao WHERE conector=? AND estado=? AND ferramenta='rodar_comando'",
                               (ID, FAZENDO)):  # fmt: skip
            self.pp.p.parar(r[0])
        if ligado:
            self.livro.anotar(ID, TITULO, "O PC inteiro foi desligado", icone="pasta", mudou=True, deixou="sim")


def rotas_mexer(app: FastAPI, n: Nucleo, pp: PeloPortao | None) -> PeloMexer | None:
    if pp is None or n.pastas is None or n.arquivos is None:
        return None
    m = PeloMexer(n, pp)
    r = APIRouter(prefix="/api/mexer")
    pc = APIRouter(prefix="/api/no-pc/mexer", dependencies=[Depends(_so_no_pc)])

    def _acao(fazer: Callable[[], Any]) -> Any:
        try:
            return fazer()
        except AcaoInexistente:
            raise HTTPException(404, "essa ação não existe mais") from None
        except AcaoFalhou as e:
            raise HTTPException(409, str(e)) from None

    @r.get("")
    def painel():
        return m.painel()

    @r.get("/acoes/{aid}")
    def acao(aid: str):
        return _acao(lambda: m.acao(aid))

    @r.post("/acoes/{aid}/refazer")
    def refazer(aid: str):
        return _acao(lambda: (m.jeito().refazer(aid), m.acao(aid))[1])

    @r.post("/acoes/{aid}/continuar")
    def continuar(aid: str):
        return _acao(lambda: (m.jeito().continuar(aid), m.acao(aid))[1])

    @r.put("/pastas/{pid}/modo")
    def modo(pid: str, corpo: MudarModo, request: Request):
        if corpo.modo != LER and e_celular(request):
            raise HTTPException(403, "deixar escrever só dá para fazer no computador")
        m.pastas.mudar_modo(pid, corpo.modo)
        return m.painel()

    @r.post("/pastas/{pid}/tirar")
    def tirar(pid: str):
        p = m.pastas.tirar(pid)
        n.largar_sessoes(p["criada_em"])
        return m.painel()

    @r.post("/inteiro/desligar")
    def desligar_inteiro():
        m.desligar_inteiro()
        return m.painel()

    # --- só neste computador ------------------------------------------------------------------------------------
    @pc.put("/ligado")
    def ligado(corpo: Sim):
        m.ligar(corpo.sim)
        return m.painel()

    @pc.get("/sugestoes")
    def sugestoes():
        return m.sugestoes()

    @pc.post("/pastas")
    def pastas(corpo: VariasPastas):
        return {**m.liberar(corpo.pastas), "painel": m.painel()}

    @pc.put("/pastas/{pid}/criar")
    def criar(pid: str, corpo: Sim):
        m.criar_sem_perguntar(pid, corpo.sim)
        return m.painel()

    @pc.post("/inteiro")
    def ligar_inteiro(corpo: Prazo):
        m.ligar_inteiro(corpo.prazo, corpo.mesmo_assim)
        return m.painel()

    @pc.put("/inteiro/prazo")
    def mudar_prazo(corpo: Prazo):
        m.mudar_prazo(corpo.prazo, corpo.mesmo_assim)
        return m.painel()

    @pc.post("/inteiro/visto")
    def visto():
        m.estado.ja_vi()
        return m.painel()

    @pc.get("/acoes/{aid}/caminho")
    def caminho(aid: str, grupo: Annotated[int, Field(ge=0)] = 0):
        c = _acao(lambda: m.caminho(aid, grupo))
        if not c.is_dir():
            raise Problema("sumiu", "Essa pasta não está mais lá.")
        return {"caminho": str(c), "nome": c.name}

    @pc.post("/acoes/{aid}/obsidian", status_code=204)
    def obsidian(aid: str):
        _acao(lambda: m.abrir_no_obsidian(aid))

    app.include_router(r)
    app.include_router(pc)
    return m
