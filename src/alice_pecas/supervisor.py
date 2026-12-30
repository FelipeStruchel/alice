"""O que o lançador sobe para cada peça ligada, montado pelo manifesto.

Para cada peça: portas livres (a do manifesto é só a preferida), um token só dela (``{dados}/token``), os arquivos
de configuração que o manifesto pede, o comando com os marcadores trocados, os segredos por variável de ambiente
(nunca na linha de comando) e a conferência de saúde. As peças sobem na ordem de dependência, antes da alice-api,
que recebe o endereço de cada uma pelo contrato (:func:`ambiente_api`).

As portas escolhidas ficam em ``~/.alice/run/pecas/<id>.json`` enquanto a peça roda, para que ``alice status``
e a alice-api usem as mesmas. A situação de cada peça (ligando, de pé, religando, não religou) fica em
``~/.alice/run/pecas/situacao.json``, que o app lê.
"""

from __future__ import annotations

import contextlib
import json
import secrets
import socket
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

import httpx

from alice_lancador import runtimes
from alice_sistema import arquivos

from . import catalogo as cat_mod
from . import manifesto as mf
from .estado import Estado, agora
from .instalador import Instalador

TENTATIVAS = 3
_CAMINHOS = {
    "pasta",
    "dados",
    "modelos",
    "python",
    "node",
    "java",
    "java_home",
    "token_arquivo",
}  # religar o que cai: as 3 tentativas das telas aprovadas


def porta_livre(preferida: int = 0) -> int:
    for p in ([preferida] if preferida else []) + [0]:
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", p))
            except OSError:
                continue
            return s.getsockname()[1]
    raise RuntimeError("nenhuma porta livre")  # pragma: no cover


def porta_aberta(porta: int, timeout: float = 1) -> bool:
    with socket.socket() as s:
        s.settimeout(timeout)
        return s.connect_ex(("127.0.0.1", porta)) == 0


def token(base: Path, pid: str) -> Path:
    arq = Estado(base).pasta_dados(pid) / "token"
    if not arq.exists():
        arquivos.criar_pasta_privada(arq.parent)
        with contextlib.suppress(FileExistsError):
            arquivos.gravar_privado(arq, secrets.token_urlsafe(32) + "\n", exclusivo=True)
    return arq


# A variável que alice.grafo.provedores lê para a chave de cada provedor (a chave vem do cofre, chave:<id>).
VARIAVEL_CHAVE = {"gemini": "GEMINI_API_KEY", "deepseek": "DEEPSEEK_API_KEY", "openai": "OPENAI_API_KEY"}


