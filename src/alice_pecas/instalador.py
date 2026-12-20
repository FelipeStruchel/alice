"""Instala, atualiza, volta e remove peças pelo manifesto do catálogo.

Instalar uma peça:

1. as dependências dela primeiro (``depende``);
2. o pacote do sistema (e da variante, placa ou processador), conferido pelo sha256 antes de abrir;
3. o runtime: Python num ambiente próprio da peça (pelo uv da Alice, com as dependências travadas por hash),
   o Node portátil da Alice ou o Java que o catálogo traz, em ``~/.alice/runtimes``;
4. os modelos, arquivo por arquivo, cada um com hash, em ``~/.alice/modelos/<nome>/<revisão>``;
5. os segredos que a peça pede (a senha do banco do grafo, por exemplo), gerados aqui e guardados no cofre;
6. os passos de ``preparar`` do manifesto;
7. o estado em ``~/.alice/pecas.json``, com a versão anterior guardada para voltar com um toque.

Nada é instalado fora de ``~/.alice`` e nada pede administrador. Os downloads vão para uma pasta temporária dentro
da pasta da peça e só viram a versão instalada no fim, de uma vez: uma instalação que falha no meio não deixa
meia peça para trás.
"""

from __future__ import annotations

import contextlib
import hashlib
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

from alice_lancador import runtimes
from alice_sistema import pastas

from . import catalogo as cat_mod
from . import manifesto as mf
from .estado import Estado, agora

WINDOWS = sys.platform == "win32"
MARCA = ".alice-instalada"
# Variáveis que deixam o uv dentro da pasta da Alice (as mesmas do instalador do núcleo).
_UV_AMBIENTE = {
    "UV_PYTHON_PREFERENCE": "only-managed",
    "UV_NO_CONFIG": "1",
    "UV_NO_MODIFY_PATH": "1",
    "PIP_DISABLE_PIP_VERSION_CHECK": "1",
}

Baixar = Callable[[str, Path, Callable[[str], None]], None]
Rodar = Callable[[list[str], Path, Mapping[str, str]], None]


class ErroInstalacao(RuntimeError):
    pass


def versao_alice() -> str:
    from importlib.metadata import PackageNotFoundError, version

    try:
        return version("alice")
    except PackageNotFoundError:  # pragma: no cover (rodando direto do código, sem instalar)
        return "0.0.0"


