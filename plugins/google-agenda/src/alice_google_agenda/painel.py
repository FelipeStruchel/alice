"""O que a tela Conectores do app usa (via alice-api). Só o PC conecta; o celular vê e desconecta.

O núcleo acha esta classe pelo manifesto (``"painel"``) e a instancia com a pasta da Alice.
"""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

import httpx

from .agenda import conta_com_token
from .config import SEGREDO_TOKEN, Estado
from .contexto import Contexto
from .guarda import Guarda
from .oauth import FluxoConexao, NaoConfigurado, revogar

LEMBRETES = (10, 30, 60, 1440)  # as opções da tela: 10 min, 30 min, 1 h, 1 dia


class Painel:
    nome = "google-agenda"
    titulo = "Google Agenda"

    def __init__(self, base: Path | None = None, *, guarda: Guarda | None = None, http: httpx.Client | None = None):
        self.ctx = Contexto.montar(base, guarda=guarda, http=http)
        self._fluxo: FluxoConexao | None = None
        self._lock = threading.Lock()
        self._anotado = False

    # --- leitura --------------------------------------------------------------------------------
    def estado(self) -> dict[str, Any]:
        est = Estado.ler(self.ctx.pasta)
        conectado = bool(self.ctx.guarda.ler(SEGREDO_TOKEN)) if est.client_id else False
        if not est.client_id:
            situacao = "sem_cliente"
        elif conectado and est.precisa_reconectar:
            situacao = "reconectar"
        elif conectado:
            situacao = "conectado"
        else:
            situacao = "desconectado"
        return {
            "nome": self.nome,
            "titulo": self.titulo,
            "situacao": situacao,
            "conta": est.conta if conectado else "",
            "conectado_em": est.conectado_em if conectado else "",
            "motivo": est.motivo if situacao == "reconectar" else "",
            "preferencias": {
                "calendario": est.preferencias.calendario,
                "fuso": est.preferencias.fuso,
                "lembrete_minutos": est.preferencias.lembrete_minutos,
            },
            "lembretes_possiveis": list(LEMBRETES),
            "atividade": self.ctx.pendentes.atividade(5),
            "pendentes": [
                {"id": p["id"], "resumo": p["resumo"], "vence_em": p["vence_em"]} for p in self.ctx.pendentes.listar()
            ],
            "conexao": self.conexao(),
        }

    # --- conectar (só do PC) -------------------------------------------------------------------
    def conectar(self) -> dict[str, Any]:
        with self._lock:
            if self._fluxo and self._fluxo.resultado is None:
                self._fluxo.cancelar()  # um pedido por vez: o novo substitui o antigo
            http = self.ctx.http
            fluxo = FluxoConexao(
                self.ctx.guarda, self.ctx.pasta, http, descobrir_conta=lambda t: conta_com_token(http, t)
            )
            url = fluxo.iniciar()
            self._fluxo = fluxo
            self._anotado = False
        return {"url": url, "fase": "aguardando"}

    def conexao(self) -> dict[str, Any]:
        f = self._fluxo
        if f is None:
            return {"fase": "nenhuma"}
        if f.resultado is None:
            return {"fase": "aguardando"}
        if f.resultado.ok:
            if not self._anotado:  # o histórico ganha a conexão uma vez, quando a tela pergunta
                self._anotado = True
                c = f.resultado.conta
                self.ctx.pendentes.anotar(f"Conectado à conta {c}." if c else "Conectado ao Google Agenda.")
            return {"fase": "conectado", "conta": f.resultado.conta}
        return {"fase": "erro", "erro": f.resultado.erro}

    def cancelar(self) -> None:
        with self._lock:
            if self._fluxo and self._fluxo.resultado is None:
                self._fluxo.cancelar()
            self._fluxo = None

    def desconectar(self) -> dict[str, Any]:
        self.cancelar()
        confirmou = revogar(self.ctx.guarda, self.ctx.pasta, self.ctx.http)
        self.ctx.tokens.esquecer()
        self.ctx.pendentes.anotar("Desconectado: o acesso saiu do cofre deste PC.")
        return {"google_confirmou": confirmou}

    def preferencias(self, novas: dict[str, Any]) -> dict[str, Any]:
        est = Estado.ler(self.ctx.pasta)
        if "lembrete_minutos" in novas:
            m = int(novas["lembrete_minutos"])
            if m not in LEMBRETES:
                raise ValueError(f"aviso deve ser um de {LEMBRETES}")
            est.preferencias.lembrete_minutos = m
        est.gravar(self.ctx.pasta)
        return self.estado()

    # --- convites (para a fila de aprovação do app) ---------------------------------------------
    def aprovar(self, pid: str, *, so_para_mim: bool = False) -> dict[str, Any]:
        return self.ctx.pendentes.aprovar(pid, self.ctx.agenda(), so_para_mim=so_para_mim)

    def recusar(self, pid: str, motivo: str = "") -> dict[str, Any]:
        return self.ctx.pendentes.recusar(pid, motivo)

    def fechar(self) -> None:
        self.cancelar()
        self.ctx.pendentes.fechar()


__all__ = ["Painel", "NaoConfigurado"]
