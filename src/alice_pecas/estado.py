"""``~/.alice/pecas.json``: o que está instalado, ligado e escolhido. Só a Alice escreve aqui.

    {
      "formato": 1,
      "pecas": {
        "busca": {"versao": "1.0.0", "anterior": "0.9.0", "ligada": true, "variante": "placa",
                  "config": {"onde": "auto"}, "instalada_em": "...", "pasta_dev": null,
                  "manifesto": {...}}            # a cópia conferida do manifesto da versão instalada
      },
      "busca": {"jeito": "voyage", "modelo": "voyage-4-lite", "rerank": "rerank-3"},
      "medicao": {...}                          # o último resultado de "Medir de novo"
    }

``pasta_dev`` é o modo avançado: a peça roda de uma pasta sua, para desenvolver, com o mesmo manifesto.
"""

from __future__ import annotations

import contextlib
import json
import os
import tempfile
import threading
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from alice_sistema import arquivos

from . import manifesto as mf

FORMATO = 1
JEITOS_BUSCA = ("pc", "voyage", "palavras")
# Quem monta o grafo (Ajustes > Memória): o provedor de alice.grafo.provedores e a chave no cofre (chave:<id>).
PROVEDORES_GRAFO = ("gemini", "deepseek", "openai")
GRAFO_PADRAO: dict[str, Any] = {"ligado": True, "provedor": "gemini", "limite_mes": 5.0, "limite_dia": 1.0}
_trava = threading.Lock()


def agora() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


