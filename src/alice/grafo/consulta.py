"""Síntese com o grafo: perguntas de tempo recebem, além das lembranças do log, os fatos do grafo com a
validade em data e hora.

Numa medição anterior o grafo só ajudou em "estado atual" e "histórico" quando o modelo via a validade com
data E hora, e com a regra "se dois fatos vigentes conflitam, vale o que começou depois". É o que o prompt
abaixo faz. As fontes continuam sendo episódios do log: cada fato aponta para as janelas que o sustentam, e
um fato cuja fonte foi esquecida não aparece.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any, Protocol

from ..busca import Busca, ResultadoBusca
from ..llm import ProvedorLLM
from ..sintese import NAO_CONSTA, SISTEMA_SINTESE, RespostaMemoria, Sintetizador, diz_nao_consta
from .derivador import FatoGrafo
from .roteador import Rota, classificar, usa_grafo

SISTEMA_COM_GRAFO = (
    SISTEMA_SINTESE
    + """
- Alguns itens são FATOS do grafo de memória, em ordem do tempo, com validade: "vale desde X" (ainda vale) \
ou "valeu de X até Y" (deixou de valer). Para o estado atual use os que ainda valem; se dois que ainda \
valem se contradizem, vale o que começou depois, e diga que mudou. Se um fato e uma lembrança mais \
recente discordam, vale a lembrança mais recente. Para histórico, conte a sequência pelas datas e horas."""
)


class ConsultaGrafo(Protocol):
    def buscar(self, consulta: str, limite: int) -> list[FatoGrafo]: ...


def _quando(d: datetime | None) -> str:
    return d.astimezone().strftime("%d/%m/%Y %H:%M") if d else "?"


def validade(f: FatoGrafo) -> str:
    if f.vigente:
        return f"vale desde {_quando(f.valido_em)}"
    return f"valeu de {_quando(f.valido_em)} até {_quando(f.invalido_em or f.expirado_em)}"


class SintetizadorComGrafo(Sintetizador):
    def __init__(
        self,
        busca: Busca,
        llm: ProvedorLLM,
        grafo: ConsultaGrafo | None,
        *,
        k: int = 6,
        k_fatos: int = 8,
        rotear: Callable[[str], Rota] = classificar,
    ):
        super().__init__(busca, llm, k=k)
        self.grafo, self.k_fatos, self.rotear = grafo, k_fatos, rotear
        self.ultima_rota: Rota | None = None
        self.ultimos_fatos: list[FatoGrafo] = []

    def fatos(self, pergunta: str, rota: Rota) -> tuple[list[FatoGrafo], str | None]:
        if self.grafo is None or not usa_grafo(rota):
            return [], None
        try:
            return self.grafo.buscar(pergunta, self.k_fatos), None
        except Exception as e:  # grafo fora do ar: a resposta segue só com o log, e avisa
            return [], f"grafo fora do ar ({type(e).__name__}), resposta só com o log"

    def montar_prompt_grafo(self, pergunta: str, itens: list[dict[str, Any]], fatos: list[FatoGrafo]) -> str:
        base = self.montar_prompt(pergunta, itens) if itens else f"<lembrancas>\n</lembrancas>\n\nPergunta: {pergunta}"
        if not fatos:
            return base
        n0 = len(itens)
        linhas = "\n".join(f"[{n0 + i}] ({validade(f)}) {f.fato}" for i, f in enumerate(fatos, 1))
        corpo, _, final = base.rpartition("\n\nPergunta: ")
        return f"{corpo}\n\n<fatos_do_grafo>\n{linhas}\n</fatos_do_grafo>\n\nPergunta: {final}"

    def responder(
        self, pergunta: str, *, escopo: str | None = None, busca_feita: ResultadoBusca | None = None
    ) -> RespostaMemoria:
        rota = self.rotear(pergunta)
        res = busca_feita or self.busca.buscar(pergunta, limite=self.k, escopo=escopo)
        fatos, aviso = self.fatos(pergunta, rota)
        # Em ordem do tempo (os sem data no fim): a linha do tempo fica legível e "o que começou depois" é o de baixo.
        fatos = sorted(fatos, key=lambda f: (f.valido_em is None, f.valido_em or datetime.min.replace(tzinfo=UTC)))
        self.ultima_rota, self.ultimos_fatos = rota, fatos
        if aviso:
            res.cobertura.avisos.append(aviso)
        elif usa_grafo(rota) and self.grafo is not None:
            res.cobertura.modo += "+grafo"
        if not fatos:
            if not usa_grafo(rota) or self.grafo is None:
                return super().responder(pergunta, escopo=escopo, busca_feita=res)
            if not res.itens:
                return RespostaMemoria(NAO_CONSTA, True, [], res.cobertura, [])
        partes: list[str] = []
        uso = None
        prompt = self.montar_prompt_grafo(pergunta, res.itens, fatos)
        for ev in self.llm.conversar(prompt, sistema=SISTEMA_COM_GRAFO):
            if ev.tipo == "texto":
                partes.append(ev.texto)
            elif ev.tipo == "erro":
                raise RuntimeError(f"síntese falhou: {ev.texto}")
            elif ev.tipo == "fim" and isinstance(ev.dados, dict):
                uso = ev.dados
        texto = "".join(partes).strip()
        nums = sorted({int(n) for n in re.findall(r"\[(\d{1,2})\]", texto)})
        fontes: list[str] = []
        for n in nums:
            if 1 <= n <= len(res.itens):
                fontes.append(res.itens[n - 1]["episodio_id"])
            elif len(res.itens) < n <= len(res.itens) + len(fatos):
                fontes.extend(fatos[n - len(res.itens) - 1].episodio_ids)
        nao = diz_nao_consta(texto)
        return RespostaMemoria(texto, nao, [] if nao else list(dict.fromkeys(fontes)), res.cobertura, res.itens, uso)
