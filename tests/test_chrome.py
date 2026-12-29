"""Instalar o Chrome normal pelo instalador oficial do Google: baixar, conferir que é do Google e instalar."""
# ruff: noqa: S603 (o gpg de verdade, com uma chave de teste numa pasta temporária)

from __future__ import annotations

import gzip
import hashlib
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx
import pytest

from alice_lancador import chrome as ch

PACOTE = b"pacote do chrome" * 1000


def _esperar(inst: ch.InstaladorChrome, fases=("abrindo", "erro"), s=5.0):
    fim = time.monotonic() + s
    while time.monotonic() < fim:
        if inst.estado is None or inst.estado["fase"] in fases:
            return
        time.sleep(0.02)
    raise AssertionError(f"parou em {inst.estado}")


def _rede(rotas: dict[str, bytes | int]):
    def responder(req: httpx.Request) -> httpx.Response:
        url = str(req.url)
        corpo = rotas.get(url)
        if corpo is None:
            return httpx.Response(404)
        if isinstance(corpo, int):
            return httpx.Response(corpo)
        headers = {"content-length": str(len(corpo))}
        return httpx.Response(200, content=b"" if req.method == "HEAD" else corpo, headers=headers)

    return httpx.Client(transport=httpx.MockTransport(responder), follow_redirects=True)


class Rodar:
    def __init__(self, respostas=None):
        self.cmds: list[list[str]] = []
        self.respostas = respostas or {}

    def __call__(self, cmd, **_kw):
        self.cmds.append(list(cmd))
        for chave, (rc, saida, erro) in self.respostas.items():
            if chave in " ".join(cmd):
                return subprocess.CompletedProcess(cmd, rc, saida, erro)
        return subprocess.CompletedProcess(cmd, 0, "", "")


def test_windows_baixa_confere_a_assinatura_e_instala_so_para_o_usuario(tmp_path):
    rodar = Rodar({"Get-AuthenticodeSignature": (0, "ok\n", "")})
    inst = ch.InstaladorChrome(
        plataforma="win32", http=_rede({ch.URL_WINDOWS: PACOTE}), rodar=rodar, espaco_livre=lambda _p: 10**12
    )
    assert inst.dados()["tamanho_bytes"] == len(PACOTE) and inst.dados()["pede_senha"] is False
    assert "needsadmin%3Dfalse" in ch.URL_WINDOWS  # só para este usuário, sem administrador
    feito: list[int] = []
    inst.instalar(lambda: feito.append(1))
    _esperar(inst)
    assert inst.estado["fase"] == "abrindo" and feito == [1]
    assert rodar.cmds[-1][1:] == ["/silent", "/install"]


def test_windows_sem_a_assinatura_do_google_nao_instala(tmp_path):
    rodar = Rodar({"Get-AuthenticodeSignature": (0, "nao\n", "")})
    inst = ch.InstaladorChrome(
        plataforma="win32", http=_rede({ch.URL_WINDOWS: PACOTE}), rodar=rodar, espaco_livre=lambda _p: 10**12
    )
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["motivo"] == "assinatura"
    assert inst.estado["erro"] == "O arquivo não tinha a assinatura do Google, então não instalei."
    assert not any("/install" in c for c in rodar.cmds)


def test_sem_espaco_e_conexao_que_cai(tmp_path):
    inst = ch.InstaladorChrome(
        plataforma="win32", http=_rede({ch.URL_WINDOWS: PACOTE}), rodar=Rodar(), espaco_livre=lambda _p: 210_000_000
    )
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["erro"] == "Falta espaço no disco: precisa de 600 MB livres e há 210 MB."

    def cai(req):
        if req.method == "HEAD":
            return httpx.Response(200, headers={"content-length": "100000000"})
        raise httpx.ReadError("caiu")

    inst = ch.InstaladorChrome(
        plataforma="win32",
        http=httpx.Client(transport=httpx.MockTransport(cai)),
        rodar=Rodar(),
        espaco_livre=lambda _p: 10**12,
    )
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["motivo"] == "rede" and inst.estado["erro"].startswith("A conexão caiu em 0 de 100 MB")


