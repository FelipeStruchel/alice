"""alice-avaliar-grafo: a etapa 3 (só o log) contra log + grafo, nas perguntas de tempo.

Roda num banco SQLite temporário e num grupo próprio do grafo (alice-avaliacao-...), que é apagado no fim:
a sua memória e o seu grafo de verdade não são tocados. Mede, para cada pergunta de `avaliacao/temporal.json`:
  - estado atual: os termos certos na resposta, sem dar o valor antigo como atual;
  - histórico: os termos da sequência na resposta;
  - negativa e vizinha: "Não consta".
E da extração: chamadas, tokens, custo real (pelo que o provedor contou) e a taxa de respostas com esquema
válido, que é um dos critérios para escolher o modelo definitivo.

Uso no PC (Neo4j e serviço da GPU no ar; a síntese usa o claude-cli, como na etapa 3):
    ALICE_GRAFO_PROVEDOR=gemini ALICE_GRAFO_CHAVE_ARQUIVO=~/.alice/gemini.key \\
      alice-avaliar-grafo --modelo-sintese haiku             # só mostra a estimativa e para
    ... alice-avaliar-grafo --modelo-sintese haiku --sim-gastar --limite-usd 1 --saida grafo-gemini.json
--reavaliar refaz só a nota de um JSON salvo, sem chamar modelo.
Sai com 0 se o grafo empatou ou melhorou sobre a etapa 3 e bateu as metas, 1 se não, 2 se não rodou,
3 se faltou o --sim-gastar, 4 se a extração não cobriu todas as janelas (aí não há veredito).
"""

from __future__ import annotations

import argparse
import json
import re
import secrets
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from ..avaliacao import tem_termos
from ..busca import Busca
from ..llm import ProvedorLLM
from ..llm.falso import ProvedorFalso
from ..memoria import Memoria
from ..sintese import Sintetizador, diz_nao_consta, sem_acento
from ..sqlite_repo import RepositorioSQLite
from ..vetorial import ErroServico, ServicoFalso, ServicoVetorial, criar_servico
from .consulta import SintetizadorComGrafo, validade
from .custo import Limites

SEMENTE_TEMPO = Path(__file__).resolve().parents[3] / "avaliacao" / "temporal.json"
TIPOS = ("estado_atual", "historico", "negativa", "vizinha")
_MUDANCA = re.compile(
    r"\b(antes|antig|mudou|mudanca|mudad|trocou|troca|deixou|era |eram |anterior|ate |saiu|vendeu|parou|subiu|"
    r"aumentou|aumento|reduziu|baixou|passou de|passou a|upgrade|migrou|em vez de|no lugar de|substitu)"
)


def carregar(caminho: str | Path = SEMENTE_TEMPO) -> dict[str, Any]:
    with open(caminho, encoding="utf-8") as f:
        dados = json.load(f)
    ids = {e["id"] for e in dados["lembrancas"]}
    for p in dados["perguntas"]:
        if p["tipo"] not in TIPOS:
            raise ValueError(f"{p['id']}: tipo inválido {p['tipo']!r}")
        if p["tipo"] in ("estado_atual", "historico") and (not p.get("termos") or not set(p.get("fontes", [])) <= ids):
            raise ValueError(f"{p['id']}: precisa de termos e de fontes que existam")
    return dados


def motivo_do_erro(p: dict[str, Any], resposta: str, nao_consta: bool) -> str | None:
    """None se a resposta está certa; senão, por que está errada (para ler o JSON sem adivinhar)."""
    if p["tipo"] in ("negativa", "vizinha"):
        return None if nao_consta else "devia dizer Não consta"
    if nao_consta:
        return "disse Não consta"
    r = sem_acento(resposta)
    faltam = [t for t in p["termos"] if not tem_termos(resposta, [t])]
    if faltam:
        return "faltou: " + ", ".join(faltam)
    # Valor antigo dado como atual: aparece sem nenhuma palavra de mudança por perto.
    velhos = [x for x in p.get("proibidos", []) if x in r]
    if p["tipo"] == "estado_atual" and velhos and not _MUDANCA.search(r):
        return "deu como atual o valor antigo: " + ", ".join(velhos)
    return None


