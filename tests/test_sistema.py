"""O que muda de um sistema para outro: arquivos só do usuário, processos e o cofre do sistema."""

import os
import subprocess
import sys
import time

import pytest

from alice_sistema import arquivos, chaveiro, pastas, processos

USUARIO = "S-1-5-21-111-222-333-1001"


@pytest.mark.parametrize(
    ("sddl", "privado"),
    [
        (f"D:P(A;;FA;;;{USUARIO})(A;;FA;;;SY)", True),
        (f"D:AI(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;FA;;;{USUARIO})", True),  # padrão da pasta pessoal
        (f"D:P(A;;FA;;;{USUARIO})(A;;FR;;;BU)", False),  # Usuários (todo mundo com conta no PC)
        (f"D:P(A;;FA;;;{USUARIO})(A;;FR;;;WD)", False),  # Todos
        (f"D:P(A;;FA;;;{USUARIO})(A;;FR;;;S-1-5-21-111-222-333-1002)", False),  # outra pessoa
        (f"D:P(A;;FA;;;{USUARIO})(D;;FA;;;WD)", True),  # negar não abre nada
        (f"D:P(A;;FA;;;{USUARIO})(A;OICIIO;GA;;;CO)", True),  # só herança: não vale para o arquivo
        ("D:NO_ACCESS_CONTROL", False),
        ("O:BAG:SY", False),
    ],
)
def test_lista_de_acesso_do_windows(sddl, privado):
    assert arquivos.sddl_privado(sddl, USUARIO) is privado


def test_gravar_privado_cria_so_para_o_usuario_e_troca_de_uma_vez(tmp_path):
    arq = tmp_path / "sub" / "segredo"
    arquivos.gravar_privado(arq, "um")
    assert arq.read_text() == "um" and arquivos.e_privado(arq)
    arquivos.gravar_privado(arq, b"dois")
    assert arq.read_bytes() == b"dois" and arquivos.e_privado(arq)
    assert [p.name for p in arq.parent.iterdir()] == ["segredo"]  # sem .tmp para trás


def test_gravar_exclusivo_nao_mexe_no_que_existe(tmp_path):
    arq = tmp_path / "token"
    arquivos.gravar_privado(arq, "primeiro", exclusivo=True)
    with pytest.raises(FileExistsError):
        arquivos.gravar_privado(arq, "segundo", exclusivo=True)
    assert arq.read_text() == "primeiro"


@pytest.mark.skipif(arquivos.WINDOWS, reason="modo de arquivo do POSIX")
def test_ler_privado_recusa_arquivo_que_outros_leem(tmp_path):
    arq = tmp_path / "token"
    arq.write_text("x")
    os.chmod(arq, 0o644)
    with pytest.raises(arquivos.ArquivoAberto, match="chmod 600"):  # o que dizer no Linux e no Mac
        arquivos.ler_privado(arq, nome="token")
    arquivos.restringir(arq)
    assert arquivos.ler_privado(arq) == "x"


@pytest.mark.skipif(not arquivos.WINDOWS, reason="lista de acesso do Windows")
def test_restringir_no_windows_tira_os_outros_usuarios(tmp_path):
    arq = tmp_path / "token"
    arq.write_text("x")
    subprocess.run(["icacls", str(arq), "/grant", "*S-1-5-32-545:R"], check=True, capture_output=True)  # noqa: S603, S607
    assert not arquivos.e_privado(arq)
    with pytest.raises(arquivos.ArquivoAberto):
        arquivos.ler_privado(arq)
    arquivos.restringir(arq)
    assert arquivos.e_privado(arq) and arquivos.ler_privado(arq) == "x"


def test_criar_pasta_privada_so_mexe_em_pasta_nova(tmp_path):
    nova = arquivos.criar_pasta_privada(tmp_path / "a" / "b")
    assert nova.is_dir() and arquivos.e_privado(nova)


def test_pastas_da_alice_seguem_alice_home(tmp_path):
    env = {"ALICE_HOME": str(tmp_path / "com espaço")}
    assert pastas.base(env) == tmp_path / "com espaço"
    assert pastas.runtimes(env) == tmp_path / "com espaço" / "runtimes"
    assert pastas.pecas(env).name == "pecas" and pastas.modelos(env).name == "modelos"
    assert pastas.base({}).name == ".alice"


