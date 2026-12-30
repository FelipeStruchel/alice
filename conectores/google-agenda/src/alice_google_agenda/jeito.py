"""Como a Alice diz, confere e desfaz o que muda na agenda (ver ``alice.portao.jeito``).

Antes de pedir o sim, olha o evento como ele está agora. A ``marca`` guarda o que ele viu: se alguém mudar o evento
entre o pedido e o sim, a Alice mostra de novo em vez de fazer.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import TYPE_CHECKING, Any
from zoneinfo import ZoneInfo

from alice.conexoes import ErroConexao, NaoConectado
from alice.portao.jeito import Feito, PrecisaConectar, Preparo, como_dado

from .agenda import EventoSumiu, NovoEvento, corpo_do_evento, resumo_evento

if TYPE_CHECKING:
    from .extras import Extras

DIAS = ("segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo")
MESES = ("janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro",
         "novembro", "dezembro")  # fmt: skip


def hora(d: datetime) -> str:
    return f"{d.hour}:{d.minute:02d}"


def as_(d: datetime) -> str:
    """ "às 11:00", "à 1:00"."""
    return f"{'à' if d.hour == 1 else 'às'} {hora(d)}"


def _das(d: datetime) -> str:
    return f"{'da' if d.hour == 1 else 'das'} {hora(d)}"


def _para(d: datetime) -> str:
    return f"para {'a' if d.hour == 1 else 'as'} {hora(d)}"


def dia(d: date) -> str:
    return f"{DIAS[d.weekday()]}, {d.day} de {MESES[d.month - 1]}"


def no_dia(d: date) -> str:
    n = DIAS[d.weekday()]
    return f"{'no' if n in ('sábado', 'domingo') else 'na'} {n}"


class _Quando:
    """O começo e o fim de um evento, no fuso dele, ou o dia inteiro."""

    def __init__(self, e: dict[str, Any], fuso: ZoneInfo):
        self.inteiro = bool(e["dia_inteiro"])
        if self.inteiro:
            self.dia = date.fromisoformat(e["inicio"])
            self.ultimo = date.fromisoformat(e["fim"]) - timedelta(days=1) if e.get("fim") else self.dia
            self.ini = self.fim = None
        else:
            self.ini = datetime.fromisoformat(e["inicio"]).astimezone(fuso)
            self.fim = datetime.fromisoformat(e["fim"] or e["inicio"]).astimezone(fuso)
            self.dia, self.ultimo = self.ini.date(), self.fim.date()

    def frase(self) -> str:
        if self.inteiro:
            return (
                f"{dia(self.dia)}, o dia inteiro"
                if self.ultimo <= self.dia
                else f"{dia(self.dia)} a {dia(self.ultimo)}"
            )  # noqa: E501
        ate = as_(self.fim) + ("" if self.ultimo == self.dia else f" de {dia(self.ultimo)}")
        return f"{dia(self.dia)}, {_das(self.ini)} {ate}"


class JeitoAgenda:
    """Os três que mudam a agenda: criar_evento, mudar_evento e apagar_evento."""

    def __init__(self, x: Extras):
        self.x = x

    # --- o evento de agora ------------------------------------------------------------------------------------
    def _fuso(self) -> ZoneInfo:
        return ZoneInfo(self.x.agenda().prefs.fuso)

    def _obter(self, evento_id: str) -> dict[str, Any]:
        try:
            bruto = self.x.agenda().obter(evento_id)
        except EventoSumiu:
            raise ValueError("esse evento não existe mais na agenda") from None
        except NaoConectado:
            raise PrecisaConectar("a Google Agenda está desconectada") from None
        except ErroConexao as e:
            raise PrecisaConectar(str(e)) from None
        if bruto.get("status") == "cancelled":
            raise ValueError("esse evento não existe mais na agenda")
        return {**resumo_evento(bruto), "bruto": bruto}

    @staticmethod
    def _marca(e: dict[str, Any]) -> str:
        dados = [e["titulo"], e["inicio"], e["fim"], e["local"], sorted(x or "" for x in e["convidados"])]
        return hashlib.sha256(json.dumps(dados, ensure_ascii=False).encode()).hexdigest()[:32]

    @staticmethod
    def _so_dele(e: dict[str, Any]) -> bool:
        dono = e["bruto"].get("organizer") or {}
        return not e["convidados"] and dono.get("self", True) is not False

    @staticmethod
    def _quem(e: dict[str, Any]) -> str:
        n = len(e["convidados"])
        if n == 0:
            return "Só você está neste evento."
        quem = como_dado(e["convidados"][0], 60) + (f" e mais {n - 1}" if n > 1 else "")
        return f"{quem} {'também está' if n == 1 else 'também estão'} neste evento, e o Google avisa da mudança."

    def _choque(self, e: dict[str, Any]) -> str:
        try:
            achados = self.x.agenda().choques(e)
        except ErroConexao:
            return ""  # é só um aviso
        if not achados:
            return ""
        c = achados[0]
        ini = datetime.fromisoformat(c["inicio"]).astimezone(self._fuso())
        return f"Bate com {como_dado(c['titulo'], 80)}, {as_(ini)}."

    def _novo(self, args: dict[str, Any], antigo: dict[str, Any] | None) -> dict[str, Any]:
        """Como o evento fica: o que já é, com o que a chamada muda. Só o começo mudou: a duração continua a mesma."""
        if antigo is None:
            ev = NovoEvento(str(args.get("titulo") or ""), str(args.get("inicio") or ""), args.get("fim") or None,
                            local=str(args.get("local") or ""))  # fmt: skip
        else:
            ini, fim = args.get("inicio") or antigo["inicio"], args.get("fim")
            if not fim:
                fim = antigo["fim"]
                if args.get("inicio"):
                    fim = self._mesma_duracao(antigo, str(args["inicio"]))
            local = args["local"] if args.get("local") is not None else antigo["local"]
            ev = NovoEvento(str(args.get("titulo") or antigo["titulo"]), str(ini), str(fim), local=str(local))
        try:
            corpo = corpo_do_evento(ev, self.x.agenda().prefs)
        except ErroConexao as e:
            raise ValueError(str(e)) from None
        return resumo_evento({**corpo, "id": antigo["id"] if antigo else None})

    def _mesma_duracao(self, antigo: dict[str, Any], inicio: str) -> str | None:
        inteiro = "T" not in inicio and len(inicio.strip()) == 10
        try:
            if inteiro:
                if not antigo["dia_inteiro"]:
                    return None
                dura = date.fromisoformat(antigo["fim"]) - date.fromisoformat(antigo["inicio"])
                return (date.fromisoformat(inicio.strip()) + dura).isoformat()
            if antigo["dia_inteiro"]:
                return None
            dura = datetime.fromisoformat(antigo["fim"]) - datetime.fromisoformat(antigo["inicio"])
            ini = datetime.fromisoformat(inicio.strip())
        except ValueError:
            raise ValueError(f"data ou hora inválida: {como_dado(inicio, 40)}") from None
        return ((ini if ini.tzinfo else ini.replace(tzinfo=self._fuso())) + dura).isoformat()

    def _campos(self, e: dict[str, Any], onde: bool) -> list[dict[str, Any]]:
        q = _Quando(e, self._fuso())
        campos = [
            {"chave": "nome", "rotulo": "Nome", "tipo": "texto", "valor": e["titulo"]},
            {"chave": "dia", "rotulo": "Dia", "tipo": "dia", "valor": q.dia.isoformat()},
        ]
        if not q.inteiro and q.dia == q.ultimo:
            campos += [
                {"chave": "das", "rotulo": "Das", "tipo": "hora", "valor": f"{q.ini:%H:%M}"},
                {"chave": "ate", "rotulo": "Até", "tipo": "hora", "valor": f"{q.fim:%H:%M}"},
            ]
        if onde:
            campos.append({"chave": "onde", "rotulo": "Onde", "tipo": "texto", "valor": e["local"]})
        return campos

    # --- o jeito ---------------------------------------------------------------------------------------------------
    def leitura(self, ferramenta: str, args: dict[str, Any]) -> str:
        """A linha do histórico: "Leu a agenda do dia", "Leu a agenda de 4 a 10 de janeiro"."""
        try:
            a, b = (date.fromisoformat(str(args[k])[:10]) for k in ("inicio", "fim"))
        except (KeyError, ValueError):
            return "Leu a agenda"
        if a == b:
            return "Leu a agenda do dia" if a == datetime.now(self._fuso()).date() else f"Leu a agenda de {dia(a)}"
        if a.month == b.month:
            return f"Leu a agenda de {a.day} a {b.day} de {MESES[b.month - 1]}"
        return f"Leu a agenda de {a.day} de {MESES[a.month - 1]} a {b.day} de {MESES[b.month - 1]}"

    def preparar(self, ferramenta: str, args: dict[str, Any]) -> Preparo:
        if ferramenta == "criar_evento":
            e = self._novo(args, None)
            q = _Quando(e, self._fuso())
            nome = como_dado(e["titulo"])
            com = " com lembrete" if args.get("lembrete_minutos") else ""
            return Preparo(
                resumo=f"Criar **{nome}**, {q.frase()}. Só você está neste evento.",
                curto=f"Criar **{nome}**, {q.frase()}.",
                titulo=f"Criar um evento{com}",
                tentou=f"criar o evento {nome}",
                campos=self._campos(e, bool(e["local"])),
                aviso=self._choque(e),
            )
        e = self._obter(str(args.get("evento_id") or ""))
        nome, q = como_dado(e["titulo"]), _Quando(e, self._fuso())
        so_dele, marca = self._so_dele(e), self._marca(e)
        antes = {k: e[k] for k in ("id", "titulo", "inicio", "fim", "local", "dia_inteiro")}
        if ferramenta == "apagar_evento":
            quem = "" if so_dele else f" {self._quem(e)}"
            return Preparo(
                resumo=f"Apagar **{nome}**, {q.frase()}.{quem}",
                titulo="Apagar um evento",
                tentou=f"apagar {nome} da agenda",
                marca=marca,
                liberavel=False,
                digital=True,
                sim="Apagar o evento",
                desfeito_por={"antes": antes, "so_dele": so_dele},
            )
        novo = self._novo(args, e)
        mudas = self._mudancas(e, novo)
        if not mudas:
            raise ValueError("o evento já está assim")
        return Preparo(
            resumo=f"Mudar **{nome}**, {mudas}. {self._quem(e)}",
            curto=self._curto(e, novo),
            titulo="Mudar um evento",
            tentou=f"mudar {nome}",
            marca=marca,
            liberavel=so_dele,
            digital=not so_dele,
            campos=self._campos(novo, True),
            aviso=self._choque(novo),
            desfeito_por={"antes": antes, "so_dele": so_dele},
        )

    def _mudancas(self, e: dict[str, Any], n: dict[str, Any]) -> str:
        """ "segunda, 4 de janeiro: de 9:00 para 11:00"."""
        fuso = self._fuso()
        a, b = _Quando(e, fuso), _Quando(n, fuso)
        partes = []
        if a.inteiro or b.inteiro or a.dia != b.dia:
            if a.frase() != b.frase():
                partes.append(f"de {a.frase()} para **{b.frase()}**")
        elif a.ini != b.ini or a.fim != b.fim:
            dura = a.fim - a.ini == b.fim - b.ini
            if dura:
                partes.append(f"de ~~{hora(a.ini)}~~ para **{hora(b.ini)}**")
            else:
                partes.append(f"{_das(a.ini)} {as_(a.fim)} para **{_das(b.ini)} {as_(b.fim)}**")
        cab = "" if partes and partes[0].startswith(f"de {dia(a.dia)}") else f"{dia(a.dia)}: "
        if n["titulo"] != e["titulo"]:
            partes.append(f"o nome vira **{como_dado(n['titulo'])}**")
        if n["local"] != e["local"]:
            partes.append(f"o lugar vira **{como_dado(n['local'])}**" if n["local"] else "sai o lugar")
        return cab + "; ".join(partes) if partes else ""

    def _curto(self, e: dict[str, Any], n: dict[str, Any]) -> str:
        fuso, nome = self._fuso(), como_dado(e["titulo"])
        a, b = _Quando(e, fuso), _Quando(n, fuso)
        so_hora = not a.inteiro and not b.inteiro and a.dia == b.dia and a.ini != b.ini
        if so_hora and n["titulo"] == e["titulo"] and n["local"] == e["local"]:
            return f"**{nome}** passa {_das(a.ini)} {_para(b.ini)}, {no_dia(a.dia)}."
        return f"Mudar **{nome}**, {self._mudancas(e, n)}."

    def mudou(self, ferramenta: str, args: dict[str, Any], antes: dict[str, Any], agora: Preparo) -> str:
        e = self._obter(str(args.get("evento_id") or ""))
        q = _Quando(e, self._fuso())
        quando = f"{no_dia(q.dia)}, {q.dia.day} de {MESES[q.dia.month - 1]}" + ("" if q.inteiro else f", {as_(q.ini)}")
        fim = "Quer apagar mesmo assim?" if ferramenta == "apagar_evento" else "Confira antes de aprovar."
        return f"**O evento mudou depois deste pedido.** {como_dado(e['titulo'])} agora é {quando}. {fim}"

    def aplicar(self, ferramenta: str, args: dict[str, Any], campos: dict[str, str]) -> dict[str, Any]:
        """O que ele editou: nome, dia, das, até e onde."""
        e = self._novo(args, None if ferramenta == "criar_evento" else self._obter(str(args.get("evento_id") or "")))
        q, novos = _Quando(e, self._fuso()), dict(args)
        if "nome" in campos:
            if not campos["nome"].strip():
                raise ValueError("o evento precisa de um nome")
            novos["titulo"] = campos["nome"].strip()
        if "onde" in campos:
            novos["local"] = campos["onde"].strip()
        if {"dia", "das", "ate"} & set(campos):
            try:
                d = date.fromisoformat(campos.get("dia") or q.dia.isoformat())
                if q.inteiro:
                    novos["inicio"] = d.isoformat()
                    novos["fim"] = (d + (q.ultimo - q.dia) + timedelta(days=1)).isoformat()
                else:
                    ini = datetime.fromisoformat(f"{d}T{campos.get('das') or format(q.ini, '%H:%M')}")
                    ultimo = d + (q.ultimo - q.dia)
                    fim = datetime.fromisoformat(f"{ultimo}T{campos.get('ate') or format(q.fim, '%H:%M')}")
                    if fim <= ini:
                        raise ValueError("fim")
                    novos["inicio"], novos["fim"] = ini.isoformat(), fim.isoformat()
            except ValueError as err:
                if str(err) == "fim":
                    raise ValueError("o fim precisa ser depois do começo") from None
                raise ValueError("confira o dia e a hora") from None
        return novos

    def feito(self, ferramenta: str, args: dict[str, Any], preparo: Preparo, resultado: Any) -> Feito:
        r = resultado if isinstance(resultado, dict) else {}
        e = r.get("evento") or {}
        nome = como_dado(e.get("titulo") or "o evento")
        if ferramenta == "apagar_evento":
            dele = preparo.desfeito_por
            antes = dele.get("antes") or {}
            nome = como_dado(antes.get("titulo") or "o evento")
            volta = {"o_que": "voltar", "evento": antes, "titulo": nome} if dele.get("so_dele") else None
            return Feito(f"**{nome}** saiu da agenda.", f"Apagou {nome} da agenda", desfazer=volta)
        q = _Quando(e, self._fuso())
        if ferramenta == "criar_evento":
            return Feito(
                f"**{nome}** está na agenda: {q.frase()}.",
                f"Criou {nome} na agenda, {no_dia(q.dia)}" + ("" if q.inteiro else f" {as_(q.ini)}"),
                fez=f"Criou **{nome}**, {q.frase()}",
                desfazer={"o_que": "apagar", "evento_id": e.get("id"), "titulo": nome},
            )
        dele = preparo.desfeito_por
        antes = dele.get("antes") or {}
        volta = {"o_que": "mudar", "evento": antes, "titulo": nome} if dele.get("so_dele") and antes else None
        a = _Quando(antes, self._fuso()) if antes else None
        if a is not None and not q.inteiro and not a.inteiro and a.dia == q.dia and a.ini != q.ini:
            texto, hist = f"**{nome}** agora é {as_(q.ini)}.", f"Mudou {nome} {_para(q.ini)}"
        elif a is not None and a.frase() != q.frase():
            texto, hist = f"**{nome}** agora é {q.frase()}.", f"Mudou {nome} para {dia(q.dia)}"
        else:
            texto, hist = f"**{nome}** está mudado na agenda.", f"Mudou {nome} na agenda"
        return Feito(texto, hist, desfazer=volta)

    def desfazer(self, dados: dict[str, Any], chamar: Callable[[str, dict[str, Any]], Any]) -> Feito:
        nome = como_dado(dados.get("titulo") or "o evento")
        if dados["o_que"] == "apagar":
            chamar("apagar_evento", {"evento_id": dados["evento_id"]})
            return Feito(f"**{nome}** saiu da agenda.", f"Desfez: tirou {nome} da agenda")
        e = dados["evento"]
        if dados["o_que"] == "voltar":
            chamar("voltar_evento", {"evento_id": e["id"]})
            return Feito(f"**{nome}** voltou para a agenda.", f"Desfez: {nome} voltou para a agenda")
        chamar("mudar_evento", {"evento_id": e["id"], "titulo": e["titulo"], "inicio": e["inicio"], "fim": e["fim"],
                                "local": e["local"]})  # fmt: skip
        return Feito(f"**{nome}** voltou a ser como era.", f"Desfez a mudança em {nome}")
