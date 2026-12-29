"""Adaptador claude-cli: o Claude Code sem modificação, com o login do próprio Felipe, no PC dele.

Roda `claude -p --output-format stream-json` numa pasta só da Alice. Sem --bare (ele exigiria
chave de API), então o isolamento é feito por flags: nada de configuração do usuário
(--setting-sources ""), nenhuma ferramenta nativa (--tools ""), só os MCPs que o núcleo
passa (--strict-mcp-config) e só as ferramentas de leitura da memória.
"""

from __future__ import annotations

import contextlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

from alice_sistema import arquivos, processos
from alice_sistema import claude as claude_do_pc

from ..conectores import Conector, instrucoes
from . import Evento, ProvedorIndisponivel

# Só leitura: gravar vem do núcleo e esquecer é decisão do Felipe pela interface.
# As propor_* só deixam algo para ele decidir: um rascunho na fila de aprovação ou um cartão na conversa.
FERRAMENTAS_PERMITIDAS = (
    "mcp__alice-memoria__recall",
    "mcp__alice-memoria__ver_fonte",
    "mcp__alice-memoria__propor_mensagem_whatsapp",
    "mcp__alice-memoria__ver_lembretes",
    "mcp__alice-memoria__propor_lembrete",
    "mcp__alice-memoria__propor_mudar_lembrete",
    "mcp__alice-memoria__propor_tarefa_agendada",
)
# Sem ninguém olhando (tarefa agendada): só ler. Nem rascunho na fila.
FERRAMENTAS_LEITURA = ("mcp__alice-memoria__recall", "mcp__alice-memoria__ver_fonte")
FERRAMENTAS_MEMORIA_QUE_MUDAM = (
    "mcp__alice-memoria__registrar",
    "mcp__alice-memoria__esquecer",
    "mcp__alice-memoria__propor_mensagem_whatsapp",
    "mcp__alice-memoria__propor_lembrete",
    "mcp__alice-memoria__propor_mudar_lembrete",
    "mcp__alice-memoria__propor_tarefa_agendada",
)


# O que a tela mostra enquanto cada ferramenta da memória roda: (agora, depois). Sem "depois", não entra na
# linha que fica sob a resposta: a memória já aparece no amarelo e nas notas.
FRASES_MEMORIA: dict[str, tuple[str, str | None]] = {
    "mcp__alice-memoria__recall": ("Relendo o que você contou", None),
    "mcp__alice-memoria__ver_fonte": ("Conferindo de onde veio uma lembrança", None),
    "mcp__alice-memoria__propor_mensagem_whatsapp": (
        "Deixando o rascunho do WhatsApp em Aprovações",
        "Deixou um rascunho do WhatsApp em Aprovações",
    ),
    # Sem "depois" nas que propõem: o cartão embaixo da resposta já mostra o que ficou pronto.
    "mcp__alice-memoria__ver_lembretes": ("Olhando os seus lembretes", "Olhou os seus lembretes"),
    "mcp__alice-memoria__propor_lembrete": ("Preparando o lembrete", None),
    "mcp__alice-memoria__propor_mudar_lembrete": ("Preparando a mudança do lembrete", None),
    "mcp__alice-memoria__propor_tarefa_agendada": ("Preparando a tarefa agendada", None),
}
FRASE_GENERICA = ("Usando uma ferramenta", None)

Frase = Callable[[str], tuple[str, str | None]]


def frase_padrao(ferramenta: str) -> tuple[str, str | None]:
    return FRASES_MEMORIA.get(ferramenta, FRASE_GENERICA)


def interpretar_linha(linha: str, frase: Frase = frase_padrao) -> tuple[list[Evento], str | None]:
    """Uma linha do stream-json -> (eventos, session_id visto na linha)."""
    try:
        d = json.loads(linha)
    except json.JSONDecodeError:
        return [], None
    tipo = d.get("type")
    sessao = d.get("session_id")
    if tipo == "stream_event":
        ev = d.get("event") or {}
        bloco = ev.get("content_block") or {}
        if ev.get("type") == "content_block_start" and bloco.get("type") == "tool_use" and bloco.get("name"):
            agora, depois = frase(str(bloco["name"]))
            return [Evento("etapa", agora, dados={"depois": depois})], sessao
        delta = ev.get("delta") or {}
        if delta.get("type") == "text_delta" and delta.get("text"):
            return [Evento("texto", delta["text"])], sessao
    elif tipo == "result" and d.get("is_error"):
        msg = d.get("result") or d.get("subtype") or "erro do claude-cli"
        return [Evento("erro", str(msg))], sessao
    return [], sessao


def uso_da_linha(linha: str) -> dict[str, Any] | None:
    """Do evento final do stream-json: tokens e custo equivalente em US$ (pela assinatura não é cobrado)."""
    try:
        d = json.loads(linha)
    except json.JSONDecodeError:
        return None
    if d.get("type") != "result" or d.get("is_error"):
        return None
    u = d.get("usage") or {}
    entrada = sum(
        int(u.get(k) or 0) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")
    )
    return {
        "tokens_entrada": entrada,
        "tokens_saida": int(u.get("output_tokens") or 0),
        "usd_equivalente": float(d.get("total_cost_usd") or 0.0),
        "cobrado": False,
    }