def test_mac_confere_a_equipe_do_google_e_pede_a_senha(tmp_path):
    rodar = Rodar({"codesign -dv": (0, "", f"TeamIdentifier={ch.GOOGLE_EQUIPE_MAC}\n")})
    inst = ch.InstaladorChrome(
        plataforma="darwin", http=_rede({ch.URL_MAC: PACOTE}), rodar=rodar, espaco_livre=lambda _p: 10**12
    )
    assert inst.dados()["pede_senha"] is True
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["fase"] == "abrindo"
    osa = [c for c in rodar.cmds if c[0] == "osascript"][0]
    assert "with administrator privileges" in osa[-1] and "/Applications/Google Chrome.app" in osa[-1]
    # o certificado tem que ser da Apple (Developer ID) e da equipe do Google, sem o --deep que recusa o Chrome
    verifica = next(c for c in rodar.cmds if c[:2] == ["codesign", "--verify"])
    assert "--deep" not in verifica and "--strict" not in verifica
    assert f'-R=anchor apple generic and certificate leaf[subject.OU] = "{ch.GOOGLE_EQUIPE_MAC}"' in verifica


def test_mac_outra_equipe_e_janela_fechada(tmp_path):
    rodar = Rodar({"codesign -dv": (0, "", "TeamIdentifier=OUTRA12345\n")})
    inst = ch.InstaladorChrome(
        plataforma="darwin", http=_rede({ch.URL_MAC: PACOTE}), rodar=rodar, espaco_livre=lambda _p: 10**12
    )
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["motivo"] == "assinatura"
    rodar = Rodar(
        {
            "codesign -dv": (0, "", f"TeamIdentifier={ch.GOOGLE_EQUIPE_MAC}\n"),
            "osascript": (1, "", "execution error: User canceled. (-128)"),
        }
    )
    inst = ch.InstaladorChrome(
        plataforma="darwin", http=_rede({ch.URL_MAC: PACOTE}), rodar=rodar, espaco_livre=lambda _p: 10**12
    )
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["erro"] == "Você fechou a janela da senha."


@pytest.fixture
def gpg_teste():
    gpg = shutil.which("gpg")
    if not gpg:
        pytest.skip("sem gpg neste computador")
    if sys.platform == "win32":
        # a conferência pelo gpg só roda no Linux; no Windows o gpg à mão é o do Git (MSYS), que é outro programa
        pytest.skip("a conferência do pacote do Linux só roda no Linux e no Mac")
    # pasta curta: o gpg-agent põe o socket dentro dela, e no Mac a pasta temporária passa do limite de caminho
    casa = Path(tempfile.mkdtemp(prefix="g", dir="/tmp"))  # noqa: S108
    casa.chmod(0o700)
    base = [gpg, "--homedir", str(casa), "--batch"]
    subprocess.run(
        [*base, "--passphrase", "", "--quick-gen-key", "Repositorio de teste <teste@exemplo.com>", "ed25519", "sign"],
        check=True,
        capture_output=True,
    )
    fpr = next(
        ln.split(":")[9]
        for ln in subprocess.run(
            [*base, "--with-colons", "--fingerprint"], check=True, capture_output=True, text=True
        ).stdout.splitlines()
        if ln.startswith("fpr:")
    )
    pub = subprocess.run([*base, "--export", "--armor"], check=True, capture_output=True).stdout
    yield base, fpr, pub
    subprocess.run([str(Path(gpg).with_name("gpgconf")), "--homedir", str(casa), "--kill", "gpg-agent"], check=False)
    shutil.rmtree(casa, ignore_errors=True)


