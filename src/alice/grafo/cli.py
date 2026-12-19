"""alice-grafo: deriva o grafo a partir do log, estima o custo, esquece, reconstrói e mostra o estado.

Exemplos (no PC, com o Neo4j e o serviço de embedding no ar):
    alice-grafo estimar                         # quanto custaria derivar o que está pendente (não gasta)
    alice-grafo derivar --sim-gastar            # deriva as janelas fechadas, dentro da trava de custo
    alice-grafo status                          # janelas, episódios, fatos e gasto das últimas 24 horas
    alice-grafo buscar "onde fica a dentista agora"
    alice-grafo reconstruir --sim-gastar        # apaga o grafo e deriva tudo de novo a partir do log

Com um provedor que cobra (ALICE_GRAFO_PROVEDOR=openai, gemini ou deepseek), derivar e reconstruir mostram
a estimativa e só seguem com --sim-gastar. A trava (ALICE_GRAFO_LIMITE_USD, padrão US$ 0,50 por execução, e
ALICE_GRAFO_LIMITE_DIA_USD, padrão US$ 1,00 em 24 horas) vale de qualquer jeito.
Sai com 0 se deu certo, 1 se parou no meio (trava ou erro), 2 se não rodou, 3 se faltou o --sim-gastar.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from ..sqlite_repo import RepositorioSQLite
from ..vetorial import ErroServico, ServicoFalso, criar_servico


def _banco() -> Path:
    if os.environ.get("ALICE_DB"):
        return Path(os.environ["ALICE_DB"]).expanduser()
    return Path(os.environ.get("ALICE_HOME", "~/.alice")).expanduser() / "memoria.db"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="alice-grafo", description=__doc__.split("\n\n")[0])
    ap.add_argument("--provedor", help="openai | gemini | deepseek | falso (padrão: ALICE_GRAFO_PROVEDOR ou falso)")
    ap.add_argument("--modelo", help="modelo de extração (padrão: o do provedor)")
    ap.add_argument("--servico-falso", action="store_true", help="vetores de mentira (só para testar sem GPU)")
    sub = ap.add_subparsers(dest="comando", required=True)
    sub.add_parser("estimar", help="custo estimado do que está pendente, sem chamar modelo")
    d = sub.add_parser("derivar", help="manda as janelas fechadas ao grafo")
    d.add_argument("--max-janelas", type=int)
    d.add_argument("--fechar-abertas", action="store_true", help="inclui conversas ainda em andamento")
    d.add_argument("--sim-gastar", action="store_true", help="confirma o gasto com um provedor que cobra")
    r = sub.add_parser("reconstruir", help="apaga o grafo e deriva tudo de novo do log")
    r.add_argument("--max-janelas", type=int)
    r.add_argument("--sim-gastar", action="store_true")
    sub.add_parser("esquecer", help="tira do grafo o que já foi esquecido no log")
    sub.add_parser("status", help="o que está no grafo e quanto foi gasto")
    b = sub.add_parser("buscar", help="fatos do grafo para uma pergunta, com validade e fontes")
    b.add_argument("pergunta")
    b.add_argument("-n", type=int, default=8)
    a = ap.parse_args(argv)

    from .alice_grafo import ErroConfig, GrafoAlice
    from .custo import SemPreco
    from .provedores import ErroProvedor

    banco = _banco()
    if not banco.exists():
        print(f"não achei a memória em {banco} (defina ALICE_HOME ou ALICE_DB)", file=sys.stderr)
        return 2
    os.environ.setdefault("ALICE_GRAFO", "neo4j")
    repo = RepositorioSQLite(banco)
    grafo = None
    try:
        servico = ServicoFalso(dim=1024) if a.servico_falso else criar_servico()
        if servico is None:
            print("o grafo precisa do serviço de embedding: defina ALICE_SERVICO_TOKEN_ARQUIVO", file=sys.stderr)
            return 2
        grafo = GrafoAlice(repo, servico, provedor=a.provedor, modelo=a.modelo)
        if a.comando == "estimar":
            print(grafo.estimar().resumo())
            print(f"preço usado: US$ {grafo.preco.entrada} / {grafo.preco.saida} por milhão ({grafo.modelo})")
            return 0
        if a.comando in ("derivar", "reconstruir"):
            reconstruir = a.comando == "reconstruir"
            est = grafo.estimar(fechar_abertas=reconstruir or a.fechar_abertas, todas=reconstruir)
            print("estimativa: " + est.resumo())
            if grafo.gasta_dinheiro and est.janelas and not a.sim_gastar:
                print("este provedor cobra por token; rode de novo com --sim-gastar para seguir", file=sys.stderr)
                return 3
            if a.comando == "derivar":
                rel = grafo.derivar(fechar_abertas=a.fechar_abertas, max_janelas=a.max_janelas)
            else:
                rel = grafo.reconstruir(max_janelas=a.max_janelas)
            print(rel.resumo())
            return 1 if rel.parou_por else 0
        if a.comando == "esquecer":
            print(f"{grafo.esquecer_agora()} janelas tiradas do grafo")
            return 0
        if a.comando == "status":
            desde = (datetime.now(UTC) - timedelta(hours=24)).isoformat(timespec="microseconds")
            info = {
                "grafo": grafo.contar(),
                "janelas_derivadas": len(repo.janelas_derivadas(grafo.derivador.nome)),
                "janelas_pendentes": len(grafo.derivador.janelas_pendentes(fechar_abertas=True)),
                "gasto_24h_usd": round(repo.gasto_desde(desde, "grafo-extracao"), 4),
                "modelo": grafo.modelo,
            }
            print(json.dumps(info, ensure_ascii=False, indent=2))
            return 0
        for f in grafo.buscar(a.pergunta, a.n):
            from .consulta import validade

            print(f"- ({validade(f)}) {f.fato}  [fontes: {', '.join(f.episodio_ids)}]")
        return 0
    except (ErroConfig, ErroProvedor, SemPreco, ErroServico) as e:
        print(str(e), file=sys.stderr)
        return 2
    finally:
        if grafo is not None:
            grafo.fechar()
        repo.fechar()


if __name__ == "__main__":
    sys.exit(main())
