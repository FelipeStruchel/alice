"""O banco de grafo que já existe neste PC (Ajustes > Memória, "Usar um que já existe").

Testar a conexão fala Bolt direto (o protocolo do Neo4j), sem o driver: o núcleo não traz o pacote ``neo4j`` e o
teste precisa funcionar antes de qualquer peça. Só o necessário: o aperto de mão, HELLO/LOGON com usuário e senha
e uma contagem de nós. Também abre o Docker Desktop quando o banco roda nele.
"""

from __future__ import annotations

import contextlib
import os
import shutil
import socket
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from alice_sistema import processos

VERSAO_MINIMA = (5, 26)  # a do graphiti-core que a Alice usa
ESPERA_S = 5.0


class ErroBolt(Exception):
    def __init__(self, codigo: str, mensagem: str = ""):
        super().__init__(mensagem or codigo)
        self.codigo = codigo


# ------------------------------------------------------------------ PackStream (só o que o teste usa)
def _empacotar(v: Any) -> bytes:
    if v is None:
        return b"\xc0"
    if v is True:
        return b"\xc3"
    if v is False:
        return b"\xc2"
    if isinstance(v, int):
        if -16 <= v <= 127:
            return struct.pack(">b", v)
        return b"\xcb" + struct.pack(">q", v)
    if isinstance(v, str):
        b = v.encode("utf-8")
        n = len(b)
        if n < 16:
            return bytes([0x80 | n]) + b
        if n < 256:
            return b"\xd0" + bytes([n]) + b
        return b"\xd1" + struct.pack(">H", n) + b
    if isinstance(v, list):
        return bytes([0x90 | len(v)]) + b"".join(_empacotar(x) for x in v)
    if isinstance(v, dict):
        return bytes([0xA0 | len(v)]) + b"".join(_empacotar(k) + _empacotar(x) for k, x in v.items())
    raise TypeError(type(v).__name__)


class _Leitor:
    def __init__(self, dados: bytes):
        self.d, self.i = dados, 0

    def _ler(self, n: int) -> bytes:
        b = self.d[self.i : self.i + n]
        self.i += n
        return b

    def _tam(self, m: int, base: int, grande: tuple[int, int, int]) -> int:
        if base <= m < base + 16:
            return m - base
        fmt = {grande[0]: ">B", grande[1]: ">H", grande[2]: ">I"}[m]
        return struct.unpack(fmt, self._ler(struct.calcsize(fmt)))[0]

    def valor(self) -> Any:  # noqa: C901, PLR0911, PLR0912
        m = self._ler(1)[0]
        if m == 0xC0:
            return None
        if m in (0xC2, 0xC3):
            return m == 0xC3
        if m < 0x80 or m >= 0xF0:
            return struct.unpack(">b", bytes([m]))[0]
        if m == 0xC1:
            return struct.unpack(">d", self._ler(8))[0]
        if m in (0xC8, 0xC9, 0xCA, 0xCB):
            fmt = {0xC8: ">b", 0xC9: ">h", 0xCA: ">i", 0xCB: ">q"}[m]
            return struct.unpack(fmt, self._ler(struct.calcsize(fmt)))[0]
        if 0x80 <= m < 0x90 or m in (0xD0, 0xD1, 0xD2):
            return self._ler(self._tam(m, 0x80, (0xD0, 0xD1, 0xD2))).decode("utf-8")
        if 0x90 <= m < 0xA0 or m in (0xD4, 0xD5, 0xD6):
            return [self.valor() for _ in range(self._tam(m, 0x90, (0xD4, 0xD5, 0xD6)))]
        if 0xA0 <= m < 0xB0 or m in (0xD8, 0xD9, 0xDA):
            n = self._tam(m, 0xA0, (0xD8, 0xD9, 0xDA))
            return {self.valor(): self.valor() for _ in range(n)}
        if 0xB0 <= m < 0xC0:
            n = m - 0xB0
            assinatura = self._ler(1)[0]
            return ("struct", assinatura, [self.valor() for _ in range(n)])
        if m in (0xCC, 0xCD, 0xCE):  # bytes
            fmt = {0xCC: ">B", 0xCD: ">H", 0xCE: ">I"}[m]
            return self._ler(struct.unpack(fmt, self._ler(struct.calcsize(fmt)))[0])
        raise ErroBolt("protocolo", f"marcador desconhecido 0x{m:02x}")