def certo(p: dict[str, Any], resposta: str, nao_consta: bool) -> bool:
    return motivo_do_erro(p, resposta, nao_consta) is None


def sintese_falsa() -> ProvedorFalso:
    """Síntese determinística, só para testar o encadeamento sem modelo (CI). Não mede qualidade: responde
    com o fato do grafo que ainda vale e mais divide palavras com a pergunta, senão com a lembrança que mais
    divide, senão "Não consta"."""

    def responder(prompt: str, _sistema: str) -> str:
        pergunta = set(re.findall(r"\w{4,}", sem_acento(prompt.rpartition("Pergunta:")[2])))
        melhor, nota = "", 0
        for n, val, texto in re.findall(r"^\[(\d+)\] \(([^)]*)\) (.*)$", prompt, flags=re.M):
            comum = len(pergunta & set(re.findall(r"\w{4,}", sem_acento(texto))))
            bonus = 0.5 if val.startswith("vale desde") else 0.0
            if comum and comum + bonus > nota:
                melhor, nota = f"{texto} [{n}]", comum + bonus
        return melhor if nota >= 2 else "Não consta"

    return ProvedorFalso(responder)


def avaliar(
    semente: dict[str, Any],
    servico: ServicoVetorial,
    sintese: ProvedorLLM,
    *,
    pasta: str | Path,
    provedor: str | None = None,
    modelo: str | None = None,
    sim_gastar: bool = False,
    env: dict[str, str] | None = None,
    driver: Any = None,
    cliente: Any = None,
    limites: Limites | None = None,
    progresso=None,
) -> dict[str, Any]:
    from .alice_grafo import GrafoAlice

    say = progresso or (lambda _t: None)
    repo = RepositorioSQLite(Path(pasta) / "avaliacao-grafo.db")
    grafo = None
    try:
        mem = Memoria(repo)
        para_ep = {
            e["id"]: mem.registrar(
                e["texto"],
                origem="avaliacao",
                escopo="pessoal",
                autor="usuario",
                ocorreu_em=datetime.fromisoformat(e["em"]),
            ).id
            for e in semente["lembrancas"]
        }
        busca = Busca(repo, servico, pausa_apos_falha=0.0)
        busca.indexar_pendentes(limite=None)
        grupo = "alice-avaliacao-" + secrets.token_hex(4)
        grafo = GrafoAlice(
            repo, servico, provedor=provedor, modelo=modelo, env=env, grupo=grupo, cliente=cliente, driver=driver
        )
        est = grafo.estimar()
        say("estimativa da extração: " + est.resumo())
        if grafo.gasta_dinheiro and not sim_gastar:
            return {"parou": "falta --sim-gastar", "estimativa": est.resumo()}
        t0 = time.time()
        rel = grafo.derivar(fechar_abertas=True)
        say(f"grafo: {rel.resumo()} em {time.time() - t0:.0f}s")
        contagem = grafo.contar()
        extracao = {
            "modelo": grafo.modelo,
            "chamadas": rel.chamadas,
            "usd": round(rel.gasto_usd, 5),
            "esquema_valido": rel.esquema_valido,
            "novas_tentativas": rel.novas_tentativas,
            "ultimo_erro_passageiro": grafo.trava.ultimo_erro_passageiro,
            "parou_por": rel.parou_por,
            "janelas": rel.janelas,
            "janelas_total": rel.janelas + rel.aguardando,
            "grafo": contagem,
        }
        if not rel.completa:
            # Com o grafo pela metade, comparar com a etapa 3 diria pouco ou o contrário da verdade: sem veredito.
            return {"incompleta": True, "extracao": extracao}
        linhas: list[dict[str, Any]] = []
        ids_semente = {v: k for k, v in para_ep.items()}  # no JSON, "d18" em vez do hash do episódio
        for p in semente["perguntas"]:
            ouro = {para_ep[f] for f in p.get("fontes", [])}
            a = Sintetizador(busca, sintese).responder(p["pergunta"])
            sb = SintetizadorComGrafo(busca, sintese, grafo)
            b = sb.responder(p["pergunta"])
            linha = {
                "id": p["id"],
                "tipo": p["tipo"],
                "pergunta": p["pergunta"],
                "rota": sb.ultima_rota,
                "fatos_do_grafo": len(sb.ultimos_fatos),
                "fatos_vigentes": sum(1 for f in sb.ultimos_fatos if f.vigente),
                "ouro_nos_fatos": bool(ouro & {e for f in sb.ultimos_fatos for e in f.episodio_ids}),
                "fatos": [
                    {
                        "fato": f.fato,
                        "validade": validade(f),
                        "vigente": f.vigente,
                        "inicio_pela_fonte": f.inicio_pela_fonte,
                        "fontes": [ids_semente.get(e, e) for e in f.episodio_ids],
                    }
                    for f in sb.ultimos_fatos
                ],
                "lembrancas": [ids_semente.get(it["episodio_id"], it["episodio_id"]) for it in a.itens],
                "etapa3": _condicao(p, a),
                "grafo": {**_condicao(p, b), "modo": b.cobertura.modo},
            }
            linhas.append(linha)
            say(_linha_tabela(linha))
        return {
            "resumo": resumir(linhas, semente.get("metas", {})),
            "extracao": extracao,
            "sintese": custo_da_sintese(linhas),
            "perguntas": linhas,
        }
    finally:
        if grafo is not None:
            try:
                grafo.limpar()  # o grupo da avaliação sai do banco do grafo
            finally:
                grafo.fechar()
        repo.fechar()


