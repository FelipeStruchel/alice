"""Sobe, confere e para os processos da Alice no PC, cada um com log e arquivo de pid próprios.

Quem diz se um serviço está de pé é o health check, não o pid: se o serviço já estava rodando (subido à mão ou
por outro caminho), o ``alice`` usa o que está lá e não sobe outro.
"""

from __future__ import annotations

import contextlib
import json
import os
import signal
import socket
import subprocess
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import httpx

from .config import Config

_WINDOWS = sys.platform == "win32"
# O worker do WhatsApp é Node e mora no repositório, ao lado do código Python (instalação editável).
PASTA_WHATSAPP = Path(__file__).resolve().parents[2] / "whatsapp"


@dataclass
class Componente:
    nome: str
    titulo: str
    comando: list[str] | None
    pasta: Path | None
    ambiente: dict[str, str]
    saude: Callable[[], bool]
    espera_s: float
    marca: str  # trecho da linha de comando que identifica o processo (contra pid reaproveitado)
    comando_parar: list[str] | None = None
    detalhe: Callable[[], str] = field(default=lambda: "")


@dataclass
class Situacao:
    nome: str
    titulo: str
    de_pe: bool
    pid: int | None
    nosso: bool
    detalhe: str = ""


def _http_ok(url: str, token_arquivo: Path | None = None, timeout: float = 2) -> bool:
    cab = {}
    if token_arquivo:
        with contextlib.suppress(OSError):
            cab["Authorization"] = f"Bearer {token_arquivo.read_text(encoding='utf-8').strip()}"
    try:
        return httpx.get(url, headers=cab, timeout=timeout).status_code == 200
    except httpx.HTTPError:
        return False


def _linha_de_comando(pid: int) -> str | None:
    """Linha de comando de um pid vivo, ou None se ele não existe. Fora do Linux, só diz se existe."""
    try:
        if Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[-1].split()[0] == "Z":
            return None  # zumbi: já saiu, só falta o pai recolher
        return Path(f"/proc/{pid}/cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace")
    except FileNotFoundError:
        if Path("/proc").is_dir():
            return None
    except OSError:
        pass
    try:
        os.kill(pid, 0)
    except (OSError, ValueError):
        return None
    return ""


