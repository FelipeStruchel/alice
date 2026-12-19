"""Whisper local pelo faster-whisper (CTranslate2): o mesmo código serve à avaliação e, depois, à Alice."""

from __future__ import annotations

import importlib.util
import os
import time
from dataclasses import dataclass, field
from pathlib import Path

from .gpu import carregar_cublas


def tem_vad() -> bool:
    """O VAD do faster-whisper precisa do onnxruntime, que ainda não tem versão para o Python 3.15."""
    return importlib.util.find_spec("onnxruntime") is not None


@dataclass
class Opcoes:
    idioma: str | None = "pt"  # None: o Whisper detecta
    feixe: int = 5
    vad: bool = True  # corta silêncio longo antes de transcrever (comum em áudio de voz)
    contexto: bool = False  # usar o texto anterior como contexto: com False, um erro não puxa outro em áudio longo
    extras: dict = field(default_factory=dict)


@dataclass
class Resultado:
    texto: str
    duracao: float  # segundos de áudio
    segundos: float  # tempo de transcrição
    idioma: str
    prob_idioma: float
    tokens: dict | None = None  # só nas APIs pagas: tokens de áudio, texto e saída
    usd: float | None = None


class Transcritor:
    def __init__(self, modelo: str, dispositivo: str = "cpu", precisao: str = "int8", threads: int = 0):
        if dispositivo == "cuda":
            carregar_cublas()
        from faster_whisper import WhisperModel
        from faster_whisper.utils import download_model

        self.nome = modelo
        # baixa antes de medir: o tempo de carga é o de cada vez que a Alice sobe, não o do primeiro download
        caminho = modelo if Path(modelo).is_dir() else download_model(modelo)
        inicio = time.perf_counter()
        self.modelo = WhisperModel(
            caminho,
            device=dispositivo,
            compute_type=precisao,
            cpu_threads=threads or (os.cpu_count() or 4),
        )
        self.segundos_carga = time.perf_counter() - inicio

    def transcrever(self, audio: Path | str, opcoes: Opcoes | None = None) -> Resultado:
        o = opcoes or Opcoes()
        inicio = time.perf_counter()
        segmentos, info = self.modelo.transcribe(
            str(audio),
            language=o.idioma,
            beam_size=o.feixe,
            vad_filter=o.vad and tem_vad(),
            condition_on_previous_text=o.contexto,
            **o.extras,
        )
        texto = " ".join(s.text.strip() for s in segmentos)  # os segmentos são gerados aqui: o tempo conta tudo
        return Resultado(
            texto=texto.strip(),
            duracao=info.duration,
            segundos=time.perf_counter() - inicio,
            idioma=info.language,
            prob_idioma=info.language_probability,
        )
