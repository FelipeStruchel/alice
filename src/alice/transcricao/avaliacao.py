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
    alice-avaliar-transcricao tabela ~/.alice/transcricao/resultado.json   # mostra de novo um resultado salvo
Tudo roda no PC, de graça: os modelos vêm do Hugging Face na primeira vez e ficam em ~/.cache/huggingface.
Sai com 0 se rodou, 2 se nenhum modelo rodou.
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
from .wer import Erros, contar
from .whisper import Opcoes, Resultado, tem_vad

MODELOS_GPU = ("small", "medium", "large-v3-turbo", "large-v3")
MODELOS_CPU = ("base", "small", "large-v3-turbo")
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
            m.transcrever(amostras[0].audio, opcoes)  # aquecimento: a primeira chamada paga a inicialização
        except Exception as e:  # noqa: BLE001 (modelo que não carrega vira linha de erro, o teste segue)
            progresso(f"  {c.nome} não rodou: {e}")
            modelos.append({**c.__dict__, "erro": str(e)})
            continue
        vram = None
        if c.dispositivo == "cuda" and usada_antes is not None:
            depois = gpu.memoria_mb()
            vram = depois[1] - usada_antes if depois else None
        modelos.append({**c.__dict__, "carga_s": round(m.segundos_carga, 2), "vram_mb": vram})
        inicio = time.perf_counter()
        for i, a in enumerate(amostras, 1):
            r = m.transcrever(a.audio, opcoes)
            e = contar(a.referencia, r.texto)
            linhas.append(
                {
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
            )
            if i % 10 == 0:
                progresso(f"  {i}/{len(amostras)}")
        progresso(f"  pronto em {time.perf_counter() - inicio:.0f} s")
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
                "piores": [{k: p[k] for k in ("id", "referencia", "transcricao")} for p in piores],
            }
        )
    return resumo


def sugerir(resumo: list[dict[str, Any]], formato: str = "opus") -> dict[str, str]:
    """Por dispositivo: o mais rápido entre os que ficam a até 1 ponto de WER do melhor, no formato do WhatsApp."""
    sugestoes = {}
    for disp in ("cuda", "cpu"):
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


def tabela(resultado: dict[str, Any]) -> str:
    cab = f"{'modelo':<16}{'disp':<6}{'precisão':<14}{'formato':<8}{'WER':>7}{'s/acento':>10}{'CER':>7}"
    cab += f"{'s/min':>8}{'carga s':>9}{'VRAM MB':>9}{'áudios':>8}"
    o = resultado.get("opcoes", {})
    linhas = [f"idioma {o.get('idioma') or 'auto'}, feixe {o.get('feixe')}, VAD {'sim' if o.get('vad') else 'não'}"]
    linhas += [cab, "-" * len(cab)]
    ordem = sorted(resultado["resumo"], key=lambda r: (r["dispositivo"], r["formato"], r["wer"]))
    for r in ordem:
        vram = "" if r["vram_mb"] is None else str(r["vram_mb"])
        carga = "" if r["carga_s"] is None else f"{r['carga_s']:.1f}"
        linhas.append(
            f"{r['modelo']:<16}{r['dispositivo']:<6}{r['precisao']:<14}{r['formato']:<8}{r['wer']:>7.1%}"
            f"{r['wer_sem_acento']:>10.1%}{r['cer']:>7.1%}{r['s_por_min']:>8.1f}{carga:>9}{vram:>9}{r['audios']:>8}"
        )
    for m in resultado["modelos"]:
        if "erro" in m:
            linhas.append(f"{m['modelo']} {m['dispositivo']} {m['precisao']}: não rodou ({m['erro']})")
    formatos = {r["formato"] for r in resultado["resumo"]}
    fmt = "opus" if "opus" in formatos else next(iter(sorted(formatos)), "opus")
    sug = sugerir(resultado["resumo"], fmt)
    if sug:
        linhas.append("")
        linhas.append(f"Mais rápido sem perder qualidade (formato {fmt}, empate = até 1 ponto de WER):")
        for disp, texto in sug.items():
            linhas.append(f"  {'GPU' if disp == 'cuda' else 'CPU'}: {texto}")
    return "\n".join(linhas)


def configs(args: argparse.Namespace, cuda: bool) -> list[Config]:
    disps = ["cuda", "cpu"] if args.dispositivo == "auto" else args.dispositivo.split(",")
    saida = []
    for d in disps:
        if d == "cuda" and not cuda:
            print("sem GPU com CUDA visível: pulando a GPU (veja docs/transcricao.md)", file=sys.stderr)
            continue
        modelos = args.modelos or (MODELOS_GPU if d == "cuda" else MODELOS_CPU)
        precisao = args.precisao_gpu if d == "cuda" else args.precisao_cpu
        saida += [Config(m, d, precisao) for m in modelos]
    return saida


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
    r.add_argument("--dispositivo", default="auto", help="auto (GPU e CPU) | cuda | cpu | cuda,cpu")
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

    s = sub.add_parser("rascunho", help="transcreve os áudios sem .txt e grava nome.rascunho.txt para corrigir")
    s.add_argument("--pasta", type=Path, required=True)
    s.add_argument("--modelo", default="large-v3")
    s.add_argument("--dispositivo", default="cuda")
    s.add_argument("--precisao", default=None)

    t = sub.add_parser("tabela", help="mostra de novo a tabela de um resultado salvo")
    t.add_argument("json", type=Path)

    args = ap.parse_args(argv)

    if args.comando == "baixar":
        n = baixar_fleurs(args.pasta.expanduser(), args.quantidade)
        print(f"{n} frases em {args.pasta} (cada uma em .wav, .ogg e .txt)")
        return 0 if n else 2

    if args.comando == "tabela":
        print(tabela(json.loads(args.json.expanduser().read_text(encoding="utf-8"))))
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
    if args.dispositivo != "cpu":
        gpu.carregar_cublas()
        cuda = gpu.tem_cuda()
    lista = configs(args, cuda)
    print(f"{len(amostras)} áudios, {len(lista)} combinações de modelo: {', '.join(c.nome for c in lista)}")
    vad = not args.sem_vad
    if vad and not tem_vad():
        print("sem onnxruntime (ainda não há versão para o Python 3.15): rodando sem VAD", file=sys.stderr)
        vad = False
    opcoes = Opcoes(idioma=None if args.idioma == "auto" else args.idioma, feixe=args.feixe, vad=vad)
    resultado = avaliar(amostras, lista, fabrica_whisper(args.threads), opcoes, ignorar_vram=args.ignorar_vram)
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
