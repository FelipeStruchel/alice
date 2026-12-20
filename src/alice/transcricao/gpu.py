"""GPU no PC: bibliotecas do CUDA instaladas pelo pip e quanta memória de vídeo está livre.

O servidor de embedding da Alice divide a mesma GPU. O teste não deve tomar a memória dele: antes de carregar cada
modelo, confere a memória livre e pula o modelo que não cabe com folga.
"""

from __future__ import annotations

import ctypes
import os
import shutil
import subprocess  # noqa: S404 (só nvidia-smi, sem entrada do usuário)
from pathlib import Path

# Memória de vídeo aproximada de cada modelo em float16, com feixe 5 (MB). int8_float16 usa cerca de 60%.
VRAM_MB = {
    "tiny": 600,
    "base": 700,
    "small": 1200,
    "medium": 2600,
    "large-v3-turbo": 2300,
    "turbo": 2300,
    "distil-large-v3.5": 2300,
    "large-v2": 4600,
    "large-v3": 4600,
    "large": 4600,
}
FOLGA_MB = 1000


def vram_estimada(modelo: str, precisao: str) -> int:
    base = VRAM_MB.get(modelo, 4600)
    return int(base * 0.6) if precisao.startswith("int8") else base


def _nvidia_smi() -> str | None:
    # amarracao: ok (o segundo é onde o driver do Windows põe o nvidia-smi para quem roda dentro do WSL)
    for c in ("nvidia-smi", "/usr/lib/wsl/lib/nvidia-smi"):  # amarracao: ok
        caminho = shutil.which(c) or (c if Path(c).is_file() else None)
        if caminho:
            return caminho
    return None


def memoria_mb() -> tuple[int, int] | None:
    """(livre, usada) em MB na GPU 0 (ou na primeira de CUDA_VISIBLE_DEVICES), ou None sem nvidia-smi."""
    smi = _nvidia_smi()
    if not smi:
        return None
    try:
        saida = subprocess.run(  # noqa: S603
            [smi, "--query-gpu=memory.free,memory.used", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=10,
            check=True,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    return ler_memoria(saida, os.environ.get("CUDA_VISIBLE_DEVICES"))


def ler_memoria(saida: str, visiveis: str | None = None) -> tuple[int, int] | None:
    linhas = [x for x in saida.strip().splitlines() if x.strip()]
    if not linhas:
        return None
    indice = 0
    if visiveis and visiveis.split(",")[0].strip().isdigit():
        indice = int(visiveis.split(",")[0])
    livre, usada = (int(v.strip()) for v in linhas[min(indice, len(linhas) - 1)].split(","))
    return livre, usada


def carregar_cublas() -> bool:
    """Carrega o libcublas 12 do pacote pip `nvidia-cublas-cu12`, se instalado, para o CTranslate2 achar.

    Evita mexer em LD_LIBRARY_PATH. Devolve False se o pacote não está lá (aí vale o CUDA do sistema, se houver).
    """
    try:
        import nvidia.cublas  # type: ignore[import-not-found]
    except ImportError:
        return False
    pasta = Path(next(iter(nvidia.cublas.__path__))) / "lib"
    for nome in ("libcublasLt.so.12", "libcublas.so.12"):
        arq = pasta / nome
        if arq.is_file():
            ctypes.CDLL(str(arq), mode=ctypes.RTLD_GLOBAL)
    return True


def tem_cuda() -> bool:
    try:
        import ctranslate2
    except ImportError:
        return False
    return ctranslate2.get_cuda_device_count() > 0