def _matar_grupo(proc: subprocess.Popen) -> None:
    """Para o claude com tudo o que ele abriu (ferramentas, servidores MCP), em qualquer sistema."""
    processos.encerrar_popen(proc)


def _executavel(binario: str) -> str:
    """O caminho do claude. No Windows, recusa o claude.cmd do npm: um .cmd passa pelo interpretador de comandos
    do Windows, que lê caracteres da mensagem (o texto da conversa vai como argumento) em vez de entregá-los ao
    programa."""
    achado = shutil.which(binario) or binario
    if sys.platform == "win32" and achado.lower().endswith((".cmd", ".bat")):
        raise ProvedorIndisponivel(
            "o Claude Code deste PC é o do npm (claude.cmd); instale pelo instalador oficial, que traz o claude.exe"
        )
    return achado


class ClaudeCLI:
    def __init__(
        self,
        *,
        binario: str | None = None,
        pasta: Path | None = None,
        db: str | Path | None = None,
        modelo: str | None = None,
        timeout: float = 180,
        memoria: bool = True,
        conectores: list[Conector] | None = None,
        so_leitura: bool = False,
    ):
        self.binario = binario or claude_do_pc.binario()  # ALICE_CLAUDE_BIN, a cópia da Alice ou o do PC
        self.pasta = Path(pasta or os.environ.get("ALICE_CLI_DIR", "~/.alice/cli")).expanduser()
        self.db = str(Path(db or os.environ.get("ALICE_DB", "~/.alice/memoria.db")).expanduser())
        self.modelo = modelo or os.environ.get("ALICE_MODELO")
        self.timeout = timeout
        self.memoria = memoria  # False: nenhum MCP, nenhuma ferramenta (síntese e avaliação)
        self.conectores = list(conectores or []) if memoria else []  # sem memória, sem conectores também
        # so_leitura: memória e conectores só com o que o manifesto marca como leitura (tarefa agendada).
        self.so_leitura = so_leitura
        if so_leitura:
            self.conectores = [c for c in self.conectores if c.ferramentas_de_leitura]
        self.pasta_alice = Path(os.environ.get("ALICE_HOME", "~/.alice")).expanduser()

    def _mcp_config(self) -> str:
        if not self.memoria:
            return json.dumps({"mcpServers": {}})
        servidores: dict = {
            "alice-memoria": {
                "command": sys.executable,
                "args": ["-m", "alice.mcp_server"],
                "env": {"ALICE_DB": self.db},
            }
        }
        for c in self.conectores:
            servidores[c.id] = c.servidor_mcp(self.pasta_alice)
        return json.dumps({"mcpServers": servidores})

    def montar_comando(self, sistema: str, sessao_id: str | None, pasta: Path) -> list[str]:
        """O comando do claude, sem nenhum texto da conversa na linha de comando: a mensagem vai pela entrada
        padrão, e as instruções e a configuração do MCP vão em arquivos só do usuário dentro de ``pasta`` (que
        quem chama apaga no fim). A linha de comando tem limite de tamanho (no Windows, uns 32 mil caracteres) e
        fica visível para outros programas do computador; a conversa não pode depender dela."""
        mcp = pasta / "mcp.json"
        arquivos.gravar_privado(mcp, self._mcp_config())
        cmd = [
            self.binario,
            "-p",
            "--output-format",
            "stream-json",
            "--verbose",
            "--include-partial-messages",
            "--setting-sources",
            "",
            "--tools",
            "",
            "--strict-mcp-config",
            "--mcp-config",
            str(mcp),
        ]
        if self.memoria and self.so_leitura:
            leitura = [f"mcp__{c.id}__{f}" for c in self.conectores for f in c.ferramentas_de_leitura]
            negadas = [
                f"mcp__{c.id}__{f}"
                for c in self.conectores
                for f in c.alice.get("ferramentas") or {}
                if f not in c.ferramentas_de_leitura
            ]
            cmd += ["--allowedTools", *FERRAMENTAS_LEITURA, *leitura]
            cmd += ["--disallowedTools", *FERRAMENTAS_MEMORIA_QUE_MUDAM, *negadas]
            extra = instrucoes(self.conectores)
            if extra:
                sistema = f"{sistema}\n\n{extra}"
        elif self.memoria:
            extras = [f for c in self.conectores for f in c.ferramentas_qualificadas()]
            cmd += ["--allowedTools", *FERRAMENTAS_PERMITIDAS, *extras]
            extra = instrucoes(self.conectores)
            if extra:
                sistema = f"{sistema}\n\n{extra}"
        cmd += [
            "--permission-mode",
            "dontAsk",
            "--permission-prompts",
            "none",
            "--system-prompt-file",
            str(pasta / "sistema.txt"),
        ]
        arquivos.gravar_privado(pasta / "sistema.txt", sistema)
        cmd += ["--resume", sessao_id] if sessao_id else ["--session-id", str(uuid.uuid4())]
        if self.modelo:
            cmd += ["--model", self.modelo]
        return cmd

    def frase(self, ferramenta: str) -> tuple[str, str | None]:
        """A frase da etapa: a da memória, a que o conector declara no manifesto ou o nome do conector."""
        if ferramenta in FRASES_MEMORIA:
            return FRASES_MEMORIA[ferramenta]
        for c in self.conectores:
            prefixo = f"mcp__{c.id}__"
            if ferramenta.startswith(prefixo):
                return c.frase(ferramenta[len(prefixo) :])
        return FRASE_GENERICA

    def conversar(
        self,
        prompt: str,
        *,
        sistema: str,
        sessao_id: str | None = None,
        cancelar: threading.Event | None = None,
    ) -> Iterator[Evento]:
        self.pasta.mkdir(parents=True, exist_ok=True)
        pedido = Path(tempfile.mkdtemp(prefix="pedido-", dir=self.pasta))  # 700 no Linux e no Mac
        try:
            yield from self._conversar(prompt, sistema, sessao_id, cancelar, pedido)
        finally:
            shutil.rmtree(pedido, ignore_errors=True)

    def _conversar(
        self,
        prompt: str,
        sistema: str,
        sessao_id: str | None,
        cancelar: threading.Event | None,
        pedido: Path,
    ) -> Iterator[Evento]:
        with contextlib.suppress(OSError):
            arquivos.restringir(pedido)  # no Windows, a pasta temporária fica só do usuário também
        cmd = self.montar_comando(sistema, sessao_id, pedido)
        cmd[0] = _executavel(cmd[0])
        try:
            proc = subprocess.Popen(  # noqa: S603 (lista montada aqui, sem shell)
                cmd,
                cwd=self.pasta,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                **processos.opcoes_novo_grupo(),
                env={**os.environ, "PYTHONPATH": os.pathsep.join(sys.path)},
            )
        except FileNotFoundError as e:
            raise ProvedorIndisponivel(f"claude-cli não encontrado ({self.binario})") from e

        def entregar() -> None:  # a mensagem pela entrada padrão, em bytes (sem trocar \n por \r\n no Windows)
            assert proc.stdin is not None  # noqa: S101 (stdin=PIPE)
            with contextlib.suppress(OSError, ValueError):
                proc.stdin.buffer.write(prompt.encode("utf-8"))
                proc.stdin.buffer.flush()
            with contextlib.suppress(OSError, ValueError):
                proc.stdin.close()

        threading.Thread(target=entregar, name="claude-entrada", daemon=True).start()
        sessao: str | None = None
        uso: dict[str, Any] | None = None
        falhou = False
        estourou = threading.Event()

        def estourar() -> None:  # relógio de parede: um claude pendurado não trava a conversa
            estourou.set()
            _matar_grupo(proc)

        relogio = threading.Timer(self.timeout, estourar)
        relogio.start()
        terminou = threading.Event()
        parou = threading.Event()

        def vigiar() -> None:  # o Felipe apertou Parar: encerra o claude e os filhos, sem esperar a próxima linha
            while not terminou.wait(0.1):
                if cancelar is not None and cancelar.is_set():
                    parou.set()
                    _matar_grupo(proc)
                    return

        if cancelar is not None:
            threading.Thread(target=vigiar, daemon=True).start()
        try:
            assert proc.stdout is not None  # noqa: S101 (só estreita o tipo; stdout=PIPE)
            for linha in proc.stdout:
                evs, s = interpretar_linha(linha, self.frase)
                sessao = s or sessao
                uso = uso_da_linha(linha) or uso
                for ev in evs:
                    falhou = falhou or ev.tipo == "erro"
                    yield ev
            codigo = proc.wait(timeout=self.timeout)
        finally:
            terminou.set()
            relogio.cancel()
            _matar_grupo(proc)  # também os filhos (servidor MCP de memória)
        if parou.is_set():
            yield Evento("parada")
            return
        if estourou.is_set():
            yield Evento("erro", f"o claude-cli passou de {self.timeout:.0f}s sem terminar (limite de tempo)")
            return
        if codigo != 0 and not falhou:
            err = (proc.stderr.read() if proc.stderr else "").strip()[-300:]
            yield Evento("erro", err or f"claude-cli terminou com código {codigo}")
            return
        if not falhou:
            yield Evento("fim", sessao_id=sessao, dados=uso)

    def apagar_sessoes(self, sessoes: list[str]) -> int:
        """Apaga as cópias destas conversas que o Claude Code guarda (`projects/<pasta>/<sessão>.jsonl`). Só as que a
        Alice abriu: o nome do arquivo é o id da sessão, que ela mesma recebeu."""
        raiz = Path(os.environ.get("CLAUDE_CONFIG_DIR") or "~/.claude").expanduser() / "projects"
        apagadas = 0
        for sid in sessoes:
            try:
                nome = f"{uuid.UUID(sid)}.jsonl"
            except ValueError:
                continue
            for arq in raiz.glob(f"*/{nome}"):
                with contextlib.suppress(OSError):
                    arq.unlink()
                    apagadas += 1
        return apagadas

    def completar_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError("extração em massa não é papel do claude-cli (ver doc, Camada de LLM)")
