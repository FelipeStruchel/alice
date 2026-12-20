"""``alice pecas``: as peças pela linha de comando (modo avançado; o app de PC da etapa 7c usa as mesmas funções).

    alice pecas listar                       # o catálogo e o que está instalado
    alice pecas instalar busca [--onde placa|processador|auto] [--desligada]
    alice pecas ligar grafo | desligar grafo
    alice pecas atualizar                    # o que pode atualizar sozinha vai; o resto diz por que espera
    alice pecas voltar busca                 # volta para a versão anterior guardada
    alice pecas remover busca [--apagar-dados]
    alice pecas pasta navegador ~/dev/alice-navegador   # roda de uma pasta sua, para desenvolver
    alice pecas busca [pc|voyage|palavras]   # onde a busca por sentido roda
    alice pecas voyage-chave                 # guarda a chave da Voyage no cofre (lida sem aparecer na tela)
    alice pecas medir [--testar]             # o que este computador aguenta

Depois de mudar algo, reinicie a Alice: alice parar && alice iniciar
"""

from __future__ import annotations

import argparse
import getpass
import json
import sys
from pathlib import Path

from alice_sistema import pastas

from . import catalogo as cat_mod
from . import medicao
from .estado import Estado
from .instalador import ErroInstalacao, Instalador

AVISO_VOYAGE = (
    "Com a Voyage, a pergunta e até 40 trechos da sua memória vão para a API da Voyage, nos Estados Unidos, a "
    "cada busca, e todo o texto vai uma vez para refazer os vetores. Por padrão a Voyage pode usar o que recebe "
    "para treinar modelos: desligue isso no painel dela (Terms of Service) antes de usar com os seus dados."
)


def _catalogo() -> cat_mod.Catalogo:
    return cat_mod.carregar(max_idade_s=3600)


def _mb(n: int) -> str:
    return f"{n / 1e9:.1f} GB" if n >= 1e9 else f"{n / 1e6:.0f} MB"


def listar(base: Path) -> int:
    est = Estado(base)
    instaladas = est.instaladas()
    try:
        cat = _catalogo()
    except cat_mod.CatalogoInvalido as e:
        print(f"Catálogo: {e}")
        cat = cat_mod.Catalogo()
    inst = Instalador(cat, base, avisar=lambda _t: None)
    for pid in sorted(set(cat.pecas) | set(instaladas)):
        info = instaladas.get(pid) or {}
        m = cat.pecas.get(pid) or est.manifesto(pid)
        titulo = m.titulo if m else pid
        if info:
            estado = "ligada" if info.get("ligada") else "desligada"
            versao = f"{info.get('versao')}" + (f" (pasta {info['pasta_dev']})" if info.get("pasta_dev") else "")
            novo = cat.pecas.get(pid)
            if novo and novo.versao != info.get("versao") and not info.get("pasta_dev"):
                versao += f", nova {novo.versao} no catálogo"
            print(f"  {pid:<11} {titulo:<24} {estado:<10} {versao}")
        elif m:
            var = inst.variante(m, {k: c.padrao for k, c in m.config.items()})
            tam = m.tamanho_download(inst.plataforma, var)
            print(f"  {pid:<11} {titulo:<24} {'não instalada':<10} {m.versao}, ~{_mb(tam)}")
    busca = est.busca()
    print(f"\nBusca por sentido: {busca.get('jeito') or 'ainda não escolhida'}")
    return 0


def busca(base: Path, jeito: str | None, modelo: str | None, rerank: str | None, aceito: bool) -> int:
    est = Estado(base)
    if jeito is None:
        print(json.dumps(est.busca(), ensure_ascii=False, indent=2))
        return 0
    if jeito == "voyage":
        print(AVISO_VOYAGE)
        if not aceito:
            print("\nPara ligar, rode de novo com --aceito-enviar (é a caixa marcada da tela).")
            return 1
        est.escolher_busca("voyage", modelo=modelo or "voyage-4-lite", rerank=rerank or "rerank-3")
    elif jeito == "palavras":
        print("Não recomendado: a Alice só acha uma lembrança pelas mesmas palavras e perde o que você perguntar")
        print("de outro jeito.")
        est.escolher_busca("palavras")
    else:
        if not est.info("busca"):
            print("A peça de busca ainda não está instalada: alice pecas instalar busca")
            return 1
        est.escolher_busca("pc")
    print("Escolhido. Os vetores do modelo novo são refeitos aos poucos; até terminar, o resto é achado por palavra.")
    print("Reinicie a Alice: alice parar && alice iniciar")
    return 0


def voyage_chave(base: Path) -> int:
    from alice.conexoes.guarda import GuardaCofre

    chave = getpass.getpass("Chave da Voyage (não aparece na tela): ").strip()
    if not chave.startswith("pa-") or len(chave) < 20:
        print("Isso não parece uma chave da Voyage (elas começam com pa-). Nada foi guardado.")
        return 1
    g = GuardaCofre(base, quem="alice pecas")
    g.gravar("chave:voyage", chave, "Chave da API da Voyage (busca na nuvem)", tipo="chave_api")
    g.fechar()
    print("Guardada no cofre (chave:voyage).")
    return 0


