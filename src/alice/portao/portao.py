"""O portão: toda ferramenta que a Alice usa passa por aqui, na conversa, na tarefa agendada e depois do sim dele.

Três caminhos, e só três:

- **leitura**, quando ele pede: vai direto e fica no histórico;
- **o que muda alguma coisa**: espera o sim em Aprovações, menos o que ele liberou ("Não perguntar mais") ou o que já
  vem assim (criar um evento só dele, com aviso depois);
- **o que nunca dá para liberar**: falar em nome dele, gastar, apagar e tudo de um conector fora do catálogo.

Numa tarefa agendada não há ninguém olhando: ela só lê, e o que mudaria algo vira pedido, mesmo que esteja liberado.

A decisão é tomada aqui, no PC, com o que está no banco naquela hora; nem a tela nem o modelo decidem. O processo que
conversa com o modelo não tem a chave que assina o sim: ele só cria o pedido, e quem executa depois é a alice-api.
"""

from __future__ import annotations

import contextlib
import importlib
import json
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, replace
from pathlib import Path
from typing import TYPE_CHECKING, Any

from ..aprovacoes import Aprovacoes, Conflito
from ..conectores import Conector
from . import navegador
from .jeito import Feito, Jeito, JeitoDoManifesto, PrecisaConectar, Preparo, resultado_de
from .ligacao import Alvo, ConectorCaiu, Ligacao
from .livro import BARRADO, DESFEITO, EM_PARTE, FAZENDO, FEITO, NAO_DEU, AcaoInexistente, Livro

if TYPE_CHECKING:
    from ..guardados.pedidos import Segredos

log = logging.getLogger("alice.portao")

FAZ, AVISA, PERGUNTA, BARRA = "faz", "avisa", "pergunta", "barra"
# como ele quer cada coisa que "já vem assim"
MODOS = {"avisa": "Avisa depois", "livre": "Sem perguntar", "pergunta": "Pergunta antes"}
LIBERAVEIS = ("escrita_local", "escrita_conta")  # os riscos que podem virar "não perguntar mais"
ESPERA_DO_SIM = 1.5  # o que passa disso continua em segundo plano, com o andamento na tela


class AcaoFalhou(RuntimeError):
    """A ação não deu certo. A mensagem é para ele ler."""


class NaoLiberavel(ValueError):
    pass


@dataclass(frozen=True)
class Contexto:
    """De onde veio a chamada."""

    conversa: str = ""
    resposta: str = ""
    celular: bool = False
    tarefa: str = ""  # o nome da tarefa agendada: ninguém está olhando
    sem_ninguem: bool = False


@dataclass(frozen=True)
class Decisao:
    o_que: str
    regra: dict[str, Any] | None = None
    deixou: str = "pedido"  # quem deixou, para o histórico
    por_que: str = ""


def modo_padrao(c: Conector, ferramenta: str) -> str:
    m = c.acao(ferramenta).get("padrao")
    return m if m in MODOS else "pergunta"


