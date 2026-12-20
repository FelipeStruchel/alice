"""O que este computador aguenta, para recomendar onde a busca (e depois a transcrição) roda.

Duas partes, como no desenho:

1. :func:`perfil`, na hora e sem baixar nada: núcleos, memória livre, as instruções que aceleram modelos (AVX2 e
   AVX-512 nos processadores Intel e AMD, NEON nos ARM) e se há placa NVIDIA ou chip da Apple.
2. :func:`testar_busca`, com a peça de busca já no processador: uma pergunta (embedding) e um rerank de 15
   trechos, que dão o tempo de uma busca de verdade. É o "Medir de novo" de Ajustes > Memória.

:func:`recomendar` junta as duas: até :data:`LIMITE_NORMAL_S` por busca, o processador aparece normal; acima,
"Não recomendado para este computador", com o motivo, e a Voyage vem marcada. Os limiares são a proposta inicial
do desenho e mudam com a medição do ``alice-avaliar --sem-llm`` no processador.
"""

from __future__ import annotations

import contextlib
import platform
import shutil
import subprocess
import sys
import time
from dataclasses import asdict, dataclass, field
from typing import Any

LIMITE_NORMAL_S = 1.5  # busca típica no processador até aqui é "normal" (proposta; sai da medição)
CANDIDATOS_PROCESSADOR = 15  # quantos trechos o rerank recebe no processador
MIN_NUCLEOS = 4
MIN_MEMORIA_GB = 3.0  # livre, para o embedding em int8 e o rerank caberem junto com o resto


@dataclass
class Perfil:
    sistema: str
    arquitetura: str
    nucleos: int
    nucleos_logicos: int
    memoria_livre_gb: float
    memoria_total_gb: float
    instrucoes: list[str] = field(default_factory=list)
    aceleracao: str = "nenhuma"  # nvidia, apple ou nenhuma
    placa: str = ""
    memoria_placa_gb: float = 0.0

    def para_dict(self) -> dict[str, Any]:
        return asdict(self)


def _rodar(argv: list[str], timeout: float = 10) -> str:
    try:
        r = subprocess.run(argv, capture_output=True, text=True, timeout=timeout, check=False)  # noqa: S603
    except (OSError, subprocess.SubprocessError):
        return ""
    return r.stdout if r.returncode == 0 else ""


