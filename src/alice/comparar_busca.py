"""Compara modelos de embedding e de rerank na avaliação da busca, sem LLM (`alice-comparar-busca`).

Para cada embedding (o serviço local e os da Voyage) e cada rerank (nenhum, o local e os da Voyage), roda a
mesma recuperação do `alice-avaliar --sem-llm` com o conjunto semente (pessoa e fatos inventados, num banco
temporário: nenhuma memória sua sai do PC) e junta numa tabela:
  - ouro no top-K e nos candidatos, MRR, negativas sem nenhum item, ruído no top-K;
  - se um corte fixo do rerank separaria as lembranças certas das negativas;
  - tempo de uma consulta de embedding e de um rerank (mediana das chamadas de verdade);
  - pedidos e tokens gastos em cada modelo da Voyage, contra os 200 milhões grátis por modelo.

Sem `--rodar`, só mostra a estimativa de tokens e para (nada é chamado). Cada texto é mandado uma vez por
modelo: os vetores e as notas se repetem entre as combinações sem novo pedido.

    alice-comparar-busca                    # estimativa
    alice-comparar-busca --rodar            # tudo: local + 4 da Voyage, sem rerank / local / rerank-3 / -lite
    alice-comparar-busca --rodar --embeds voyage-4-lite,voyage-4 --reranks sem,rerank-3-lite
O serviço local usa a mesma configuração do alice-avaliar (ALICE_SERVICO_TOKEN_ARQUIVO, ALICE_SERVICO_URL); a
chave da Voyage vem de VOYAGE_API_KEY (ambiente ou ~/.alice/segredos.env), ver alice.voyage.
"""

from __future__ import annotations

import argparse
import json
import math
import statistics
import sys
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .avaliacao import SEMENTE_PADRAO, avaliar, carregar_semente
from .busca import TAMANHO_PASSAGEM
from .vetorial import ErroServico, ServicoVetorial, criar_servico
from .voyage import (
    GRATIS_POR_MODELO,
    MODELOS_EMBED,
    MODELOS_RERANK,
    PRECOS,
    ServicoVoyage,
    ler_chave_voyage,
    url_voyage,
)

EMBEDS_PADRAO = ("local", *MODELOS_EMBED)
RERANKS_PADRAO = ("sem", "local", *MODELOS_RERANK)
N_CANDIDATOS = 40  # o padrão da Busca: quantas passagens vão ao rerank por pergunta, no máximo
LOTE_INDEXACAO = 32  # a avaliação indexa de 32 em 32 (Busca.indexar_pendentes)
LIMITE_DA_RODADA = GRATIS_POR_MODELO // 100  # recusa rodar se um modelo for gastar mais de 1% do grátis


# ---------------------------------------------------------------- estimativa


def tokens_estimados(texto: str) -> int:
    """Por cima: 3 caracteres por token (português fica perto de 4) e 10 tokens da instrução da Voyage."""
    return math.ceil(len(texto) / 3) + 10


def estimar(semente: dict[str, Any], embeds: list[str], reranks: list[str]) -> dict[str, dict[str, int]]:
    """Tokens e pedidos que cada modelo da Voyage gastaria, no pior caso (sem contar o cache entre combinações)."""
    docs = [e["texto"] for e in semente["lembrancas"]]
    perguntas = [p["pergunta"] for p in semente["perguntas"]]
    out: dict[str, dict[str, int]] = {}
    for m in embeds:
        if m in PRECOS:
            out[m] = {
                "tokens": sum(map(tokens_estimados, docs)) + sum(map(tokens_estimados, perguntas)),
                "pedidos": math.ceil(len(docs) / LOTE_INDEXACAO) + len(perguntas),
            }
    # O rerank recebe até N_CANDIDATOS passagens (cortadas em TAMANHO_PASSAGEM); a Voyage cobra
    # tokens da pergunta x passagens + tokens das passagens. Pior caso: as maiores lembranças, sempre.
    maiores = sorted((tokens_estimados(d[:TAMANHO_PASSAGEM]) for d in docs), reverse=True)[:N_CANDIDATOS]
    for m in reranks:
        if m in PRECOS:
            por_rodada = sum(len(maiores) * tokens_estimados(q) + sum(maiores) for q in perguntas)
            out[m] = {"tokens": por_rodada * len(embeds), "pedidos": len(perguntas) * len(embeds)}
    return out


