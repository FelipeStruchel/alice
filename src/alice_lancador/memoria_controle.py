"""Ajustes > Memória pela porta de controle do supervisor (telas aprovadas em 19/12 e 20/12/2026).

``GET /memoria`` junta o que a tela mostra: as escolhas do grafo (ligado, quem monta, limites e se há chave no
cofre), a peça do grafo e a de busca (instalada, ligada, espaço no disco, o tamanho do download e o progresso de
quem está instalando), o jeito de busca escolhido e a última medição deste PC. O gasto do mês e a cobertura dos
vetores vêm da alice-api, que já sabe disso.

As mudanças gravam em ``~/.alice/pecas.json`` e religam a Alice, porque a alice-api lê tudo no ambiente ao subir.
As chaves vão direto para o cofre (``chave:<provedor>``) e só saem de lá para o ambiente da alice-api.
"""

from __future__ import annotations

import contextlib
import json
import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from alice_pecas import catalogo as cat_mod
from alice_pecas import medicao
from alice_pecas.estado import JEITOS_BUSCA, PROVEDORES_GRAFO, Estado

from .pecas_controle import AcaoInvalida, Pecas

QUAIS_CHAVES = (*PROVEDORES_GRAFO, "voyage")
NOMES = {
    "gemini": ("Gemini", "gemini-3.8-flash"),
    "deepseek": ("DeepSeek", "deepseek-flash"),
    "openai": ("OpenAI", "gpt-6-luna"),
    "voyage": ("Voyage", ""),
}
MODELOS_VOYAGE = {"lite": ("voyage-4-lite", "rerank-3-lite"), "padrao": ("voyage-4", "rerank-3")}
_DISCO_S = 60

Testar = Callable[[str, str], str]  # (qual, chave) -> "ok" | "recusou" | "rede"


def testar_chave(qual: str, chave: str) -> str:
    """Uma chamada pequena ao provedor, só para saber se ele aceita a chave. Nunca registra a chave."""
    import httpx

    try:
        if qual == "gemini":
            r = httpx.get(
                "https://generativelanguage.googleapis.com/v1beta/models",
                headers={"x-goog-api-key": chave},
                timeout=15,
            )
        elif qual == "voyage":
            r = httpx.post(
                "https://api.voyageai.com/v1/embeddings",
                headers={"Authorization": f"Bearer {chave}"},
                json={"input": ["teste"], "model": "voyage-4-lite"},
                timeout=15,
            )
        else:
            url = {"deepseek": "https://api.deepseek.com/models", "openai": "https://api.openai.com/v1/models"}[qual]
            r = httpx.get(url, headers={"Authorization": f"Bearer {chave}"}, timeout=15)
    except httpx.HTTPError:
        return "rede"
    if r.status_code == 200:
        return "ok"
    return "recusou" if r.status_code in (400, 401, 403) else "rede"


def _tamanho(pasta: Path) -> int:
    total = 0
    with contextlib.suppress(OSError):
        for p in pasta.rglob("*"):
            with contextlib.suppress(OSError):
                if p.is_file() and not p.is_symlink():
                    total += p.stat().st_size
    return total


