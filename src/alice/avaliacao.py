"""Avaliação da busca por significado com o conjunto semente (`avaliacao/semente.json`).

Roda num banco temporário (nunca toca a sua memória de verdade): grava as lembranças inventadas,
calcula os vetores pelo serviço, e para cada pergunta mede
  - recuperação (sem LLM): em que posição a lembrança certa caiu entre os candidatos e no top-K;
  - ponta a ponta (com LLM): positiva certa = todos os termos na resposta; negativa e vizinha
    certas = "Não consta"; fonte certa = citou uma das lembranças do gabarito;
  - ruído (sem LLM): lembranças marcadas `ruido` (saudações e perguntas antigas à Alice, que ficam no log)
    nunca podem chegar ao top-K. Uma pergunta antiga é a vizinha mais parecida da pergunta nova.
Metas herdadas de um projeto anterior: positivas >= 85%, negativas "Não consta" >= 90%; e ruído no top-K = 0.
O resumo também diz até onde dá para subir o corte relativo do rerank (ALICE_CORTE_RELATIVO) sem perder
nenhuma lembrança certa, e quantos itens fracos das negativas esse corte tiraria.

Uso no PC (com o serviço da GPU no ar):
    ALICE_SERVICO_TOKEN_ARQUIVO=~/caminho/do/token alice-avaliar --modelo haiku
(o serviço é procurado em http://127.0.0.1:8765; ALICE_SERVICO_URL muda isso)
Opções úteis: --sem-llm (só recuperação, sem gastar plano), --sem-vetor (linha de base só por
palavras), --corte-relativo 0.1 (testa o corte relativo), --saida resultado.json. Sai com código 0 se
bateu as metas, 1 se não, 2 se não rodou (com --sem-llm, só a meta de ruído conta).
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

from .busca import Busca
from .llm import ProvedorLLM
from .memoria import Memoria
from .sintese import Sintetizador, diz_nao_consta, sem_acento
from .sqlite_repo import RepositorioSQLite
from .vetorial import ErroServico, ServicoFalso, ServicoVetorial, criar_servico, ler_config

SEMENTE_PADRAO = Path(__file__).resolve().parents[2] / "avaliacao" / "semente.json"


def carregar_semente(caminho: str | Path = SEMENTE_PADRAO) -> dict[str, Any]:
    with open(caminho, encoding="utf-8") as f:
        dados = json.load(f)
    ids = {e["id"] for e in dados["lembrancas"] if not e.get("ruido")}
    for p in dados["perguntas"]:
        if p["tipo"] not in ("positiva", "negativa", "vizinha"):
            raise ValueError(f"{p['id']}: tipo inválido {p['tipo']!r}")
        if p["tipo"] == "positiva" and (not p.get("termos") or not set(p.get("fontes", [])) <= ids):
            raise ValueError(f"{p['id']}: positiva precisa de termos e de fontes que existam")
    return dados


def tem_termos(resposta: str, termos: list[str]) -> bool:
    r = sem_acento(resposta)
    return all(any(sem_acento(alt) in r for alt in t.split("|")) for t in termos)


@dataclass
class Resultado:
    perguntas: list[dict[str, Any]] = field(default_factory=list)
    resumo: dict[str, Any] = field(default_factory=dict)


def avaliar(
    semente: dict[str, Any],
    servico: ServicoVetorial | None,
    llm: ProvedorLLM | None,
    *,
    pasta: str | Path,
    k: int = 6,
    k_minimo: int = 3,
    corte_rerank: float = 0.02,
    corte_relativo: float = 0.0,
    progresso=None,
) -> Resultado:
    Path(pasta).mkdir(parents=True, exist_ok=True)
    repo = RepositorioSQLite(Path(pasta) / "avaliacao.db")
    try:
        mem = Memoria(repo)
        para_ep: dict[str, str] = {}
        ruido: set[str] = set()
        for e in semente["lembrancas"]:
            r = mem.registrar(
                e["texto"],
                origem="avaliacao",
                escopo="pessoal",
                autor="usuario",
                ocorreu_em=datetime.fromisoformat(e["em"]),
            )
            para_ep[e["id"]] = r.id
            if e.get("ruido"):
                ruido.add(r.id)
        busca = Busca(
            repo,
            servico,
            k_final=k,
            k_minimo=k_minimo,
            corte_rerank=corte_rerank,
            corte_relativo=corte_relativo,
            pausa_apos_falha=0.0,
        )
        if servico is not None:
            t0 = time.time()
            feitos = busca.indexar_pendentes(limite=None)
            if feitos < len(para_ep):
                raise ErroServico(f"só {feitos} de {len(para_ep)} lembranças ganharam vetor; o serviço está no ar?")
            if progresso:
                progresso(f"vetores: {feitos} lembranças em {time.time() - t0:.1f}s")
        sint = Sintetizador(busca, llm, k=k) if llm is not None else None
        res = Resultado()
        for p in semente["perguntas"]:
            ouro = {para_ep[f] for f in p.get("fontes", [])}
            t0 = time.time()
            b = busca.buscar(p["pergunta"], limite=k)
            t_busca = time.time() - t0
            finais = [it["episodio_id"] for it in b.itens]
            linha: dict[str, Any] = {
                "id": p["id"],
                "tipo": p["tipo"],
                "pergunta": p["pergunta"],
                "modo": b.cobertura.modo,
                "itens_finais": len(finais),
                "ruido_no_top_k": sum(1 for i in finais if i in ruido),
                "segundos_busca": round(t_busca, 3),
            }
            if b.notas_rerank:  # para calibrar o corte com dado real
                linha["notas_top"] = [round(n, 4) for n in sorted(b.notas_rerank.values(), reverse=True)[:3]]
                topo = max(b.notas_rerank.values())
                if ouro:
                    linha["nota_ouro"] = round(max((b.notas_rerank.get(i, 0.0) for i in ouro), default=0.0), 4)
                    if topo > 0 and any(i in b.notas_rerank for i in ouro):
                        linha["razao_ouro"] = round(linha["nota_ouro"] / topo, 4)
                else:  # razões do 2º e 3º colocados de uma negativa: o que um corte relativo tiraria
                    linha["razoes_extras"] = [
                        round(n / topo, 4) if topo > 0 else 0.0
                        for n in sorted(b.notas_rerank.values(), reverse=True)[1:k_minimo]
                    ]
            if ouro:
                linha["rank_candidatos"] = next((n for n, i in enumerate(b.candidatos, 1) if i in ouro), None)
                linha["rank_final"] = next((n for n, i in enumerate(finais, 1) if i in ouro), None)
            if sint is not None:
                t0 = time.time()
                resp = sint.responder(p["pergunta"], busca_feita=b)
                linha["resposta"] = resp.texto
                linha["segundos_resposta"] = round(time.time() - t0, 2)
                if p["tipo"] == "positiva":
                    linha["certo"] = tem_termos(resp.texto, p["termos"]) and not resp.nao_consta
                    linha["fonte_certa"] = bool(ouro & set(resp.fontes))
                else:
                    linha["certo"] = diz_nao_consta(resp.texto)
            res.perguntas.append(linha)
            if progresso:
                progresso(_linha_tabela(linha))
        res.resumo = resumir(res.perguntas, semente.get("metas", {}), com_llm=sint is not None)
        return res
    finally:
        repo.fechar()


def resumir(linhas: list[dict[str, Any]], metas: dict[str, float], *, com_llm: bool) -> dict[str, Any]:
    pos = [x for x in linhas if x["tipo"] == "positiva"]
    neg = [x for x in linhas if x["tipo"] != "positiva"]
    s: dict[str, Any] = {
        "positivas": len(pos),
        "negativas_e_vizinhas": len(neg),
        "ouro_no_top_k": sum(1 for x in pos if x.get("rank_final")),
        "ouro_nos_candidatos": sum(1 for x in pos if x.get("rank_candidatos")),
        "mrr_final": round(sum(1 / x["rank_final"] for x in pos if x.get("rank_final")) / max(1, len(pos)), 3),
        "negativas_sem_itens": sum(1 for x in neg if x["itens_finais"] == 0),
        "ruido_no_top_k": sum(1 for x in linhas if x.get("ruido_no_top_k")),
        "meta_ruido_no_top_k": metas.get("ruido_no_top_k", 0),
        "modos": sorted({x["modo"] for x in linhas}),
    }
    s["bateu_meta_ruido"] = s["ruido_no_top_k"] <= s["meta_ruido_no_top_k"]
    razoes = [x["razao_ouro"] for x in pos if "razao_ouro" in x]
    if razoes:
        # o maior corte relativo que não tira nenhuma lembrança certa, e quantos itens fracos de negativa ele tira
        seguro = min(razoes)
        s["corte_relativo_seguro"] = seguro
        s["extras_de_negativa_que_ele_tira"] = sum(1 for x in neg for r in x.get("razoes_extras", []) if r < seguro)
        s["extras_de_negativa"] = sum(len(x.get("razoes_extras", [])) for x in neg)
    notas_ouro = [x["nota_ouro"] for x in pos if "nota_ouro" in x]
    topo_neg = [x["notas_top"][0] for x in neg if x.get("notas_top")]
    if notas_ouro and topo_neg:
        # Um corte só separa bem se a pior nota de lembrança certa ficar acima da melhor nota das negativas.
        s["menor_nota_ouro"] = min(notas_ouro)
        s["maior_nota_negativa"] = max(topo_neg)
    if com_llm:
        tp = sum(1 for x in pos if x.get("certo")) / max(1, len(pos))
        tn = sum(1 for x in neg if x.get("certo")) / max(1, len(neg))
        s.update(
            {
                "positivas_certas": round(tp, 3),
                "negativas_certas": round(tn, 3),
                "fonte_certa": round(sum(1 for x in pos if x.get("fonte_certa")) / max(1, len(pos)), 3),
                "meta_positivas": metas.get("positivas", 0.85),
                "meta_negativas": metas.get("negativas", 0.90),
            }
        )
        s["bateu_metas"] = tp >= s["meta_positivas"] and tn >= s["meta_negativas"] and s["bateu_meta_ruido"]
    return s


def _linha_tabela(x: dict[str, Any]) -> str:
    certo = {True: "SIM", False: "NÃO"}.get(x.get("certo"), "-")
    rank = f"{x.get('rank_candidatos') or '-'}->{x.get('rank_final') or '-'}" if "rank_final" in x else "-"
    resp = (x.get("resposta") or "").replace("\n", " ")
    notas = ""
    if "notas_top" in x:
        notas = " rerank top=" + ",".join(f"{n:.3f}" for n in x["notas_top"])
        if "nota_ouro" in x:
            notas += f" ouro={x['nota_ouro']:.3f}"
    return (
        f"{x['id']:4s} {x['tipo']:8s} certo={certo:3s} ouro(cand->final)={rank:7s} itens={x['itens_finais']}"
        f"{' RUÍDO=' + str(x['ruido_no_top_k']) if x.get('ruido_no_top_k') else ''}{notas} | {resp[:90]}"
    )


def _texto_resumo(s: dict[str, Any]) -> str:
    linhas = [
        f"modo da busca: {', '.join(s['modos'])}",
        f"recuperação: ouro no top-K em {s['ouro_no_top_k']}/{s['positivas']} positivas "
        f"(nos candidatos: {s['ouro_nos_candidatos']}), MRR {s['mrr_final']}; "
        f"negativas/vizinhas sem nenhum item: {s['negativas_sem_itens']}/{s['negativas_e_vizinhas']}",
        f"ruído (saudações e perguntas antigas) no top-K: em {s['ruido_no_top_k']} perguntas "
        f"(meta {s['meta_ruido_no_top_k']}) -> {'ok' if s['bateu_meta_ruido'] else 'FALHOU'}",
    ]
    if "corte_relativo_seguro" in s:
        linhas.append(
            f"corte relativo: até {s['corte_relativo_seguro']:.4f} da nota do 1º não perde lembrança certa; "
            f"nesse valor tiraria {s['extras_de_negativa_que_ele_tira']} de {s['extras_de_negativa']} itens "
            "fracos das negativas (ALICE_CORTE_RELATIVO liga)"
        )
    if "menor_nota_ouro" in s:
        separa = s["menor_nota_ouro"] > s["maior_nota_negativa"]
        linhas.append(
            f"notas do rerank: pior lembrança certa {s['menor_nota_ouro']:.4f}, melhor item de negativa "
            f"{s['maior_nota_negativa']:.4f} -> "
            + (
                "um corte entre as duas separaria tudo"
                if separa
                else "nenhum corte fixo separa; quem decide é a síntese"
            )
        )
    if "positivas_certas" in s:
        linhas.append(
            f"ponta a ponta: positivas {s['positivas_certas']:.0%} (meta {s['meta_positivas']:.0%}), "
            f"negativas 'Não consta' {s['negativas_certas']:.0%} (meta {s['meta_negativas']:.0%}), "
            f"fonte certa {s['fonte_certa']:.0%} -> {'BATEU AS METAS' if s['bateu_metas'] else 'NÃO bateu as metas'}"
        )
    return "\n".join(linhas)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="alice-avaliar", description=__doc__.split("\n\n")[0])
    ap.add_argument("--semente", default=str(SEMENTE_PADRAO))
    ap.add_argument("--sem-llm", action="store_true", help="só recuperação, sem chamar modelo")
    ap.add_argument("--sem-vetor", action="store_true", help="linha de base: só palavras")
    ap.add_argument("--servico-falso", action="store_true", help="vetores de mentira (testar sem GPU)")
    ap.add_argument("--modelo", default=None, help="modelo da síntese no claude-cli, por exemplo haiku")
    ap.add_argument("-k", type=int, default=6, help="lembranças que chegam à síntese")
    ap.add_argument(
        "--corte", type=float, default=0.02, help="nota mínima do rerank para passar do mínimo de itens (0 desliga)"
    )
    ap.add_argument("--minimo", type=int, default=3, help="itens que sempre chegam à síntese, se houver candidatos")
    ap.add_argument(
        "--corte-relativo",
        type=float,
        default=0.0,
        help="fração da nota do 1º que o 2º e o 3º precisam ter para passar (0 desliga, o 1º sempre passa)",
    )
    ap.add_argument("--saida", help="grava o resultado completo em JSON")
    a = ap.parse_args(argv)

    semente = carregar_semente(a.semente)
    try:
        if a.sem_vetor:
            servico = None
        elif a.servico_falso:
            servico = ServicoFalso()
        else:
            servico = criar_servico()
            if servico is None:
                print(
                    "serviço de vetor não configurado: defina ALICE_SERVICO_TOKEN_ARQUIVO (e ALICE_SERVICO_URL "
                    "se não for http://127.0.0.1:8765), ou use --sem-vetor para a linha de base só por palavras.",
                    file=sys.stderr,
                )
                return 2
            if not servico.saude():
                print(
                    f"o serviço em {ler_config().url} não respondeu ao /saude (está no ar? token certo?)",
                    file=sys.stderr,
                )
                return 2
        llm = None
        if not a.sem_llm:
            from .llm import criar_provedor_sintese

            llm = criar_provedor_sintese(modelo=a.modelo)
        with tempfile.TemporaryDirectory(prefix="alice-avaliacao-") as pasta:
            res = avaliar(
                semente,
                servico,
                llm,
                pasta=pasta,
                k=a.k,
                k_minimo=a.minimo,
                corte_rerank=a.corte,
                corte_relativo=a.corte_relativo,
                progresso=lambda t: print(t, flush=True),
            )
    except ErroServico as e:
        print(f"serviço de vetor: {e}", file=sys.stderr)
        return 2
    print()
    print(_texto_resumo(res.resumo))
    if a.saida:
        with open(a.saida, "w", encoding="utf-8") as f:
            json.dump({"resumo": res.resumo, "perguntas": res.perguntas}, f, ensure_ascii=False, indent=2)
    if a.sem_llm:
        return 0 if res.resumo["bateu_meta_ruido"] else 1
    return 0 if res.resumo.get("bateu_metas") else 1


if __name__ == "__main__":
    sys.exit(main())
