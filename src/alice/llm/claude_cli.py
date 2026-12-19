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
import signal
import subprocess
import sys
import threading
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from ..conectores import Conector, instrucoes
from . import Evento, ProvedorIndisponivel

# Só leitura: gravar vem do núcleo e esquecer é decisão do Felipe pela interface.
# propor_mensagem_whatsapp só deixa um rascunho na fila de aprovação; nada sai sem o sim dele.
FERRAMENTAS_PERMITIDAS = (
    "mcp__alice-memoria__recall",
    "mcp__alice-memoria__ver_fonte",
    "mcp__alice-memoria__propor_mensagem_whatsapp",
)


def interpretar_linha(linha: str) -> tuple[list[Evento], str | None]:
    """Uma linha do stream-json -> (eventos, session_id visto na linha)."""
    try:
        d = json.loads(linha)
    except json.JSONDecodeError:
        return [], None
    tipo = d.get("type")
    sessao = d.get("session_id")
    if tipo == "stream_event":
        delta = (d.get("event") or {}).get("delta") or {}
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
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(proc.pid, signal.SIGKILL)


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
    ):
        self.binario = binario or os.environ.get("ALICE_CLAUDE_BIN", "claude")
        self.pasta = Path(pasta or os.environ.get("ALICE_CLI_DIR", "~/.alice/cli")).expanduser()
        self.db = str(Path(db or os.environ.get("ALICE_DB", "~/.alice/memoria.db")).expanduser())
        self.modelo = modelo or os.environ.get("ALICE_MODELO")
        self.timeout = timeout
        self.memoria = memoria  # False: nenhum MCP, nenhuma ferramenta (síntese e avaliação)
        self.conectores = list(conectores or []) if memoria else []  # sem memória, sem conectores também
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

    def montar_comando(self, prompt: str, sistema: str, sessao_id: str | None) -> list[str]:
        cmd = [
            self.binario,
            "-p",
            prompt,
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
            self._mcp_config(),
        ]
        if self.memoria:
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
            "--system-prompt",
            sistema,
        ]
        cmd += ["--resume", sessao_id] if sessao_id else ["--session-id", str(uuid.uuid4())]
        if self.modelo:
            cmd += ["--model", self.modelo]
        return cmd

    def conversar(self, prompt: str, *, sistema: str, sessao_id: str | None = None) -> Iterator[Evento]:
        self.pasta.mkdir(parents=True, exist_ok=True)
        cmd = self.montar_comando(prompt, sistema, sessao_id)
        try:
            proc = subprocess.Popen(  # noqa: S603 (lista montada aqui, sem shell)
                cmd,
                cwd=self.pasta,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                start_new_session=True,
                env={**os.environ, "PYTHONPATH": os.pathsep.join(sys.path)},
            )
        except FileNotFoundError as e:
            raise ProvedorIndisponivel(f"claude-cli não encontrado ({self.binario})") from e
        sessao: str | None = None
        uso: dict[str, Any] | None = None
        falhou = False
        estourou = threading.Event()

        def estourar() -> None:  # relógio de parede: um claude pendurado não trava a conversa
            estourou.set()
            _matar_grupo(proc)

        relogio = threading.Timer(self.timeout, estourar)
        relogio.start()
        try:
            assert proc.stdout is not None  # noqa: S101 (só estreita o tipo; stdout=PIPE)
            for linha in proc.stdout:
                evs, s = interpretar_linha(linha)
                sessao = s or sessao
                uso = uso_da_linha(linha) or uso
                for ev in evs:
                    falhou = falhou or ev.tipo == "erro"
                    yield ev
            codigo = proc.wait(timeout=self.timeout)
        finally:
            relogio.cancel()
            _matar_grupo(proc)  # também os filhos (servidor MCP de memória)
        if estourou.is_set():
            yield Evento("erro", f"o claude-cli passou de {self.timeout:.0f}s sem terminar (limite de tempo)")
            return
        if codigo != 0 and not falhou:
            err = (proc.stderr.read() if proc.stderr else "").strip()[-300:]
            yield Evento("erro", err or f"claude-cli terminou com código {codigo}")
            return
        if not falhou:
            yield Evento("fim", sessao_id=sessao, dados=uso)

    def completar_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        raise NotImplementedError("extração em massa não é papel do claude-cli (ver doc, Camada de LLM)")
