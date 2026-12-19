"""O que o nó guarda no disco (pasta ``~/.alice/no``, arquivos 0600):

- ``no.json``: relay, id do nó, nome e as chaves privadas do nó
- ``aparelhos.json``: aparelhos pareados (nome e chaves públicas)
"""

from __future__ import annotations

import os
import time
from dataclasses import dataclass
from pathlib import Path

from alice_ponte.identidade import Identidade, gravar_privado, ler_json


def pasta_padrao() -> Path:
    base = Path(os.environ.get("ALICE_HOME", "~/.alice")).expanduser()
    return Path(os.environ.get("ALICE_NO_PASTA", base / "no")).expanduser()


@dataclass
class Aparelho:
    id: str
    nome: str
    assinatura: str
    troca: str
    criado_em: int


class Estado:
    def __init__(self, pasta: Path | None = None):
        self.pasta = Path(pasta) if pasta else pasta_padrao()
        self._arq_no = self.pasta / "no.json"
        self._arq_aparelhos = self.pasta / "aparelhos.json"
        self._aparelhos: dict[str, Aparelho] = {}
        self._mtime: float | None = None
        dados = ler_json(self._arq_no)
        self.relay: str | None = dados.get("relay") if dados else None
        self.no_id: str | None = dados.get("no_id") if dados else None
        self.nome: str = dados.get("nome", "") if dados else ""
        self.ident: Identidade | None = Identidade.de_dict(dados["chaves"]) if dados else None

    @property
    def registrado(self) -> bool:
        return bool(self.no_id and self.relay and self.ident)

    def identidade(self) -> Identidade:
        """Cria as chaves na primeira vez (antes do registro no relay)."""
        if self.ident is None:
            self.ident = Identidade.nova()
        return self.ident

    def salvar_no(self, relay: str, no_id: str, nome: str) -> None:
        self.relay, self.no_id, self.nome = relay, no_id, nome
        gravar_privado(
            self._arq_no, {"relay": relay, "no_id": no_id, "nome": nome, "chaves": self.identidade().como_dict()}
        )

    # --- aparelhos -----------------------------------------------------------------------
    def aparelhos(self) -> dict[str, Aparelho]:
        """Relê o arquivo se outro processo (o ``alice-no parear``) mudou desde a última leitura."""
        try:
            mtime = self._arq_aparelhos.stat().st_mtime
        except FileNotFoundError:
            self._aparelhos, self._mtime = {}, None
            return self._aparelhos
        if mtime != self._mtime:
            dados = ler_json(self._arq_aparelhos) or {}
            self._aparelhos = {k: Aparelho(id=k, **v) for k, v in dados.items()}
            self._mtime = mtime
        return self._aparelhos

    def _gravar_aparelhos(self, itens: dict[str, Aparelho]) -> None:
        dados = {
            k: {"nome": a.nome, "assinatura": a.assinatura, "troca": a.troca, "criado_em": a.criado_em}
            for k, a in itens.items()
        }
        gravar_privado(self._arq_aparelhos, dados)
        self._mtime = None

    def adicionar_aparelho(self, id_: str, nome: str, assinatura: str, troca: str) -> None:
        itens = dict(self.aparelhos())
        itens[id_] = Aparelho(id_, nome, assinatura, troca, int(time.time()))
        self._gravar_aparelhos(itens)

    def remover_aparelho(self, id_: str) -> bool:
        itens = dict(self.aparelhos())
        if itens.pop(id_, None) is None:
            return False
        self._gravar_aparelhos(itens)
        return True