def medir(base: Path, testar: bool) -> int:
    p = medicao.perfil()
    teste = None
    if testar:
        from alice.vetorial import Config, ServicoHTTP

        from .supervisor import Supervisor

        sup = Supervisor(base)
        info = Estado(base).info("busca")
        arq = sup.pasta_run / "busca.json"
        if not info or not arq.exists():
            print("Para o teste, a peça de busca precisa estar instalada e ligada (alice iniciar).")
            return 1
        porta = json.loads(arq.read_text(encoding="utf-8"))["porta"]
        from .supervisor import token

        cfg = Config(f"http://127.0.0.1:{porta}", str(token(base, "busca")), True, True, "", "medicao")
        teste = medicao.testar_busca(ServicoHTTP(cfg, timeout_consulta=120))
    r = medicao.recomendar(p, teste)
    with Estado(base).mudar() as d:
        d["medicao"] = {"perfil": p.para_dict(), "teste": teste, "recomendacao": r}
    print(json.dumps({"perfil": p.para_dict(), "teste": teste, "recomendacao": r}, ensure_ascii=False, indent=2))
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="alice pecas", description="As peças da Alice.")
    sub = ap.add_subparsers(dest="acao", required=True)
    sub.add_parser("listar")
    i = sub.add_parser("instalar")
    i.add_argument("id")
    i.add_argument("--onde", choices=["auto", "placa", "processador"])
    i.add_argument("--desligada", action="store_true", help="instala sem ligar")
    for nome in ("ligar", "desligar", "voltar"):
        sub.add_parser(nome).add_argument("id")
    r = sub.add_parser("remover")
    r.add_argument("id")
    r.add_argument("--apagar-dados", action="store_true")
    aj = sub.add_parser("ajustar", help="muda um campo da peça, ex.: ajustar whatsapp numero=5514...")
    aj.add_argument("id")
    aj.add_argument("campos", nargs="+", metavar="campo=valor")
    sub.add_parser("atualizar")
    pa = sub.add_parser("pasta", help="modo avançado: roda a peça de uma pasta sua")
    pa.add_argument("id")
    pa.add_argument("pasta", type=Path)
    b = sub.add_parser("busca")
    b.add_argument("jeito", nargs="?", choices=["pc", "voyage", "palavras"])
    b.add_argument("--modelo", choices=["voyage-4-lite", "voyage-4", "voyage-4-large"])
    b.add_argument("--rerank", choices=["rerank-3", "rerank-3-lite"])
    b.add_argument("--aceito-enviar", action="store_true", help="concordo em enviar a memória para a Voyage")
    sub.add_parser("voyage-chave")
    me = sub.add_parser("medir")
    me.add_argument("--testar", action="store_true", help="mede uma busca de verdade na peça já ligada")
    a = ap.parse_args(argv)
    base = pastas.base()
    try:
        if a.acao == "listar":
            return listar(base)
        if a.acao == "busca":
            return busca(base, a.jeito, a.modelo, a.rerank, a.aceito_enviar)
        if a.acao == "voyage-chave":
            return voyage_chave(base)
        if a.acao == "medir":
            return medir(base, a.testar)
        if a.acao in ("ligar", "desligar"):
            Estado(base).ligar(a.id, a.acao == "ligar")
            print(f"{a.id}: {'ligada' if a.acao == 'ligar' else 'desligada'}. Reinicie: alice parar && alice iniciar")
            return 0
        if a.acao == "ajustar":
            est = Estado(base)
            for par in a.campos:
                campo, igual, valor = par.partition("=")
                if not igual:
                    raise ValueError(f"use campo=valor, não {par!r}")
                est.ajustar(a.id, campo.strip(), valor.strip())
            print(f"{a.id}: ajustada. Reinicie: alice parar && alice iniciar")
            return 0
        inst = Instalador(_catalogo(), base)
        if a.acao == "instalar":
            inst.instalar(a.id, config={"onde": a.onde} if a.onde else None, ligar=not a.desligada)
        elif a.acao == "voltar":
            info = inst.voltar(a.id)
            print(f"{a.id}: de volta à {info['versao']}")
        elif a.acao == "remover":
            inst.remover(a.id, apagar_dados=a.apagar_dados)
            print(f"{a.id}: removida" + ("" if a.apagar_dados else " (os dados ficaram guardados)"))
        elif a.acao == "pasta":
            inst.usar_pasta(a.id, a.pasta)
            print(f"{a.id}: rodando de {a.pasta.expanduser().resolve()}")
        elif a.acao == "atualizar":
            pendentes = inst.atualizacoes()
            if not pendentes:
                print("Tudo em dia.")
            for p in pendentes:
                if p["espera_voce"]:
                    print(f"  {p['id']} {p['de']} → {p['para']}: espera você ({p['espera_voce']})")
                else:
                    inst.instalar(p["id"], ligar=False)
    except (ErroInstalacao, cat_mod.CatalogoInvalido, KeyError, ValueError, RuntimeError) as e:
        print(f"Não deu: {e}", file=sys.stderr)
        return 1
    return 0
