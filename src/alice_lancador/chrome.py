"""Instalar o Google Chrome normal, pelo instalador oficial do Google (tela "Falta o Chrome", aprovada em 20/12/2026).

Nada de Chrome for Testing: é o Chrome de qualquer pessoa, que se atualiza sozinho. A Alice baixa o instalador do
próprio Google, confere que o arquivo é mesmo do Google e instala:

* **Windows**: o instalador "só para este usuário" (``needsadmin=false``), sem senha nem administrador. Confere a
  assinatura Authenticode do arquivo, que tem que ser válida e da Google LLC.
* **Mac**: o ``googlechrome.dmg``. Confere a assinatura do app (``codesign``) e a equipe do Google (EQHXZ8M8AV), e o
  Mac pede a senha do computador, numa janela dele, para copiar para Aplicativos.
* **Linux**: o ``.deb`` (Debian, Ubuntu) ou o ``.rpm`` (Fedora, openSUSE). Confere o hash do arquivo na lista do
  repositório do Google, e a assinatura dessa lista com a chave do Google (a impressão digital fica aqui, fixa). O
  sistema pede a senha na janela dele (``pkexec``), a mesma de instalar qualquer programa.

O que foi baixado fica numa pasta temporária, apagada no fim, dê certo ou não. Depois de instalado, o Chrome é um
programa comum: a Alice não o desinstala.
"""

from __future__ import annotations

import contextlib
import gzip
import hashlib
import os
import re
import shutil
import subprocess  # noqa: S404 (os instaladores do sistema; nunca com shell)
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any
from xml.etree import ElementTree  # noqa: S405 (a lista do repositório do Google, conferida pela assinatura antes)

import httpx

GOOGLE_EQUIPE_MAC = "EQHXZ8M8AV"
# As chaves com que o Google assina os repositórios do Chrome para Linux (Google Inc. Linux Package Signing
# Authority): a de 2016, que assina hoje, e a de 2007, que ainda vem no mesmo arquivo de chaves.
GOOGLE_CHAVES_LINUX = {"EB4C1BFD4F042F6DDDCCEC917721F63BD38B4796", "4CCA1EAF950CEE4AB83976DCA040830F7FAC5991"}
APP_CHROME = "{8A69D345-D564-463C-AFF1-A69D9E530F96}"
URL_WINDOWS = (
    "https://dl.google.com/tag/s/"
    f"appguid%3D{APP_CHROME.replace('{', '%7B').replace('}', '%7D')}"
    "%26iid%3D%7B00000000-0000-0000-0000-000000000000%7D%26lang%3Dpt-BR%26browser%3D4%26usagestats%3D0"
    "%26appname%3DGoogle%2520Chrome%26needsadmin%3Dfalse"
    "/chrome/install/ChromeStandaloneSetup64.exe"
)
URL_MAC = "https://dl.google.com/chrome/mac/universal/stable/GGRO/googlechrome.dmg"
URL_DEB = "https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb"
URL_RPM = "https://dl.google.com/linux/direct/google-chrome-stable_current_x86_64.rpm"
URL_CHAVE = "https://dl.google.com/linux/linux_signing_key.pub"
URL_DEB_REPO = "https://dl.google.com/linux/chrome/deb"
URL_RPM_REPO = "https://dl.google.com/linux/chrome/rpm/stable/x86_64"
PAGINA_CHROME = "https://www.google.com/chrome/"
# Espaço que o instalador precisa (o arquivo, o Chrome instalado e uma folga).
ESPACO_MB = 600

FRASES = {
    "rede": "A conexão caiu em {baixado} de {total} MB.",
    "assinatura": "O arquivo não tinha a assinatura do Google, então não instalei.",
    "espaco": "Falta espaço no disco: precisa de {precisa} MB livres e há {ha} MB.",
    "senha": "Você fechou a janela da senha.",
    "sistema": "Este sistema não tem um jeito de instalar o Chrome que a Alice conheça.",
    "instalador": "O instalador do Google não terminou: {detalhe}",
}


class ErroChrome(RuntimeError):
    def __init__(self, motivo: str, **extra: Any):
        super().__init__(motivo)
        self.motivo = motivo
        self.extra = extra


def sistema(plataforma: str = sys.platform) -> str:
    if plataforma.startswith("win"):
        return "windows"
    if plataforma == "darwin":
        return "mac"
    return "linux"


