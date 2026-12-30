"""O que a tela Conectores mostra a mais do Google Agenda: histórico, convites pendentes e a conta.

O núcleo (``alice.conectores.Painel``) cuida do login, da conexão e da configuração; esta classe é
declarada no manifesto em ``extras``.
"""

from __future__ import annotations

from dataclasses import asdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from alice.conexoes import Conexoes, ErroConexao

from . import ID
from .agenda import Agenda, NovoEvento, PedidoInvalido, Preferencias, conta_com_token, corpo_do_evento
from .pendentes import Pendentes


def pasta(base: Path) -> Path:
    return base / "conectores" / ID


class Extras:
    # Cartão "O que eu entendi" do primeiro dia: a Alice lê os próximos 60 dias e propõe lembranças.
    PARA_ENTENDER = {"nome": "a Agenda", "origem": "Da sua Agenda"}
    DIAS_PARA_ENTENDER = 60

    def __init__(self, base: Path, conexoes: Conexoes):
        self.base, self.conexoes = base, conexoes
        self.pendentes_db = Pendentes(pasta(base) / "pendentes.db")

    def agenda(self) -> Agenda:
        from alice.conectores import de_manifesto

        from . import manifesto

        prefs = Preferencias.de(de_manifesto(manifesto()).config(self.base))
        return Agenda(lambda forcar=False: self.conexoes.token(ID, forcar=forcar), self.conexoes.http, prefs)

    def conta(self, access_token: str) -> str:
        return conta_com_token(self.conexoes.http, access_token)

    def jeito(self) -> Any:
        """Como a Alice diz, confere e desfaz o que muda na agenda."""
        from .jeito import JeitoAgenda

        return JeitoAgenda(self)

    def guardar(self, ev: NovoEvento) -> None:
        corpo_do_evento(ev, Preferencias())  # pedido inválido não é guardado: o erro volta na hora
        self.pendentes_db.guardar(asdict(ev))
        self.pendentes_db.anotar(f"Não consegui marcar “{ev.titulo}”: guardei para quando a agenda voltar.")

    def marcar_guardados(self) -> int:
        n = 0
        for gid, dados in self.pendentes_db.guardados():
            try:
                criado = self.agenda().criar(NovoEvento(**dados))
            except PedidoInvalido:
                self.pendentes_db.tirar_guardado(gid)
                continue
            except ErroConexao:
                break
            self.pendentes_db.tirar_guardado(gid)
            self.pendentes_db.anotar(f"Criou “{criado['titulo']}” para {criado['inicio']}, que estava guardado.")
            n += 1
        return n

    def marcar(self, titulo: str, inicio: str) -> dict[str, Any]:
        """O clique dele no cartão do lembrete: um evento só dele, de 1 hora, sem convidados."""
        criado = self.agenda().criar(NovoEvento(titulo, inicio))
        self.pendentes_db.anotar(f"Criou “{criado['titulo']}” para {criado['inicio']}.")
        return criado

    def ao_conectar(self, conta: str) -> None:
        texto = f"Conectado à conta {conta}." if conta else "Conectado ao Google Agenda."
        try:  # leitura de teste: prova que o acesso funciona
            ag = self.agenda()
            hoje = datetime.now(ZoneInfo(ag.prefs.fuso)).date().isoformat()
            n = len(ag.listar(hoje, hoje, 50)["eventos"])
            texto += f" Achei {n} evento{'s' if n != 1 else ''} hoje." if n else " Nenhum evento hoje."
        except ErroConexao:
            pass
        self.pendentes_db.anotar(texto)
        self.marcar_guardados()

    def ao_desconectar(self) -> None:
        self.pendentes_db.anotar("Desconectado: o acesso saiu do cofre deste PC.")

    def atividade(self) -> list[dict[str, Any]]:
        return self.pendentes_db.atividade(5)

    def pedidos(self) -> list[dict[str, Any]]:
        """Todos os pedidos, com os dados: a fila de aprovação do núcleo copia os novos e acompanha os outros."""
        return self.pendentes_db.listar(None)

    def pendentes(self) -> list[dict[str, Any]]:
        return [{"id": p["id"], "resumo": p["resumo"], "vence_em": p["vence_em"]} for p in self.pendentes_db.listar()]

    def aprovar(self, pid: str) -> dict[str, Any]:
        return self.pendentes_db.aprovar(pid, self.agenda())

    def recusar(self, pid: str, motivo: str = "") -> dict[str, Any]:
        return self.pendentes_db.recusar(pid, motivo)

    def para_entender(self) -> dict[str, Any]:
        """Os eventos dos próximos 60 dias, uma linha cada, para o modelo tirar compromissos e rotinas."""
        ag = self.agenda()
        hoje = datetime.now(ZoneInfo(ag.prefs.fuso)).date()
        fim = hoje + timedelta(days=self.DIAS_PARA_ENTENDER)
        eventos = ag.listar(hoje.isoformat(), fim.isoformat(), 100)["eventos"]
        linhas = []
        for e in eventos:
            quando = e["inicio"] if e["dia_inteiro"] else f"{e['inicio']} até {e['fim']}"
            linha = f"{quando}: {e['titulo']}"
            if e.get("local"):
                linha += f" ({e['local']})"
            linhas.append(linha)
        return {"linhas": linhas}

    def fechar(self) -> None:
        self.pendentes_db.fechar()
