"""Convites dos conectores (hoje, o Google Agenda) na fila de aprovação.

O conector roda como servidor MCP, num processo à parte, e guarda o convite no banco dele
(``conectores/google-agenda/.../pendentes.py``). Aqui a fila do núcleo copia cada convite novo como um pedido do
tipo ``convite``, com a mesma tela, a digital no celular e os avisos dos outros pedidos. Quem envia de verdade
continua sendo o conector: aprovar aqui chama ``painel.aprovar`` e recusar chama ``painel.recusar``.

O que o conector resolve sozinho (venceu, ou o CLI ``alice-agenda`` aprovou ou recusou) é acompanhado em cada
sincronização.
"""

from __future__ import annotations

import contextlib
from collections.abc import Iterable
from typing import Any

from .aprovacoes import CANCELADA, FEITA, PENDENTE, RECUSADA, VENCIDA, Aprovacoes, PedidoInexistente

TIPO = "convite"
CHAVE = "pedido_conector"
NOTA_SUMIU = "O evento foi apagado da sua agenda antes do seu sim, então não havia o que enviar."


class FalhaConvite(RuntimeError):
    """O convite não saiu. ``codigo``: sem_conexao, precisa_conectar_de_novo, evento_sumiu ou erro."""

    def __init__(self, codigo: str, mensagem: str):
        super().__init__(mensagem)
        self.codigo = codigo


_CODIGOS = {
    "conexao_falhou": "sem_conexao",
    "precisa_conectar_de_novo": "precisa_conectar_de_novo",
    "nao_conectado": "precisa_conectar_de_novo",
    "evento_sumiu": "evento_sumiu",
}
_MENSAGENS = {
    "sem_conexao": "O PC não conseguiu falar com o Google. Nada foi enviado.",
    "precisa_conectar_de_novo": "O Google não aceita mais o acesso da Alice à sua agenda. Nada foi enviado.",
    "evento_sumiu": "O evento não está mais na sua agenda. Nada foi enviado.",
}


def _quem(pessoas: list[dict[str, str]]) -> str:
    nomes = [p.get("nome") or p.get("email", "") for p in pessoas]
    if len(nomes) <= 1:
        return nomes[0] if nomes else ""
    return f"{', '.join(nomes[:-1])} e {nomes[-1]}"


class ConvitesDosConectores:
    def __init__(self, fila: Aprovacoes, paineis: Iterable[Any]):
        # Só os painéis cujo conector tem pedidos (os extras do Google Agenda respondem ``pedidos``).
        self.fila = fila
        self.paineis = {p.nome: p for p in paineis if callable(getattr(getattr(p, "_extras", None), "pedidos", None))}
        fila.executores[TIPO] = self._executar
        fila.ao_recusar[TIPO] = self._ao_recusar

    # --- copiar os convites novos e acompanhar os resolvidos fora daqui ---------------------
    def sincronizar(self) -> int:
        novos = 0
        for nome, painel in self.paineis.items():
            try:
                pedidos = painel._extras.pedidos()
            except Exception:  # noqa: BLE001, S112 (um conector com defeito não derruba a fila)
                continue
            for c in pedidos:
                p = self.fila.por_dado(TIPO, CHAVE, c["id"])
                if p is None:
                    if c["situacao"] == "pendente":
                        self._criar(nome, c)
                        novos += 1
                elif p["estado"] == PENDENTE and c["situacao"] != "pendente":
                    self._fechou_fora(p, c)
        return novos

    def _criar(self, conector: str, c: dict[str, Any]) -> None:
        d = c["dados"]
        pessoas = d.get("pessoas") or [{"nome": "", "email": e} for e in d.get("convidados", [])]
        self.fila.criar(
            TIPO,
            origem="pedido",  # pedido numa conversa: a fila liga à conversa no fim da resposta
            texto=f"Convidar {_quem(pessoas)} para **{d.get('titulo', 'o evento')}**",
            destino=_quem(pessoas),
            dados={
                CHAVE: c["id"],
                "conector": conector,
                "evento_id": d.get("evento_id"),
                "titulo": d.get("titulo", ""),
                "inicio": d.get("inicio"),
                "fim": d.get("fim"),
                "dia_inteiro": bool(d.get("dia_inteiro")),
                "local": d.get("local", ""),
                "link": d.get("link", ""),
                "pessoas": pessoas,
                "choque": d.get("choque") or [],
            },
            vence_em=c["vence_em"],
        )

    def _fechou_fora(self, p: dict[str, Any], c: dict[str, Any]) -> None:
        if c["situacao"] == "aprovado":
            self.fila.encerrar(p["id"], FEITA, "Aprovado fora do app.", dados=self._resultado(c.get("resultado")))
        elif c["situacao"] == "vencido":
            self.fila.encerrar(p["id"], VENCIDA, "Ficou 24 horas sem resposta e venceu. Ninguém recebeu nada.")
        elif c["situacao"] == "recusado":
            self.fila.encerrar(p["id"], RECUSADA, "Recusado fora do app. Ninguém recebeu nada.")

    @staticmethod
    def _resultado(r: dict[str, Any] | None) -> dict[str, Any]:
        r = r or {}
        return {"enviados": r.get("enviados", []), "ja_estavam": r.get("ja_estavam", [])}

    # --- o que a fila chama --------------------------------------------------------------
    def _painel(self, p: dict[str, Any]) -> Any:
        painel = self.paineis.get((p["dados"] or {}).get("conector", ""))
        if painel is None:
            raise FalhaConvite("erro", "o conector deste convite não está instalado neste PC")
        return painel

    def _executar(self, p: dict[str, Any]) -> dict[str, Any]:
        painel = self._painel(p)
        try:
            feito = painel.aprovar(p["dados"][CHAVE])
        except Exception as e:  # noqa: BLE001 (vira motivo na tela, sem detalhe interno)
            codigo = _CODIGOS.get(getattr(e, "codigo", ""), "erro")
            raise FalhaConvite(codigo, _MENSAGENS.get(codigo) or str(e) or "não deu certo") from e
        return self._resultado(feito.get("resultado"))

    def _ao_recusar(self, p: dict[str, Any]) -> None:
        with contextlib.suppress(Exception):  # já pode estar resolvido do lado do conector
            self._painel(p).recusar(p["dados"][CHAVE], p.get("motivo") or "")

    def tirar_da_fila(self, pid: str) -> dict[str, Any]:
        """O evento sumiu: não há o que enviar. Sai da fila para Recusadas, sem nada enviado."""
        p = self.fila.obter(pid)
        if p is None or p["tipo"] != TIPO:
            raise PedidoInexistente(pid)
        with contextlib.suppress(Exception):
            self._painel(p).recusar(p["dados"][CHAVE], "o evento foi apagado da agenda")
        return self.fila.encerrar(pid, CANCELADA, NOTA_SUMIU)