class Gerente:
    def __init__(self, cfg: Config, *, executavel: str | None = None):
        self.cfg = cfg
        self.py = executavel or sys.executable
        cfg.pasta_logs.mkdir(parents=True, exist_ok=True)
        cfg.pasta_run.mkdir(parents=True, exist_ok=True)
        self.componentes = self._montar()

    # --- componentes ---------------------------------------------------------------------
    def _montar(self) -> list[Componente]:
        cfg = self.cfg
        e = cfg.embedding
        out: list[Componente] = []
        if e.gerenciado or e.token_arquivo:
            out.append(
                Componente(
                    nome="embedding",
                    titulo="serviço de embedding",
                    comando=e.argv() if e.gerenciado else None,
                    pasta=e.caminho_pasta(),
                    ambiente={},
                    saude=lambda: _http_ok(e.url.rstrip("/") + "/saude", e.caminho_token()),
                    espera_s=e.espera_segundos,
                    marca=e.argv()[-1] if e.gerenciado else "",
                    comando_parar=e.argv("comando_parar") if e.comando_parar.strip() else None,
                    detalhe=lambda: e.url,
                )
            )
        z = cfg.whatsapp
        if z.ativo:
            out.append(
                Componente(
                    nome="whatsapp",
                    titulo="worker do WhatsApp",
                    comando=["node", str(PASTA_WHATSAPP / "index.js")],
                    pasta=PASTA_WHATSAPP,
                    ambiente={
                        "ALICE_HOME": str(cfg.base),
                        "ALICE_WHATSAPP_PORTA": str(z.porta),
                        "ALICE_WHATSAPP_NUMERO": z.numero,
                        "ALICE_WHATSAPP_APARELHO": z.aparelho,
                    },
                    saude=lambda: _http_ok(z.url + "/saude", cfg.base / "whatsapp.token"),
                    espera_s=z.espera_segundos,
                    marca="whatsapp/index.js",
                    detalhe=lambda: z.url,
                )
            )
        n = cfg.navegador
        if n.ativo and n.caminho_pasta():
            pasta_nav = n.caminho_pasta()
            token_nav = Path(os.environ.get("ALICE_NAV_CONFIG", "~/.config/alice-navegador")).expanduser()
            out.append(
                Componente(
                    nome="navegador",
                    titulo="navegador da Alice",
                    # MCP por HTTP local e o canal de controle; o Chrome da Alice só abre quando ela precisa
                    comando=["node", "src/servidor.ts", "--http"],
                    pasta=pasta_nav,
                    ambiente={},
                    saude=lambda: _http_ok(n.url + "/estado", token_nav / "admin.token"),
                    espera_s=n.espera_segundos,
                    marca="src/servidor.ts",
                    detalhe=lambda: n.url,
                )
            )
        amb = {"ALICE_PORTA": str(cfg.api.porta), "ALICE_HOME": str(cfg.base)}
        if z.ativo:
            amb["ALICE_WHATSAPP"] = z.url
            amb["ALICE_WHATSAPP_TOKEN"] = str(cfg.base / "whatsapp.token")
        if e.token_arquivo:
            amb["ALICE_SERVICO_TOKEN_ARQUIVO"] = str(e.caminho_token())
            amb["ALICE_SERVICO_URL"] = e.url
        amb.update(cfg.api.ambiente)
        out.append(
            Componente(
                nome="api",
                titulo="alice-api",
                comando=[self.py, "-m", "alice.api"],
                pasta=None,
                ambiente=amb,
                saude=lambda: _http_ok(cfg.api.url + "/api/saude"),
                espera_s=cfg.api.espera_segundos,
                marca="alice.api",
                detalhe=lambda: cfg.api.url,
            )
        )
        if cfg.no.ativo:
            out.append(
                Componente(
                    nome="no",
                    titulo="nó (relay)",
                    comando=[self.py, "-m", "alice_no.cli", "rodar", "--api", cfg.api.url],
                    pasta=None,
                    ambiente={"ALICE_HOME": str(cfg.base)},
                    saude=self._no_conectado,
                    espera_s=15,
                    marca="alice_no.cli",
                    detalhe=self._detalhe_no,
                )
            )
        return out

    def componente(self, nome: str) -> Componente:
        for c in self.componentes:
            if c.nome == nome:
                return c
        raise KeyError(nome)

    def no_registrado(self) -> bool:
        return (self.cfg.base / "no" / "no.json").exists()

    def _no_conectado(self) -> bool:
        pid = self._pid_vivo("no", "alice_no.cli")
        if pid is None:
            return False
        try:
            st = json.loads((self.cfg.base / "no" / "status.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return False
        return bool(st.get("conectado")) and st.get("pid") == pid

    def _detalhe_no(self) -> str:
        try:
            st = json.loads((self.cfg.base / "no" / "status.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return "ainda sem notícia do relay"
        return f"ligado a {st.get('relay')}" if st.get("conectado") else f"sem conexão com {st.get('relay')}"

    # --- pid e log -------------------------------------------------------------------------
    def arquivo_pid(self, nome: str) -> Path:
        return self.cfg.pasta_run / f"{nome}.pid"

    def arquivo_log(self, nome: str) -> Path:
        return self.cfg.pasta_logs / f"{nome}.log"

    def _pid_vivo(self, nome: str, marca: str) -> int | None:
        try:
            pid = int(self.arquivo_pid(nome).read_text().strip())
        except (OSError, ValueError):
            return None
        linha = _linha_de_comando(pid)
        if linha is None or (linha and marca and marca not in linha):
            return None
        return pid

    # --- a alice-api que está na porta ------------------------------------------------------
    def instancia_api(self) -> dict | None:
        """O que a API na porta diz de si; {} se ela é de antes de existir /api/instancia; None se não responde."""
        try:
            r = httpx.get(self.cfg.api.url + "/api/instancia", timeout=2)
        except httpx.HTTPError:
            return None
        if r.status_code == 404:
            return {}
        try:
            return r.json() if r.status_code == 200 else None
        except ValueError:
            return None

    def porta_ocupada(self) -> bool:
        with socket.socket() as s:
            s.settimeout(1)
            return s.connect_ex(("127.0.0.1", self.cfg.api.porta)) == 0

    def pids_alice_api(self) -> list[int]:
        """Processos alice-api deste usuário para esta porta, subidos por qualquer caminho (só Linux/WSL)."""
        proc = Path("/proc")
        if not proc.is_dir():
            return []
        achados = []
        for d in proc.iterdir():
            if not d.name.isdigit() or int(d.name) == os.getpid():
                continue
            try:
                if d.stat().st_uid != os.getuid():
                    continue
                argv = (d / "cmdline").read_bytes().split(b"\0")
                if not _e_alice_api([a.decode(errors="replace") for a in argv]):
                    continue
                amb = dict(x.split(b"=", 1) for x in (d / "environ").read_bytes().split(b"\0") if b"=" in x)
            except (OSError, ValueError):
                continue
            porta = amb.get(b"ALICE_PORTA", b"8766").decode(errors="replace")
            if porta == str(self.cfg.api.porta):
                achados.append(int(d.name))
        return sorted(achados)

    def api_desatualizada(self) -> str | None:
        """Por que a API que responde na porta não é a deste código, ou None se é (ou se nada responde)."""
        from alice.instancia import RAIZ, commit

        inst = self.instancia_api()
        if inst is None:
            return None
        if not inst:
            return "é de uma versão antiga da Alice"
        if inst.get("raiz") and inst["raiz"] != str(RAIZ):
            return f"veio de outra pasta ({inst['raiz']})"
        agora, rodando = commit(), inst.get("commit")
        if agora and rodando and agora != rodando:
            return f"é de antes da última atualização do código ({rodando[:7]}; agora {agora[:7]})"
        return None

    def _parar_api_de_fora(self, avisar: Callable[[str], None]) -> None:
        """Para alice-api que o lançador não subiu (à mão, por testes, por uma versão antiga do lançador)."""
        pids = set(self.pids_alice_api())
        inst = self.instancia_api()
        if inst and isinstance(inst.get("pid"), int):
            linha = _linha_de_comando(inst["pid"])
            if linha == "" or (linha and "alice" in linha):  # fora do Linux não dá para ler a linha de comando
                pids.add(inst["pid"])
        for pid in sorted(pids):
            _encerrar_um(pid)
            avisar(f"  alice-api: parei a que estava rodando por fora (pid {pid})")

    # --- operações -----------------------------------------------------------------------
    def situacao(self, c: Componente) -> Situacao:
        pid = self._pid_vivo(c.nome, c.marca)
        return Situacao(c.nome, c.titulo, c.saude(), pid, pid is not None, c.detalhe())

    def iniciar(self, c: Componente, avisar: Callable[[str], None] = print) -> bool:
        """Sobe o componente se ele não estiver de pé e espera o health check. Devolve se ficou de pé."""
        if c.nome == "api" and (motivo := self.api_desatualizada()):
            avisar(f"  {c.titulo}: a que está na porta {self.cfg.api.porta} {motivo}; trocando pela deste código")
            self.parar(c, avisar)
            if c.saude():
                avisar(f"  {c.titulo}: não consegui parar a antiga; pare à mão e rode alice iniciar de novo")
                return False
        if c.saude():
            avisar(f"  {c.titulo}: já estava de pé")
            return True
        if c.comando is None:
            avisar(f"  {c.titulo}: fora do ar (sem comando para subir em config.toml)")
            return False
        if c.nome == "no" and not self.no_registrado():
            avisar(f"  {c.titulo}: este PC ainda não foi registrado num relay (alice-no registrar ...)")
            return False
        if self._pid_vivo(c.nome, c.marca) is not None:  # já subi antes e ainda está chegando: não duplico
            avisar(f"  {c.titulo}: já está rodando, esperando responder...")
            return self._esperar(c, None, avisar)
        if c.nome == "api" and self.porta_ocupada():
            self._parar_api_de_fora(avisar)  # uma alice-api travada, que não responde, segura a porta
            time.sleep(0.5)
            if self.porta_ocupada():
                p = self.cfg.api.porta
                avisar(f"  {c.titulo}: a porta {p} está ocupada por outro programa, e a alice-api não sobe assim.")
                avisar(f"             Veja qual é com: ss -ltnp 'sport = :{p}'")
                avisar(f"             (no Windows: netstat -ano | findstr :{p})")
                avisar(f"             Pare esse programa ou troque [api] porta em {self.cfg.arquivo}.")
                return False
        avisar(f"  {c.titulo}: subindo...")
        log = self.arquivo_log(c.nome).open("ab")
        log.write(f"\n--- iniciado em {time.strftime('%Y-%m-%d %H:%M:%S')} ---\n".encode())
        log.flush()
        kw: dict = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if _WINDOWS else {"start_new_session": True}
        try:
            proc = subprocess.Popen(  # noqa: S603 (comando da configuração do próprio usuário)
                c.comando,
                cwd=c.pasta,
                env={**os.environ, **c.ambiente},
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=subprocess.STDOUT,
                **kw,
            )
        except OSError as e:
            avisar(f"  {c.titulo}: não consegui rodar {c.comando[0]}: {e}")
            return False
        finally:
            log.close()
        self.arquivo_pid(c.nome).write_text(str(proc.pid))
        return self._esperar(c, proc, avisar)

    def _esperar(self, c: Componente, proc: subprocess.Popen | None, avisar: Callable[[str], None]) -> bool:
        limite = time.monotonic() + c.espera_s
        while time.monotonic() < limite:
            if c.saude():
                avisar(f"  {c.titulo}: de pé")
                return True
            if proc is not None and proc.poll() is not None and c.nome != "embedding":
                avisar(f"  {c.titulo}: saiu logo ao subir (veja: alice logs {c.nome})")
                return False  # o embedding pode se desligar do terminal e seguir subindo por conta própria
            time.sleep(0.5)
        if c.nome == "no" and self._pid_vivo(c.nome, c.marca) is not None:
            avisar(f"  {c.titulo}: rodando, mas ainda sem conexão com o relay; ele tenta de novo sozinho")
            return False
        avisar(f"  {c.titulo}: não respondeu em {c.espera_s:.0f} s (veja: alice logs {c.nome})")
        return False

    def caiu(self, c: Componente) -> bool:
        """Para o supervisor: o processo que subi morreu e o serviço não responde."""
        return c.comando is not None and self._pid_vivo(c.nome, c.marca) is None and not c.saude()

    def parar(self, c: Componente, avisar: Callable[[str], None] = print) -> None:
        pid = self._pid_vivo(c.nome, c.marca)
        if c.nome == "api":
            if pid is not None:
                _encerrar(pid)
                self.arquivo_pid(c.nome).unlink(missing_ok=True)
                avisar(f"  {c.titulo}: parado")
            self._parar_api_de_fora(avisar)  # a porta é da Alice: nenhuma alice-api antiga fica para trás
            return
        if pid is None:
            if c.comando_parar:
                subprocess.run(c.comando_parar, cwd=c.pasta, check=False)  # noqa: S603
                avisar(f"  {c.titulo}: comando de parar enviado")
            elif c.saude():
                avisar(f"  {c.titulo}: de pé, mas não fui eu que subi; deixei como está")
            return
        _encerrar(pid)
        self.arquivo_pid(c.nome).unlink(missing_ok=True)
        avisar(f"  {c.titulo}: parado")


def _e_alice_api(argv: list[str]) -> bool:
    """`python -m alice.api` ou o script `alice-api` (não confunde com alice-api-qualquer-coisa)."""
    for i, a in enumerate(argv):
        if a == "alice.api" and i > 0 and argv[i - 1] == "-m":
            return True
        if a and Path(a).name == "alice-api":
            return True
    return False


def _encerrar_um(pid: int, espera: float = 10) -> None:
    """SIGTERM só neste processo (ele pode não ser líder de grupo), e SIGKILL se não sair a tempo."""
    if _WINDOWS:
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], check=False, capture_output=True)  # noqa: S603, S607
        return
    try:
        os.kill(pid, signal.SIGTERM)
    except (ProcessLookupError, PermissionError):
        return
    limite = time.monotonic() + espera
    while time.monotonic() < limite:
        if _linha_de_comando(pid) is None:
            return
        with contextlib.suppress(ChildProcessError):
            os.waitpid(pid, os.WNOHANG)
        time.sleep(0.2)
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.kill(pid, signal.SIGKILL)


def _encerrar(pid: int, espera: float = 10) -> None:
    """SIGTERM no grupo do processo (pega os filhos), e SIGKILL se não sair a tempo."""
    if _WINDOWS:
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], check=False, capture_output=True)  # noqa: S603, S607
        return
    try:
        os.killpg(pid, signal.SIGTERM)
    except ProcessLookupError:
        return
    except PermissionError:
        os.kill(pid, signal.SIGTERM)
    limite = time.monotonic() + espera
    while time.monotonic() < limite:
        if _linha_de_comando(pid) is None:
            return
        with contextlib.suppress(ChildProcessError):
            os.waitpid(pid, os.WNOHANG)
        time.sleep(0.2)
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(pid, signal.SIGKILL)