class Estado:
    def __init__(self, base: Path):
        self.base = Path(base)
        self.arquivo = self.base / "pecas.json"

    # ----------------------------------------------------------------- ler e gravar
    def ler(self) -> dict[str, Any]:
        try:
            dados = json.loads(self.arquivo.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {"formato": FORMATO, "pecas": {}}
        except ValueError:
            raise RuntimeError(f"{self.arquivo} está corrompido; a Alice não mexe nele sem você") from None
        if dados.get("formato") != FORMATO:
            raise RuntimeError(f"{self.arquivo} é de uma Alice mais nova (formato {dados.get('formato')})")
        dados.setdefault("pecas", {})
        return dados

    def gravar(self, dados: dict[str, Any]) -> None:
        arquivos.criar_pasta_privada(self.base)
        texto = json.dumps(dados, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
        fd, tmp = tempfile.mkstemp(dir=self.base, prefix=".pecas-", suffix=".json")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(texto)
            os.replace(tmp, self.arquivo)
        except BaseException:
            with contextlib.suppress(OSError):
                os.unlink(tmp)
            raise

    @contextlib.contextmanager
    def mudar(self) -> Iterator[dict[str, Any]]:
        with _trava:
            dados = self.ler()
            yield dados
            self.gravar(dados)

    # ----------------------------------------------------------------- consultas
    def instaladas(self) -> dict[str, dict[str, Any]]:
        return self.ler()["pecas"]

    def info(self, pid: str) -> dict[str, Any] | None:
        return self.instaladas().get(pid)

    def manifesto(self, pid: str) -> mf.Manifesto | None:
        info = self.info(pid)
        return mf.de_dict(info["manifesto"]) if info and info.get("manifesto") else None

    def ligadas(self) -> list[tuple[mf.Manifesto, dict[str, Any]]]:
        """Peças instaladas e ligadas, na ordem de dependência (quem é usado sobe antes)."""
        pecas = {pid: info for pid, info in self.instaladas().items() if info.get("ligada") and info.get("manifesto")}
        manis = {pid: mf.de_dict(info["manifesto"]) for pid, info in pecas.items()}
        ordem: list[str] = []

        def visitar(pid: str, caminho: tuple[str, ...]) -> None:
            if pid in ordem or pid not in manis:
                return
            if pid in caminho:
                raise RuntimeError(f"dependência em círculo: {' → '.join((*caminho, pid))}")
            for dep in manis[pid].depende:
                visitar(dep, (*caminho, pid))
            ordem.append(pid)

        for pid in sorted(manis):
            visitar(pid, ())
        return [(manis[p], pecas[p]) for p in ordem]

    def pasta_versao(self, pid: str, versao: str) -> Path:
        return self.base / "pecas" / pid / versao

    def pasta_dados(self, pid: str) -> Path:
        return self.base / "pecas" / pid / "dados"

    def pasta_peca(self, pid: str, info: dict[str, Any]) -> Path:
        return Path(info["pasta_dev"]).expanduser() if info.get("pasta_dev") else self.pasta_versao(pid, info["versao"])

    # ----------------------------------------------------------------- escolhas
    def busca(self) -> dict[str, Any]:
        return dict(self.ler().get("busca") or {})

    def escolher_busca(self, jeito: str, **extra: Any) -> None:
        if jeito not in JEITOS_BUSCA:
            raise ValueError(f"jeito de busca desconhecido: {jeito} (use {', '.join(JEITOS_BUSCA)})")
        with self.mudar() as d:
            d["busca"] = {"jeito": jeito, **{k: v for k, v in extra.items() if v is not None}, "desde": agora()}

    def ajustar(self, pid: str, campo: str, valor: str) -> None:
        """Muda um campo de ``config`` da peça (o manifesto diz quais existem e, se tiver, as opções)."""
        m = self.manifesto(pid)
        if m is None:
            raise KeyError(pid)
        if campo not in m.config:
            raise ValueError(f"{pid} não tem o campo {campo!r} (tem: {', '.join(sorted(m.config)) or 'nenhum'})")
        ops = m.config[campo].opcoes
        if ops and valor not in ops:
            raise ValueError(f"{campo} aceita {', '.join(ops)}")
        with self.mudar() as d:
            d["pecas"][pid].setdefault("config", {})[campo] = valor

    def grafo(self) -> dict[str, Any]:
        """As escolhas do grafo feitas em Ajustes > Memória, com os padrões no que ainda não foi escolhido."""
        return {**GRAFO_PADRAO, **(self.ler().get("grafo") or {})}

    def mudar_grafo(self, **novos: Any) -> dict[str, Any]:
        if "provedor" in novos and novos["provedor"] not in PROVEDORES_GRAFO:
            raise ValueError(f"provedor do grafo desconhecido: {novos['provedor']}")
        for k in ("limite_mes", "limite_dia"):
            if k in novos:
                v = float(novos[k])
                if not (0 < v <= 1000):
                    raise ValueError("o limite precisa ser um valor em dólares entre 0,01 e 1000")
                novos[k] = round(v, 2)
        if "ligado" in novos:
            novos["ligado"] = bool(novos["ligado"])
        sobra = set(novos) - set(GRAFO_PADRAO)
        if sobra:
            raise ValueError(f"ajuste do grafo desconhecido: {', '.join(sorted(sobra))}")
        with self.mudar() as d:
            d["grafo"] = {**(d.get("grafo") or {}), **novos}
            return {**GRAFO_PADRAO, **d["grafo"]}

    def banco_grafo(self) -> dict[str, Any] | None:
        """O banco de grafo que já existia neste PC, quando a pessoa escolheu usar ele no lugar da peça
        (``endereco``, ``usuario``, ``docker``, ``abrir_docker``, ``desde``). A senha fica no cofre."""
        b = self.ler().get("grafo_banco")
        return dict(b) if isinstance(b, dict) and b.get("endereco") else None

    def mudar_banco_grafo(self, banco: dict[str, Any] | None) -> None:
        with self.mudar() as d:
            if banco is None:
                d.pop("grafo_banco", None)
            else:
                d["grafo_banco"] = {
                    "endereco": str(banco["endereco"]),
                    "usuario": str(banco["usuario"]),
                    "docker": bool(banco.get("docker")),
                    "abrir_docker": bool(banco.get("abrir_docker")),
                    "desde": banco.get("desde") or agora(),
                }

    def ligar(self, pid: str, ligada: bool = True) -> None:
        with self.mudar() as d:
            if pid not in d["pecas"]:
                raise KeyError(pid)
            d["pecas"][pid]["ligada"] = ligada
