"""Teste de amarração: nada no código nem nos passos de instalação aponta para uma máquina em particular.

A Alice roda nativa no Linux, no Windows e no Mac, em qualquer computador. Este teste falha se o código citar
pastas de alguém (~/projetos, um serviço que mora no PC de quem desenvolve), o WSL, o cmd.exe, o /proc do Linux,
caminhos fixos do Windows ou o nome do computador em que os testes rodam.

Quando um ponto trata de um sistema de propósito, a linha leva o comentário ``amarracao: ok`` com o motivo.
"""

import re
import socket
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]

PROIBIDOS = {
    "pasta de projetos de alguém": r"~/projetos|/home/[a-z_][\w.-]*/projetos",
    "serviço que mora no PC de quem desenvolve": r"exportia|servico\.sh",
    "disco do Windows visto do WSL": r"/mnt/[a-z]/",
    "WSL": r"\bwsl\b",
    "cmd.exe": r"\bcmd\.exe\b",
    "/proc do Linux": r"/proc\b",
    "caminho fixo do Windows": r"program files|c:\\\\users\\\\(?!<)",
}

LUGARES = [
    "src/**/*.py",
    "conectores/*/src/**/*.py",
    "instalar/*",
    "whatsapp/*.js",
    "pyproject.toml",
    "README.md",
    "whatsapp/README.md",
    "docs/conectores.md",
    "docs/grafo.md",
]

LIBERADO = "amarracao: ok"


def _arquivos() -> list[Path]:
    vistos: set[Path] = set()
    for padrao in LUGARES:
        for p in RAIZ.glob(padrao):
            if p.is_file() and "node_modules" not in p.parts and ".egg-info" not in str(p):
                vistos.add(p)
    return sorted(vistos)


def _nome_desta_maquina() -> str | None:
    nome = socket.gethostname().split(".")[0].strip().lower()
    genericos = {"localhost", "runner", "ubuntu", "debian", "windows", "mac", "macbook", "pc", "desktop", "laptop"}
    if len(nome) < 4 or nome in genericos or re.fullmatch(r"[0-9a-f]{8,}", nome):
        return None  # contêiner e runner têm nome sorteado
    return nome


def _nome(arq: Path) -> str:
    try:
        return arq.relative_to(RAIZ).as_posix()
    except ValueError:
        return arq.name


def _achados(arquivos: list[Path], proibidos: dict[str, str]) -> list[str]:
    regras = {motivo: re.compile(r, re.IGNORECASE) for motivo, r in proibidos.items()}
    achados = []
    for arq in arquivos:
        try:
            texto = arq.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for n, linha in enumerate(texto.splitlines(), 1):
            if LIBERADO in linha:
                continue
            for motivo, regra in regras.items():
                if regra.search(linha):
                    achados.append(f"{_nome(arq)}:{n}: {motivo}: {linha.strip()[:100]}")
    return achados


def test_nada_aponta_para_uma_maquina_em_particular():
    proibidos = dict(PROIBIDOS)
    if nome := _nome_desta_maquina():
        proibidos["nome deste computador"] = rf"\b{re.escape(nome)}\b"
    achados = _achados(_arquivos(), proibidos)
    assert not achados, "Amarrado a uma máquina (ou marque a linha com 'amarracao: ok' e o motivo):\n" + "\n".join(
        achados
    )


def test_o_teste_pega_o_que_deve(tmp_path):
    arq = tmp_path / "x.py"
    arq.write_text(
        'PASTA = "~/projetos/exportia"\n'
        'CHROME = "C:\\\\Program Files\\\\Google"\n'
        "ok = '/usr/lib/wsl/lib'  # amarracao: ok (de propósito)\n"
        "with open('/proc/1/stat'): pass\n",
        encoding="utf-8",
    )
    achados = " | ".join(_achados([arq], PROIBIDOS))
    for motivo in ("pasta de projetos de alguém", "caminho fixo do Windows", "/proc do Linux"):
        assert motivo in achados
    assert "WSL" not in achados