def pacote_linux(no_path: Callable[[str], str | None] = shutil.which) -> str | None:
    """deb onde há o apt (Debian, Ubuntu, Mint), rpm onde há o dnf, o zypper ou o rpm sozinho."""
    if no_path("apt-get") and no_path("dpkg"):
        return "deb"
    if no_path("dnf") or no_path("zypper") or no_path("rpm"):
        return "rpm"
    return None


def _rodar(cmd: list[str], **kw: Any) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, check=False, **kw)  # noqa: S603


class InstaladorChrome:
    def __init__(
        self,
        *,
        plataforma: str = sys.platform,
        http: httpx.Client | None = None,
        rodar: Callable[..., subprocess.CompletedProcess] = _rodar,
        no_path: Callable[[str], str | None] = shutil.which,
        espaco_livre: Callable[[str], int] | None = None,
        destino_mac: str = "/Applications",
        registrar: Callable[[str, str, str], None] | None = None,
    ):
        self.sistema = sistema(plataforma)
        self._http = http or httpx.Client(follow_redirects=True, timeout=httpx.Timeout(30, read=120))
        self._rodar = rodar
        self._no_path = no_path
        self._livre = espaco_livre or (lambda p: shutil.disk_usage(p).free)
        self._destino_mac = destino_mac
        self._registrar = registrar or (lambda _n, _p, _m: None)
        self._cancelar = threading.Event()
        self._processo: subprocess.Popen | None = None
        self._popen = subprocess.Popen if rodar is _rodar else None  # nos testes, o rodar falso faz tudo
        self.estado: dict[str, Any] | None = None  # {"fase", "baixado", "total", "erro", "motivo"}
        self._tamanho: tuple[float, int] | None = None

    # ------------------------------------------------------------------ ler
    def url(self) -> str | None:
        if self.sistema == "windows":
            return URL_WINDOWS
        if self.sistema == "mac":
            return URL_MAC
        tipo = pacote_linux(self._no_path)
        return {"deb": URL_DEB, "rpm": URL_RPM}.get(tipo or "")

    def tamanho(self) -> int:
        """O tamanho que o Google informa agora (guardado por uma hora)."""
        if self._tamanho and time.monotonic() - self._tamanho[0] < 3600:
            return self._tamanho[1]
        url, n = self.url(), 0
        if url:
            with contextlib.suppress(httpx.HTTPError, ValueError):
                r = self._http.head(url)
                n = int(r.headers.get("content-length") or 0)
        self._tamanho = (time.monotonic(), n)
        return n

    def dados(self) -> dict[str, Any]:
        return {
            "sistema": self.sistema,
            "pede_senha": self.sistema != "windows",
            "tamanho_bytes": self.tamanho(),
            # a página oficial, para quem prefere instalar sozinho (o app não guarda endereço de fora)
            "pagina": PAGINA_CHROME,
            "instalando": dict(self.estado) if self.estado else None,
        }

    # ------------------------------------------------------------------ instalar
    def instalar(self, depois: Callable[[], None]) -> None:
        if self.estado and self.estado["fase"] not in ("pronto", "erro"):
            raise RuntimeError("o Chrome já está instalando")
        self._cancelar.clear()
        self.estado = {"fase": "baixando", "baixado": 0, "total": 0, "erro": "", "motivo": ""}
        threading.Thread(target=self._instalar, args=(depois,), name="instalar-chrome", daemon=True).start()

    def mostrar_senha(self) -> None:
        """Traz para a frente a janela em que o Mac pede a senha (no Linux, a janela é do sistema)."""
        if self.sistema == "mac" and self.estado and self.estado["fase"] == "senha":
            self._rodar(["osascript", "-e", 'tell application "SecurityAgent" to activate'])

    def cancelar(self) -> None:
        """Antes de instalar, apaga o que baixou. Esperando a senha, fecha a janela dela (nada foi instalado)."""
        if not self.estado or self.estado["fase"] not in ("baixando", "conferindo", "senha"):
            raise RuntimeError("cancelar só antes de instalar")
        self._cancelar.set()
        proc = self._processo
        if proc is not None and self.estado["fase"] == "senha":
            with contextlib.suppress(OSError):
                proc.terminate()

    def _instalar(self, depois: Callable[[], None]) -> None:
        try:
            url = self.url()
            if not url:
                raise ErroChrome("sistema")
            with tempfile.TemporaryDirectory(prefix="alice-chrome-") as tmp:
                pasta = Path(tmp)
                arq = self.baixar_e_conferir(url, pasta)
                if self._cancelar.is_set():
                    raise ErroChrome("cancelado")
                self.estado["fase"] = "senha" if self.sistema != "windows" else "instalando"
                self._instalar_arquivo(arq, pasta)
            self.estado["fase"] = "abrindo"
            self._registrar("info", "navegador", "o Chrome foi instalado pelo instalador oficial do Google")
            depois()
        except ErroChrome as e:
            if e.motivo == "cancelado":
                self.estado = None
                self._registrar("info", "navegador", "instalação do Chrome cancelada; o que baixou foi apagado")
                return
            self.estado = {**(self.estado or {}), "fase": "erro", "motivo": e.motivo, "erro": self._frase(e)}
            self._registrar("erro", "navegador", f"o Chrome não instalou: {self.estado['erro']}")
        except Exception as e:  # noqa: BLE001 (o fio não pode morrer calado; a tela mostra o que houve)
            self.estado = {**(self.estado or {}), "fase": "erro", "motivo": "instalador", "erro": str(e)}
            self._registrar("erro", "navegador", f"o Chrome não instalou: {e}")

    def baixar_e_conferir(self, url: str, pasta: Path) -> Path:
        """Baixa o instalador do Google para ``pasta`` e confere que é mesmo do Google (o CI usa sozinho)."""
        if self.estado is None:
            self.estado = {"fase": "baixando", "baixado": 0, "total": 0, "erro": "", "motivo": ""}
        livre = self._livre(str(pasta))
        if livre < ESPACO_MB * 1_000_000:
            raise ErroChrome("espaco", precisa=ESPACO_MB, ha=livre // 1_000_000)
        arq = pasta / url.rsplit("/", 1)[-1]
        self._baixar(url, arq, self.tamanho())
        self.estado["fase"] = "conferindo"
        self._conferir(arq, pasta)
        return arq

    def _frase(self, e: ErroChrome) -> str:
        est = self.estado or {}
        dados = {
            "baixado": max(0, int(est.get("baixado", 0)) // 1_000_000),
            "total": max(1, int(est.get("total", 0)) // 1_000_000),
            "detalhe": e.motivo,
            **e.extra,
        }
        return FRASES.get(e.motivo, "{detalhe}").format(**dados)

    def _baixar(self, url: str, destino: Path, total: int) -> None:
        self.estado["total"] = total
        try:
            with self._http.stream("GET", url) as r:
                r.raise_for_status()
                self.estado["total"] = int(r.headers.get("content-length") or total or 0)
                with destino.open("wb") as f:
                    for bloco in r.iter_bytes(1 << 20):
                        if self._cancelar.is_set():
                            raise ErroChrome("cancelado")
                        f.write(bloco)
                        self.estado["baixado"] += len(bloco)
        except httpx.HTTPError:
            raise ErroChrome("rede") from None

    # ------------------------------------------------------------------ conferir
    def _conferir(self, arq: Path, pasta: Path) -> None:
        if self.sistema == "windows":
            return self._conferir_windows(arq)
        if self.sistema == "mac":
            with self._montado(arq, pasta) as app:
                return self._conferir_app_mac(app)
        return self._conferir_linux(arq, pasta)

    def _conferir_windows(self, arq: Path) -> None:
        ps = (
            "$s = Get-AuthenticodeSignature -LiteralPath $env:ALICE_ARQUIVO; "
            "if ($s.Status -eq 'Valid' -and $s.SignerCertificate.Subject -match 'O=Google LLC') { 'ok' } "
            'else { "nao $($s.Status) $($s.SignerCertificate.Subject)" }'
        )
        # Sem o PSModulePath de quem chamou: aberto de dentro do PowerShell 7, o Windows PowerShell herda os
        # módulos do 7 e não acha o Get-AuthenticodeSignature.
        env = {k: v for k, v in os.environ.items() if k.upper() != "PSMODULEPATH"}
        r = self._rodar(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", ps],
            env={**env, "ALICE_ARQUIVO": str(arq)},
        )
        if r.stdout.strip() != "ok":
            raise ErroChrome("assinatura", conferido=(r.stdout.strip() or (r.stderr or "").strip())[:300])

    def _conferir_linux(self, arq: Path, pasta: Path) -> None:
        """O hash do pacote tem que estar na lista do repositório do Google, e a lista assinada pela chave dele."""
        gpg = self._no_path("gpg") or self._no_path("gpgv")
        if not gpg:
            raise ErroChrome("assinatura")
        chaveiro = pasta / "google.gpg"
        chave = pasta / "google.pub"
        chave.write_bytes(self._get(URL_CHAVE))
        casa = pasta / "gnupg"
        casa.mkdir(mode=0o700)
        base = [
            self._no_path("gpg") or "gpg",
            *("--homedir", str(casa), "--batch", "--no-default-keyring", "--keyring", str(chaveiro)),
        ]
        self._rodar([*base, "--import", str(chave)])
        r = self._rodar([*base, "--with-colons", "--fingerprint"])
        digitais = {ln.split(":")[9] for ln in r.stdout.splitlines() if ln.startswith("fpr:")}
        if not digitais & GOOGLE_CHAVES_LINUX:
            raise ErroChrome("assinatura")
        sha = hashlib.sha256(arq.read_bytes()).hexdigest()
        if arq.suffix == ".deb":
            lista, assinatura = (
                self._get(f"{URL_DEB_REPO}/dists/stable/Release"),
                self._get(f"{URL_DEB_REPO}/dists/stable/Release.gpg"),
            )
        else:
            lista, assinatura = (
                self._get(f"{URL_RPM_REPO}/repodata/repomd.xml"),
                self._get(f"{URL_RPM_REPO}/repodata/repomd.xml.asc"),
            )
        (pasta / "lista").write_bytes(lista)
        (pasta / "lista.sig").write_bytes(assinatura)
        r = self._rodar([*base, "--status-fd", "1", "--verify", str(pasta / "lista.sig"), str(pasta / "lista")])
        validas = [ln for ln in r.stdout.splitlines() if " VALIDSIG " in ln]
        if r.returncode != 0 or not any(set(ln.split()) & GOOGLE_CHAVES_LINUX for ln in validas):
            raise ErroChrome("assinatura")
        if not self._hash_no_repositorio(arq.suffix, lista, sha):
            raise ErroChrome("assinatura")

    def _hash_no_repositorio(self, tipo: str, lista: bytes, sha: str) -> bool:
        if tipo == ".deb":
            texto = lista.decode("utf-8", "replace")
            for m in re.finditer(r"^ ([0-9a-f]{64})\s+\d+\s+(main/binary-amd64/Packages(?:\.gz)?)$", texto, re.M):
                esperado, nome = m.groups()
                bruto = self._get(f"{URL_DEB_REPO}/dists/stable/{nome}")
                if hashlib.sha256(bruto).hexdigest() != esperado:
                    return False
                pacotes = gzip.decompress(bruto) if nome.endswith(".gz") else bruto
                return f"SHA256: {sha}".encode() in pacotes
            return False
        raiz = ElementTree.fromstring(lista)  # noqa: S314 (lista conferida pela assinatura do Google)
        ns = {"r": "http://linux.duke.edu/metadata/repo"}
        for dado in raiz.findall("r:data", ns):
            if dado.get("type") != "primary":
                continue
            local = dado.find("r:location", ns)
            esperado = dado.find("r:checksum", ns)
            if local is None or esperado is None:
                return False
            bruto = self._get(f"{URL_RPM_REPO}/{local.get('href')}")
            if hashlib.sha256(bruto).hexdigest() != (esperado.text or "").strip():
                return False
            return sha.encode() in gzip.decompress(bruto)
        return False

    def _get(self, url: str) -> bytes:
        try:
            r = self._http.get(url)
            r.raise_for_status()
            return r.content
        except httpx.HTTPError:
            raise ErroChrome("rede") from None

    # ------------------------------------------------------------------ instalar o arquivo
    def _instalar_arquivo(self, arq: Path, pasta: Path) -> None:
        if self.sistema == "windows":
            r = self._rodar([str(arq), "/silent", "/install"], timeout=900)
            if r.returncode != 0:
                raise ErroChrome("instalador", detalhe=f"código {r.returncode}")
            return
        if self.sistema == "mac":
            return self._instalar_mac(arq, pasta)
        tipo = pacote_linux(self._no_path)
        pk = self._no_path("pkexec")
        if not pk:
            raise ErroChrome("sistema")
        if tipo == "deb":
            cmd = [pk, "apt-get", "install", "-y", str(arq)]
        elif self._no_path("dnf"):
            cmd = [pk, "dnf", "install", "-y", str(arq)]
        elif self._no_path("zypper"):
            cmd = [pk, "zypper", "--non-interactive", "install", str(arq)]
        else:
            cmd = [pk, "rpm", "-i", str(arq)]
        os.chmod(pasta, 0o755)  # noqa: S103 (o apt roda como outro usuário e precisa ler o pacote; só o pacote)
        os.chmod(arq, 0o644)
        r = self._rodar_com_senha(cmd)
        if r.returncode in (126, 127):  # pkexec: a janela foi fechada ou a senha não foi dada
            raise ErroChrome("senha")
        if r.returncode != 0:
            ultima = ((r.stderr or r.stdout).strip().splitlines() or [""])[-1]
            raise ErroChrome("instalador", detalhe=ultima)

    @contextlib.contextmanager
    def _montado(self, dmg: Path, pasta: Path):  # noqa: ANN202
        montado = pasta / f"montado-{time.monotonic_ns()}"
        montado.mkdir()
        r = self._rodar(["hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", str(montado), str(dmg)])
        if r.returncode != 0:
            raise ErroChrome("instalador", detalhe="o Mac não abriu o arquivo do Google")
        try:
            yield montado / "Google Chrome.app"
        finally:
            self._rodar(["hdiutil", "detach", str(montado), "-quiet"])

    def _conferir_app_mac(self, app: Path) -> None:
        # Sem --deep nem --strict: o app_mode_loader do Chrome é um modelo que o próprio Chrome assina ao criar
        # atalhos de app, e o framework tem links que o --strict recusa. O selo do app cobre o código de dentro, e
        # a regra exige um certificado da Apple (Developer ID) emitido para a equipe do Google.
        regra = f'anchor apple generic and certificate leaf[subject.OU] = "{GOOGLE_EQUIPE_MAC}"'
        ok = self._rodar(["codesign", "--verify", f"-R={regra}", str(app)])
        info = self._rodar(["codesign", "-dv", str(app)])
        if ok.returncode != 0 or f"TeamIdentifier={GOOGLE_EQUIPE_MAC}" not in (info.stderr + info.stdout):
            conferido = f"verify {ok.returncode}: {(ok.stderr or ok.stdout).strip()[:400]}"
            equipe = next((ln for ln in (info.stderr + info.stdout).splitlines() if "TeamIdentifier" in ln), "")
            raise ErroChrome("assinatura", conferido=f"{conferido}; {equipe or 'sem equipe'}")

    def _rodar_com_senha(self, cmd: list[str]) -> subprocess.CompletedProcess:
        """O passo que pede a senha (osascript no Mac, pkexec no Linux), que Cancelar pode fechar."""
        if self._popen is None:
            return self._rodar(cmd, timeout=900)
        self._processo = self._popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)  # noqa: S603
        try:
            saida, erro = self._processo.communicate(timeout=900)
        except subprocess.TimeoutExpired:
            self._processo.kill()
            saida, erro = self._processo.communicate()
        finally:
            codigo, self._processo = self._processo.returncode, None
        if self._cancelar.is_set():
            raise ErroChrome("cancelado")
        return subprocess.CompletedProcess(cmd, codigo, saida, erro)

    def _instalar_mac(self, dmg: Path, pasta: Path) -> None:
        with self._montado(dmg, pasta) as app:
            self._conferir_app_mac(app)  # de novo: o arquivo é o mesmo, mas a montagem é outra
            destino = f"{self._destino_mac}/Google Chrome.app"
            copiar = f"/usr/bin/ditto {_aspas(str(app))} {_aspas(destino)}"
            script = f"do shell script {_aspas(copiar)} with administrator privileges"
            r = self._rodar_com_senha(["osascript", "-e", script])
            if r.returncode != 0:
                cancelou = "-128" in r.stderr or "cancel" in r.stderr.lower()
                raise ErroChrome("senha" if cancelou else "instalador", detalhe=r.stderr.strip())


def _aspas(t: str) -> str:
    """Entre aspas para o AppleScript e o sh (os caminhos vêm daqui, nunca de fora)."""
    return '"' + t.replace("\\", "\\\\").replace('"', '\\"') + '"'
