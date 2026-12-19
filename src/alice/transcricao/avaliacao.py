"""alice-avaliar-transcricao: qual Whisper local transcreve melhor o português dos áudios, e em quanto tempo.

Mede, para cada modelo, na GPU e na CPU:
  - qualidade: WER (palavras erradas, faltando ou sobrando, sobre as palavras da referência), WER sem contar acento,
    e CER (o mesmo por caractere);
  - tempo: segundos para transcrever cada minuto de áudio, tempo de carga do modelo e memória de vídeo usada.
Os áudios do FLEURS vêm em dois formatos (WAV original e Opus como o WhatsApp manda), e a tabela separa os dois.

Uso no PC (veja docs/transcricao.md):
    alice-avaliar-transcricao baixar                 # 40 frases do FLEURS pt_br em ~/.alice/transcricao/audios
    alice-avaliar-transcricao rodar --saida ~/.alice/transcricao/resultado.json
    alice-avaliar-transcricao rascunho --pasta ~/.alice/transcricao/meus   # transcrição inicial para você corrigir
    alice-avaliar-transcricao rodar --dispositivo api --sim-gastar --saida ~/.alice/transcricao/gemini.json  # Gemini
    alice-avaliar-transcricao tabela ~/.alice/transcricao/resultado.json ~/.alice/transcricao/gemini.json
O Whisper roda no PC, de graça: os modelos vêm do Hugging Face na primeira vez e ficam em ~/.cache/huggingface.
O Gemini cobra por token: sem --sim-gastar, só mostra a estimativa.
Sai com 0 se rodou, 2 se nenhum modelo rodou, 3 se faltou o --sim-gastar.
"""

from __future__ import annotations

import argparse
import gc
import importlib.util
import json
import sys
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from . import gpu
from .amostras import PASTA_PADRAO, Amostra, baixar_fleurs, listar, sem_referencia
from .gemini import MODELO_PADRAO as MODELO_GEMINI
from .wer import Erros, contar
from .whisper import Opcoes, Resultado, tem_vad

MODELOS_GPU = ("small", "medium", "large-v3-turbo", "large-v3")
MODELOS_CPU = ("base", "small", "large-v3-turbo")
ROTULO = {"cuda": "GPU", "cpu": "CPU", "api": "API"}
EMPATE = 0.01  # diferença de WER (1 ponto) que 40 frases não separam com segurança


class Modelo(Protocol):
    segundos_carga: float

    def transcrever(self, audio: Path | str, opcoes: Opcoes | None = None) -> Resultado: ...


Fabrica = Callable[[str, str, str], Modelo]


@dataclass(frozen=True)
class Config:
    modelo: str
    dispositivo: str
    precisao: str

    @property
    def nome(self) -> str:
        return f"{self.modelo} {self.dispositivo} {self.precisao}"


def fabrica_whisper(threads: int = 0) -> Fabrica:
    from .whisper import Transcritor

    if importlib.util.find_spec("faster_whisper") is None:
        raise SystemExit("falta o faster-whisper: pip install --no-deps faster-whisper==1.2.1 (docs/transcricao.md)")

    return lambda modelo, dispositivo, precisao: Transcritor(modelo, dispositivo, precisao, threads)


def _cabe_na_gpu(c: Config, ignorar: bool, aviso: Callable[[str], None]) -> tuple[bool, int | None]:
    mem = gpu.memoria_mb()
    if mem is None:
        aviso("  (sem nvidia-smi: não deu para conferir a memória de vídeo livre)")
        return True, None
    livre, usada = mem
    precisa = gpu.vram_estimada(c.modelo, c.precisao) + gpu.FOLGA_MB
    if livre < precisa and not ignorar:
        aviso(
            f"  pulei {c.nome}: {livre} MB livres na GPU, precisa de ~{precisa} MB com folga para não apertar o "
            "servidor de embedding (--ignorar-vram para tentar assim mesmo)"
        )
        return False, usada
    return True, usada


