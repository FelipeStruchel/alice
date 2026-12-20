"""Compara modelos de embedding e de rerank na avaliação da busca, sem LLM (`alice-comparar-busca`).

Para cada embedding (o serviço local e os da Voyage) e cada rerank (nenhum, o local e os da Voyage), roda a
mesma recuperação do `alice-avaliar --sem-llm` com o conjunto semente (pessoa e fatos inventados, num banco
temporário: nenhuma memória sua sai do PC) e junta numa tabela:
  - ouro no top-K e nos candidatos, MRR, negativas sem nenhum item, ruído no top-K;
  - se um corte fixo do rerank separaria as lembranças certas das negativas;
  - tempo de uma consulta de embedding e de um rerank (mediana das chamadas de verdade);
  - pedidos e tokens gastos em cada modelo da Voyage, contra os 200 milhões grátis por modelo.

Sem `--rodar`, só mostra a estimativa de tokens, pedidos e tempo, e para (nada é chamado). O que veio da Voyage
fica num cache em disco: rodar de novo retoma de onde parou. Conta da Voyage sem cartão aceita 3 pedidos por
minuto; no primeiro 429 a rodada passa a esse ritmo sozinha (`--sem-cartao` já começa nele).

    alice-comparar-busca                    # estimativa
    alice-comparar-busca --rodar            # tudo: local + 4 da Voyage, sem rerank / local / rerank-3 / -lite
    alice-comparar-busca --rodar --reranks sem,local          # só os embeddings (12 pedidos à Voyage)
    alice-comparar-busca --rodar --embeds local --reranks rerank-3-lite   # um reranker (33 pedidos)
O serviço local usa a mesma configuração do alice-avaliar (ALICE_SERVICO_TOKEN_ARQUIVO, ALICE_SERVICO_URL); a
chave da Voyage vem de VOYAGE_API_KEY (ambiente ou ~/.alice/segredos.env), ver alice.voyage.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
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
    RPM_SEM_CARTAO,
    TPM_SEM_CARTAO,
    Ritmo,
    ServicoVoyage,
    contextualizado,
    ler_chave_voyage,
    url_voyage,
)

EMBEDS_PADRAO = ("local", *MODELOS_EMBED)
RERANKS_PADRAO = ("sem", "local", *MODELOS_RERANK)
LIMITE_DA_RODADA = GRATIS_POR_MODELO // 100  # recusa rodar se um modelo for gastar mais de 1% do grátis


# ---------------------------------------------------------------- estimativa


def tokens_estimados(texto: str) -> int:
    """Por cima: 3 caracteres por token (português fica perto de 4) e 10 tokens da instrução da Voyage."""
    return math.ceil(len(texto) / 3) + 10


def estimar(semente: dict[str, Any], embeds: list[str], reranks: list[str]) -> dict[str, dict[str, int]]:
    """Tokens e pedidos que cada modelo da Voyage gasta numa rodada do zero (o cache em disco só diminui isso).

    Embedding: as lembranças num pedido, a 1ª pergunta sozinha (para medir o tempo de uma consulta) e as outras
    num pedido. Rerank: um pedido por pergunta com todas as lembranças, que serve a todos os embeddings, porque
    a nota de cada lembrança não depende das outras que vão junto.
    """
    docs = [e["texto"] for e in semente["lembrancas"]]
    passagens = [d[:TAMANHO_PASSAGEM] for d in docs]
    perguntas = [p["pergunta"] for p in semente["perguntas"]]
    out: dict[str, dict[str, int]] = {}
    for m in embeds:
        if m in PRECOS:
            out[m] = {
                "tokens": sum(map(tokens_estimados, docs)) + sum(map(tokens_estimados, perguntas)),
                "pedidos": 3,
            }
    # a Voyage cobra no rerank: tokens da pergunta x passagens + tokens das passagens
    por_pergunta = sum(map(tokens_estimados, passagens))
    for m in reranks:
        if m in PRECOS:
            out[m] = {
                "tokens": sum(len(passagens) * tokens_estimados(q) + por_pergunta for q in perguntas),
                "pedidos": len(perguntas),
            }
    return out


def texto_estimativa(est: dict[str, dict[str, int]]) -> str:
    if not est:
        return "nenhum modelo da Voyage na rodada: nada de tokens."
    linhas = ["estimativa (por cima) do que a rodada gasta na Voyage, do zero:"]
    for m, e in est.items():
        linhas.append(
            f"  {m:17s} ~{e['tokens']:>8} tokens em {e['pedidos']:>3} pedidos = "
            f"{e['tokens'] / GRATIS_POR_MODELO:.4%} dos {GRATIS_POR_MODELO // 1_000_000} milhões grátis "
            f"(pago seria US$ {e['tokens'] * PRECOS[m] / 1e6:.4f})"
        )
    pedidos = sum(e["pedidos"] for e in est.values())
    minutos = pedidos * Ritmo(RPM_SEM_CARTAO).intervalo() / 60
    linhas.append(
        f"  {pedidos} pedidos: com cartão cadastrado, uns {math.ceil(pedidos * 0.4 / 60)} min (~0,35 s cada); "
        "numa conta sem cartão "
        f"({RPM_SEM_CARTAO} pedidos por minuto), uns {math.ceil(minutos)} min. O que já está no cache não é "
        "pedido de novo."
    )
    return "\n".join(linhas)


# ---------------------------------------------------------------- cache em disco


def _h(texto: str) -> str:
    return hashlib.sha256(texto.encode("utf-8")).hexdigest()[:24]


class CacheDisco:
    """Vetores, notas e tempos já pedidos à Voyage, num JSON: rodar de novo retoma sem pedir outra vez.

    Só guarda o conjunto semente (inventado). As chaves são o modelo e o hash do texto."""

    def __init__(self, caminho: str | Path | None):
        self.caminho = Path(caminho).expanduser() if caminho else None
        self.dados: dict[str, Any] = {"versao": 1, "vetores": {}, "notas": {}, "tempos": {}}
        if self.caminho and self.caminho.exists():
            try:
                lido = json.loads(self.caminho.read_text(encoding="utf-8"))
                if lido.get("versao") == 1:
                    self.dados = lido
            except (OSError, ValueError):
                pass  # cache estragado: começa do zero, sem apagar o arquivo até o primeiro salvamento

    def secao(self, tipo: str, modelo: str) -> dict[str, Any]:
        return self.dados[tipo].setdefault(modelo, {})

    def salvar(self) -> None:
        if not self.caminho:
            return
        self.caminho.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.caminho.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.dados), encoding="utf-8")
        os.replace(tmp, self.caminho)


# ---------------------------------------------------------------- serviços medidos e com cache


class _Medidor:
    """Embrulha um serviço: cada texto vai uma vez só (e vai junto o que a rodada ainda vai precisar), o tempo
    das chamadas de verdade é anotado e, depois do primeiro erro, ele não chama mais: a combinação sai marcada
    como falha, em vez de medir a volta às palavras."""

    def __init__(self, nome: str, servico: ServicoVetorial, memoria: dict[str, Any], tempos: dict[str, Any], salvar):
        self.nome, self.servico, self.mem, self.t, self._salvar = nome, servico, memoria, tempos, salvar
        self.erro: str | None = None

    def _chamar(self, fn, *args):
        if self.erro:
            raise ErroServico(self.erro)
        t0 = time.perf_counter()
        try:
            r = fn(*args)
        except ErroServico as e:
            self.erro = f"{self.nome}: {e}"
            raise
        # o da Voyage sabe a duração do pedido sem as esperas do ritmo; o local não espera
        return r, getattr(self.servico, "ultimo_tempo", None) or (time.perf_counter() - t0)


class _Embed(_Medidor):
    def __init__(self, nome, servico, memoria, tempos, salvar, *, docs=(), perguntas=()):
        super().__init__(nome, servico, memoria, tempos, salvar)
        self.t.setdefault("consulta", [])
        self.t.setdefault("indexacao", [0, 0.0])
        self._docs, self._perguntas = list(docs), list(perguntas)

    def _chave(self, texto: str) -> str:
        # No contextualizado o vetor depende da conversa em que a mensagem veio: ela entra na chave do cache.
        conversa = (getattr(self.servico, "conversa_de", None) or {}).get(texto)
        return "d" + _h(texto if conversa is None else f"{conversa}\x00{texto}")

    def documentos(self, textos: list[str]) -> list[list[float]]:
        faltam = [t for t in dict.fromkeys([*textos, *self._docs]) if self._chave(t) not in self.mem]
        if any(self._chave(t) not in self.mem for t in textos):
            vets, s = self._chamar(self.servico.embed_documentos, faltam)
            self.mem.update({self._chave(t): v for t, v in zip(faltam, vets, strict=True)})
            self.t["indexacao"] = [self.t["indexacao"][0] + len(faltam), self.t["indexacao"][1] + s]
            self._salvar()
        return [self.mem[self._chave(t)] for t in textos]

    def consulta(self, texto: str) -> list[float]:
        if "q" + _h(texto) not in self.mem:
            v, s = self._chamar(self.servico.embed_consulta, texto)
            self.mem["q" + _h(texto)] = v
            self.t["consulta"].append(s)
            lote = getattr(self.servico, "embed_consultas", None)  # a Voyage: as outras perguntas num pedido só
            resto = [q for q in dict.fromkeys(self._perguntas) if "q" + _h(q) not in self.mem]
            if lote and resto:
                vets, _ = self._chamar(lote, resto)
                self.mem.update({"q" + _h(q): v for q, v in zip(resto, vets, strict=True)})
            self._salvar()
        return self.mem["q" + _h(texto)]


class _Rerank(_Medidor):
    def __init__(self, nome, servico, memoria, tempos, salvar, *, passagens=()):
        super().__init__(nome, servico, memoria, tempos, salvar)
        self.t.setdefault("rerank", [])
        self._passagens = list(passagens)

    def __call__(self, pergunta: str, passagens: list[str]) -> list[float]:
        hq = _h(pergunta)
        if any(f"{hq}{_h(p)}" not in self.mem for p in passagens):
            # Todas as lembranças da semente vão junto: a nota de uma não depende das outras, então este pedido
            # serve às perguntas iguais de todos os embeddings (um pedido por pergunta, não por combinação).
            pedir = [p for p in dict.fromkeys([*passagens, *self._passagens]) if f"{hq}{_h(p)}" not in self.mem]
            notas, s = self._chamar(self.servico.rerank, pergunta, pedir)
            self.mem.update({f"{hq}{_h(p)}": n for p, n in zip(pedir, notas, strict=True)})
            self.t["rerank"].append(s)
            self._salvar()
        return [self.mem[f"{hq}{_h(p)}"] for p in passagens]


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
    ouro_em_1: int | None = None
    por_categoria: dict[str, float] = field(default_factory=dict)  # MRR das positivas de cada categoria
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
    cache: CacheDisco | None = None,
    progresso=None,
) -> dict[str, Any]:
    """`embeds` e `reranks` por nome; rerank None = sem rerank. Devolve linhas, tempos e uso da Voyage.

    Só o que vem da Voyage vai para o cache em disco; o serviço local é medido de novo a cada rodada."""
    cache = cache or CacheDisco(None)
    docs = [e["texto"] for e in semente["lembrancas"]]
    perguntas = [p["pergunta"] for p in semente["perguntas"]]

    categoria = {p["id"]: p.get("categoria") for p in semente["perguntas"]}
    conversa_de = {e["texto"]: e["conversa"] for e in semente["lembrancas"] if e.get("conversa")}
    for s in embeds.values():
        if isinstance(s, ServicoVoyage) and contextualizado(s.modelo_embed or "") and conversa_de:
            s.conversa_de = conversa_de  # o contextualizado recebe juntas as mensagens da mesma conversa

    id_semente = _h(json.dumps([docs, perguntas], ensure_ascii=False))

    def guardado(tipo: str, s: ServicoVetorial, modelo: str, nome: str):
        if isinstance(s, ServicoVoyage):
            # os tempos são de cada conjunto: uma rodada com outra semente não se mistura com esta
            return cache.secao(tipo, modelo), cache.secao("tempos", f"{tipo}:{modelo}:{id_semente}"), cache.salvar
        return {}, {}, lambda: None

    med_embed = {
        n: _Embed(n, s, *guardado("vetores", s, s.modelo, n), docs=docs, perguntas=perguntas) for n, s in embeds.items()
    }
    med_rerank = {
        n: (
            _Rerank(
                n,
                s,
                *guardado("notas", s, getattr(s, "modelo_rerank", "") or n, n),
                passagens=[d[:TAMANHO_PASSAGEM] for d in docs],
            )
            if s is not None
            else None
        )
        for n, s in reranks.items()
    }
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
                linha.ouro_em_1 = sum(1 for x in pos if x.get("rank_final") == 1)
                cats: dict[str, list[float]] = {}
                for x in pos:
                    if categoria.get(x["id"]):
                        rr = 1 / x["rank_final"] if x.get("rank_final") else 0.0
                        cats.setdefault(categoria[x["id"]], []).append(rr)
                linha.por_categoria = {c: round(sum(v) / len(v), 3) for c, v in sorted(cats.items())}
                if progresso:
                    progresso(_linha_tabela(linha))
    tempos = {
        "embed": {
            n: {
                "consulta_ms": _mediana_ms(m.t["consulta"]),
                "indexacao_s": round(m.t["indexacao"][1], 2),
                "textos_indexados": m.t["indexacao"][0],
            }
            for n, m in med_embed.items()
        },
        "rerank_ms": {n: _mediana_ms(m.t["rerank"]) for n, m in med_rerank.items() if m is not None},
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
        f"{nome:34s} ouro top-K {s['ouro_no_top_k']:>2}/{s['positivas']} (em 1º {x.ouro_em_1:>2})  "
        f"cand {s['ouro_nos_candidatos']:>2}/"
        f"{s['positivas']}  MRR {s['mrr_final']:.3f} (cand {x.mrr_candidatos:.3f})  "
        f"neg vazias {s['negativas_sem_itens']:>2}/{s['negativas_e_vizinhas']}  ruído {s['ruido_no_top_k']}  "
        f"corte separa {separa}"
    )


def texto_relatorio(r: dict[str, Any]) -> str:
    linhas = ["", "recuperação (sem LLM), uma linha por embedding + rerank:"]
    linhas += ["  " + _linha_tabela(x) for x in r["linhas"]]
    cats = sorted({c for x in r["linhas"] for c in x.por_categoria})
    if cats:
        linhas += ["", "MRR das positivas por categoria:", "  " + " " * 34 + "".join(f"{c:>11}" for c in cats)]
        for x in r["linhas"]:
            if not x.erro:
                valores = "".join(
                    f"{x.por_categoria[c]:>11.3f}" if c in x.por_categoria else f"{'-':>11}" for c in cats
                )
                linhas.append(f"  {x.embed + ' + ' + x.rerank:34s}{valores}")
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
    ap.add_argument(
        "--cache",
        help="arquivo onde fica o que já veio da Voyage, para retomar (padrão: comparar-busca-cache.json na pasta "
        "da Alice, ALICE_HOME ou ~/.alice)",
    )
    ap.add_argument("--sem-cache", action="store_true", help="não lê nem grava o cache")
    ap.add_argument(
        "--sem-cartao",
        action="store_true",
        help=f"já começa no ritmo de conta sem cartão ({RPM_SEM_CARTAO} pedidos e {TPM_SEM_CARTAO} tokens por "
        "minuto); sem isso, passa a esse ritmo no primeiro 429",
    )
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
        ritmo = Ritmo()  # um só para a conta inteira: o limite da Voyage vale para todos os modelos juntos
        if a.sem_cartao:
            ritmo.limitar()

        def voyage(embed: str | None = None, rerank: str | None = None) -> ServicoVoyage:
            return ServicoVoyage(
                embed,
                modelo_rerank=rerank,
                chave=chave,
                url=url,
                dimensao=a.dimensao,
                ritmo=ritmo,
                avisar=lambda t: print(t, file=sys.stderr, flush=True),
            )

        servicos_embed: dict[str, ServicoVetorial] = {n: (local if n == "local" else voyage(embed=n)) for n in embeds}
        servicos_rerank: dict[str, ServicoVetorial | None] = {
            n: (None if n == "sem" else local if n == "local" else voyage(rerank=n)) for n in reranks
        }
    except ErroServico as e:
        print(str(e), file=sys.stderr)
        return 2

    cache = None
    if est and not a.sem_cache:
        base = os.environ.get("ALICE_HOME") or "~/.alice"
        cache = CacheDisco(a.cache or os.path.join(base, "comparar-busca-cache.json"))
        print(f"cache: {cache.caminho}")
    print()
    r = comparar(
        semente,
        servicos_embed,
        servicos_rerank,
        k=a.k,
        k_minimo=a.minimo,
        corte_rerank=a.corte,
        corte_relativo=a.corte_relativo,
        cache=cache,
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
