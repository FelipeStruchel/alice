"""Sobe, confere e para os processos da Alice no PC, cada um com log e arquivo de pid próprios.

Quem diz se um serviço está de pé é o health check, não o pid: se o serviço já estava rodando (subido à mão ou
por outro caminho), o ``alice`` usa o que está lá e não sobe outro.
"""

from __future__ import annotations

import contextlib
import json
import os
import secrets
import socket
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import httpx

from alice_sistema import arquivos, processos

from . import runtimes
from .config import Config

# O worker do WhatsApp é Node e mora no repositório, ao lado do código Python (instalação editável). Na etapa 7b
# ele vira uma peça instalada em ~/.alice/pecas.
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
    preparar: Callable[[], None] | None = None  # roda logo antes de subir (arquivos de config de uma peça)
    peca: bool = False
    # Serviço de fora, sem comando (o banco de grafo que já existia): ``abrir`` faz o que der para ele subir (abrir o
    # Docker Desktop) e diz se vale esperar; ``nao_subiu`` anota o porquê; ``motivo`` é o que a tela mostra.
    abrir: Callable[[], bool] | None = None
    nao_subiu: Callable[[], None] | None = None
    motivo: Callable[[], str] | None = None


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
    """Linha de comando de um pid vivo, ou None se ele não existe ("" se existe mas não dá para ler)."""
    return processos.linha_de_comando(pid)


def token_api(base: Path) -> Path:
    """A chave da alice-api neste PC (só do seu usuário). Criada na primeira vez; o app de PC, o nó e o lançador
    usam a mesma, e outros programas do PC sem ela não falam com a API."""
    arq = Path(base) / "api.token"
    if not arq.exists():
        arquivos.criar_pasta_privada(arq.parent)
        with contextlib.suppress(FileExistsError):
            arquivos.gravar_privado(arq, secrets.token_urlsafe(32) + "\n", exclusivo=True)
    return arq