def avaliar(
    amostras: list[Amostra],
    configs: Iterable[Config],
    fabrica: Fabrica,
    opcoes: Opcoes,
    progresso: Callable[[str], None] = print,
    ignorar_vram: bool = False,
    limite_usd: float | None = None,
) -> dict[str, Any]:
    linhas: list[dict[str, Any]] = []
    modelos: list[dict[str, Any]] = []
    for c in configs:
        usada_antes = None
        if c.dispositivo == "cuda":
            ok, usada_antes = _cabe_na_gpu(c, ignorar_vram, progresso)
            if not ok:
                modelos.append({**c.__dict__, "erro": "sem memória de vídeo livre"})
                continue
        progresso(f"{c.nome}: carregando")
        try:
            m = fabrica(c.modelo, c.dispositivo, c.precisao)
            if getattr(m, "aquecer", True):
                m.transcrever(amostras[0].audio, opcoes)  # aquecimento: a primeira chamada paga a inicialização
        except Exception as e:  # noqa: BLE001 (modelo que não carrega vira linha de erro, o teste segue)
            progresso(f"  {c.nome} não rodou: {e}")
            modelos.append({**c.__dict__, "erro": str(e)})
            continue
        vram = None
        if c.dispositivo == "cuda" and usada_antes is not None:
            depois = gpu.memoria_mb()
            vram = depois[1] - usada_antes if depois else None
        info: dict[str, Any] = {**c.__dict__, "carga_s": round(m.segundos_carga, 2), "vram_mb": vram, "falhas": []}
        modelos.append(info)
        usd = 0.0
        inicio = time.perf_counter()
        for i, a in enumerate(amostras, 1):
            if limite_usd is not None and usd >= limite_usd:
                info["erro"] = f"parou no limite de US$ {limite_usd:.2f}"
                progresso(f"  {info['erro']}")
                break
            try:
                r = m.transcrever(a.audio, opcoes)
            except Exception as e:  # noqa: BLE001 (um áudio que falha fica de fora da nota e aparece na tabela)
                info["falhas"].append({"id": a.id, "formato": a.formato, "erro": str(e)[:300]})
                progresso(f"  {a.id} ({a.formato}) falhou: {str(e)[:200]}")
                continue
            usd += r.usd or 0.0
            e = contar(a.referencia, r.texto)
            linha = {
                **c.__dict__,
                "id": a.id,
                "formato": a.formato,
                "duracao_s": round(r.duracao, 3),
                "segundos": round(r.segundos, 3),
                "idioma": r.idioma,
                "palavras": e.palavras,
                "erros_palavra": e.erros_palavra,
                "erros_palavra_sem_acento": e.erros_palavra_sem_acento,
                "caracteres": e.caracteres,
                "erros_caractere": e.erros_caractere,
                "referencia": a.referencia,
                "transcricao": r.texto,
            }
            if r.usd is not None:
                linha["usd"] = round(r.usd, 6)
                linha["tokens"] = r.tokens
            linhas.append(linha)
            if i % 10 == 0:
                progresso(f"  {i}/{len(amostras)}" + (f" (US$ {usd:.4f})" if usd else ""))
        if usd:
            info["usd"] = round(usd, 6)
            info["novas_tentativas"] = getattr(m, "novas_tentativas", 0)
        progresso(f"  pronto em {time.perf_counter() - inicio:.0f} s" + (f", US$ {usd:.4f}" if usd else ""))
        del m
        gc.collect()  # solta a memória (de vídeo também) antes do próximo modelo
    return {"opcoes": opcoes.__dict__, "modelos": modelos, "linhas": linhas, "resumo": resumir(linhas, modelos)}