def texto_estimativa(est: dict[str, dict[str, int]]) -> str:
    if not est:
        return "nenhum modelo da Voyage na rodada: nada de tokens."
    linhas = ["estimativa (por cima) do que a rodada gasta na Voyage:"]
    for m, e in est.items():
        linhas.append(
            f"  {m:17s} ~{e['tokens']:>8} tokens em ~{e['pedidos']:>4} pedidos = "
            f"{e['tokens'] / GRATIS_POR_MODELO:.4%} dos {GRATIS_POR_MODELO // 1_000_000} milhões grátis "
            f"(pago seria US$ {e['tokens'] * PRECOS[m] / 1e6:.4f})"
        )
    return "\n".join(linhas)


# ---------------------------------------------------------------- serviços medidos e com cache


class _Medidor:
    """Embrulha um serviço: cada texto vai uma vez só, o tempo das chamadas de verdade é anotado e, depois do
    primeiro erro, ele não chama mais (a combinação sai marcada como falha, em vez de medir a volta às palavras)."""

    def __init__(self, nome: str, servico: ServicoVetorial):
        self.nome, self.servico = nome, servico
        self.erro: str | None = None
        self.tempos: list[float] = []

    def _chamar(self, fn, *args):
        if self.erro:
            raise ErroServico(self.erro)
        t0 = time.perf_counter()
        try:
            r = fn(*args)
        except ErroServico as e:
            self.erro = f"{self.nome}: {e}"
            raise
        return r, time.perf_counter() - t0


class _Embed(_Medidor):
    def __init__(self, nome: str, servico: ServicoVetorial):
        super().__init__(nome, servico)
        self.docs: dict[str, list[float]] = {}
        self.consultas: dict[str, list[float]] = {}
        self.indexacao: tuple[int, float] = (0, 0.0)

    def documentos(self, textos: list[str]) -> list[list[float]]:
        faltam = [t for t in dict.fromkeys(textos) if t not in self.docs]
        if faltam:
            vets, s = self._chamar(self.servico.embed_documentos, faltam)
            self.docs.update(zip(faltam, vets, strict=True))
            self.indexacao = (self.indexacao[0] + len(faltam), self.indexacao[1] + s)
        return [self.docs[t] for t in textos]

    def consulta(self, texto: str) -> list[float]:
        if texto not in self.consultas:
            self.consultas[texto], s = self._chamar(self.servico.embed_consulta, texto)
            self.tempos.append(s)
        return self.consultas[texto]


class _Rerank(_Medidor):
    def __init__(self, nome: str, servico: ServicoVetorial):
        super().__init__(nome, servico)
        self.notas: dict[tuple[str, tuple[str, ...]], list[float]] = {}

    def __call__(self, pergunta: str, passagens: list[str]) -> list[float]:
        chave = (pergunta, tuple(passagens))
        if chave not in self.notas:
            self.notas[chave], s = self._chamar(self.servico.rerank, pergunta, passagens)
            self.tempos.append(s)
        return self.notas[chave]


class _Combinado:
    """Embedding de um serviço com rerank de outro, no formato que a Busca espera."""

    def __init__(self, embed: _Embed, rerank: _Rerank | None):
        self._e, self._r = embed, rerank
        self.modelo = embed.servico.modelo or embed.nome
        self.rerank_ligado = rerank is not None

    def embed_documentos(self, textos: list[str]) -> list[list[float]]:
        return self._e.documentos(textos)

    def embed_consulta(self, consulta: str) -> list[float]:
        return self._e.consulta(consulta)

    def rerank(self, pergunta: str, passagens: list[str]) -> list[float]:
        if self._r is None:
            raise ErroServico("sem rerank nesta combinação")
        return self._r(pergunta, passagens)

    def saude(self) -> bool:
        return True


# ---------------------------------------------------------------- rodada


@dataclass
class Linha:
    embed: str
    rerank: str
    resumo: dict[str, Any] = field(default_factory=dict)
    mrr_candidatos: float | None = None
    erro: str | None = None
    perguntas: list[dict[str, Any]] = field(default_factory=list)


def _mediana_ms(tempos: list[float]) -> float | None:
    return round(statistics.median(tempos) * 1000, 1) if tempos else None