# --- processos -------------------------------------------------------------------------------------------

NETO = (
    "import subprocess, sys, time; "
    "subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)']); time.sleep(120)"
)


def _filhos(pid: int) -> list[int]:
    import psutil

    for _ in range(100):
        # no Windows, um processo sem janela ganha também um conhost.exe filho: só o python interessa
        f = [p.pid for p in psutil.Process(pid).children(recursive=True) if "python" in p.name().lower()]
        if f:
            return f
        time.sleep(0.05)
    raise AssertionError("o filho não subiu")


def test_existe_e_linha_de_comando():
    p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)", "marca-do-teste"])  # noqa: S603
    try:
        assert processos.existe(p.pid)
        assert "marca-do-teste" in (processos.linha_de_comando(p.pid) or "")
    finally:
        p.kill()
        p.wait()
    assert not processos.existe(p.pid) and processos.linha_de_comando(p.pid) is None
    assert not processos.existe(0) and not processos.existe("12") and not processos.existe(True)


def test_encerrar_para_a_arvore_toda():
    """O navegador da Alice abre o Chrome, o claude abre ferramentas: parar o pai não pode deixar filho para trás."""
    p = subprocess.Popen([sys.executable, "-c", NETO], **processos.opcoes_novo_grupo())  # noqa: S603
    (neto,) = _filhos(p.pid)
    processos.encerrar(p.pid, espera=5)
    p.wait(timeout=10)
    for _ in range(50):
        if not processos.existe(neto):
            break
        time.sleep(0.1)
    assert not processos.existe(neto)


def test_encerrar_so_um_deixa_os_filhos():
    p = subprocess.Popen([sys.executable, "-c", NETO])  # noqa: S603
    (neto,) = _filhos(p.pid)
    try:
        processos.encerrar(p.pid, espera=5, arvore=False)
        p.wait(timeout=10)
        assert processos.existe(neto)
    finally:
        processos.encerrar(neto, espera=1)


def test_do_usuario_acha_processo_com_o_ambiente():
    env = {**os.environ, "ALICE_TESTE_MARCA": "achei"}
    p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"], env=env)  # noqa: S603
    try:
        for _ in range(50):
            achados = {pid: amb for pid, _argv, amb in processos.do_usuario() if pid == p.pid}
            if achados:
                break
            time.sleep(0.1)
        assert achados[p.pid].get("ALICE_TESTE_MARCA") == "achei"
    finally:
        p.kill()
        p.wait()


# --- cofre do sistema ------------------------------------------------------------------------------------


def test_chaveiro_separa_por_pasta_e_le_de_volta(tmp_path):
    from alice_sistema import chaveiro as ch

    ch.gravar(tmp_path / "a", "chave", "1")
    ch.gravar(tmp_path / "b", "chave", "2")
    assert ch.ler(tmp_path / "a", "chave") == "1" and ch.ler(tmp_path / "b", "chave") == "2"
    ch.apagar(tmp_path / "a", "chave")
    assert ch.ler(tmp_path / "a", "chave") is None


def test_chaveiro_desligado_ou_ausente(monkeypatch, tmp_path):
    monkeypatch.setenv("ALICE_CHAVEIRO", "desligado")
    assert not chaveiro.disponivel()
    with pytest.raises(chaveiro.ChaveiroIndisponivel):
        chaveiro.ler(tmp_path, "x")
    monkeypatch.delenv("ALICE_CHAVEIRO")
    import keyring
    from keyring.backends import fail

    monkeypatch.setattr(keyring, "get_keyring", lambda: fail.Keyring())
    assert not chaveiro.disponivel()


def test_chaveiro_que_nao_responde_nao_segura_a_alice(monkeypatch, tmp_path, chaveiro):
    import threading

    trava = threading.Event()
    monkeypatch.setattr(chaveiro, "get_password", lambda *a: trava.wait(5))
    import keyring

    monkeypatch.setattr(keyring, "get_password", chaveiro.get_password)
    monkeypatch.setenv("ALICE_CHAVEIRO_ESPERA", "0.2")
    from alice_sistema import chaveiro as ch

    with pytest.raises(ch.ChaveiroSemResposta):
        ch.ler(tmp_path, "x")
    trava.set()