class Portao:
    def __init__(
        self,
        pasta: str | Path,
        conectores: dict[str, Conector],
        livro: Livro,
        fila: Aprovacoes | None,
        *,
        jeitos: dict[str, Jeito] | None = None,
        ligar: Callable[[Conector], Ligacao] | None = None,
    ):
        """`jeitos`: o jeito próprio de um conector da casa; sem ele, vale o do manifesto. `ligar`: abre a ligação com o
        conector (nos testes, uma de mentira)."""
        self.pasta, self.conectores, self.livro, self.fila = Path(pasta), conectores, livro, fila
        self._jeitos = dict(jeitos or {})
        self._ligar = ligar or (
            lambda c: c.local(self.pasta) if c.local is not None else Ligacao(self._com_as_chaves(c)).abrir()
        )
        self._abertas: dict[str, Ligacao] = {}
        self._lock = threading.RLock()
        self._parar: dict[str, threading.Event] = {}
        # Chamado quando uma ação em segundo plano termina (a tela relê).
        self.ao_mudar: Callable[[], None] | None = None
        # "conectado", "reconectar", "desconectado": quem sabe é a alice-api, que cuida do login.
        self.situacao: Callable[[str], str] = lambda _cid: "conectado"
        self.segredos: Segredos | None = None  # as chaves que os conectores usam, do cofre
        if fila is not None and fila.assinador is not None:  # só a alice-api executa
            fila.executores["ferramenta"] = self._executar_pedido

    def _com_as_chaves(self, c: Conector) -> Alvo:
        """Onde o conector está e, só na alice-api, as chaves que ele deixou este conector usar. O processo do modelo
        abre o mesmo programa sem elas: dá para listar as ferramentas, e quem executa depois do sim é a alice-api."""
        alvo = alvo_do(c, self.pasta)
        if not c.segredos or self.segredos is None or self.fila is None or self.fila.assinador is None:
            return alvo
        chaves = self.segredos.chaves(f"conector:{c.id}", c.titulo, c.segredos)
        return replace(alvo, ambiente={**alvo.ambiente, **chaves}) if chaves else alvo

    def _pedir_chave(self, c: Conector, ctx: Contexto) -> dict[str, Any] | None:
        """O pedido da primeira chave que falta para este conector funcionar, ou None."""
        if self.segredos is None:
            return None
        for s in c.segredos:
            if (p := self.segredos.pedir_chave(f"conector:{c.id}", c.titulo, s, ctx.conversa)) is not None:
                return p
        return None

    def testar(self, cid: str) -> str | None:
        """Depois de trocar a chave: o conector abre e, se disse qual ferramenta de leitura serve de teste, ela
        responde? Devolve a frase do que não deu, ou None."""
        c = self.conectores.get(cid)
        if c is None:
            return None
        ferramenta = str(c.alice.get("testar") or "")
        frase = f"{c.titulo} não aceitou esta chave. Confira se copiou inteira."
        try:
            lig = self.ligacao(cid)
            if ferramenta and c.oferece(ferramenta) and _erro_no_resultado(lig.chamar(ferramenta, {})) is not None:
                return frase
        except ConectorCaiu:
            return frase
        except PrecisaConectar as e:
            return str(e)
        return None

    # --- conectores ------------------------------------------------------------------------------------------
    def conector(self, cid: str) -> Conector:
        c = self.conectores.get(cid)
        if c is None:
            raise PrecisaConectar("este conector não está mais ligado")
        return c

    def jeito(self, cid: str) -> Jeito:
        if cid not in self._jeitos:
            c = self.conector(cid)
            j = self._jeitos[cid] = _jeito_dos_extras(c, self.pasta) or JeitoDoManifesto(c.acoes)
            if hasattr(j, "portao"):
                j.portao = self
        return self._jeitos[cid]

    def ligacao(self, cid: str) -> Ligacao:
        """A ligação aberta com o conector; se caiu, tenta de novo até ele ser desligado (3 vezes seguidas)."""
        c = self.conector(cid)
        with self._lock:
            if c.fora:  # os arquivos dele ainda são os que ele conferiu?
                self._conferir_fora(cid)
            viva = self._abertas.get(cid)
            if viva is not None and viva.viva:
                return viva
            while True:
                if self.livro.situacao(cid)["desligado_em"]:
                    raise PrecisaConectar(f"{c.titulo} caiu 3 vezes seguidas e foi desligado")
                try:
                    nova = self._ligar(c)
                except ConectorCaiu as e:
                    if self.livro.caiu(cid, str(e))["desligado_em"]:
                        self._avisar_desligado(c)
                        raise
                    continue
                if c.fora:
                    try:
                        self._conferir_fora(cid, nova)
                    except PrecisaConectar:
                        nova.fechar()
                        raise
                self._abertas[cid] = nova
                return nova

    def _conferir_fora(self, cid: str, lig: Ligacao | None = None) -> None:
        from . import fora

        try:
            fora.conferir(self.pasta, cid, lig)
        except fora.Mudou as e:
            velha = self._abertas.pop(cid, None)
            if velha is not None:
                velha.fechar()
            raise PrecisaConectar(str(e)) from None

    def soltar(self, cid: str) -> None:
        """Fecha a ligação com um conector (desligado, ligado de novo ou trocado)."""
        with self._lock:
            lig = self._abertas.pop(cid, None)
            j = self._jeitos.pop(cid, None)
        if lig is not None:
            lig.fechar()
        if (fechar := getattr(j, "fechar", None)) is not None:
            fechar()

    def _avisar_desligado(self, c: Conector) -> None:
        if self.fila is not None:
            self.fila.avisar(f"Desliguei {c.titulo}", "Caiu 3 vezes seguidas. O resto da Alice segue normal.",
                             "conectores")  # fmt: skip

    def chamar(self, cid: str, ferramenta: str, args: dict[str, Any]) -> Any:
        """Chama a ferramenta de verdade. Só depois de decidir."""
        lig = self.ligacao(cid)
        try:
            r = lig.chamar(ferramenta, args)
        except ConectorCaiu as e:
            if not lig.viva and self.livro.caiu(cid, str(e))["desligado_em"]:
                self._avisar_desligado(self.conector(cid))
            raise
        if self.livro.situacao(cid)["falhas"]:
            self.livro.respondeu(cid)
        return r

    def fechar(self) -> None:
        with self._lock:
            for lig in self._abertas.values():
                with contextlib.suppress(Exception):
                    lig.fechar()
            self._abertas.clear()

    # --- a decisão ----------------------------------------------------------------------------------------------
    def pode_liberar(self, c: Conector, ferramenta: str) -> bool:
        """Se "Não perguntar mais" existe para esta ferramenta. O que nunca pode, não pode nem pedindo pela API."""
        return not c.fora and c.risco(ferramenta) in LIBERAVEIS and bool(c.acao(ferramenta).get("liberar"))

    def decidir(self, cid: str, ferramenta: str, preparo: Preparo | None, ctx: Contexto) -> Decisao:
        c = self.conector(cid)
        if not c.oferece(ferramenta):
            return Decisao(BARRA, por_que="essa ferramenta não está liberada neste conector")
        risco = c.risco(ferramenta)
        if c.fora:  # ninguém conferiu: nem a leitura passa sem o sim
            return Decisao(PERGUNTA)
        if risco == "leitura":
            return Decisao(FAZ, deixou="tarefa" if ctx.sem_ninguem else "pedido")
        if ferramenta in c.confirma_sozinho:  # não executa: o próprio conector só cria o pedido
            return Decisao(BARRA, por_que="isso não dá numa tarefa agendada") if ctx.sem_ninguem else Decisao(FAZ)
        if ctx.sem_ninguem or risco not in LIBERAVEIS:
            return Decisao(PERGUNTA)
        escopo = preparo.escopo if preparo else ""
        if preparo is not None and not preparo.liberavel:
            return Decisao(PERGUNTA)
        if self.pode_liberar(c, ferramenta):
            r = self.livro.regra_que_vale(cid, ferramenta, escopo)
            if r is not None:
                return Decisao(AVISA, regra=r, deixou="regra")
        modo = self.modo(c, ferramenta)
        return Decisao({"livre": FAZ, "avisa": AVISA}.get(modo, PERGUNTA), deixou="padrao")

    def modo(self, c: Conector, ferramenta: str) -> str:
        """Só o que "já vem assim" tem modo; o resto pergunta até ele liberar."""
        padrao = modo_padrao(c, ferramenta)
        if padrao == "pergunta" or c.fora or c.risco(ferramenta) not in LIBERAVEIS:
            return "pergunta"
        escolhido = self.livro.modo(f"{c.id}:{ferramenta}")
        return escolhido if escolhido in MODOS else padrao

    # --- a chamada do modelo --------------------------------------------------------------------------------------
    def passar(self, cid: str, ferramenta: str, args: dict[str, Any], ctx: Contexto) -> tuple[str, Any]:
        """O que o modelo pediu. Devolve ("resultado", CallToolResult) ou ("recado", dict) para ele ler."""
        try:
            c = self.conector(cid)
        except PrecisaConectar as e:
            return "recado", {"ok": False, "erro": str(e)}
        d = self.decidir(cid, ferramenta, None, ctx)
        if d.o_que == BARRA:
            self._barrou(c, ferramenta, ctx, d.por_que)
            return "recado", {"ok": False, "erro": d.por_que}
        if c.risco(ferramenta) == "leitura" and not c.fora or ferramenta in c.confirma_sozinho:
            return self._ler(c, ferramenta, args, ctx, d)
        if c.segredos and not ctx.sem_ninguem and (p := self._pedir_chave(c, ctx)) is not None:
            venceu = p["dados"]["o_que"] == "venceu"
            return "recado", {
                "ok": False,
                "situacao": "chave_vencida" if venceu else "precisa_de_chave",
                "pedido": p["id"],
                "chave": p["dados"]["nome"],
                "mensagem": f"{c.titulo} não pode ser usado: a chave {p['dados']['nome']} "
                + (
                    f"venceu em {p['dados']['venceu_em']}. Diga isso e que, se ela trocar, você faz na hora."
                    if venceu
                    else "espera o sim dela em Aprovações. Diga isso em uma frase."
                ),
            }
        j = self.jeito(cid)
        try:
            if (completar := getattr(j, "completar", None)) is not None:
                args = completar(ferramenta, args, ctx)
            preparo = j.preparar(ferramenta, args)
        except (PrecisaConectar, AcaoFalhou, ValueError) as e:
            if (nao_deu := getattr(j, "nao_deu", None)) is not None:
                return "recado", nao_deu(ferramenta, args, e, ctx)
            return "recado", {"ok": False, "erro": str(e)}
        d = self.decidir(cid, ferramenta, preparo, ctx)
        if d.o_que == PERGUNTA:
            p = self.pedir(c, ferramenta, args, preparo, ctx)
            if (ao_pedir := getattr(j, "ao_pedir", None)) is not None:
                ao_pedir(ferramenta, p, ctx)
            return "recado", {
                "ok": True,
                "situacao": "precisa_aprovacao",
                "pedido": p["id"],
                "resumo": preparo.resumo.replace("**", "").replace("~~", ""),
                "mensagem": "Nada foi feito ainda: espera o sim dela em Aprovações. Diga isso em uma frase.",
                **({"aviso": preparo.aviso} if preparo.aviso else {}),
            }
        aid = self._comecar(c, ferramenta, preparo, ctx, d)
        try:
            feito, r = self._fazer(c, ferramenta, args, preparo, aid)
        except (AcaoFalhou, ConectorCaiu, PrecisaConectar) as e:
            return "recado", {"ok": False, "erro": self._nao_deu(aid, e, preparo.tentou)}
        if (ao_fazer := getattr(j, "ao_fazer", None)) is not None:
            ao_fazer(ferramenta, aid, ctx)
        if d.regra is not None:
            self.livro.usou(d.regra["id"])
        if d.o_que == AVISA and ao_fazer is None and self.fila is not None:
            self.fila.avisar(feito.historico, c.titulo, "conectores/historico")
        return "resultado", r

    def _ler(self, c: Conector, ferramenta: str, args: dict[str, Any], ctx: Contexto, d: Decisao) -> tuple[str, Any]:
        texto, sub = c.frase_do_historico(ferramenta, args)
        j = self.jeito(c.id)
        if (ler := getattr(j, "ler", None)) is not None:  # a peça da casa lê ela mesma, e anota o que leu
            return "resultado", ler(ferramenta, args, ctx)
        dizer = getattr(j, "leitura", None)
        if texto and dizer is not None:
            texto = dizer(ferramenta, args) or texto
        try:
            r = self.chamar(c.id, ferramenta, args)
        except (ConectorCaiu, PrecisaConectar) as e:
            if texto:
                self._anotar_leitura(c, ferramenta, texto, ctx, d, estado=NAO_DEU, sub=str(e))
            return "recado", {"ok": False, "erro": f"{c.titulo}: {e}"}
        if texto:
            deu = not getattr(r, "is_error", False) and not _erro_no_resultado(r)
            self._anotar_leitura(c, ferramenta, texto, ctx, d, estado=FEITO if deu else NAO_DEU, sub=sub)
        if c.id == navegador.ID:
            self._do_navegador(c, ferramenta, args, r, ctx, d)
        return "resultado", r

    def _do_navegador(
        self, c: Conector, ferramenta: str, args: dict[str, Any], r: Any, ctx: Contexto, d: Decisao
    ) -> None:
        """Guarda de qual conversa veio o pedido que o navegador vai pôr em Aprovações, e o site que ele abriu."""
        dados = resultado_de(r)
        if not isinstance(dados, dict):
            return
        if dados.get("status") in ("needs_confirmation", "aguardando_usuario") and dados.get("id") and ctx.conversa:
            self.livro.veio_de(f"{navegador.ID}:{dados['id']}", ctx.conversa, ctx.celular)
        elif dados.get("status") == "ok" and (site := navegador.site_de(ferramenta, args)):
            self._anotar_leitura(c, "tab_open", f"Abriu {site}", ctx, d)

    def _anotar_leitura(self, c: Conector, ferramenta: str, texto: str, ctx: Contexto, d: Decisao, **k: Any) -> None:
        self.livro.anotar(
            c.id, c.titulo, texto, ferramenta=ferramenta, icone=c.icone, deixou=d.deixou, chave=f"{ferramenta}:{texto}",
            **self.de_onde(ctx), **k,
        )  # fmt: skip

    @staticmethod
    def de_onde(ctx: Contexto) -> dict[str, Any]:
        return {"conversa": ctx.conversa or None, "resposta": ctx.resposta or None, "tarefa": ctx.tarefa or None}

    def _barrou(self, c: Conector, ferramenta: str, ctx: Contexto, por_que: str) -> None:
        titulo = JeitoDoManifesto(c.acoes).titulo(ferramenta)
        self.livro.anotar(
            c.id, c.titulo, f"Quis usar {titulo}", sub="foi barrado, nada foi feito", ferramenta=ferramenta,
            icone="barrado", estado=BARRADO, fez=por_que, **self.de_onde(ctx),
        )  # fmt: skip

    # --- o pedido em Aprovações -------------------------------------------------------------------------------------
    def pedir(
        self, c: Conector, ferramenta: str, args: dict[str, Any], preparo: Preparo, ctx: Contexto
    ) -> dict[str, Any]:
        assert self.fila is not None  # noqa: S101
        dados = {
            "conector": c.id,
            "ferramenta": c.titulo,
            "chamada": ferramenta,
            "argumentos": args,
            "celular": ctx.celular,
            **({"tarefa": ctx.tarefa} if ctx.tarefa else {}),
            **self._do_preparo(c, ferramenta, preparo),
        }
        return self.fila.criar(
            "ferramenta", texto=preparo.resumo, destino=c.titulo, origem="alice" if ctx.sem_ninguem else "pedido",
            conversa_origem=ctx.conversa or None, dados=dados,
        )  # fmt: skip

    def _do_preparo(self, c: Conector, ferramenta: str, preparo: Preparo) -> dict[str, Any]:
        pode = preparo.liberavel and self.pode_liberar(c, ferramenta)
        lib = {**(c.acao(ferramenta).get("liberar") or {}), **preparo.liberar}
        return {
            "acao": preparo.titulo or JeitoDoManifesto(c.acoes).titulo(ferramenta),
            "resumo": preparo.resumo,
            "curto": preparo.curto or preparo.resumo,
            "icone": c.icone,
            "escopo": preparo.escopo,
            "marca": preparo.marca,
            "campos": preparo.campos,
            "aviso": preparo.aviso,
            "sim": preparo.sim,
            **({"tela": self._sem_segredo(preparo.tela)} if preparo.tela else {}),
            "liberar": lib.get("marcar") if pode else None,
            "digital": preparo.digital or c.fora or c.risco(ferramenta) not in LIBERAVEIS,
        }

    def _sem_segredo(self, v: Any) -> Any:
        """O que vai para a tela fica guardado com o pedido: valor do cofre e chave não ficam."""
        if isinstance(v, str):
            return self.livro.limpo(v, 8000)
        if isinstance(v, list):
            return [self._sem_segredo(x) for x in v]
        return {k: self._sem_segredo(x) for k, x in v.items()} if isinstance(v, dict) else v

    def _preparo_novo(self, d: dict[str, Any], args: dict[str, Any]) -> Preparo:
        return self.jeito(d["conector"]).preparar(d["chamada"], args)

    def conferir(self, pid: str) -> dict[str, Any]:
        """Se o que o pedido vai mexer mudou desde que foi escrito, marca no pedido. Sem conexão, deixa como está."""
        assert self.fila is not None  # noqa: S101
        p = self.fila.obter(pid)
        if p is None or p["tipo"] != "ferramenta" or p["estado"] != "pendente":
            return p or {}
        d = p["dados"]
        if not d.get("marca"):
            return p
        try:
            agora = self._preparo_novo(d, d["argumentos"])
        except (PrecisaConectar, AcaoFalhou, ConectorCaiu, ValueError):
            return p
        if agora.marca == d["marca"]:
            return p
        return self._marcar_mudou(p, agora)

    def _marcar_mudou(self, p: dict[str, Any], agora: Preparo) -> dict[str, Any]:
        assert self.fila is not None  # noqa: S101
        d = p["dados"]
        frase = self.jeito(d["conector"]).mudou(d["chamada"], d["argumentos"], d, agora)
        novo = self._do_preparo(self.conector(d["conector"]), d["chamada"], agora)
        return self.fila.atualizar_dados(p["id"], {**novo, "mudou": frase, "liberar": None}, texto=agora.resumo)

    def previa(self, pid: str, campos: dict[str, str]) -> dict[str, Any]:
        """Como o pedido fica com o que ele está editando (e se bate com outra coisa). Não grava nada."""
        assert self.fila is not None  # noqa: S101
        p = self.fila.obter(pid)
        if p is None or p["tipo"] != "ferramenta":
            raise KeyError("pedido não existe")
        d = p["dados"]
        args = self.jeito(d["conector"]).aplicar(d["chamada"], d["argumentos"], campos)
        novo = self._preparo_novo(d, args)
        return {"resumo": novo.resumo, "curto": novo.curto or novo.resumo, "aviso": novo.aviso, "campos": novo.campos,
                **({"tela": self._sem_segredo(novo.tela), "sim": novo.sim} if novo.tela else {})}  # fmt: skip

    def aprovar(
        self, pid: str, *, campos: dict[str, str] | None = None, nao_perguntar: bool = False, visto: str | None = None,
        origem: Any = None,
    ) -> dict[str, Any]:  # fmt: skip
        """O sim dele. `campos`: o que ele editou. `visto`: a marca do que a tela mostrou, para o sim valer só para o
        que ele viu."""
        assert self.fila is not None  # noqa: S101
        p = self.fila.obter(pid)
        if p is None or p["tipo"] != "ferramenta":
            raise KeyError("pedido não existe")
        if p["estado"] != "pendente":
            raise Conflito("este pedido já foi resolvido")
        d = p["dados"]
        c = self.conector(d["conector"])
        if self.situacao(c.id) != "conectado":
            raise PrecisaConectar(f"{c.titulo} está sem conexão; conecte de novo e o pedido continua aqui")
        if visto is not None and visto != d.get("marca", ""):
            raise Conflito("o pedido mudou enquanto você olhava; confira de novo")
        args, editado = d["argumentos"], False
        if campos:
            antes = {x["chave"]: x["valor"] for x in d.get("campos") or []}
            mudados = {k: v for k, v in campos.items() if k in antes and v != antes[k]}
            if mudados:
                args, editado = self.jeito(c.id).aplicar(d["chamada"], args, mudados), True
        preparo = self._preparo_novo(d, args)
        if preparo.marca != d.get("marca", ""):
            self._marcar_mudou(p, self._preparo_novo(d, d["argumentos"]) if editado else preparo)
            raise Conflito("mudou depois deste pedido; confira de novo")
        if nao_perguntar and not (preparo.liberavel and self.pode_liberar(c, d["chamada"])):
            raise NaoLiberavel("isto sempre pergunta")
        if editado:
            novo = self._do_preparo(c, d["chamada"], preparo)
            self.fila.atualizar_dados(
                pid, {**novo, "argumentos": args, "proposto": d["resumo"]}, texto=preparo.resumo, editado=True
            )
        r = self.fila.aprovar(pid, origem=origem)
        if nao_perguntar:
            regra = self.liberar(c.id, d["chamada"], preparo.escopo, preparo=preparo)
            r = self.fila.atualizar_dados(pid, {"regra": {"id": regra["id"], "agora": regra["agora"]}}, resolvido=True)
        return r

    def liberar(
        self, cid: str, ferramenta: str, escopo: str = "", *, preparo: Preparo | None = None, texto: str = "",
        ate: str | None = None,
    ) -> dict[str, Any]:  # fmt: skip
        c = self.conector(cid)
        if not self.pode_liberar(c, ferramenta) or (preparo is not None and not preparo.liberavel):
            raise NaoLiberavel("isto sempre pergunta")
        lib = {**c.acao(ferramenta)["liberar"], **(preparo.liberar if preparo else {})}
        return self.livro.liberar(
            cid, ferramenta, escopo, texto=texto or lib.get("texto") or lib["marcar"], agora=lib.get("agora") or "",
            titulo=c.titulo, icone=c.icone, ate=ate,
        )  # fmt: skip

    # --- fazer -------------------------------------------------------------------------------------------------------
    def _comecar(self, c: Conector, ferramenta: str, preparo: Preparo, ctx: Contexto, d: Decisao, **k: Any) -> str:
        return self.livro.anotar(
            c.id, c.titulo, preparo.titulo or ferramenta, ferramenta=ferramenta, icone=c.icone, mudou=True,
            estado=FAZENDO, deixou=d.deixou, regra=(d.regra or {}).get("id"), fez=preparo.resumo,
            **self.de_onde(ctx), **k,
        )  # fmt: skip

    def _fazer(
        self, c: Conector, ferramenta: str, args: dict[str, Any], preparo: Preparo, aid: str
    ) -> tuple[Feito, Any]:
        j = self.jeito(c.id)
        fazer = getattr(j, "fazer", None)
        if fazer is not None:  # a peça da casa faz ela mesma, com andamento e Parar
            parar = self._parar.setdefault(aid, threading.Event())
            try:
                r = fazer(ferramenta, args, preparo, lambda *onde: self._andou(aid, *onde), parar)
            finally:
                self._parar.pop(aid, None)
        else:
            r = self.chamar(c.id, ferramenta, args)
            if (erro := _erro_no_resultado(r)) is not None:
                raise AcaoFalhou(erro)
        feito = j.feito(ferramenta, args, preparo, resultado_de(r) if fazer is None else r)
        self.livro.mudar(
            aid, texto=feito.historico, fez=feito.fez or feito.texto, onde=feito.onde, desfazer=feito.desfazer,
            estado=EM_PARTE if feito.faltou else FEITO, sub=feito.aviso, progresso=None, abrir=feito.abrir,
        )  # fmt: skip
        return feito, r

    def _andou(self, aid: str, n: int, de: int, em: str = "") -> None:
        nome = {"em": self.livro.limpo(em, 120)} if em else {}
        self.livro.mudar(aid, progresso={"feitos": n, "de": de, **nome})

    def _nao_deu(self, aid: str, e: Exception, tentou: str = "") -> str:
        motivo = str(e) or "não deu certo"
        a = self.livro.acao(aid)
        nome = tentou or a["texto"][:1].lower() + a["texto"][1:]
        self.livro.mudar(aid, estado=NAO_DEU, texto=f"Tentou {nome}", sub=_minuscula(motivo), progresso=None)
        return motivo

    def _executar_pedido(self, p: dict[str, Any]) -> dict[str, Any] | None:
        """Chamado pela fila depois do sim assinado. O que demora continua em segundo plano, com o andamento."""
        d = p["dados"]
        c = self.conector(d["conector"])
        preparo = Preparo(**{k: d.get(k) or "" for k in ("resumo", "escopo", "marca", "aviso")}, titulo=d["acao"],
                          tela=d.get("tela") or {})  # fmt: skip
        # o preparo de verdade (com o que o desfazer precisa) é o de agora, já conferido contra o que ele viu
        with contextlib.suppress(PrecisaConectar, AcaoFalhou, ValueError):
            fresco = self._preparo_novo(d, d["argumentos"])
            if fresco.marca == d.get("marca", ""):
                preparo = fresco
        ctx = Contexto(conversa=p.get("conversa_origem") or "", tarefa=d.get("tarefa") or "")
        antiga = self.livro.do_pedido(p["id"])  # tentar de novo continua na mesma linha do histórico
        if antiga is not None:
            aid = antiga["id"]
            self.livro.mudar(aid, estado=FAZENDO, texto=preparo.titulo or d["acao"], sub="", progresso=None)
        else:
            aid = self._comecar(c, d["chamada"], preparo, ctx, Decisao(FAZ, deixou="sim"), pedido=p["id"])
        saida: dict[str, Any] = {}
        comecou = time.monotonic()

        def rodar() -> None:
            try:
                feito, r = self._fazer(c, d["chamada"], d["argumentos"], preparo, aid)
                saida["feito"] = {"feito": feito.texto, "acao_id": aid}
                if c.fora:  # a resposta só chega à conversa depois do sim: a Alice lê na próxima mensagem
                    saida["feito"]["resultado"] = self.livro.limpo(texto_de(r), 6000)
            except Exception as e:  # noqa: BLE001 (o motivo vai para a tela)
                if not isinstance(e, AcaoFalhou | ConectorCaiu | PrecisaConectar):
                    log.exception("ação de ferramenta")
                saida["erro"] = self._nao_deu(
                    aid, e if isinstance(e, RuntimeError) else AcaoFalhou("não deu certo"), preparo.tentou
                )
            if (ao_terminar := getattr(self.jeito(c.id), "ao_terminar", None)) is not None:
                ao_terminar(d["chamada"], aid, ctx, time.monotonic() - comecou)

        t = threading.Thread(target=rodar, name="acao", daemon=True)
        t.start()
        t.join(ESPERA_DO_SIM)
        if t.is_alive():
            threading.Thread(target=self._terminar, args=(t, p["id"], saida), name="acao-fim", daemon=True).start()
            return self.fila.EM_ANDAMENTO  # type: ignore[union-attr]
        if "erro" in saida:
            raise AcaoFalhou(saida["erro"])
        return saida["feito"]

    def _terminar(self, t: threading.Thread, pid: str, saida: dict[str, Any]) -> None:
        assert self.fila is not None  # noqa: S101
        t.join()
        self.fila.terminou(pid, saida.get("feito"), saida.get("erro"))
        if self.ao_mudar:
            self.ao_mudar()

    # --- depois -------------------------------------------------------------------------------------------------------
    def parar(self, aid: str) -> bool:
        """O que já foi feito fica no lugar."""
        ev = self._parar.get(aid)
        if ev is None:
            return False
        ev.set()
        return True

    def desfazer(self, aid: str, onde: str = "pc") -> dict[str, Any]:
        """Volta uma ação feita. Vira outra linha do histórico, e a original fica marcada."""
        a = self.livro.acao(aid)
        if not a["pode_desfazer"]:
            raise Conflito("isto não dá mais para desfazer")
        c = self.conector(a["conector"])

        def chamar(ferramenta: str, args: dict[str, Any]) -> Any:
            if not (c.oferece(ferramenta) or ferramenta in c.so_o_nucleo):
                raise AcaoFalhou("o conector não tem como desfazer isto")
            r = self.chamar(c.id, ferramenta, args)
            if (erro := _erro_no_resultado(r)) is not None:
                raise AcaoFalhou(erro)
            return resultado_de(r)

        # quem chega primeiro desfaz: dois cliques não desfazem duas vezes
        if not self.livro._x("UPDATE acao SET estado=? WHERE id=? AND estado IN (?,?)",
                             (FAZENDO, aid, FEITO, EM_PARTE)):  # fmt: skip
            raise Conflito("isto já está sendo desfeito")
        try:
            feito = self.jeito(c.id).desfazer(a["desfazer"], chamar)
        except Exception as e:
            self.livro.mudar(aid, estado=a["estado"])
            if isinstance(e, AcaoFalhou | ConectorCaiu | PrecisaConectar | Conflito):
                raise
            log.exception("desfazer")
            raise AcaoFalhou("não consegui desfazer") from e
        em = self.livro.agora().isoformat(timespec="seconds")
        self.livro.mudar(aid, estado=DESFEITO if not feito.faltou else a["estado"], desfeita_em=em,
                         desfazer=None, progresso={"desfeito": feito.texto, "onde": onde})  # fmt: skip
        self.livro.anotar(
            c.id, c.titulo, feito.historico, ferramenta=a["ferramenta"], icone="desfez", mudou=True, estado=DESFEITO,
            deixou="desfez", fez=feito.fez or feito.texto, onde=feito.onde, sub=feito.aviso, conversa=a["conversa"],
        )  # fmt: skip
        return self.livro.acao(aid)

    def recuperar(self) -> int:
        """Ao abrir a Alice: o que estava no meio quando ela fechou não volta sozinho. Ele confere e decide."""
        n = 0
        if self.fila is not None:
            for p in self.fila.listar_estado("aprovada"):
                if p["tipo"] == "ferramenta":
                    self.fila.terminou(p["id"], None, "A Alice fechou no meio. Confira antes de tentar de novo.")
                    n += 1
        for r in self.livro._q("SELECT id FROM acao WHERE estado=?", (FAZENDO,)):
            with contextlib.suppress(AcaoInexistente):
                a = self.livro.acao(r["id"])
                como = None
                with contextlib.suppress(Exception):  # quem fez sabe dizer o que ficou pronto
                    como = getattr(self.jeito(a["conector"]), "recuperar", lambda _a: None)(a)
                self.livro.mudar(a["id"], **(como or {"estado": NAO_DEU, "sub": "a Alice fechou no meio"}),
                                 progresso=None)  # fmt: skip
        return n


