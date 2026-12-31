"""Rotas do portão: o que ela faz sem perguntar, tudo o que ela fez, e os conectores fora do catálogo.

O celular vê e tira permissões, vê o histórico e desfaz (o nó repassa). Ligar um conector de fora é só no PC: além de o
nó não repassar, a rota recusa um pedido que venha de um aparelho.
"""

from __future__ import annotations

import threading
from collections.abc import Callable
from typing import Any, Literal

from fastapi import APIRouter, FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

from .aprovacoes import Aprovacoes, Conflito
from .conectores import Conector
from .portao import casa, conectores_ligados, fora
from .portao.jeito import JeitoDoManifesto, PrecisaConectar
from .portao.ligacao import ConectorCaiu
from .portao.livro import TENTATIVAS, AcaoInexistente, RegraInexistente
from .portao.portao import MODOS, AcaoFalhou, Portao, modo_padrao

RASCUNHO = {
    "chave": casa.RASCUNHO,
    "titulo": "Guardar o rascunho de uma mensagem",
    "sobre": "O rascunho fica em Aprovações. Enviar é outra coisa, e sempre pergunta.",
    "icone": "nota",
    "opcoes": ["livre", "pergunta"],
}


class Padrao(BaseModel):
    chave: str = Field(min_length=3, max_length=120)
    modo: Literal["avisa", "livre", "pergunta"]


class Fonte(BaseModel):
    pasta: str | None = Field(default=None, min_length=1, max_length=4096)
    url: str | None = Field(default=None, min_length=1, max_length=2000)