class Supervisor:
    """Monta as peças para o :class:`alice_lancador.processos.Gerente`."""

    def __init__(self, base: Path, *, vivo: Callable[[str], bool] | None = None, cofre: Any = None):
        self.base = Path(base)
        self.estado = Estado(self.base)
        self.pasta_run = self.base / "run" / "pecas"
        self._vivo = vivo or (lambda _pid: False)
        self._cofre = cofre
        self._ligadas: list[tuple[mf.Manifesto, dict[str, Any]]] | None = None

    def ligadas(self) -> list[tuple[mf.Manifesto, dict[str, Any]]]:
        if self._ligadas is None:
            try:
                self._ligadas = self.estado.ligadas()
            except (RuntimeError, mf.ManifestoInvalido) as e:
                print(f"  peças: {e}")
                self._ligadas = []
        return self._ligadas

    def instalador(self) -> Instalador:
        # Só para os marcadores e os segredos: nada é baixado daqui, então o catálogo pode ficar vazio. O Java
        # vem do runtime já instalado, achado pela versão.
        return Instalador(cat_mod.Catalogo(), self.base, cofre=self._cofre, avisar=lambda _t: None)

    # ------------------------------------------------------------------ portas
    def _arquivo_portas(self, pid: str) -> Path:
        return self.pasta_run / f"{pid}.json"

    def portas(self, m: mf.Manifesto) -> dict[str, int]:
        """As portas desta peça: as da última vez, se a peça ainda está rodando ou se seguem livres."""
        arq = self._arquivo_portas(m.id)
        salvas: dict[str, int] = {}
        with contextlib.suppress(OSError, ValueError):
            salvas = {k: int(v) for k, v in json.loads(arq.read_text(encoding="utf-8")).items()}
        vivo = self._vivo(m.id)
        escolhidas: dict[str, int] = {}
        for nome, preferida in m.portas.items():
            p = salvas.get(nome)
            if p and (vivo or not porta_aberta(p, 0.2)):
                escolhidas[nome] = p
                continue
            escolhidas[nome] = porta_livre(preferida)
        if escolhidas != salvas:
            self.pasta_run.mkdir(parents=True, exist_ok=True)
            arq.write_text(json.dumps(escolhidas), encoding="utf-8")
        return escolhidas

    # ------------------------------------------------------------------ java da peça já instalado
    def _java_home(self, m: mf.Manifesto) -> Path | None:
        raiz = self.base / "runtimes" / "java"
        achados = sorted(p for p in raiz.glob(f"{m.runtime_versao}*") if p.is_dir()) if raiz.is_dir() else []
        return achados[-1] if achados else None

    # ------------------------------------------------------------------ montar
    def montar(self, m: mf.Manifesto, info: Mapping[str, Any]) -> dict[str, Any]:
        """Tudo o que o lançador precisa para subir, conferir e parar a peça."""
        pasta = self.estado.pasta_peca(m.id, dict(info))
        portas = self.portas(m)
        tok = token(self.base, m.id)
        inst = self.instalador()
        python = None
        if info.get("pasta_dev") and m.runtime == "python":
            dev = [pasta / ".venv" / "bin" / "python", pasta / ".venv" / "Scripts" / "python.exe"]
            python = next((p for p in dev if p.exists()), None) or Path(__import__("sys").executable)
        vals = {
            "pasta": str(pasta),
            "dados": str(self.estado.pasta_dados(m.id)),
            "modelos": str(self.base / "modelos"),
            "variante": info.get("variante") or "",
            "token_arquivo": str(tok),
        }
        for b in m.baixar:
            vals[f"modelo.{b.nome}"] = str(self.base / "modelos" / b.nome / b.revisao)
        for k, c in m.config.items():
            vals[f"config.{k}"] = str((info.get("config") or {}).get(k, c.padrao))
        for nome, p in portas.items():
            vals[f"porta.{nome}"] = str(p)
        vals["porta"] = str(portas["porta"])
        if m.runtime == "python":
            vals["python"] = str(
                python or (pasta / "venv" / ("Scripts/python.exe" if runtimes.WINDOWS else "bin/python"))
            )
        if m.runtime == "node":
            vals["node"] = runtimes.node(self.base) or "node"
        if m.runtime == "java":
            home = self._java_home(m)
            if home is None:
                raise RuntimeError(f"{m.titulo}: o Java dela não está instalado; reinstale a peça")
            vals["java_home"] = str(home)
            vals["java"] = str(home / "bin" / ("java.exe" if runtimes.WINDOWS else "java"))
        segredos = inst.segredos(m) if m.segredos else {}
        com_segredo = {**vals, **{f"segredo.{k}": v for k, v in segredos.items()}}
        npm = runtimes.npm(self.base)
        comando = mf.trocar_comando(m.comando, vals, npm)
        ambiente = {k: mf.trocar(v, com_segredo) for k, v in m.ambiente.items()}
        ambiente.setdefault("ALICE_HOME", str(self.base))
        # Dentro dos arquivos de configuração, caminhos com "/" (o Java e o Node aceitam no Windows também).
        barra = {k: (Path(v).as_posix() if k in _CAMINHOS or k.startswith("modelo.") else v) for k, v in vals.items()}
        arquivos_peca = [(Path(mf.trocar(c, vals)), mf.trocar(t, barra, estrito=False)) for c, t in m.arquivos]
        primeira = [mf.trocar_comando(c, com_segredo, npm) for c in m.primeira_vez]
        porta_saude = portas[m.saude.porta]
        marca = str(pasta) if any(str(pasta) in a for a in comando) else comando[-1]
        return {
            "comando": comando,
            "pasta": pasta,
            "ambiente": ambiente,
            "arquivos": arquivos_peca,
            "portas": portas,
            "token": tok,
            "saude": self._saude(m, porta_saude, tok),
            "marca": marca,
            "segredos": segredos,
            "primeira_vez": primeira,
            "marca_primeira_vez": self.estado.pasta_dados(m.id) / ".primeira-vez-feita",
        }

    @staticmethod
    def _saude(m: mf.Manifesto, porta: int, tok: Path) -> Callable[[], bool]:
        if m.saude.tcp:
            return lambda: porta_aberta(porta)
        url = f"http://127.0.0.1:{porta}{m.saude.http}"

        def ok() -> bool:
            cab = {}
            if m.saude.token:
                with contextlib.suppress(OSError):
                    cab["Authorization"] = "Bearer " + tok.read_text(encoding="utf-8").strip()
            try:
                return httpx.get(url, headers=cab, timeout=2).status_code == 200
            except httpx.HTTPError:
                return False

        return ok

    def _chave_grafo(self, provedor: str) -> str | None:
        return self._segredo(f"chave:{provedor}")

    def _segredo(self, nome: str) -> str | None:
        try:
            return self.instalador().cofre().ler(nome)
        except Exception:  # noqa: BLE001 (cofre fechado ou ausente: o grafo só fica desligado)
            return None

    # ------------------------------------------------------------------ o que a alice-api recebe
    def ambiente_api(self, montadas: Mapping[str, dict[str, Any]]) -> dict[str, str]:
        """O endereço de cada peça para o núcleo, pelo contrato, e o jeito de busca escolhido."""
        amb: dict[str, str] = {}
        busca = self.estado.busca()
        jeito = busca.get("jeito")
        por_tipo = {m.tipo: (m, montadas[m.id]) for m, _ in self.ligadas() if m.id in montadas}
        if "busca" in por_tipo and jeito in (None, "pc"):
            _, b = por_tipo["busca"]
            amb["ALICE_SERVICO_URL"] = f"http://127.0.0.1:{b['portas']['porta']}"
            amb["ALICE_SERVICO_TOKEN_ARQUIVO"] = str(b["token"])
            amb["ALICE_BUSCA"] = "pc"
            m_busca = por_tipo["busca"][0]
            modelo = next((x.nome for x in m_busca.baixar if "embed" in x.nome.lower()), None)
            if modelo:
                amb["ALICE_EMBED_MODELO"] = modelo
        elif jeito == "voyage":
            amb["ALICE_BUSCA"] = "voyage"
            amb["ALICE_VOYAGE_MODELO"] = str(busca.get("modelo") or "voyage-4-lite")
            amb["ALICE_VOYAGE_RERANK"] = str(busca.get("rerank") or "rerank-3")
        elif jeito == "palavras":
            amb["ALICE_BUSCA"] = "palavras"
        banco = self.estado.banco_grafo()
        neo4j: tuple[str, str, str | None] | None = None
        if banco:  # um banco que já existia neste PC, no lugar da peça
            neo4j = (banco["endereco"], banco["usuario"], self._segredo("banco-grafo:senha"))
        elif "grafo" in por_tipo:
            _, g = por_tipo["grafo"]
            neo4j = (
                f"bolt://127.0.0.1:{g['portas'].get('bolt', g['portas']['porta'])}",
                "neo4j",
                g["segredos"].get("senha"),
            )
        if neo4j:
            amb["ALICE_NEO4J_URI"], amb["ALICE_NEO4J_USUARIO"] = neo4j[0], neo4j[1]
            if neo4j[2]:
                amb["ALICE_NEO4J_SENHA"] = neo4j[2]
            g_cfg = self.estado.grafo()
            chave = self._chave_grafo(g_cfg["provedor"])
            # Sem chave do provedor o grafo não liga: a extração precisaria dela e a alice-api não subiria.
            if amb.get("ALICE_BUSCA") in ("pc", "voyage") and g_cfg["ligado"] and chave:
                amb["ALICE_GRAFO"] = "neo4j"
                amb["ALICE_GRAFO_PROVEDOR"] = g_cfg["provedor"]
                amb[VARIAVEL_CHAVE[g_cfg["provedor"]]] = chave
            amb["ALICE_GRAFO_LIMITE_MES_USD"] = f"{g_cfg['limite_mes']:.2f}"
            amb["ALICE_GRAFO_LIMITE_DIA_USD"] = f"{g_cfg['limite_dia']:.2f}"
        if "navegador" in por_tipo:
            _, n = por_tipo["navegador"]
            amb["ALICE_NAV_CONFIG"] = str(self.estado.pasta_dados(por_tipo["navegador"][0].id))
            amb["ALICE_NAV_CONTROLE"] = str(n["portas"].get("controle", n["portas"]["porta"]))
            if "mcp" in n["portas"]:  # as ferramentas dele, que o portão oferece à conversa
                amb["ALICE_NAV_MCP_HTTP"] = str(n["portas"]["mcp"])
        if "whatsapp" in por_tipo:
            _, z = por_tipo["whatsapp"]
            amb["ALICE_WHATSAPP"] = f"http://127.0.0.1:{z['portas']['porta']}"
            amb["ALICE_WHATSAPP_TOKEN"] = str(z["token"])
        return amb

    # ------------------------------------------------------------------ situação para o app
    def anotar(self, pid: str, situacao: str, **extra: Any) -> None:
        """ligando, de_pe, religando (com tentativa), nao_religou, parada."""
        arq = self.pasta_run / "situacao.json"
        self.pasta_run.mkdir(parents=True, exist_ok=True)
        dados: dict[str, Any] = {}
        with contextlib.suppress(OSError, ValueError):
            dados = json.loads(arq.read_text(encoding="utf-8"))
        dados[pid] = {"situacao": situacao, "desde": agora(), **extra}
        tmp = arq.with_suffix(".tmp")
        tmp.write_text(json.dumps(dados, ensure_ascii=False), encoding="utf-8")
        arquivos.trocar(tmp, arq)

    def situacao(self) -> dict[str, Any]:
        with contextlib.suppress(OSError, ValueError):
            return json.loads((self.pasta_run / "situacao.json").read_text(encoding="utf-8"))
        return {}