class _Bolt:
    def __init__(self, s: socket.socket):
        self.s = s

    def _receber(self, n: int) -> bytes:
        b = b""
        while len(b) < n:
            parte = self.s.recv(n - len(b))
            if not parte:
                raise ErroBolt("sem_resposta", "o banco fechou a conexão")
            b += parte
        return b

    def mandar(self, assinatura: int, *campos: Any) -> None:
        corpo = bytes([0xB0 | len(campos), assinatura]) + b"".join(_empacotar(c) for c in campos)
        self.s.sendall(struct.pack(">H", len(corpo)) + corpo + b"\x00\x00")

    def receber(self) -> tuple[int, list[Any]]:
        corpo = b""
        while True:
            (n,) = struct.unpack(">H", self._receber(2))
            if n == 0:
                if corpo:
                    break
                continue  # NOOP
            corpo += self._receber(n)
        v = _Leitor(corpo).valor()
        if not (isinstance(v, tuple) and v[0] == "struct"):
            raise ErroBolt("protocolo", "resposta sem estrutura")
        return v[1], v[2]

    def resposta(self) -> dict[str, Any]:
        """Lê até SUCCESS (devolve os metadados) ou FAILURE (levanta ErroBolt com o código do Neo4j)."""
        while True:
            sig, campos = self.receber()
            if sig == 0x70:
                return campos[0] if campos else {}
            if sig == 0x7F:
                meta = campos[0] if campos else {}
                raise ErroBolt(str(meta.get("code", "")), str(meta.get("message", "")))
            if sig == 0x7E:  # IGNORED
                raise ErroBolt("ignorado")


def _versao(servidor: str) -> tuple[int, ...]:
    """``Neo4j/5.26.0`` -> (5, 26, 0)."""
    numeros = servidor.split("/")[-1].split("-")[0].split(".")
    out = []
    for n in numeros:
        if not n.isdigit():
            break
        out.append(int(n))
    return tuple(out)


def endereco_valido(endereco: str) -> tuple[str, int]:
    u = urlsplit(endereco.strip())
    if u.scheme not in ("bolt", "neo4j") or not u.hostname:
        raise ValueError("o endereço precisa ser como bolt://127.0.0.1:7687")
    return u.hostname, u.port or 7687


def conectar(endereco: str, usuario: str, senha: str, *, espera: float = ESPERA_S) -> dict[str, Any]:
    """Abre uma conexão Bolt, entra e conta os nós. Levanta ErroBolt ou OSError."""
    host, porta = endereco_valido(endereco)
    with socket.create_connection((host, porta), timeout=espera) as s:
        s.settimeout(espera)
        # Bolt 5.4 até 5.0, e 4.4 (só para dizer a versão de um banco antigo).
        s.sendall(b"\x60\x60\xb0\x17" + bytes([0, 4, 4, 5]) + bytes([0, 0, 4, 4]) + b"\x00" * 8)
        resp = b""
        while len(resp) < 4:
            parte = s.recv(4 - len(resp))
            if not parte:
                raise ErroBolt("sem_resposta", "não é um banco Neo4j, ou ele fechou a conexão")
            resp += parte
        major, minor = resp[3], resp[2]
        if major == 0:
            raise ErroBolt("versao_antiga", "antiga")
        b = _Bolt(s)
        agente = "alice/1"
        auth = {"scheme": "basic", "principal": usuario, "credentials": senha}
        if (major, minor) >= (5, 1):
            hello: dict[str, Any] = {"user_agent": agente}
            if (major, minor) >= (5, 3):
                hello["bolt_agent"] = {"product": agente}
            b.mandar(0x01, hello)
            meta = b.resposta()
            b.mandar(0x6A, auth)
            b.resposta()
        else:
            b.mandar(0x01, {"user_agent": agente, **auth})
            meta = b.resposta()
        servidor = str(meta.get("server", ""))
        versao = _versao(servidor)
        if versao and versao[:2] < VERSAO_MINIMA:
            raise ErroBolt("versao", ".".join(str(x) for x in versao[:2]))
        b.mandar(0x10, "MATCH (n) RETURN count(n)", {}, {})
        b.resposta()
        b.mandar(0x3F, {"n": -1})
        nos = 0
        while True:
            sig, campos = b.receber()
            if sig == 0x71:
                nos = int(campos[0][0])
            elif sig == 0x70:
                break
            elif sig == 0x7F:
                raise ErroBolt(str((campos[0] or {}).get("code", "")))
        with contextlib.suppress(OSError):
            b.mandar(0x02)
        return {"nos": nos, "versao": ".".join(str(x) for x in versao[:2])}