def _condicao(p: dict[str, Any], r: Any) -> dict[str, Any]:
    motivo = motivo_do_erro(p, r.texto, r.nao_consta)
    return {"resposta": r.texto, "certo": motivo is None, "motivo": motivo, "uso": r.uso}


def custo_da_sintese(linhas: list[dict[str, Any]]) -> dict[str, Any]:
    """Soma o que o provedor da síntese contou (claude-cli: tokens e custo equivalente, não cobrado no plano)."""
    out: dict[str, Any] = {}
    for cond in ("etapa3", "grafo"):
        usos = [x[cond]["uso"] for x in linhas if x[cond].get("uso")]
        out[cond] = {
            "chamadas": len(usos),
            "tokens_entrada": sum(u.get("tokens_entrada", 0) for u in usos),
            "tokens_saida": sum(u.get("tokens_saida", 0) for u in usos),
            "usd_equivalente": round(sum(u.get("usd_equivalente", 0.0) for u in usos), 5),
            "cobrado": any(u.get("cobrado") for u in usos),
        }
    return out


def reavaliar(salvo: dict[str, Any], semente: dict[str, Any]) -> dict[str, Any]:
    """Refaz a nota das respostas já guardadas num JSON, com as regras de agora. Não chama modelo nenhum."""
    por_id = {p["id"]: p for p in semente["perguntas"]}
    linhas = []
    for x in salvo["perguntas"]:
        p = por_id[x["id"]]
        for cond in ("etapa3", "grafo"):
            resp = x[cond]["resposta"]
            motivo = motivo_do_erro(p, resp, diz_nao_consta(resp))
            x[cond]["certo"], x[cond]["motivo"] = motivo is None, motivo
        linhas.append(x)
    return {**salvo, "resumo": resumir(linhas, semente.get("metas", {})), "perguntas": linhas}