def test_linux_deb_confere_o_hash_na_lista_assinada_do_repositorio(tmp_path, monkeypatch, gpg_teste):
    base, fpr, pub = gpg_teste
    sha = hashlib.sha256(PACOTE).hexdigest()
    pacotes = gzip.compress(f"Package: google-chrome-stable\nSHA256: {sha}\n".encode())
    release = (
        f"Origin: Google LLC\nSHA256:\n {hashlib.sha256(pacotes).hexdigest()} {len(pacotes)} "
        "main/binary-amd64/Packages.gz\n"
    ).encode()
    (tmp_path / "Release").write_bytes(release)
    subprocess.run([*base, "--detach-sign", "-o", str(tmp_path / "Release.gpg"), str(tmp_path / "Release")], check=True)
    monkeypatch.setattr(ch, "GOOGLE_CHAVES_LINUX", {fpr})
    rotas = {
        ch.URL_DEB: PACOTE,
        ch.URL_CHAVE: pub,
        f"{ch.URL_DEB_REPO}/dists/stable/Release": release,
        f"{ch.URL_DEB_REPO}/dists/stable/Release.gpg": (tmp_path / "Release.gpg").read_bytes(),
        f"{ch.URL_DEB_REPO}/dists/stable/main/binary-amd64/Packages.gz": pacotes,
    }
    instalou: list[list[str]] = []

    def rodar(cmd, **kw):
        if cmd[0].endswith("pkexec"):
            instalou.append(cmd)
            return subprocess.CompletedProcess(cmd, 0, "", "")
        return subprocess.run(cmd, capture_output=True, text=True, check=False, **kw)

    caminhos = {"apt-get": "/usr/bin/apt-get", "dpkg": "/usr/bin/dpkg", "pkexec": "/usr/bin/pkexec"}
    inst = ch.InstaladorChrome(
        plataforma="linux",
        http=_rede(rotas),
        rodar=rodar,
        no_path=lambda n: caminhos.get(n) or shutil.which(n),
        espaco_livre=lambda _p: 10**12,
    )
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["fase"] == "abrindo", inst.estado
    assert instalou and instalou[0][1:4] == ["apt-get", "install", "-y"]

    # outro pacote, que não está na lista assinada: não instala
    instalou.clear()
    rotas[ch.URL_DEB] = b"outra coisa"
    inst = ch.InstaladorChrome(
        plataforma="linux",
        http=_rede(rotas),
        rodar=rodar,
        no_path=lambda n: caminhos.get(n) or shutil.which(n),
        espaco_livre=lambda _p: 10**12,
    )
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["motivo"] == "assinatura" and not instalou

    # a lista assinada por outra chave: não instala
    monkeypatch.setattr(ch, "GOOGLE_CHAVES_LINUX", {"0" * 40})
    rotas[ch.URL_DEB] = PACOTE
    inst = ch.InstaladorChrome(
        plataforma="linux",
        http=_rede(rotas),
        rodar=rodar,
        no_path=lambda n: caminhos.get(n) or shutil.which(n),
        espaco_livre=lambda _p: 10**12,
    )
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["motivo"] == "assinatura" and not instalou


def test_linux_janela_da_senha_fechada(tmp_path, monkeypatch):
    inst = ch.InstaladorChrome(
        plataforma="linux",
        no_path=lambda n: "/usr/bin/" + n if n != "dnf" else None,
        rodar=lambda cmd, **_kw: subprocess.CompletedProcess(cmd, 126, "", ""),
    )

    def baixado(_url, pasta):
        (pasta / "x.deb").write_bytes(b"deb")
        return pasta / "x.deb"

    monkeypatch.setattr(inst, "baixar_e_conferir", baixado)
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["erro"] == "Você fechou a janela da senha."


def test_cancelar_antes_de_instalar_apaga_e_volta(tmp_path):
    lento = {"n": 0}

    def responder(req):
        if req.method == "HEAD":
            return httpx.Response(200, headers={"content-length": str(50 << 20)})

        def pedacos():
            for _ in range(50):
                lento["n"] += 1
                time.sleep(0.01)
                yield b"x" * (1 << 20)

        return httpx.Response(200, content=pedacos(), headers={"content-length": str(50 << 20)})

    inst = ch.InstaladorChrome(
        plataforma="win32",
        http=httpx.Client(transport=httpx.MockTransport(responder)),
        rodar=Rodar(),
        espaco_livre=lambda _p: 10**12,
    )
    inst.instalar(lambda: pytest.fail("não podia instalar"))
    fim = time.monotonic() + 3
    while lento["n"] < 3 and time.monotonic() < fim:
        time.sleep(0.01)
    inst.cancelar()
    fim = time.monotonic() + 3
    while inst.estado is not None and time.monotonic() < fim:
        time.sleep(0.02)
    assert inst.estado is None


def test_linux_sem_apt_nem_rpm():
    inst = ch.InstaladorChrome(plataforma="linux", no_path=lambda _n: None)
    assert inst.url() is None
    inst.instalar(lambda: None)
    _esperar(inst)
    assert inst.estado["motivo"] == "sistema"