class Gerente:
    def __init__(self, cfg: Config, *, executavel: str | None = None):
        self.cfg = cfg
        self.py = executavel or sys.executable
        cfg.pasta_logs.mkdir(parents=True, exist_ok=True)
        cfg.pasta_run.mkdir(parents=True, exist_ok=True)
        self.token_api = token_api(cfg.base)
        self.carimbar = False  # o supervisor liga: cada linha de log ganha a hora (a tela Registros usa)
        self.componentes = self._montar()

    # --- componentes ---------------------------------------------------------------------
    def _pecas(self) -> tuple[list[Componente], dict[str, str]]:
        """As peças ligadas em ~/.alice/pecas.json (etapa 7b), na ordem de dependência, e o que a alice-api
        precisa saber delas."""
        from alice_pecas.supervisor import Supervisor

        self._herdar_whatsapp()
        self.supervisor = sup = Supervisor(self.cfg.base, vivo=lambda pid: self._pid_vivo(pid, "") is not None)
        out: list[Componente] = []
        montadas: dict[str, dict] = {}
        banco = sup.estado.banco_grafo()
        for m, _info in sup.ligadas():
            if banco and m.tipo == "grafo":  # um banco que já existia faz o papel da peça
                continue
            try:
                d = sup.montar(m, _info)
            except Exception as ex:  # noqa: BLE001 (uma peça quebrada não segura as outras)
                print(f"  {m.titulo}: não deu para montar ({ex})")
                continue
            montadas[m.id] = d

            def escrever(d=d) -> None:  # noqa: ANN001
                for caminho, texto in d["arquivos"]:
                    caminho.parent.mkdir(parents=True, exist_ok=True)
                    caminho.write_text(texto, encoding="utf-8")
                if d["primeira_vez"] and not d["marca_primeira_vez"].exists():
                    for argv in d["primeira_vez"]:
                        r = subprocess.run(  # noqa: S603 (passo do manifesto assinado)
                            argv, cwd=d["pasta"], env={**os.environ, **d["ambiente"]}, capture_output=True, check=False
                        )
                        if r.returncode != 0:  # a saída não vai para a tela: pode ecoar o segredo
                            raise OSError(f"o passo de primeira vez saiu com {r.returncode}")
                    d["marca_primeira_vez"].write_text(time.strftime("%Y-%m-%d %H:%M:%S"), encoding="utf-8")

            out.append(
                Componente(
                    nome=m.id,
                    titulo=m.titulo,
                    comando=d["comando"],
                    pasta=d["pasta"],
                    ambiente=d["ambiente"],
                    saude=d["saude"],
                    espera_s=m.espera_segundos,
                    marca=d["marca"],
                    detalhe=lambda d=d: f"127.0.0.1:{d['portas']['porta']}",
                    preparar=escrever,
                    peca=True,
                )
            )
        if banco:
            from .banco_grafo import ESPERA_DOCKER_S, GrafoExistente

            g = GrafoExistente(banco)
            out.append(
                Componente(
                    nome="grafo",
                    titulo="Memória em grafo",
                    comando=None,
                    pasta=None,
                    ambiente={},
                    saude=g.saude,
                    espera_s=ESPERA_DOCKER_S,
                    marca="",
                    detalhe=lambda: banco["endereco"],
                    peca=False,
                    abrir=g.abrir,
                    nao_subiu=g.nao_subiu,
                    motivo=lambda: g.motivo,
                )
            )
        return out, sup.ambiente_api(montadas)

    def _herdar_whatsapp(self) -> None:
        """Quem ligou o WhatsApp pelo config.toml antes da peça não precisa digitar o número de novo."""
        from alice_pecas.estado import Estado

        est = Estado(self.cfg.base)
        m = est.manifesto("whatsapp")
        if m is None:
            return
        atual = (est.info("whatsapp") or {}).get("config") or {}
        z = self.cfg.whatsapp
        for campo, valor in (("numero", z.numero), ("aparelho", z.aparelho)):
            if valor and campo in m.config and not atual.get(campo):
                with contextlib.suppress(KeyError, ValueError):
                    est.ajustar("whatsapp", campo, valor)

    def _montar(self) -> list[Componente]:
        cfg = self.cfg
        e = cfg.embedding
        pecas, amb_pecas = self._pecas()
        nomes_pecas = {c.nome for c in pecas}
        out: list[Componente] = []
        if (e.gerenciado or e.token_arquivo) and ("ALICE_BUSCA" in amb_pecas or "busca" in nomes_pecas):
            print("  aviso: [embedding] em config.toml foi deixado de lado: a busca agora é escolhida pela Alice")
        elif e.gerenciado or e.token_arquivo:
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
        out += pecas
        z = cfg.whatsapp
        if z.ativo and "whatsapp" in nomes_pecas:
            print("  aviso: [whatsapp] em config.toml foi deixado de lado: o WhatsApp agora é uma peça")
        elif z.ativo:
            out.append(
                Componente(
                    nome="whatsapp",
                    titulo="worker do WhatsApp",
                    comando=[runtimes.node(cfg.base) or "node", str(PASTA_WHATSAPP / "index.js")],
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
        if n.ativo and "navegador" in nomes_pecas:
            print("  aviso: [navegador] em config.toml foi deixado de lado: o navegador agora é uma peça")
        elif n.ativo and n.caminho_pasta():
            pasta_nav = n.caminho_pasta()
            token_nav = Path(os.environ.get("ALICE_NAV_CONFIG", "~/.config/alice-navegador")).expanduser()
            out.append(
                Componente(
                    nome="navegador",
                    titulo="navegador da Alice",
                    # MCP por HTTP local e o canal de controle; o Chrome da Alice só abre quando ela precisa
                    comando=[runtimes.node(cfg.base) or "node", "src/servidor.ts", "--http"],
                    pasta=pasta_nav,
                    ambiente={},
                    saude=lambda: _http_ok(n.url + "/estado", token_nav / "admin.token"),
                    espera_s=n.espera_segundos,
                    marca="src/servidor.ts",
                    detalhe=lambda: n.url,
                )
            )
        amb = {
            "ALICE_PORTA": str(cfg.api.porta),
            "ALICE_HOME": str(cfg.base),
            "ALICE_API_TOKEN_ARQUIVO": str(self.token_api),
        }
        if z.ativo and "whatsapp" not in nomes_pecas:
            amb["ALICE_WHATSAPP"] = z.url
            amb["ALICE_WHATSAPP_TOKEN"] = str(cfg.base / "whatsapp.token")
        if e.token_arquivo and "ALICE_BUSCA" not in amb_pecas:
            amb["ALICE_SERVICO_TOKEN_ARQUIVO"] = str(e.caminho_token())
            amb["ALICE_SERVICO_URL"] = e.url
        amb.update(amb_pecas)
        amb.update(cfg.api.ambiente)
        out.append(
            Componente(
                nome="api",
                titulo="alice-api",
                comando=[self.py, "-m", "alice.api"],
                pasta=None,
                ambiente=amb,
                saude=lambda: _http_ok(cfg.api.url + "/api/saude", self.token_api),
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
                    ambiente={"ALICE_HOME": str(cfg.base), "ALICE_API_TOKEN_ARQUIVO": str(self.token_api)},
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
        """Registrado e ainda na conta (Sair da conta deixa o nó registrado, mas parado)."""
        no = self.cfg.base / "no"
        return (no / "no.json").exists() and not (no / "saiu-da-conta").exists()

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
            r = httpx.get(self.cfg.api.url + "/api/instancia", headers=self.cabecalho_api(), timeout=2)
        except httpx.HTTPError:
            return None
        if r.status_code == 404:
            return {}
        try:
            return r.json() if r.status_code == 200 else None
        except ValueError:
            return None

    def cabecalho_api(self) -> dict[str, str]:
        try:
            return {"Authorization": f"Bearer {self.token_api.read_text(encoding='utf-8').strip()}"}
        except OSError:
            return {}

    def porta_ocupada(self) -> bool:
        with socket.socket() as s:
            s.settimeout(1)
            return s.connect_ex(("127.0.0.1", self.cfg.api.porta)) == 0

    def pids_alice_api(self) -> list[int]:
        """Processos alice-api deste usuário para esta porta, subidos por qualquer caminho."""
        achados = []
        for pid, argv, amb in processos.do_usuario():
            if _e_alice_api(argv) and amb.get("ALICE_PORTA", "8766") == str(self.cfg.api.porta):
                achados.append(pid)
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
            if linha == "" or (linha and "alice" in linha):  # "" quando o sistema não deixa ler a linha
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
        if c.comando is None and c.abrir is not None:
            if c.abrir():
                avisar(f"  {c.titulo}: esperando o banco responder...")
                if self._esperar(c, None, avisar):
                    return True
            else:
                avisar(f"  {c.titulo}: o banco não responde")
            if c.nao_subiu is not None:
                c.nao_subiu()
            return False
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
                if dono := _dono_da_porta(p):
                    avisar(f"             Quem está nela: {dono}")
                avisar(f"             Pare esse programa ou troque [api] porta em {self.cfg.arquivo}.")
                return False
        avisar(f"  {c.titulo}: subindo...")
        if c.preparar is not None:
            try:
                c.preparar()
            except OSError as ex:
                avisar(f"  {c.titulo}: não consegui preparar os arquivos dela ({ex})")
                return False
        log = self.arquivo_log(c.nome).open("ab")
        log.write(f"\n--- iniciado em {time.strftime('%Y-%m-%d %H:%M:%S')} ---\n".encode())
        log.flush()
        kw = processos.opcoes_novo_grupo()
        try:
            proc = subprocess.Popen(  # noqa: S603 (comando da configuração do próprio usuário)
                c.comando,
                cwd=c.pasta,
                env={**os.environ, **c.ambiente},
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE if self.carimbar else log,
                stderr=subprocess.STDOUT,
                **kw,
            )
        except OSError as e:
            avisar(f"  {c.titulo}: não consegui rodar {c.comando[0]}: {e}")
            log.close()
            return False
        if self.carimbar:
            threading.Thread(target=_carimbar, args=(proc.stdout, log), name=f"log-{c.nome}", daemon=True).start()
        else:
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


def _carimbar(saida, log) -> None:  # noqa: ANN001
    """Copia a saída de uma parte para o log dela, com a hora no começo de cada linha."""
    with log, saida:
        for linha in iter(saida.readline, b""):
            log.write(time.strftime("%Y-%m-%d %H:%M:%S ").encode() + linha)
            log.flush()


def _e_alice_api(argv: list[str]) -> bool:
    """`python -m alice.api` ou o script `alice-api` (não confunde com alice-api-qualquer-coisa)."""
    for i, a in enumerate(argv):
        if a == "alice.api" and i > 0 and argv[i - 1] == "-m":
            return True
        if a and Path(a).name == "alice-api":
            return True
    return False


def _dono_da_porta(porta: int) -> str | None:
    """Qual programa escuta na porta, se o sistema deixa ver (no Mac, só os do próprio usuário)."""
    import psutil

    try:
        conexoes = psutil.net_connections(kind="tcp")
    except (psutil.Error, OSError):
        return None
    for c in conexoes:
        if c.status == psutil.CONN_LISTEN and c.laddr and c.laddr.port == porta and c.pid:
            try:
                return f"{psutil.Process(c.pid).name()} (pid {c.pid})"
            except psutil.Error:
                return f"pid {c.pid}"
    return None


def _encerrar_um(pid: int, espera: float = 10) -> None:
    """Para só este processo (ele pode não ser o líder do grupo e não ter subido os outros)."""
    processos.encerrar(pid, espera, arvore=False)


def _encerrar(pid: int, espera: float = 10) -> None:
    """Para o processo com tudo o que ele abriu."""
    processos.encerrar(pid, espera)