def _placa_nvidia() -> tuple[str, float]:
    exe = shutil.which("nvidia-smi")
    if not exe:
        return "", 0.0
    saida = _rodar([exe, "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])
    for linha in saida.splitlines():
        nome, _, mem = linha.partition(",")
        with contextlib.suppress(ValueError):
            return nome.strip(), round(float(mem) / 1024, 1)
    return "", 0.0


def _arm() -> bool:
    return platform.machine().lower() in ("arm64", "aarch64")


def _instrucoes() -> list[str]:
    """AVX2/AVX-512 (x86) ou NEON (ARM), pelo jeito de cada sistema perguntar."""
    if _arm():
        return ["neon"]  # todo processador ARM de 64 bits tem
    achadas: set[str] = set()
    if sys.platform.startswith("linux"):
        cpuinfo = "/proc/cpuinfo"  # amarracao: ok (só existe no Linux, e este ramo é só do Linux)
        with contextlib.suppress(OSError), open(cpuinfo, encoding="utf-8") as f:
            for linha in f:
                if linha.startswith("flags"):
                    flags = set(linha.split(":", 1)[1].split())
                    achadas |= {"avx2"} & flags
                    if "avx512f" in flags:
                        achadas.add("avx512")
                    break
    elif sys.platform == "darwin":
        texto = _rodar(["sysctl", "-n", "machdep.cpu.features", "machdep.cpu.leaf7_features"]).upper()
        if "AVX2" in texto:
            achadas.add("avx2")
        if "AVX512F" in texto:
            achadas.add("avx512")
    elif sys.platform == "win32":
        import ctypes

        presente = ctypes.windll.kernel32.IsProcessorFeaturePresent  # type: ignore[attr-defined]
        if presente(40):  # PF_AVX2_INSTRUCTIONS_AVAILABLE
            achadas.add("avx2")
        if presente(41):  # PF_AVX512F_INSTRUCTIONS_AVAILABLE
            achadas.add("avx512")
    return sorted(achadas)


def aceleracao() -> str:
    """nvidia, apple ou nenhuma. O chip da Apple é o M1 em diante (Mac ARM); Mac Intel só processador."""
    if sys.platform == "darwin" and _arm():
        return "apple"
    return "nvidia" if _placa_nvidia()[0] else "nenhuma"


def perfil() -> Perfil:
    import psutil

    mem = psutil.virtual_memory()
    placa, mem_placa = _placa_nvidia()
    acel = "apple" if sys.platform == "darwin" and _arm() else ("nvidia" if placa else "nenhuma")
    if acel == "apple":
        placa, mem_placa = platform.processor() or "Apple", round(mem.total / 2**30, 1)  # memória unificada
    return Perfil(
        sistema={"win32": "windows", "darwin": "mac"}.get(sys.platform, "linux"),
        arquitetura=platform.machine().lower(),
        nucleos=psutil.cpu_count(logical=False) or psutil.cpu_count() or 1,
        nucleos_logicos=psutil.cpu_count() or 1,
        memoria_livre_gb=round(mem.available / 2**30, 1),
        memoria_total_gb=round(mem.total / 2**30, 1),
        instrucoes=_instrucoes(),
        aceleracao=acel,
        placa=placa,
        memoria_placa_gb=mem_placa,
    )


def testar_busca(servico: Any, candidatos: int = CANDIDATOS_PROCESSADOR) -> dict[str, float]:
    """Uma busca de verdade na peça de busca já ligada: embedding de uma pergunta e rerank de ``candidatos``
    trechos. O primeiro pedido aquece (carrega o modelo) e não conta."""
    pergunta = "quando é a consulta do dentista e quem vai levar o carro na revisão?"
    trechos = [
        f"Lembrança {i}: combinamos na conversa da família que a revisão do carro fica para o dia {i + 2}, "
        "e o dentista mudou o horário da consulta para depois do almoço por causa da agenda da clínica."
        for i in range(candidatos)
    ]
    servico.embed_consulta("aquecer")
    if candidatos:
        servico.rerank("aquecer", trechos[:1])
    t0 = time.perf_counter()
    servico.embed_consulta(pergunta)
    t1 = time.perf_counter()
    if candidatos:
        servico.rerank(pergunta, trechos)
    t2 = time.perf_counter()
    return {"embedding_s": round(t1 - t0, 3), "rerank_s": round(t2 - t1, 3), "busca_s": round(t2 - t0, 3)}


def recomendar(p: Perfil, teste: dict[str, float] | None = None) -> dict[str, Any]:
    """O que a tela mostra para "Neste PC": se é a recomendada, se é "Não recomendado para este computador" e
    por quê, e qual jeito vem marcado."""
    if p.aceleracao in ("nvidia", "apple"):
        onde = "na placa de vídeo" if p.aceleracao == "nvidia" else "no chip da Apple"
        return {"pc": "recomendado", "onde": "placa", "marcado": "pc", "motivo": f"roda {onde}"}
    motivos = []
    if teste is not None:
        if teste["busca_s"] > LIMITE_NORMAL_S:
            motivos.append(f"uma busca levou {teste['busca_s']:.1f} s neste processador")
    else:
        if p.nucleos < MIN_NUCLEOS:
            motivos.append(f"tem {p.nucleos} núcleos (a Alice precisa de {MIN_NUCLEOS} para buscar sem atrasar)")
        if p.memoria_livre_gb < MIN_MEMORIA_GB:
            motivos.append(f"tem {p.memoria_livre_gb:.1f} GB de memória livre")
        if not (set(p.instrucoes) & {"avx2", "avx512", "neon"}):
            motivos.append("o processador não tem as instruções que aceleram os modelos (AVX2)")
    if motivos:
        return {"pc": "nao_recomendado", "onde": "processador", "marcado": "voyage", "motivo": "; ".join(motivos)}
    tempo = f", uma busca em {teste['busca_s']:.1f} s" if teste else ""
    return {"pc": "normal", "onde": "processador", "marcado": "pc", "motivo": f"roda no processador{tempo}"}