def comparar(
    semente: dict[str, Any],
    embeds: dict[str, ServicoVetorial],
    reranks: dict[str, ServicoVetorial | None],
    *,
    k: int = 6,
    k_minimo: int = 3,
    corte_rerank: float = 0.02,
    corte_relativo: float = 0.0,
    progresso=None,
) -> dict[str, Any]:
    """`embeds` e `reranks` por nome; rerank None = sem rerank. Devolve linhas, tempos e uso da Voyage."""
    med_embed = {n: _Embed(n, s) for n, s in embeds.items()}
    med_rerank = {n: (_Rerank(n, s) if s is not None else None) for n, s in reranks.items()}
    linhas: list[Linha] = []
    with tempfile.TemporaryDirectory(prefix="alice-comparar-") as base:
        for ne, me in med_embed.items():
            for nr, mr in med_rerank.items():
                linha = Linha(ne, nr)
                linhas.append(linha)
                if me.erro or (mr and mr.erro):
                    linha.erro = me.erro or (mr.erro if mr else None)
                    continue
                try:
                    res = avaliar(
                        semente,
                        _Combinado(me, mr),
                        None,
                        pasta=Path(base) / f"{len(linhas):02d}",
                        k=k,
                        k_minimo=k_minimo,
                        corte_rerank=corte_rerank,
                        corte_relativo=corte_relativo,
                    )
                except ErroServico as e:
                    linha.erro = me.erro or str(e)
                    continue
                # A Busca volta às palavras quando o serviço falha no meio; aqui isso é falha da combinação.
                linha.erro = me.erro or (mr.erro if mr else None)
                linha.resumo, linha.perguntas = res.resumo, res.perguntas
                pos = [x for x in res.perguntas if x["tipo"] == "positiva"]
                linha.mrr_candidatos = round(
                    sum(1 / x["rank_candidatos"] for x in pos if x.get("rank_candidatos")) / max(1, len(pos)), 3
                )
                if progresso:
                    progresso(_linha_tabela(linha))
    tempos = {
        "embed": {
            n: {
                "consulta_ms": _mediana_ms(m.tempos),
                "indexacao_s": round(m.indexacao[1], 2),
                "textos_indexados": m.indexacao[0],
            }
            for n, m in med_embed.items()
        },
        "rerank_ms": {n: _mediana_ms(m.tempos) for n, m in med_rerank.items() if m is not None},
    }
    uso: dict[str, dict[str, int]] = {}
    for s in [*embeds.values(), *reranks.values()]:
        for modelo, u in (getattr(s, "uso", None) or {}).items():
            uso[modelo] = {"pedidos": u.pedidos, "tokens": u.tokens, "esperas": u.esperas}
    return {"linhas": linhas, "tempos": tempos, "uso_voyage": uso}


# ---------------------------------------------------------------- texto


def _linha_tabela(x: Linha) -> str:
    nome = f"{x.embed} + {x.rerank}"
    if x.erro:
        return f"{nome:34s} FALHOU: {x.erro}"
    s = x.resumo
    separa = "-"
    if "menor_nota_ouro" in s:
        separa = "sim" if s["menor_nota_ouro"] > s["maior_nota_negativa"] else "não"
    return (
        f"{nome:34s} ouro top-K {s['ouro_no_top_k']:>2}/{s['positivas']}  cand {s['ouro_nos_candidatos']:>2}/"
        f"{s['positivas']}  MRR {s['mrr_final']:.3f} (cand {x.mrr_candidatos:.3f})  "
        f"neg vazias {s['negativas_sem_itens']:>2}/{s['negativas_e_vizinhas']}  ruído {s['ruido_no_top_k']}  "
        f"corte separa {separa}"
    )


def texto_relatorio(r: dict[str, Any]) -> str:
    linhas = ["", "recuperação (sem LLM), uma linha por embedding + rerank:"]
    linhas += ["  " + _linha_tabela(x) for x in r["linhas"]]
    linhas += ["", "tempo (mediana das chamadas de verdade):"]
    for n, t in r["tempos"]["embed"].items():
        ms = f"{t['consulta_ms']:.0f} ms" if t["consulta_ms"] is not None else "-"
        linhas.append(
            f"  embedding {n:17s} consulta {ms:>8}   indexação {t['textos_indexados']} textos em {t['indexacao_s']} s"
        )
    for n, ms in r["tempos"]["rerank_ms"].items():
        tempo = f"{ms:.0f} ms" if ms is not None else "-"
        linhas.append(f"  rerank    {n:17s} {tempo:>17}")
    if r["uso_voyage"]:
        linhas += ["", "gasto na Voyage (contado pela própria Voyage):"]
        for m, u in r["uso_voyage"].items():
            esperas = f" ({u['esperas']} esperas)" if u["esperas"] else ""
            linhas.append(
                f"  {m:17s} {u['tokens']:>8} tokens em {u['pedidos']} pedidos{esperas} = "
                f"{u['tokens'] / GRATIS_POR_MODELO:.4%} do grátis (pago seria US$ "
                f"{u['tokens'] * PRECOS.get(m, 0) / 1e6:.4f})"
            )
    return "\n".join(linhas)