class Memoria:
    def __init__(
        self,
        base: Path,
        pecas: Pecas,
        *,
        cofre: Any = None,
        testar: Testar = testar_chave,
        registrar: Callable[[str, str, str], None] | None = None,
    ):
        self.base = Path(base)
        self.pecas = pecas
        self.estado = Estado(self.base)
        self._cofre = cofre
        self._testar = testar
        self._registrar = registrar or (lambda _n, _p, _m: None)
        self._disco: dict[str, tuple[float, int]] = {}
        self.medindo = False
        self.medir_erro = ""

    # ------------------------------------------------------------------ cofre
    def cofre(self) -> Any:
        if self._cofre is None:
            from alice.conexoes.guarda import GuardaCofre

            self._cofre = GuardaCofre(self.base, quem="Ajustes da Alice")
        return self._cofre

    def tem_chave(self, qual: str) -> bool:
        try:
            return bool(self.cofre().ler(f"chave:{qual}"))
        except Exception:  # noqa: BLE001 (cofre fechado: a tela mostra "sem chave")
            return False

    # ------------------------------------------------------------------ peças
    def _id_por_tipo(self, tipo: str) -> str | None:
        for pid, info in self.estado.instaladas().items():
            if (info.get("manifesto") or {}).get("contrato", "").removeprefix("alice.").startswith(tipo + "/"):
                return pid
        cat, _ = self.pecas.catalogo()
        if cat is not None:
            for m in cat.pecas.values():
                if m.tipo == tipo:
                    return m.id
        return None

    def _disco(self, pid: str, info: dict[str, Any]) -> int:
        agora = time.monotonic()
        guardado = self._disco.get(pid)
        if guardado and agora - guardado[0] < _DISCO_S:
            return guardado[1]
        n = _tamanho(self.estado.pasta_peca(pid, info)) + _tamanho(self.estado.pasta_dados(pid))
        self._disco[pid] = (agora, n)
        return n

    def peca(self, tipo: str) -> dict[str, Any] | None:
        pid = self._id_por_tipo(tipo)
        if pid is None:
            return None
        info = self.estado.info(pid)
        out: dict[str, Any] = {
            "id": pid,
            "instalada": bool(info),
            "ligada": bool(info and info.get("ligada")),
            "disco_bytes": self._disco(pid, info) if info else 0,
            "download_bytes": 0,
            "trabalhando": self.pecas.trabalhando.get(pid),
            "progresso": dict(self.pecas.progresso[pid]) if pid in self.pecas.progresso else None,
            "erro": self.pecas.erros.get(pid, ""),
        }
        if not info:
            cat, _ = self.pecas.catalogo()
            if cat is not None:
                with contextlib.suppress(KeyError, cat_mod.CatalogoInvalido):
                    m = cat.peca(pid)
                    inst = self.pecas._instalador(cat)
                    out["download_bytes"] = int(
                        m.tamanho_download(inst.plataforma, inst.variante(m, inst.config_de(m, None))) or 0
                    )
        return out

    # ------------------------------------------------------------------ o que a tela mostra
    def dados(self) -> dict[str, Any]:
        g = self.estado.grafo()
        busca = self.estado.busca()
        d = self.estado.ler()
        med = d.get("medicao") or None
        return {
            "grafo": {
                **{k: g[k] for k in ("ligado", "provedor", "limite_mes", "limite_dia")},
                "chave": self.tem_chave(g["provedor"]),
                "provedores": [{"id": p, "nome": NOMES[p][0], "modelo": NOMES[p][1]} for p in PROVEDORES_GRAFO],
                "peca": self.peca("grafo"),
            },
            "busca": {
                "jeito": busca.get("jeito"),
                "modelo": busca.get("modelo"),
                "rerank": busca.get("rerank"),
                "desde": busca.get("desde"),
                "voyage_chave": self.tem_chave("voyage"),
                "peca": self.peca("busca"),
                "medicao": med,
                "medindo": self.medindo,
                "medir_erro": self.medir_erro,
            },
        }

    # ------------------------------------------------------------------ mudar
    def mudar_grafo(self, novos: dict[str, Any], religar: Callable[[], None]) -> dict[str, Any]:
        permitidos = {"ligado", "provedor", "limite_mes", "limite_dia"}
        sobra = set(novos) - permitidos
        if sobra:
            raise AcaoInvalida(f"ajuste desconhecido: {', '.join(sorted(sobra))}")
        try:
            g = self.estado.mudar_grafo(**novos)
        except (ValueError, TypeError) as e:
            raise AcaoInvalida(str(e)) from None
        self._registrar("info", "grafo", "ajustes do grafo mudados pela tela")
        religar()
        return g

    def escolher_busca(self, jeito: str, modelos: str | None, aceito: bool, religar: Callable[[], None]) -> None:
        if jeito not in JEITOS_BUSCA:
            raise AcaoInvalida(f"jeito de busca desconhecido: {jeito}")
        if jeito == "voyage":
            if not aceito:
                raise AcaoInvalida("para usar a Voyage, marque que o texto das lembranças vai para ela")
            if not self.tem_chave("voyage"):
                raise AcaoInvalida("falta a chave da Voyage")
            modelo, rerank = MODELOS_VOYAGE.get(modelos or "lite", MODELOS_VOYAGE["lite"])
            self.estado.escolher_busca("voyage", modelo=modelo, rerank=rerank)
        elif jeito == "pc":
            pid = self._id_por_tipo("busca")
            if not pid or not self.estado.info(pid):
                raise AcaoInvalida("a peça de busca ainda não está instalada")
            self.estado.escolher_busca("pc")
        else:
            self.estado.escolher_busca("palavras")
        self._registrar("info", "busca", f"busca agora: {jeito}")
        religar()

    # ------------------------------------------------------------------ chaves
    def chave(self, qual: str, valor: str, *, guardar: bool, religar: Callable[[], None]) -> dict[str, Any]:
        if qual not in QUAIS_CHAVES:
            raise AcaoInvalida(f"chave desconhecida: {qual}")
        valor = valor.strip()
        if not valor or len(valor) > 400 or any(c.isspace() for c in valor):
            return {"resultado": "recusou"}
        resultado = self._testar(qual, valor)
        if resultado != "ok" or not guardar:
            return {"resultado": resultado}
        descricao = {
            "voyage": "Chave da API da Voyage (busca na nuvem)",
        }.get(qual, f"Chave da API do {NOMES[qual][0]} (montar o grafo)")
        self.cofre().gravar(f"chave:{qual}", valor, descricao, tipo="chave_api")
        self._registrar("info", "cofre", f"chave do {NOMES[qual][0]} guardada pela tela")
        religar()
        return {"resultado": "ok", "guardada": True}

    # ------------------------------------------------------------------ medir de novo
    def medir(self, testar_busca: Callable[[], dict[str, float] | None] | None = None) -> None:
        if self.medindo:
            raise AcaoInvalida("já está medindo")
        self.medindo = True
        self.medir_erro = ""

        def fazer() -> None:
            try:
                p = medicao.perfil()
                teste = testar_busca() if testar_busca else None
                r = medicao.recomendar(p, teste)
                quando = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
                with self.estado.mudar() as d:
                    d["medicao"] = {"perfil": p.para_dict(), "teste": teste, "recomendacao": r, "quando": quando}
            except Exception as e:  # noqa: BLE001 (a tela mostra que a medição não terminou)
                self.medir_erro = str(e)
            finally:
                self.medindo = False

        threading.Thread(target=fazer, name="medir", daemon=True).start()


def testar_busca_ligada(base: Path) -> Callable[[], dict[str, float] | None]:
    """A busca de verdade na peça já rodando (o "Medir de novo" com teste); None se ela não estiver de pé."""

    def testar() -> dict[str, float] | None:
        from alice.vetorial import Config, ServicoHTTP
        from alice_pecas.supervisor import Supervisor, token

        arq = Supervisor(base).pasta_run / "busca.json"
        if not arq.exists():
            return None
        porta = json.loads(arq.read_text(encoding="utf-8"))["porta"]
        cfg = Config(f"http://127.0.0.1:{porta}", str(token(base, "busca")), True, True, "", "medicao")
        return medicao.testar_busca(ServicoHTTP(cfg, timeout_consulta=120))

    return testar