def resumir(linhas: list[dict[str, Any]], modelos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grupos: dict[tuple[str, str, str, str], list[dict[str, Any]]] = {}
    for x in linhas:
        grupos.setdefault((x["modelo"], x["dispositivo"], x["precisao"], x["formato"]), []).append(x)
    info = {(m["modelo"], m["dispositivo"], m["precisao"]): m for m in modelos}
    resumo = []
    for (modelo, disp, prec, fmt), xs in grupos.items():
        e = Erros()
        for x in xs:
            e = e + Erros(
                x["palavras"], x["erros_palavra"], x["erros_palavra_sem_acento"], x["caracteres"], x["erros_caractere"]
            )
        duracao = sum(x["duracao_s"] for x in xs)
        segundos = sum(x["segundos"] for x in xs)
        usd = sum(x.get("usd", 0.0) for x in xs)
        m = info.get((modelo, disp, prec), {})
        piores = sorted(xs, key=lambda x: x["erros_palavra"], reverse=True)[:3]
        resumo.append(
            {
                "modelo": modelo,
                "dispositivo": disp,
                "precisao": prec,
                "formato": fmt,
                "audios": len(xs),
                "minutos_audio": round(duracao / 60, 2),
                "wer": round(e.wer, 4),
                "wer_sem_acento": round(e.wer_sem_acento, 4),
                "cer": round(e.cer, 4),
                "s_por_min": round(60 * segundos / duracao, 2) if duracao else None,
                "carga_s": m.get("carga_s"),
                "vram_mb": m.get("vram_mb"),
                "usd_por_hora": round(3600 * usd / duracao, 4) if usd and duracao else None,
                "piores": [{k: p[k] for k in ("id", "referencia", "transcricao")} for p in piores],
            }
        )
    return resumo


def sugerir(resumo: list[dict[str, Any]], formato: str = "opus") -> dict[str, str]:
    """Por dispositivo: o mais rápido entre os que ficam a até 1 ponto de WER do melhor, no formato do WhatsApp."""
    sugestoes = {}
    for disp in ("cuda", "cpu", "api"):
        xs = [r for r in resumo if r["dispositivo"] == disp and r["formato"] == formato and r["s_por_min"] is not None]
        if not xs:
            continue
        melhor = min(r["wer"] for r in xs)
        perto = [r for r in xs if r["wer"] <= melhor + EMPATE]
        r = min(perto, key=lambda r: r["s_por_min"])
        sugestoes[disp] = (
            f"{r['modelo']} ({r['precisao']}): WER {r['wer']:.1%}, {r['s_por_min']:.1f} s por minuto de áudio "
            f"(melhor WER {melhor:.1%})"
        )
    return sugestoes


def juntar(resultados: list[dict[str, Any]]) -> dict[str, Any]:
    """Vários resultados salvos numa tabela só (por exemplo, a rodada do Whisper e a do Gemini)."""
    if len(resultados) == 1:
        return resultados[0]
    return {
        "opcoes": resultados[0].get("opcoes", {}),
        "modelos": [m for r in resultados for m in r["modelos"]],
        "linhas": [x for r in resultados for x in r.get("linhas", [])],
        "resumo": [x for r in resultados for x in r["resumo"]],
    }


def tabela(resultado: dict[str, Any]) -> str:
    cab = f"{'modelo':<22}{'disp':<6}{'precisão':<14}{'formato':<8}{'WER':>7}{'s/acento':>10}{'CER':>7}"
    cab += f"{'s/min':>8}{'carga s':>9}{'VRAM MB':>9}{'US$/h':>8}{'áudios':>8}"
    o = resultado.get("opcoes", {})
    linhas = [f"idioma {o.get('idioma') or 'auto'}, feixe {o.get('feixe')}, VAD {'sim' if o.get('vad') else 'não'}"]
    linhas += [cab, "-" * len(cab)]
    ordem = sorted(resultado["resumo"], key=lambda r: (r["dispositivo"], r["formato"], r["wer"]))
    for r in ordem:
        vram = "" if r["vram_mb"] is None else str(r["vram_mb"])
        carga = "" if r["carga_s"] is None else f"{r['carga_s']:.1f}"
        custo = "" if r.get("usd_por_hora") is None else f"{r['usd_por_hora']:.3f}"
        linhas.append(
            f"{r['modelo']:<22}{r['dispositivo']:<6}{r['precisao']:<14}{r['formato']:<8}{r['wer']:>7.1%}"
            f"{r['wer_sem_acento']:>10.1%}{r['cer']:>7.1%}{r['s_por_min']:>8.1f}{carga:>9}{vram:>9}{custo:>8}"
            f"{r['audios']:>8}"
        )
    for m in resultado["modelos"]:
        if "erro" in m:
            linhas.append(f"{m['modelo']} {m['dispositivo']} {m['precisao']}: não rodou ({m['erro']})")
        if m.get("falhas"):
            linhas.append(f"{m['modelo']}: {len(m['falhas'])} áudio(s) falharam e ficaram fora da nota")
        if m.get("usd"):
            tentativas = m.get("novas_tentativas") or 0
            extra = f", {tentativas} nova(s) tentativa(s) por limite ou servidor ocupado" if tentativas else ""
            linhas.append(f"{m['modelo']}: gasto de US$ {m['usd']:.4f}{extra}")
    formatos = {r["formato"] for r in resultado["resumo"]}
    fmt = "opus" if "opus" in formatos else next(iter(sorted(formatos)), "opus")
    sug = sugerir(resultado["resumo"], fmt)
    if sug:
        linhas.append("")
        linhas.append(f"Mais rápido sem perder qualidade (formato {fmt}, empate = até 1 ponto de WER):")
        for disp, texto in sug.items():
            linhas.append(f"  {ROTULO[disp]}: {texto}")
    return "\n".join(linhas)


def configs(args: argparse.Namespace, cuda: bool) -> list[Config]:
    disps = ["cuda", "cpu"] if args.dispositivo == "auto" else args.dispositivo.split(",")
    saida = []
    for d in disps:
        if d == "api":
            continue
        if d == "cuda" and not cuda:
            print("sem GPU com CUDA visível: pulando a GPU (veja docs/transcricao.md)", file=sys.stderr)
            continue
        modelos = args.modelos or (MODELOS_GPU if d == "cuda" else MODELOS_CPU)
        precisao = args.precisao_gpu if d == "cuda" else args.precisao_cpu
        saida += [Config(m, d, precisao) for m in modelos]
    gemini = args.gemini or ([MODELO_GEMINI] if "api" in disps else [])
    return saida + [Config(m, "api", "-") for m in gemini]


def fabrica_geral(threads: int, pensar: str | None) -> Fabrica:
    local: Fabrica | None = None

    def criar(modelo: str, dispositivo: str, precisao: str) -> Modelo:
        nonlocal local
        if dispositivo == "api":
            from .gemini import TranscritorGemini

            return TranscritorGemini(modelo, pensar=pensar)
        local = local or fabrica_whisper(threads)
        return local(modelo, dispositivo, precisao)

    return criar


def _lista(texto: str) -> list[str]:
    return [x.strip() for x in texto.split(",") if x.strip()]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="alice-avaliar-transcricao", description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="comando", required=True)

    b = sub.add_parser("baixar", help="baixa frases do FLEURS pt_br (WAV + Opus como o WhatsApp)")
    b.add_argument("--pasta", type=Path, default=PASTA_PADRAO)
    b.add_argument("--quantidade", type=int, default=40)

    r = sub.add_parser("rodar", help="transcreve os áudios da pasta com cada modelo e compara")
    r.add_argument("--pasta", type=Path, default=PASTA_PADRAO)
    r.add_argument("--dispositivo", default="auto", help="auto (GPU e CPU) | cuda | cpu | api (só Gemini) | cuda,cpu")
    r.add_argument("--modelos", type=_lista, help=f"padrão GPU: {','.join(MODELOS_GPU)}; CPU: {','.join(MODELOS_CPU)}")
    r.add_argument("--precisao-gpu", default="float16", help="float16 | int8_float16")
    r.add_argument("--precisao-cpu", default="int8", help="int8 | float32")
    r.add_argument("--formatos", type=_lista, help="opus,wav (padrão: todos os da pasta)")
    r.add_argument("--limite", type=int, help="usa só os N primeiros áudios de cada formato")
    r.add_argument("--idioma", default="pt", help="pt (padrão) ou auto, para o Whisper detectar")
    r.add_argument("--feixe", type=int, default=5)
    r.add_argument("--sem-vad", action="store_true", help="não cortar silêncio antes de transcrever")
    r.add_argument("--threads", type=int, default=0, help="threads na CPU (padrão: todas)")
    r.add_argument("--ignorar-vram", action="store_true", help="carrega na GPU mesmo com pouca memória livre")
    r.add_argument("--saida", type=Path, help="grava o resultado completo (com cada transcrição) em JSON")
    r.add_argument("--gemini", type=_lista, help=f"modelos do Gemini (padrão com --dispositivo api: {MODELO_GEMINI})")
    r.add_argument("--gemini-pensar", default="low", help="pensamento do Gemini: minimal, low, medium, high, nenhum")
    r.add_argument("--sim-gastar", action="store_true", help="confirma o gasto (sem isso, só a estimativa)")
    r.add_argument("--limite-usd", type=float, default=1.0, help="para o Gemini quando o gasto passar deste valor")

    s = sub.add_parser("rascunho", help="transcreve os áudios sem .txt e grava nome.rascunho.txt para corrigir")
    s.add_argument("--pasta", type=Path, required=True)
    s.add_argument("--modelo", default="large-v3")
    s.add_argument("--dispositivo", default="cuda")
    s.add_argument("--precisao", default=None)

    t = sub.add_parser("tabela", help="mostra de novo a tabela de um ou mais resultados salvos, juntos")
    t.add_argument("json", type=Path, nargs="+")

    args = ap.parse_args(argv)

    if args.comando == "baixar":
        n = baixar_fleurs(args.pasta.expanduser(), args.quantidade)
        print(f"{n} frases em {args.pasta} (cada uma em .wav, .ogg e .txt)")
        return 0 if n else 2

    if args.comando == "tabela":
        print(tabela(juntar([json.loads(j.expanduser().read_text(encoding="utf-8")) for j in args.json])))
        return 0

    if args.comando == "rascunho":
        pasta = args.pasta.expanduser()
        faltam = sem_referencia(pasta)
        if not faltam:
            print("todos os áudios da pasta já têm .txt")
            return 0
        precisao = args.precisao or ("float16" if args.dispositivo == "cuda" else "int8")
        m = fabrica_whisper()(args.modelo, args.dispositivo, precisao)
        for a in faltam:
            texto = m.transcrever(a).texto
            a.with_suffix(".rascunho.txt").write_text(texto + "\n", encoding="utf-8")
            print(f"{a.name}: {texto}")
        print(
            "\nCorrija cada .rascunho.txt para o que foi dito de verdade e renomeie para nome.txt. "
            f"Lembre que o rascunho veio do {args.modelo}: corrija com cuidado para não favorecer esse modelo."
        )
        return 0

    pasta = args.pasta.expanduser()
    if not pasta.is_dir():
        print(f"pasta {pasta} não existe: rode `alice-avaliar-transcricao baixar` antes", file=sys.stderr)
        return 2
    amostras = listar(pasta, set(args.formatos) if args.formatos else None)
    if args.limite:
        por_formato: dict[str, int] = {}
        filtradas = []
        for a in amostras:
            por_formato[a.formato] = por_formato.get(a.formato, 0) + 1
            if por_formato[a.formato] <= args.limite:
                filtradas.append(a)
        amostras = filtradas
    if not amostras:
        print(f"nenhum áudio com .txt ao lado em {pasta}", file=sys.stderr)
        return 2
    cuda = False
    if args.dispositivo not in ("cpu", "api"):
        gpu.carregar_cublas()
        cuda = gpu.tem_cuda()
    lista = configs(args, cuda)
    print(f"{len(amostras)} áudios, {len(lista)} combinações de modelo: {', '.join(c.nome for c in lista)}")
    vad = not args.sem_vad
    if vad and args.dispositivo != "api" and not tem_vad():
        print("sem onnxruntime (ainda não há versão para o Python 3.15): rodando sem VAD", file=sys.stderr)
        vad = False
    opcoes = Opcoes(idioma=None if args.idioma == "auto" else args.idioma, feixe=args.feixe, vad=vad)
    pagos = [c for c in lista if c.dispositivo == "api"]
    if pagos:
        from .gemini import duracao_audio, estimar

        segundos = sum(duracao_audio(a.audio) for a in amostras)
        for c in pagos:
            normal, pior = estimar(segundos, len(amostras), c.modelo)
            print(
                f"{c.modelo}: {len(amostras)} áudios, {segundos / 60:.1f} min. Estimativa US$ {normal:.3f} "
                f"(pior caso US$ {pior:.3f}); para em US$ {args.limite_usd:.2f}"
            )
        if not args.sim_gastar:
            print("o Gemini cobra por token: rode de novo com --sim-gastar para seguir", file=sys.stderr)
            return 3
    pensar = None if args.gemini_pensar == "nenhum" else args.gemini_pensar
    resultado = avaliar(
        amostras,
        lista,
        fabrica_geral(args.threads, pensar),
        opcoes,
        ignorar_vram=args.ignorar_vram,
        limite_usd=args.limite_usd,
    )
    if args.saida:
        saida = args.saida.expanduser()
        saida.parent.mkdir(parents=True, exist_ok=True)
        saida.write_text(json.dumps(resultado, ensure_ascii=False, indent=1), encoding="utf-8")
    print()
    print(tabela(resultado))
    if args.saida:
        print(f"\nResultado completo (com cada transcrição) em {args.saida}")
    return 0 if resultado["linhas"] else 2


if __name__ == "__main__":
    sys.exit(main())