def _json(r: dict[str, Any]) -> dict[str, Any]:
    return {
        **{k: v for k, v in r.items() if k != "linhas"},
        "linhas": [x.__dict__ for x in r["linhas"]],
    }


# ---------------------------------------------------------------- linha de comando


def _lista(valor: str, validos: tuple[str, ...], nome: str) -> list[str]:
    itens = [v.strip() for v in valor.split(",") if v.strip()]
    ruins = [v for v in itens if v not in validos]
    if ruins or not itens:
        raise SystemExit(f"{nome}: {', '.join(ruins) or 'vazio'} não vale; use {', '.join(validos)}")
    return list(dict.fromkeys(itens))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="alice-comparar-busca", description=__doc__.split("\n\n")[0])
    ap.add_argument("--semente", default=str(SEMENTE_PADRAO))
    ap.add_argument("--embeds", default=",".join(EMBEDS_PADRAO), help=f"entre {', '.join(EMBEDS_PADRAO)}")
    ap.add_argument("--reranks", default=",".join(RERANKS_PADRAO), help=f"entre {', '.join(RERANKS_PADRAO)}")
    ap.add_argument("--rodar", action="store_true", help="chama os serviços (sem isso, só a estimativa)")
    ap.add_argument("--dimensao", type=int, choices=(256, 512, 1024, 2048), help="dimensão dos vetores da Voyage")
    ap.add_argument("-k", type=int, default=6)
    ap.add_argument("--minimo", type=int, default=3)
    ap.add_argument("--corte", type=float, default=0.02)
    ap.add_argument("--corte-relativo", type=float, default=0.0)
    ap.add_argument("--saida", help="grava tudo em JSON (inclui cada pergunta de cada combinação)")
    a = ap.parse_args(argv)

    embeds = _lista(a.embeds, EMBEDS_PADRAO, "--embeds")
    reranks = _lista(a.reranks, RERANKS_PADRAO, "--reranks")
    semente = carregar_semente(a.semente)
    est = estimar(semente, embeds, reranks)
    print(texto_estimativa(est))
    caros = [m for m, e in est.items() if e["tokens"] > LIMITE_DA_RODADA]
    if caros:
        print(f"recusado: {', '.join(caros)} passaria de 1% do grátis nesta rodada.", file=sys.stderr)
        return 2
    if not a.rodar:
        print("nada foi chamado. Para rodar: alice-comparar-busca --rodar (mesmas opções).")
        return 0

    try:
        local = None
        if "local" in embeds or "local" in reranks:
            local = criar_servico()
            if local is None or not local.saude():
                print(
                    "o serviço local não está configurado ou não respondeu (ALICE_SERVICO_TOKEN_ARQUIVO, "
                    "ALICE_SERVICO_URL); suba ele ou tire 'local' de --embeds e --reranks.",
                    file=sys.stderr,
                )
                return 2
        chave = ler_chave_voyage() if est else ""
        url = url_voyage() if est else ""

        def voyage(embed: str | None = None, rerank: str | None = None) -> ServicoVoyage:
            return ServicoVoyage(
                embed,
                modelo_rerank=rerank,
                chave=chave,
                url=url,
                dimensao=a.dimensao,
                avisar=lambda t: print(t, file=sys.stderr, flush=True),
            )

        servicos_embed: dict[str, ServicoVetorial] = {n: (local if n == "local" else voyage(embed=n)) for n in embeds}
        servicos_rerank: dict[str, ServicoVetorial | None] = {
            n: (None if n == "sem" else local if n == "local" else voyage(rerank=n)) for n in reranks
        }
    except ErroServico as e:
        print(str(e), file=sys.stderr)
        return 2

    print()
    r = comparar(
        semente,
        servicos_embed,
        servicos_rerank,
        k=a.k,
        k_minimo=a.minimo,
        corte_rerank=a.corte,
        corte_relativo=a.corte_relativo,
        progresso=lambda t: print(t, flush=True),
    )
    print(texto_relatorio(r))
    if a.saida:
        with open(a.saida, "w", encoding="utf-8") as f:
            json.dump(_json(r), f, ensure_ascii=False, indent=2)
        print(f"\nresultado completo em {a.saida}")
    return 0 if all(x.erro is None for x in r["linhas"]) else 1


if __name__ == "__main__":
    sys.exit(main())
