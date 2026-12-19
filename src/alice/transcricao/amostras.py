"""Áudios de teste: uma pasta com `nome.ogg` (ou .opus, .wav, .mp3, .m4a) e, ao lado, `nome.txt` com o que foi dito.

Dois jeitos de encher a pasta:
  - `baixar_fleurs`: frases em português do Brasil do conjunto público FLEURS (Google, licença CC BY 4.0), lidas por
    várias pessoas. Cada frase vem no WAV original e numa cópia em Opus/OGG com o mesmo aperto do áudio de voz do
    WhatsApp (16 kHz, mono, 16 kbit/s), para medir o quanto a compressão atrapalha.
  - os seus próprios áudios do WhatsApp, com a transcrição certa num .txt ao lado (veja `docs/transcricao.md`).

Nenhum áudio entra no repositório: a pasta padrão fica em ~/.alice/transcricao.
"""

from __future__ import annotations

import csv
import io
import os
import tarfile
import urllib.request
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import IO

EXTENSOES = (".ogg", ".opus", ".wav", ".mp3", ".m4a", ".flac")
PASTA_PADRAO = Path.home() / ".alice" / "transcricao" / "audios"
FLEURS = "https://huggingface.co/datasets/google/fleurs/resolve/main/data/pt_br"


@dataclass(frozen=True)
class Amostra:
    id: str
    audio: Path
    referencia: str

    @property
    def formato(self) -> str:
        """`opus` para OGG/Opus (o formato do WhatsApp), senão a extensão: `wav`, `mp3`..."""
        ext = self.audio.suffix.lower().lstrip(".")
        return "opus" if ext in ("ogg", "opus") else ext


def listar(pasta: Path, formatos: set[str] | None = None) -> list[Amostra]:
    """Os áudios que têm referência (`.txt` com o mesmo nome), em ordem de nome."""
    achadas = []
    for audio in sorted(pasta.iterdir()):
        if audio.suffix.lower() not in EXTENSOES:
            continue
        ref = audio.with_suffix(".txt")
        if not ref.is_file():
            continue
        texto = ref.read_text(encoding="utf-8").strip()
        if not texto:
            continue
        a = Amostra(id=audio.stem, audio=audio, referencia=texto)
        if formatos is None or a.formato in formatos:
            achadas.append(a)
    return achadas


def sem_referencia(pasta: Path) -> list[Path]:
    """Áudios da pasta sem `.txt` ao lado (para o rascunho)."""
    return [a for a in sorted(pasta.iterdir()) if a.suffix.lower() in EXTENSOES and not a.with_suffix(".txt").is_file()]


def para_opus_whatsapp(origem: Path, destino: Path, kbps: int = 16) -> None:
    """Regrava o áudio como o WhatsApp manda voz: Opus em OGG, 16 kHz, mono, ~16 kbit/s."""
    import av  # vem com o faster-whisper (extra `transcricao`)

    taxa = 16000
    with av.open(str(origem)) as entrada, av.open(str(destino), "w", format="ogg") as saida:
        fluxo = saida.add_stream("libopus", rate=taxa, layout="mono")
        fluxo.codec_context.bit_rate = kbps * 1000
        reamostrar = av.AudioResampler(format="s16", layout="mono", rate=taxa)
        fila = av.AudioFifo()
        quadro = fluxo.codec_context.frame_size or 320

        def gravar(final: bool) -> None:
            while fila.samples >= quadro or (final and fila.samples):
                pedaco = fila.read(min(quadro, fila.samples)) if final else fila.read(quadro)
                for pacote in fluxo.encode(pedaco):
                    saida.mux(pacote)

        for f in entrada.decode(audio=0):
            for r in reamostrar.resample(f):
                fila.write(r)
            gravar(final=False)
        for r in reamostrar.resample(None):
            fila.write(r)
        gravar(final=True)
        for pacote in fluxo.encode(None):
            saida.mux(pacote)


def _abrir(url: str) -> IO[bytes]:
    req = urllib.request.Request(url)  # noqa: S310 (URL fixa do FLEURS, https)
    token = os.environ.get("HF_TOKEN")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    return urllib.request.urlopen(req, timeout=60)  # noqa: S310


def ler_tsv_fleurs(conteudo: str) -> dict[str, tuple[str, str]]:
    """arquivo.wav -> (id da frase, texto como foi escrito). Colunas: id, arquivo, texto, texto normalizado, ..."""
    linhas = csv.reader(io.StringIO(conteudo), delimiter="\t", quoting=csv.QUOTE_NONE)
    return {c[1]: (c[0], c[2]) for c in linhas if len(c) >= 3}


def membros_wav(tar: Iterator[tarfile.TarInfo], abrir: Callable[[tarfile.TarInfo], IO[bytes] | None]):
    """(nome do arquivo, bytes) de cada WAV do pacote, sem extrair nada em disco pelo nome que vem do pacote."""
    for m in tar:
        if not m.isfile() or not m.name.endswith(".wav"):
            continue
        f = abrir(m)
        if f is not None:
            yield m.name.rsplit("/", 1)[-1], f.read()


def baixar_fleurs(
    pasta: Path, quantidade: int = 40, divisao: str = "test", progresso: Callable[[str], None] = print
) -> int:
    """Baixa `quantidade` frases diferentes do FLEURS pt_br e grava WAV + OGG/Opus + TXT. Devolve quantas gravou.

    O pacote de áudio é lido em fluxo e o download para assim que juntou as frases pedidas, sem baixar tudo.
    """
    pasta.mkdir(parents=True, exist_ok=True)
    with _abrir(f"{FLEURS}/{divisao}.tsv") as r:
        textos = ler_tsv_fleurs(r.read().decode("utf-8"))
    progresso(f"FLEURS pt_br ({divisao}): {len(textos)} gravações na lista; baixando até juntar {quantidade} frases")
    frases_usadas: set[str] = set()
    gravadas = 0
    with _abrir(f"{FLEURS}/audio/{divisao}.tar.gz") as r, tarfile.open(fileobj=r, mode="r|gz") as tar:
        for nome, dados in membros_wav(tar, tar.extractfile):
            if nome not in textos:
                continue
            frase, texto = textos[nome]
            if frase in frases_usadas:
                continue  # a mesma frase lida por outra pessoa: melhor variar as frases
            frases_usadas.add(frase)
            base = pasta / f"fleurs-{Path(nome).stem}"
            base.with_suffix(".wav").write_bytes(dados)
            para_opus_whatsapp(base.with_suffix(".wav"), base.with_suffix(".ogg"))
            base.with_suffix(".txt").write_text(texto.strip() + "\n", encoding="utf-8")
            gravadas += 1
            if gravadas % 10 == 0:
                progresso(f"  {gravadas}/{quantidade}")
            if gravadas >= quantidade:
                break
    return gravadas