def resumir(linhas: list[dict[str, Any]], metas: dict[str, float]) -> dict[str, Any]:
    def taxa(cond: str, tipos: tuple[str, ...]) -> float | None:
        xs = [x for x in linhas if x["tipo"] in tipos]
        return round(sum(1 for x in xs if x[cond]["certo"]) / len(xs), 3) if xs else None

    s: dict[str, Any] = {}
    for cond in ("etapa3", "grafo"):
        s[cond] = {
            "estado_atual": taxa(cond, ("estado_atual",)),
            "historico": taxa(cond, ("historico",)),
            "negativas": taxa(cond, ("negativa", "vizinha")),
        }
    g, a = s["grafo"], s["etapa3"]
    s["metas"] = {k: metas.get(k, v) for k, v in {"estado_atual": 0.85, "historico": 0.75, "negativas": 0.9}.items()}
    s["grafo_empata_ou_melhora"] = all((g[k] or 0) >= (a[k] or 0) for k in ("estado_atual", "historico", "negativas"))
    s["grafo_bate_metas"] = all((g[k] or 0) >= s["metas"][k] for k in s["metas"])
    return s


def _linha_tabela(x: dict[str, Any]) -> str:
    def m(c: str) -> str:
        return "SIM" if x[c]["certo"] else "NÃO"

    resp = x["grafo"]["resposta"].replace("\n", " ")
    motivos = "; ".join(f"{c}: {x[c]['motivo']}" for c in ("etapa3", "grafo") if x[c].get("motivo"))
    return (
        f"{x['id']:4s} {x['tipo']:12s} rota={x['rota']:12s} etapa3={m('etapa3'):3s} grafo={m('grafo'):3s} "
        f"fatos={x['fatos_do_grafo']} (vigentes {x['fatos_vigentes']}) | {resp[:80]}"
        + (f"\n     por quê: {motivos}" if motivos else "")
    )