class LigarFora(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    marca: str = Field(min_length=10, max_length=80)


class PeloPortao:
    """O portão visto pela API: o que as telas mostram e o que os cliques dele fazem."""

    def __init__(self, portao: Portao, situacao: Callable[[str], str], *, tem_whatsapp: Callable[[], bool]):
        """`situacao`: "conectado", "reconectar", "desconectado" ou "sem_cliente", de quem cuida do login."""
        self.p, self.livro, self.tem_whatsapp = portao, portao.livro, tem_whatsapp
        self._login = situacao
        portao.situacao = situacao
        self._vistos: dict[str, dict[str, Any]] = {}
        self._ligando: dict[str, Any] = {"fase": "nada"}
        self._trava = threading.Lock()
        self._conferidos: dict[str, float] = {}

    def recarregar(self) -> None:
        self.p.conectores = {c.id: c for c in conectores_ligados(self.p.pasta)}

    # --- o que ela faz sem perguntar ---------------------------------------------------------------------------
    def _padroes(self) -> list[dict[str, Any]]:
        out = []
        for c in self.p.conectores.values():
            if c.fora or self._login(c.id) not in ("conectado", "reconectar"):
                continue
            for f in c.ferramentas:
                padrao = modo_padrao(c, f)
                if padrao == "pergunta" or c.acao(f).get("oculta"):
                    continue
                a = c.acao(f)
                out.append({
                    "chave": f"{c.id}:{f}", "titulo": JeitoDoManifesto(c.acoes).titulo(f), "sobre": a.get("sobre", ""),
                    "icone": c.icone, "modo": self.p.modo(c, f), "opcoes": list(MODOS),
                })  # fmt: skip
        if self.tem_whatsapp():
            out.append({**RASCUNHO, "modo": self.livro.modo(casa.RASCUNHO) or "livre"})
        return out

    def regras(self) -> dict[str, Any]:
        campos = ("id", "conector", "texto", "titulo", "icone", "desde", "ate", "usos", "escopo")
        return {
            "regras": [{k: r[k] for k in campos} for r in self.livro.regras()],
            "padroes": self._padroes(),
        }

    def mudar_padrao(self, chave: str, modo: str) -> dict[str, Any]:
        d = next((x for x in self._padroes() if x["chave"] == chave), None)
        if d is None or modo not in d["opcoes"]:
            raise HTTPException(422, "isto não dá para mudar")
        self.livro.por_modo(chave, modo)
        return self.regras()

    # --- a situação de um conector, para as telas ------------------------------------------------------------------
    def queda(self, cid: str) -> dict[str, Any] | None:
        s = self.livro.situacao(cid)
        if not s["falhas"]:
            return None
        return {"desligado": bool(s["desligado_em"]), "vezes": s["falhas"], "de": TENTATIVAS, "desde": s["caiu_em"],
                "ultima": s["ultima_em"], "motivo": s["motivo"]}  # fmt: skip

    def ligar_de_novo(self, cid: str) -> dict[str, Any]:
        """O clique dele: zera a conta e tenta abrir na hora."""
        if cid not in self.p.conectores:
            raise HTTPException(404, "conector não instalado")
        self.livro.respondeu(cid)
        self.p.soltar(cid)
        try:
            self.p.ligacao(cid)
        except (ConectorCaiu, PrecisaConectar) as e:
            return {"ligou": False, "motivo": str(e), "queda": self.queda(cid)}
        return {"ligou": True, "motivo": "", "queda": None}

    def do_pedido(self, p: dict[str, Any]) -> dict[str, Any]:
        """O que a tela precisa saber de um pedido de ferramenta além do que está nele."""
        cid = (p["dados"] or {}).get("conector", "")
        if cid not in self.p.conectores:
            situacao = "sumiu"
        elif self.livro.situacao(cid)["desligado_em"]:
            situacao = "desligado"
        else:
            situacao = self._login(cid)
        a = self.livro.do_pedido(p["id"])
        campos = ("id", "estado", "texto", "progresso", "pode_desfazer", "abrir", "sub", "desfeita_em")
        return {"situacao": situacao, "acao": {k: a[k] for k in campos} if a else None}

    def conferir(self, itens: list[dict[str, Any]], agora: float) -> None:
        """Vê, sem segurar a tela, se o que os pedidos vão mexer mudou. No máximo uma vez por minuto cada."""
        quais = [p["id"] for p in itens if p["tipo"] == "ferramenta" and (p["dados"] or {}).get("marca")
                 and agora - self._conferidos.get(p["id"], -1e9) > 60]  # fmt: skip
        if not quais:
            return
        self._conferidos |= dict.fromkeys(quais, agora)

        def olhar() -> None:
            for pid in quais:
                self.p.conferir(pid)

        threading.Thread(target=olhar, name="conferir-pedidos", daemon=True).start()

    # --- fora do catálogo ------------------------------------------------------------------------------------------
    def _ocupados(self, menos: str = "") -> set[str]:
        return {c.id for c in self.p.conectores.values() if not (c.fora and c.id == menos)}

    def olhar(self, fonte: dict[str, str], refazendo: str = "") -> dict[str, Any]:
        v = fora.olhar(fonte, self._ocupados(refazendo))
        if refazendo and v["id"] != refazendo:
            raise fora.NaoServe("erro", "Agora ele diz que é outro conector. Desligue este e ligue o novo.")
        with self._trava:
            self._vistos[v["id"]] = v
        return {k: v[k] for k in ("id", "titulo", "descricao", "ferramentas", "veio_de", "segredos", "marca")}

    def ligar(self, cid: str, marca: str) -> dict[str, Any]:
        with self._trava:
            v = self._vistos.get(cid)
            if v is None or v["marca"] != marca:
                raise HTTPException(409, "confira o conector de novo antes de ligar")
            if self._ligando["fase"] in ("ligando", "testando"):
                raise HTTPException(409, "já estou ligando um conector")
            self._ligando = {"fase": "ligando", "id": cid, "titulo": v["titulo"]}

        def fase(f: str) -> None:
            self._ligando = {**self._ligando, "fase": f}

        def rodar() -> None:
            try:
                self.p.soltar(cid)
                fora.ligar(self.p.pasta, v, ao_andar=fase)
                self.livro.respondeu(cid)
                self.recarregar()
                fase("ligado")
            except fora.Mudou:
                self._ligando = {**self._ligando, "fase": "erro", "erro": "Os arquivos dele mudaram agora há pouco."}
            except (fora.NaoServe, OSError) as e:
                self._ligando = {**self._ligando, "fase": "erro", "erro": str(e) or "Não deu para ligar.",
                                 "detalhe": getattr(e, "detalhe", "")}  # fmt: skip

        threading.Thread(target=rodar, name="ligar-conector", daemon=True).start()
        return self.ligando()

    def ligando(self) -> dict[str, Any]:
        return self._ligando

    def desligar(self, cid: str) -> None:
        self.p.soltar(cid)
        fora.desligar(self.p.pasta, cid)
        self.livro.tirar_do_conector(cid)
        self.recarregar()

    def de_fora(self) -> list[dict[str, Any]]:
        out = []
        for r in fora.registros(self.p.pasta):
            r.pop("fonte")
            out.append({**r, "queda": self.queda(r["id"])})
        return out

    def um(self, cid: str) -> Conector | None:
        return self.p.conectores.get(cid)


def rotas_portao(app: FastAPI, pp: PeloPortao | None, fila: Aprovacoes | None, conversa: Callable[[str], Any]) -> None:
    r = APIRouter(prefix="/api")
    if pp is None or fila is None:
        return
    livro = pp.livro

    def so_no_pc(request: Request) -> None:
        if request.headers.get("x-alice-aparelho"):
            raise HTTPException(403, "isto só dá para fazer no computador")

    @r.get("/portao/regras")
    def regras():
        return pp.regras()

    @r.delete("/portao/regras/{rid}")
    def tirar(rid: str):
        try:
            livro.tirar_regra(rid)
        except RegraInexistente:
            raise HTTPException(404, "essa permissão não existe") from None
        return pp.regras()

    @r.post("/portao/regras/{rid}/voltar")
    def voltar(rid: str):
        try:
            livro.voltar_regra(rid)
        except RegraInexistente:
            raise HTTPException(404, "essa permissão não existe") from None
        return pp.regras()

    @r.put("/portao/padrao")
    def padrao(corpo: Padrao):
        return pp.mudar_padrao(corpo.chave, corpo.modo)

    def _acao(a: dict[str, Any]) -> dict[str, Any]:
        for k in ("desfazer", "desfazer_ate", "chave", "resposta", "ferramenta"):  # não é da tela
            a.pop(k, None)
        a.pop("linha", None)
        c = conversa(a["conversa"]) if a["conversa"] else None
        a["conversa_titulo"] = (c["titulo"] or "Conversa") if c else None
        if c is None:
            a["conversa"] = None
        a["regra"] = _regra(a["regra"])
        p = fila.obter(a["pedido"]) if a["pedido"] else None
        a["aprovado_onde"] = p["aprovado_onde"] if p else None
        a["quando"] = a["em"]
        return a

    def _regra(rid: str | None) -> dict[str, Any] | None:
        if not rid:
            return None
        try:
            x = livro.regra(rid)
        except RegraInexistente:
            return None
        return {"texto": x["texto"], "desde": x["desde"]}

    @r.get("/portao/historico")
    def historico(
        q: str = "", conector: str = "", dias: int = 30, filtro: str = "tudo", antes: str = "", limite: int = 30
    ):
        try:
            d = livro.historico(q=q[:200], conector=conector[:60], dias=dias, filtro=filtro, antes=antes[:60],
                                limite=max(1, min(limite, 100)))  # fmt: skip
        except ValueError:
            raise HTTPException(422, "filtro inválido") from None
        d["itens"] = [_acao(a) for a in d["itens"]]
        return d

    @r.post("/portao/acoes/{aid}/desfazer")
    def desfazer(aid: str, request: Request):
        try:
            return _acao(pp.p.desfazer(aid, "celular" if request.headers.get("x-alice-aparelho") else "pc"))
        except AcaoInexistente:
            raise HTTPException(404, "essa ação não existe mais") from None
        except Conflito as e:
            raise HTTPException(409, str(e)) from None
        except (AcaoFalhou, ConectorCaiu, PrecisaConectar) as e:
            raise HTTPException(502, str(e)) from None

    @r.post("/portao/acoes/{aid}/parar")
    def parar(aid: str):
        return {"parou": pp.p.parar(aid)}

    # --- conectores: ligar de novo e os de fora do catálogo ---------------------------------------------------------
    @r.post("/conectores/{nome}/ligar-de-novo")
    def ligar_de_novo(nome: str):
        return pp.ligar_de_novo(nome)

    @r.get("/conectores-fora")
    def de_fora():
        return pp.de_fora()

    def _olhar(fonte: dict[str, str], refazendo: str = "") -> dict[str, Any]:
        try:
            return pp.olhar(fonte, refazendo)
        except fora.NaoServe as e:
            nome = (fonte.get("pasta") or "").replace("\\", "/").rstrip("/").rsplit("/", 1)[-1]
            raise HTTPException(
                422, {"codigo": e.codigo, "erro": str(e), "detalhe": e.detalhe, "pasta": nome}
            ) from None
        except ConectorCaiu as e:
            raise HTTPException(
                422, {"codigo": "erro", "erro": "Ele não respondeu nesse endereço.", "detalhe": str(e), "pasta": ""}
            ) from None

    @r.post("/conectores-fora/olhar")
    def olhar(corpo: Fonte, request: Request):
        so_no_pc(request)
        if bool(corpo.pasta) == bool(corpo.url):
            raise HTTPException(422, "escolha a pasta ou o endereço")
        return _olhar({"pasta": corpo.pasta} if corpo.pasta else {"url": corpo.url or ""})

    @r.post("/conectores-fora/ligar", status_code=202)
    def ligar(corpo: LigarFora, request: Request):
        so_no_pc(request)
        return pp.ligar(corpo.id, corpo.marca)

    @r.get("/conectores-fora/ligando")
    def ligando():
        return pp.ligando()

    @r.post("/conectores-fora/{cid}/conferir")
    def conferir(cid: str, request: Request):
        so_no_pc(request)
        try:
            f = fora.ler(pp.p.pasta, cid)["fonte"]
        except KeyError:
            raise HTTPException(404, "conector não instalado") from None
        return _olhar({"pasta": f["caminho"]} if f["tipo"] == "pasta" else {"url": f["url"]}, cid)

    @r.delete("/conectores-fora/{cid}", status_code=204)
    def desligar(cid: str, request: Request):
        so_no_pc(request)
        try:
            fora.ler(pp.p.pasta, cid)
        except KeyError:
            raise HTTPException(404, "conector não instalado") from None
        pp.desligar(cid)

    app.include_router(r)