def sha256(arquivo: Path) -> str:
    h = hashlib.sha256()
    with arquivo.open("rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def _rodar_padrao(argv: list[str], cwd: Path, env: Mapping[str, str]) -> None:
    r = subprocess.run(  # noqa: S603 (comandos do manifesto assinado)
        argv, cwd=cwd, env={**os.environ, **env}, capture_output=True, text=True, check=False
    )
    if r.returncode != 0:
        fim = (r.stderr or r.stdout or "").strip().splitlines()[-5:]
        raise ErroInstalacao(f"{Path(argv[0]).name} saiu com {r.returncode}: {' / '.join(fim)}")


def python_do_ambiente(venv: Path) -> Path:
    return venv / ("Scripts/python.exe" if WINDOWS else "bin/python")


def uv(base: Path) -> str:
    """O uv que veio com a Alice (``runtimes/uv/<versão>/uv``); quem desenvolve pode usar o do sistema."""
    achados = sorted((base / "runtimes" / "uv").glob("*/uv.exe" if WINDOWS else "*/uv"))
    if achados:
        return str(achados[-1])
    sistema = shutil.which("uv")
    if sistema:
        return sistema
    raise ErroInstalacao("falta o uv da Alice (ele vem com o instalador do núcleo)")


def pasta_java(base: Path, versao: str) -> Path:
    return base / "runtimes" / "java" / versao


def java_exe(home: Path) -> Path:
    return home / "bin" / ("java.exe" if WINDOWS else "java")


class Instalador:
    def __init__(
        self,
        catalogo: cat_mod.Catalogo,
        base: Path | None = None,
        *,
        plataforma: str | None = None,
        baixar: Baixar | None = None,
        rodar: Rodar | None = None,
        cofre: Any = None,
        avisar: Callable[[str], None] = print,
    ):
        self.cat = catalogo
        self.base = Path(base) if base else pastas.base()
        self.plataforma = plataforma or runtimes.plataforma()
        self.estado = Estado(self.base)
        self._baixar = baixar or runtimes._baixar
        self._rodar = rodar or _rodar_padrao
        self._cofre = cofre
        self.avisar = avisar

    # ------------------------------------------------------------------ cofre (segredos das peças)
    def cofre(self) -> Any:
        if self._cofre is None:
            from alice.conexoes.guarda import GuardaCofre

            self._cofre = GuardaCofre(self.base, quem="peças da Alice")
        return self._cofre

    @staticmethod
    def nome_segredo(pid: str, nome: str) -> str:
        return f"peca:{pid}:{nome}"

    def segredos(self, m: mf.Manifesto, *, gerar: bool = False) -> dict[str, str]:
        out = {}
        for nome in m.segredos:
            chave = self.nome_segredo(m.id, nome)
            valor = self.cofre().ler(chave)
            if valor is None and gerar:
                valor = secrets.token_urlsafe(24)
                self.cofre().gravar(chave, valor, f"Gerado pela Alice para a peça {m.titulo}", tipo="senha")
            if valor is None:
                raise ErroInstalacao(f"falta o segredo {nome} da peça {m.id} no cofre; reinstale a peça")
            out[nome] = valor
        return out

    # ------------------------------------------------------------------ escolhas
    def variante(self, m: mf.Manifesto, config: Mapping[str, str], aceleracao: str | None = None) -> str | None:
        """placa ou processador, para quem tem pacote ou modelo por variante; None para quem não tem."""
        if not m.variantes():
            return None
        onde = config.get("onde", "auto")
        if onde in mf.VARIANTES:
            return onde
        if aceleracao is None:
            from .medicao import aceleracao as detectar

            aceleracao = detectar()
        return "placa" if aceleracao in ("nvidia", "apple") else "processador"

    def config_de(self, m: mf.Manifesto, pedida: Mapping[str, str] | None) -> dict[str, str]:
        cfg = {k: c.padrao for k, c in m.config.items()}
        for k, v in (pedida or {}).items():
            campo = m.config.get(k)
            if campo is None:
                raise ErroInstalacao(f"a peça {m.id} não tem a opção {k}")
            if campo.opcoes and v not in campo.opcoes:
                raise ErroInstalacao(f"{k}={v}: use {', '.join(campo.opcoes)}")
            cfg[k] = str(v)
        return cfg

    # ------------------------------------------------------------------ marcadores
    def valores(
        self,
        m: mf.Manifesto,
        pasta: Path,
        *,
        config: Mapping[str, str],
        variante: str | None,
        portas: Mapping[str, int] | None = None,
        token_arquivo: Path | None = None,
        segredos: Mapping[str, str] | None = None,
        python: Path | None = None,
    ) -> dict[str, str]:
        v = {
            "pasta": str(pasta),
            "dados": str(self.estado.pasta_dados(m.id)),
            "modelos": str(self.base / "modelos"),
            "variante": variante or "",
        }
        for b in m.baixar:
            v[f"modelo.{b.nome}"] = str(self.pasta_modelo(b))
        for k, c in config.items():
            v[f"config.{k}"] = c
        if m.runtime == "python":
            v["python"] = str(python or python_do_ambiente(pasta / "venv"))
        if m.runtime == "node":
            v["node"] = runtimes.node(self.base) or "node"
        if m.runtime == "java":
            home = self.java_home(m)
            v["java_home"], v["java"] = str(home), str(java_exe(home))
        for nome, p in (portas or {}).items():
            v[f"porta.{nome}"] = str(p)
            if nome == "porta":
                v["porta"] = str(p)
        if token_arquivo is not None:
            v["token_arquivo"] = str(token_arquivo)
        for nome, s in (segredos or {}).items():
            v[f"segredo.{nome}"] = s
        return v

    # ------------------------------------------------------------------ downloads
    def _buscar(self, url: str, sha: str, destino: Path) -> None:
        if url.startswith("file://"):  # só num catálogo de teste lido de uma pasta (ver catalogo.carregar)
            from urllib.parse import unquote, urlparse
            from urllib.request import url2pathname

            shutil.copyfile(url2pathname(unquote(urlparse(url).path)), destino)
        else:
            self._baixar(url, destino, self.avisar)
        if sha256(destino) != sha:
            destino.unlink(missing_ok=True)
            raise ErroInstalacao(f"o download de {url.rsplit('/', 1)[-1]} não confere com o hash do catálogo")

    def _abrir(self, pac: mf.Pacote, tmp: Path, destino: Path) -> None:
        """Baixa, confere e abre o pacote; a pasta ``raiz`` de dentro vira ``destino``."""
        nome = pac.url.rsplit("/", 1)[-1].split("?")[0] or "pacote"
        arq = tmp / nome
        self._buscar(pac.url, pac.sha256, arq)
        if nome.endswith(".whl"):
            destino.mkdir(parents=True, exist_ok=True)
            shutil.move(str(arq), destino / nome)
            return
        aberto = tmp / "aberto"
        try:
            runtimes._extrair(arq, aberto)
        except runtimes.ErroRuntime as e:
            raise ErroInstalacao(str(e)) from None
        origem = aberto / pac.raiz if pac.raiz else aberto
        if not origem.is_dir():
            raise ErroInstalacao(f"o pacote não tem a pasta {pac.raiz}")
        destino.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(origem), destino)

    def pasta_modelo(self, b: mf.Modelo) -> Path:
        return self.base / "modelos" / b.nome / b.revisao

    def baixar_modelo(self, b: mf.Modelo) -> Path:
        pasta = self.pasta_modelo(b)
        marca = pasta / MARCA
        if marca.exists():
            return pasta
        pasta.mkdir(parents=True, exist_ok=True)
        self.avisar(f"  modelo {b.nome}: baixando")
        for a in b.arquivos:
            alvo = pasta / a.caminho
            if alvo.exists() and sha256(alvo) == a.sha256:
                continue
            alvo.parent.mkdir(parents=True, exist_ok=True)
            parcial = alvo.with_name(alvo.name + ".baixando")
            self._buscar(b.url(a), a.sha256, parcial)
            os.replace(parcial, alvo)
        marca.write_text(agora(), encoding="utf-8")
        return pasta

    def java_home(self, m: mf.Manifesto) -> Path:
        r = self.cat.runtime("java", m.runtime_versao, self.plataforma)
        if r is None:
            raise ErroInstalacao(f"o catálogo não traz Java {m.runtime_versao} para {self.plataforma}")
        return pasta_java(self.base, r.versao)

    def preparar_java(self, m: mf.Manifesto) -> Path:
        r = self.cat.runtime("java", m.runtime_versao, self.plataforma)
        if r is None:
            raise ErroInstalacao(f"o catálogo não traz Java {m.runtime_versao} para {self.plataforma}")
        home = pasta_java(self.base, r.versao)
        if java_exe(home).is_file():
            return home
        self.avisar(f"  Java {r.versao}: baixando")
        home.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=home.parent, prefix=".baixando-") as tmp:
            novo = Path(tmp) / "java"
            self._abrir(r.pacote, Path(tmp), novo)
            if home.exists():
                shutil.rmtree(home)
            novo.rename(home)
        if not java_exe(home).is_file():
            raise ErroInstalacao("o Java foi aberto, mas o executável não está onde devia")
        return home

    def _ambiente_uv(self) -> dict[str, str]:
        return {
            **_UV_AMBIENTE,
            "UV_CACHE_DIR": str(self.base / "cache" / "uv"),
            "UV_PYTHON_INSTALL_DIR": str(self.base / "runtimes" / "python"),
        }

    def preparar_python(self, m: mf.Manifesto, pasta: Path, variante: str | None, tmp: Path) -> None:
        """Ambiente próprio da peça, com as dependências do lock (``--require-hashes``) e o pacote dela."""
        exe = uv(self.base)
        venv = pasta / "venv"
        amb = self._ambiente_uv()
        self._rodar([exe, "venv", "--quiet", "--python", m.runtime_versao or "3.13", str(venv)], pasta, amb)
        py = str(python_do_ambiente(venv))
        lock = mf.escolher(list(m.requisitos_python), self.plataforma, variante)
        if lock is None and m.requisitos_python:
            raise ErroInstalacao(f"{m.titulo} ainda não roda em {self.plataforma} ({variante or 'sem variante'})")
        if lock is not None:
            arq = tmp / "requisitos.txt"
            self._buscar(lock.url, lock.sha256, arq)
            # Um lock pode trazer mais de um índice (o torch do PyTorch, o resto do PyPI): cada pacote sai de onde
            # tiver a versão fixada, e o hash de cada arquivo continua conferido.
            self._rodar(
                [exe, "pip", "install", "--quiet", "--python", py, "--require-hashes", "--index-strategy",
                 "unsafe-best-match", "-r", str(arq)],
                pasta,
                amb,
            )  # fmt: skip
        rodas = sorted(pasta.glob("*.whl"))
        if rodas:
            self._rodar([exe, "pip", "install", "--quiet", "--python", py, "--no-deps", *map(str, rodas)], pasta, amb)

    # ------------------------------------------------------------------ instalar
    def conferir_versao_alice(self, m: mf.Manifesto) -> None:
        if mf.comparar_versoes(versao_alice(), m.alice_minima) < 0:
            raise ErroInstalacao(f"{m.titulo} {m.versao} pede a Alice {m.alice_minima} ou mais nova")

    def instalar(
        self,
        pid: str,
        *,
        config: Mapping[str, str] | None = None,
        ligar: bool = True,
        aceleracao: str | None = None,
    ) -> dict[str, Any]:
        m = self.cat.peca(pid)
        self.conferir_versao_alice(m)
        for dep in m.depende:
            info_dep = self.estado.info(dep)
            if not info_dep or info_dep.get("versao") != self.cat.peca(dep).versao:
                self.instalar(dep, ligar=True, aceleracao=aceleracao)
        anterior = self.estado.info(pid) or {}
        cfg = self.config_de(m, {**(anterior.get("config") or {}), **(config or {})})
        variante = self.variante(m, cfg, aceleracao)
        pac = m.pacote(self.plataforma, variante)
        if m.pacotes and pac is None:
            raise ErroInstalacao(f"{m.titulo} ainda não tem pacote para {self.plataforma}")
        destino = self.estado.pasta_versao(pid, m.versao)
        mesma = anterior.get("versao") == m.versao and anterior.get("variante") == variante
        self.avisar(f"{m.titulo} {m.versao}:")
        if not (mesma and (destino / MARCA).exists()):
            self._instalar_versao(m, pac, destino, variante)
        else:
            self.avisar("  já instalada")
        for b in m.modelos(variante):
            self.baixar_modelo(b)
        segredos = self.segredos(m, gerar=True)
        self.estado.pasta_dados(pid).mkdir(parents=True, exist_ok=True)
        if m.preparar and not (destino / ".alice-preparada").exists():
            vals = self.valores(m, destino, config=cfg, variante=variante, segredos=segredos)
            amb = {k: mf.trocar(v, vals, estrito=False) for k, v in m.ambiente.items()}
            for passo in m.preparar:
                argv = mf.trocar_comando(passo, vals, runtimes.npm(self.base))
                self.avisar(f"  preparando ({Path(argv[0]).name})")
                self._rodar(argv, destino, amb)
            (destino / ".alice-preparada").write_text(agora(), encoding="utf-8")
        with self.estado.mudar() as d:
            velho = d["pecas"].get(pid, {})
            info = {
                "versao": m.versao,
                "variante": variante,
                "config": cfg,
                "ligada": ligar or bool(velho.get("ligada")),
                "instalada_em": agora(),
                "manifesto": self.cat.brutos.get(pid) or velho.get("manifesto"),
                "pasta_dev": None,
            }
            if velho.get("versao") and velho.get("versao") != m.versao:
                info["anterior"] = velho["versao"]
                info["manifesto_anterior"] = velho.get("manifesto")
            elif velho.get("anterior"):
                info["anterior"], info["manifesto_anterior"] = velho["anterior"], velho.get("manifesto_anterior")
            d["pecas"][pid] = info
        self._limpar_versoes(pid)
        self.avisar("  pronta")
        return info

    def _instalar_versao(self, m: mf.Manifesto, pac: mf.Pacote | None, destino: Path, variante: str | None) -> None:
        raiz = destino.parent
        raiz.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=raiz, prefix=".baixando-") as t:
            tmp = Path(t)
            novo = tmp / "versao"
            if pac is not None:
                self._abrir(pac, tmp, novo)
            else:
                novo.mkdir()
            if m.runtime == "java":
                self.preparar_java(m)
            elif m.runtime == "node" and runtimes.node_portatil(self.base) is None:
                runtimes.instalar_node(self.base, avisar=self.avisar)
            if m.runtime == "python":
                # O ambiente nasce aqui e muda de lugar junto com a versão. O Python acha o ambiente pela posição
                # do executável, então {python} continua valendo; a Alice roda "python -m", nunca os scripts.
                self.preparar_python(m, novo, variante, tmp)
            (novo / MARCA).write_text(f"{m.id} {m.versao} {variante or ''}\n", encoding="utf-8")
            if destino.exists():
                shutil.rmtree(destino)
            novo.rename(destino)

    def _limpar_versoes(self, pid: str) -> None:
        info = self.estado.info(pid) or {}
        guardar = {info.get("versao"), info.get("anterior"), "dados"}
        pasta = self.base / "pecas" / pid
        for p in pasta.iterdir() if pasta.is_dir() else []:
            if p.is_dir() and p.name not in guardar and not p.name.startswith(".baixando-"):
                shutil.rmtree(p, ignore_errors=True)

    # ------------------------------------------------------------------ voltar, remover, pasta sua
    def voltar(self, pid: str) -> dict[str, Any]:
        """Volta para a versão guardada (e guarda a de agora no lugar dela)."""
        with self.estado.mudar() as d:
            info = d["pecas"].get(pid)
            if not info or not info.get("anterior"):
                raise ErroInstalacao(f"{pid} não tem versão anterior guardada")
            if not (self.estado.pasta_versao(pid, info["anterior"]) / MARCA).exists():
                raise ErroInstalacao(f"a versão {info['anterior']} de {pid} não está mais no disco")
            info["versao"], info["anterior"] = info["anterior"], info["versao"]
            info["manifesto"], info["manifesto_anterior"] = info.get("manifesto_anterior"), info.get("manifesto")
            return dict(info)

    def remover(self, pid: str, *, apagar_dados: bool = False) -> None:
        dependentes = [
            p for p, i in self.estado.instaladas().items() if pid in (i.get("manifesto") or {}).get("depende", [])
        ]
        if dependentes:
            raise ErroInstalacao(f"{', '.join(dependentes)} usa {pid}; remova antes")
        with self.estado.mudar() as d:
            info = d["pecas"].pop(pid, None)
        pasta = self.base / "pecas" / pid
        for p in pasta.iterdir() if pasta.is_dir() else []:
            if p.name != "dados" or apagar_dados:
                shutil.rmtree(p, ignore_errors=True)
        if apagar_dados and info:
            m = mf.de_dict(info["manifesto"]) if info.get("manifesto") else None
            for nome in m.segredos if m else ():
                self.cofre().apagar(self.nome_segredo(pid, nome))
            with contextlib.suppress(OSError):
                pasta.rmdir()

    def usar_pasta(self, pid: str, pasta: Path, *, config: Mapping[str, str] | None = None) -> dict[str, Any]:
        """Modo avançado: a peça roda de uma pasta sua (para desenvolver), com o manifesto do catálogo."""
        m = self.cat.peca(pid)
        pasta = Path(pasta).expanduser().resolve()
        if not pasta.is_dir():
            raise ErroInstalacao(f"{pasta} não é uma pasta")
        cfg = self.config_de(m, config)
        self.segredos(m, gerar=True)
        if m.runtime == "java":
            self.preparar_java(m)
        self.estado.pasta_dados(pid).mkdir(parents=True, exist_ok=True)
        with self.estado.mudar() as d:
            velho = d["pecas"].get(pid, {})
            d["pecas"][pid] = {
                **velho,
                "versao": velho.get("versao") or m.versao,
                "config": cfg,
                "variante": self.variante(m, cfg),
                "ligada": True,
                "manifesto": self.cat.brutos.get(pid),
                "pasta_dev": str(pasta),
            }
            return dict(d["pecas"][pid])

    # ------------------------------------------------------------------ atualizações
    def atualizacoes(self) -> list[dict[str, Any]]:
        """Para cada peça instalada com versão nova no catálogo: se ela pode atualizar sozinha e, se não, por quê."""
        saida = []
        for pid, info in self.estado.instaladas().items():
            if pid not in self.cat.pecas or info.get("pasta_dev"):
                continue
            novo = self.cat.peca(pid)
            if mf.comparar_versoes(novo.versao, info.get("versao", "0.0.0")) <= 0:
                continue
            velho = mf.de_dict(info["manifesto"]) if info.get("manifesto") else None
            motivo = motivo_para_esperar(velho, novo, self.plataforma, info.get("variante"))
            saida.append({"id": pid, "de": info.get("versao"), "para": novo.versao, "espera_voce": motivo})
        return saida


def motivo_para_esperar(velho: mf.Manifesto | None, novo: mf.Manifesto, plataforma: str, variante: str | None) -> str:
    """Vazio quando a atualização pode ir sozinha: mesma permissão (segredos, portas, contrato), mesmos modelos e
    download que não cresce mais que 20%. Senão, a frase que a tela mostra."""
    if velho is None:
        return "não sei o que mudou desde a versão instalada"
    if velho.contrato != novo.contrato:
        return "muda o jeito de a Alice falar com a peça"
    if set(velho.segredos) != set(novo.segredos) or set(velho.portas) != set(novo.portas):
        return "pede permissão nova"
    if {(b.nome, b.revisao) for b in velho.modelos(variante)} != {(b.nome, b.revisao) for b in novo.modelos(variante)}:
        return "troca o modelo"
    antes, depois = velho.tamanho_download(plataforma, variante), novo.tamanho_download(plataforma, variante)
    if antes and depois > antes * 1.2:
        return f"o download cresce de {antes / 1e6:.0f} MB para {depois / 1e6:.0f} MB"
    return ""