def testar(endereco: str, usuario: str, senha: str, *, docker: bool = False) -> dict[str, Any]:
    """O resultado do botão "Testar a conexão" (quadros 1 e 4 de "Banco do grafo que já existe")."""
    try:
        r = conectar(endereco, usuario, senha)
    except ValueError as e:
        return {"resultado": "endereco", "mensagem": str(e)}
    except ErroBolt as e:
        if e.codigo.startswith("Neo.ClientError.Security"):
            return {"resultado": "recusou"}
        if e.codigo in ("versao", "versao_antiga"):
            return {"resultado": "versao", "versao": str(e)}
        return {"resultado": "sem_resposta"}
    except OSError:
        if docker and not docker_rodando():
            return {"resultado": "docker_fechado"}
        return {"resultado": "sem_resposta"}
    return {"resultado": "ok", **r}


def respondendo(endereco: str) -> bool:
    """A porta do banco aceita conexão (a saúde da parte "Memória em grafo" com o banco que já existia)."""
    try:
        host, porta = endereco_valido(endereco)
        with socket.create_connection((host, porta), timeout=2):
            return True
    except (OSError, ValueError):
        return False


# ------------------------------------------------------------------ Docker Desktop
def _arquivos_de_programas() -> Path:
    padrao = r"C:\Program Files"  # amarracao: ok (o padrão do Windows quando a variável PROGRAMFILES falta)
    return Path(os.environ.get("PROGRAMFILES", padrao))


def _docker_cli() -> str | None:
    achado = shutil.which("docker")
    if achado:
        return achado
    if sys.platform == "win32":
        p = _arquivos_de_programas() / "Docker" / "Docker" / "resources" / "bin"
        if (p / "docker.exe").exists():
            return str(p / "docker.exe")
    if sys.platform == "darwin" and Path("/usr/local/bin/docker").exists():
        return "/usr/local/bin/docker"
    return None


def _app_docker() -> Path | None:
    if sys.platform == "win32":
        p = _arquivos_de_programas() / "Docker" / "Docker" / "Docker Desktop.exe"
        return p if p.exists() else None
    if sys.platform == "darwin":
        p = Path("/Applications/Docker.app")
        return p if p.exists() else None
    return None


def docker_instalado() -> bool:
    if sys.platform.startswith("linux"):
        return _docker_cli() is not None or Path("/opt/docker-desktop").exists()
    return _app_docker() is not None or _docker_cli() is not None


def docker_rodando() -> bool:
    cli = _docker_cli()
    if cli is None:
        return False
    try:
        r = subprocess.run(  # noqa: S603 (o docker do próprio sistema)
            [cli, "info", "--format", "{{.ServerVersion}}"],
            capture_output=True,
            timeout=15,
            check=False,
            **processos.sem_janela(),
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return r.returncode == 0


def abrir_docker() -> bool:
    """Pede ao sistema para abrir o Docker Desktop. Devolve se conseguiu pedir (não se ele já subiu)."""
    if sys.platform == "win32":
        app = _app_docker()
        if app is None:
            return False
        argv = [str(app)]
    elif sys.platform == "darwin":
        argv = ["open", "-a", "Docker"]
    else:
        argv = ["systemctl", "--user", "start", "docker-desktop"]
    try:
        subprocess.Popen(  # noqa: S603 (o Docker Desktop do próprio sistema)
            argv,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            **processos.opcoes_novo_grupo(),
        )
    except OSError:
        return False
    return True


ESPERA_DOCKER_S = 120  # "O Docker Desktop não abriu em 2 minutos" (tela Docker 2)


class GrafoExistente:
    """A parte "Memória em grafo" quando o banco é um que já existia: a Alice não sobe nada, só confere a porta e,
    se ele roda no Docker Desktop fechado, abre o Docker (com "Abrir o Docker Desktop sozinha" marcado).

    ``motivo`` diz à tela de Este computador o que aconteceu: ``abrindo_docker`` enquanto liga, e, se não subiu,
    ``docker_nao_abriu``, ``docker_desinstalado``, ``docker_sem_grafo`` ou ``""`` (o texto de sempre)."""

    def __init__(self, banco: dict[str, Any]):
        self.banco = banco
        self.motivo = ""

    def saude(self) -> bool:
        return respondendo(self.banco["endereco"])

    def abrir(self) -> bool:
        """Antes de esperar o banco: devolve se vale esperar (False: não subiu, com o motivo)."""
        self.motivo = ""
        if not self.banco.get("docker"):
            return False
        if docker_rodando():
            return True  # o Docker está aberto: o banco pode estar subindo
        if not docker_instalado():
            self.motivo = "docker_desinstalado"
            return False
        if not self.banco.get("abrir_docker"):
            return False
        if not abrir_docker():
            self.motivo = "docker_nao_abriu"
            return False
        self.motivo = "abrindo_docker"
        return True

    def nao_subiu(self) -> None:
        """Depois de esperar sem resposta: por quê."""
        if self.banco.get("docker"):
            self.motivo = "docker_sem_grafo" if docker_rodando() else "docker_nao_abriu"