def _minuscula(t: str) -> str:
    return t[:1].lower() + t[1:] if t and not t[:2].isupper() else t


def _erro_no_resultado(r: Any) -> str | None:
    """O motivo, se o conector disse que não deu: ``isError`` ou {"erro": ..., "mensagem": ...}."""
    d = resultado_de(r)
    if isinstance(d, dict) and d.get("erro"):
        return str(d.get("mensagem") or d["erro"])[:300]
    if getattr(r, "is_error", False):
        return str(d)[:300] if isinstance(d, str) and d else "o conector não conseguiu"
    return None


def texto_de(r: Any) -> str:
    """O que o conector respondeu, em texto."""
    partes = [t for b in getattr(r, "content", None) or [] if isinstance(t := getattr(b, "text", None), str)]
    if partes:
        return "\n".join(partes)
    return json.dumps(getattr(r, "structured_content", None) or {}, ensure_ascii=False)


def _jeito_dos_extras(c: Conector, pasta: Path) -> Jeito | None:
    """O jeito próprio de um conector do catálogo (``extras.jeito()``). Um de fora nunca traz código para cá."""
    alvo = c.alice.get("extras")
    if c.fora or not alvo:
        return None
    from ..conexoes import Conexoes

    modulo, _, classe = alvo.partition(":")
    extras = getattr(importlib.import_module(modulo), classe)(pasta, Conexoes(pasta))
    return extras.jeito() if hasattr(extras, "jeito") else None


def alvo_do(c: Conector, pasta: Path) -> Alvo:
    return c.alvo(pasta)