def texto_resumo(r: dict[str, Any]) -> str:
    s, e = r.get("resumo", {}), r["extracao"]

    def pct(v: float | None) -> str:
        return "-" if v is None else f"{v:.0%}"

    def extracao() -> str:
        t = (
            f"extração: {e['modelo']}, {e['janelas']} de {e['janelas_total']} janelas, {e['chamadas']} chamadas, "
            f"US$ {e['usd']:.4f}, esquema válido {pct(e['esquema_valido'])}"
        )
        if e.get("novas_tentativas"):
            t += f", {e['novas_tentativas']} novas tentativas por erro passageiro"
        return t + (f", parou: {e['parou_por']}" if e["parou_por"] else "")

    if r.get("incompleta"):
        linhas = [
            extracao(),
            f"último erro passageiro: {e['ultimo_erro_passageiro']}" if e.get("ultimo_erro_passageiro") else "",
            f"SEM VEREDITO: a extração cobriu {e['janelas']} de {e['janelas_total']} janelas, então a comparação com "
            "a etapa 3 não foi feita. Rode de novo (o provedor pode estar sobrecarregado) ou troque de modelo.",
        ]
        return "\n".join(x for x in linhas if x)

    linhas = [
        f"{'':14s}{'etapa 3':>10s}{'com grafo':>12s}{'meta':>8s}",
        *(
            f"{k:14s}{pct(s['etapa3'][k]):>10s}{pct(s['grafo'][k]):>12s}{pct(s['metas'][k]):>8s}"
            for k in ("estado_atual", "historico", "negativas")
        ),
        extracao() + f", grafo {e['grafo']}",
        *(
            [
                "síntese (claude-cli, custo equivalente, não cobrado no plano): "
                + ", ".join(
                    f"{c} {v['chamadas']} chamadas US$ {v['usd_equivalente']:.4f}" for c, v in r["sintese"].items()
                )
            ]
            if r.get("sintese")
            else []
        ),
        "veredito: grafo "
        + ("empata ou melhora" if s["grafo_empata_ou_melhora"] else "PIORA em algum tipo")
        + (" e bate as metas" if s["grafo_bate_metas"] else " e NÃO bate as metas"),
    ]
    return "\n".join(linhas)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="alice-avaliar-grafo", description=__doc__.split("\n\n")[0])
    ap.add_argument("--semente", default=str(SEMENTE_TEMPO))
    ap.add_argument("--provedor", help="openai | gemini | deepseek | falso (padrão: ALICE_GRAFO_PROVEDOR ou falso)")
    ap.add_argument("--modelo", help="modelo de extração")
    ap.add_argument("--modelo-sintese", help="modelo da síntese no claude-cli, por exemplo haiku")
    ap.add_argument("--sintese-falsa", action="store_true", help="síntese determinística (testa o encadeamento)")
    ap.add_argument("--servico-falso", action="store_true", help="vetores de mentira (sem GPU)")
    ap.add_argument("--sim-gastar", action="store_true", help="confirma o gasto com um provedor que cobra")
    ap.add_argument(
        "--limite-usd", type=float, help="trava desta avaliação, por execução e em 24 h (padrão: a de ALICE_GRAFO_*)"
    )
    ap.add_argument("--saida", help="grava o resultado completo em JSON")
    ap.add_argument("--reavaliar", metavar="JSON", help="refaz só a nota de um resultado salvo, sem chamar modelo")
    a = ap.parse_args(argv)
    if a.reavaliar:
        with open(a.reavaliar, encoding="utf-8") as f:
            r = reavaliar(json.load(f), carregar(a.semente))
        for x in r["perguntas"]:
            print(_linha_tabela(x))
        print()
        print(texto_resumo(r))
        if a.saida:
            with open(a.saida, "w", encoding="utf-8") as f:
                json.dump(r, f, ensure_ascii=False, indent=2, default=str)
        return 0 if r["resumo"]["grafo_empata_ou_melhora"] and r["resumo"]["grafo_bate_metas"] else 1

    import os

    os.environ.setdefault("ALICE_GRAFO", "neo4j")
    from .alice_grafo import ErroConfig
    from .custo import SemPreco
    from .provedores import ErroProvedor

    semente = carregar(a.semente)
    try:
        servico = ServicoFalso(dim=1024) if a.servico_falso else criar_servico()
        if servico is None:
            print("defina ALICE_SERVICO_TOKEN_ARQUIVO (serviço de embedding) ou use --servico-falso", file=sys.stderr)
            return 2
        if not a.servico_falso and not servico.saude():
            print("o serviço de embedding não respondeu ao /saude", file=sys.stderr)
            return 2
        if a.sintese_falsa:
            sintese: ProvedorLLM = sintese_falsa()
        else:
            from ..llm import criar_provedor_sintese

            sintese = criar_provedor_sintese(modelo=a.modelo_sintese)
        with tempfile.TemporaryDirectory(prefix="alice-avaliacao-grafo-") as pasta:
            r = avaliar(
                semente,
                servico,
                sintese,
                pasta=pasta,
                provedor=a.provedor,
                modelo=a.modelo,
                sim_gastar=a.sim_gastar,
                limites=Limites(
                    usd_execucao=a.limite_usd, usd_dia=a.limite_usd, usd_mes=max(a.limite_usd, Limites.usd_mes)
                )
                if a.limite_usd
                else None,
                progresso=lambda t: print(t, flush=True),
            )
    except (ErroConfig, ErroProvedor, SemPreco, ErroServico) as e:
        print(str(e), file=sys.stderr)
        return 2
    if "parou" in r:
        print("este provedor cobra por token; rode de novo com --sim-gastar para seguir", file=sys.stderr)
        return 3
    print()
    print(texto_resumo(r))
    if a.saida:
        with open(a.saida, "w", encoding="utf-8") as f:
            json.dump(r, f, ensure_ascii=False, indent=2, default=str)
    if r.get("incompleta"):
        return 4
    return 0 if r["resumo"]["grafo_empata_ou_melhora"] and r["resumo"]["grafo_bate_metas"] else 1


if __name__ == "__main__":
    sys.exit(main())
