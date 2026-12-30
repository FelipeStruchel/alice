"""Usar o que está no cofre: o pedido em Aprovações, por quanto tempo vale e a troca do nome pelo valor.

Ela escreve ``{{cofre:Plano de saúde/Carteirinha}}`` no lugar do valor. Quem troca é o portão (um site) ou a fila (uma
mensagem), na hora, e só depois de conferir que está liberado para quem pede, naquele campo e naquele endereço. O
modelo, o histórico e o pedido guardam o nome.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from typing import Any

from ..aprovacoes import FEITA, PENDENTE, Aprovacoes, Conflito
from ..cofre_itens import CHAVE, DADO, FRENTE, LOGIN, VEZ, ItemInexistente, Itens, SemLicenca, Vencido, normal

LUGAR = re.compile(r"\{\{\s*cofre:([^/{}|]+)(?:/([^{}|]+))?(?:\|([^{}]*))?\s*\}\}")
NAVEGADOR = "navegador"
MENSAGEM = "mensagem"
ESPERA = 40.0


class Falta(LookupError):
    """O lugar aponta para algo que não está no cofre."""

    def __init__(self, frase: str, *, item: dict[str, Any] | None = None, campo: str = ""):
        super().__init__(frase)
        self.item, self.campo = item, campo


def lugares(v: Any) -> list[tuple[str, str, str]]:
    """(item, campo, para quê) de cada lugar, em qualquer profundidade."""
    if isinstance(v, str):
        return [(a.strip(), (b or "").strip(), (c or "").strip()) for a, b, c in LUGAR.findall(v)]
    if isinstance(v, dict):
        return [x for y in v.values() for x in lugares(y)]
    return [x for y in v for x in lugares(y)] if isinstance(v, list) else []


def trocar(v: Any, por: Callable[[str, str], str]) -> Any:
    if isinstance(v, str):
        return LUGAR.sub(lambda m: por(m.group(1).strip(), (m.group(2) or "").strip()), v)
    if isinstance(v, dict):
        return {k: trocar(x, por) for k, x in v.items()}
    return [trocar(x, por) for x in v] if isinstance(v, list) else v


def nome_do_lugar(item: str, campo: str) -> str:
    return f"{item}, {campo}" if campo else item


def por_nomes(texto: str) -> str:
    """O texto para um aviso ou um resumo: o nome no lugar do valor."""
    return LUGAR.sub(lambda m: nome_do_lugar(m.group(1).strip(), (m.group(2) or "").strip()), texto)


def achar(itens: Itens, nome: str, campo: str) -> tuple[dict[str, Any], str]:
    """O dado protegido e o campo que o lugar diz. Senha, chave e nota nunca saem por aqui."""
    i = itens.achar(nome)
    if i is None:
        raise Falta(f"não há {nome} no cofre")
    if i["tipo"] != DADO:
        raise SemLicenca("só um dado protegido entra num campo ou numa mensagem; login tem o próprio pedido")
    c = next((c for c in i["campos"] if normal(c) == normal(campo)), None)
    if c is None and not campo and len(i["campos"]) == 1:
        c = i["campos"][0]
    if c is None:
        raise Falta(f"{i['nome']} não tem {campo or 'esse campo'}", item=i, campo=campo)
    return i, c


def _chave(o_que: str, quem: str, item: str, campo: str, onde: str) -> str:
    return "|".join([o_que, quem, item, normal(campo), onde])


class Segredos:
    """Os pedidos do tipo "segredo". Criar, qualquer processo cria; resolver é da alice-api, com o clique dele."""

    def __init__(self, itens: Itens | None, fila: Aprovacoes):
        """``itens``: None em quem só pede (o processo do modelo, que não abre o cofre)."""
        self.itens: Itens = itens  # type: ignore[assignment]
        self.fila = fila
        # um conector voltou a ter a chave (ou ganhou outra): quem cuida da ligação fecha a antiga
        self.ao_mudar_chave: Callable[[str], None] = lambda _quem: None
        self.frente_de: Callable[[str], dict[str, str] | None] = lambda _conversa: None
        if fila.assinador is not None:
            fila.executores["segredo"] = self._executar

    # --- criar ---------------------------------------------------------------------------------------
    def pedir(self, o_que: str, quem: str, titulo: str, resumo: str, *, conversa: str = "", **d: Any) -> dict[str, Any]:
        """``o_que``: campo, campo_falta, login, chave (liberar), falta (ainda não está no cofre) ou venceu. Não repete
        um pedido igual que ainda espera."""
        chave = _chave(o_que, quem, str(d.get("item_id") or normal(d.get("nome", ""))), d.get("campo", ""),
                       str(d.get("onde") or ""))  # fmt: skip
        if (ja := self.fila.por_dado("segredo", "chave_do_pedido", chave)) is not None and ja["estado"] == PENDENTE:
            return ja
        return self.fila.criar(
            "segredo",
            texto=resumo,
            destino=titulo,
            origem="pedido",
            conversa_origem=conversa or None,
            dados={
                "o_que": o_que,
                "quem": quem,
                "quem_titulo": titulo,
                "resumo": resumo,
                "chave_do_pedido": chave,
                **d,
            },
        )

    def pedir_campo(self, item: dict[str, Any], campo: str, onde: str, para: str, conversa: str) -> dict[str, Any]:
        r = f"O Navegador quer escrever **{item['nome']}, {campo}** em **{onde}**{f', {para}' if para else ''}."
        return self.pedir("campo", NAVEGADOR, "Navegador", r, conversa=conversa, item_id=item["id"], nome=item["nome"],
                          campo=campo, onde=onde, para=para)  # fmt: skip

    def pedir_campo_que_falta(self, item: dict[str, Any], campo: str, onde: str, para: str, conversa: str
                              ) -> dict[str, Any]:  # fmt: skip
        r = f"O site **{onde}** pede **{campo}**, e isso não está em **{item['nome']}**."
        return self.pedir("campo_falta", NAVEGADOR, "Navegador", r, conversa=conversa, item_id=item["id"],
                          nome=item["nome"], campo=campo, onde=onde, para=para)  # fmt: skip

    def pedir_login(self, item: dict[str, Any], para: str, conversa: str
                    ) -> dict[str, Any]:  # fmt: skip
        fim = f", {para}" if para else ""
        r = f"O Navegador quer entrar em **{item['site']}** com o login **{item['nome']}**{fim}."
        return self.pedir(
            "login",
            NAVEGADOR,
            "Navegador",
            r,
            conversa=conversa,
            item_id=item["id"],
            nome=item["nome"],
            onde=item["site"],
            para=para,
        )

    def chave_de(self, quem: str, titulo: str, segredo: dict[str, str]) -> tuple[str, dict[str, Any] | None]:
        """A situação da chave que um conector precisa: "ok", "falta", "venceu" ou "liberar"."""
        i = self.itens.achar(segredo["nome"])
        if i is None or i["tipo"] != CHAVE:
            return "falta", None
        if i["situacao"] == "venceu":
            return "venceu", i
        return ("ok" if self.itens.valendo(i["id"], quem=quem) else "liberar"), i

    def pedir_chave(self, quem: str, titulo: str, segredo: dict[str, str], conversa: str) -> dict[str, Any] | None:
        """O pedido da chave que falta, ou None se ela já pode ser usada."""
        como, i = self.chave_de(quem, titulo, segredo)
        nome = segredo["nome"]
        if como == "ok":
            return None
        if i is None:
            return self.pedir(
                "falta",
                quem,
                titulo,
                f"O conector **{titulo}** precisa de uma chave que ainda não está no cofre.",
                conversa=conversa,
                nome=nome,
                ajuda=segredo.get("ajuda", ""),
                link=segredo.get("link", ""),
            )
        if como == "venceu":
            return self.pedir(
                "venceu",
                quem,
                titulo,
                f"O conector **{titulo}** quer usar **{i['nome']}**, mas ela venceu.",
                conversa=conversa,
                item_id=i["id"],
                nome=i["nome"],
                venceu_em=i["vence_em"],
            )
        return self.pedir(
            "chave",
            quem,
            titulo,
            f"O conector **{titulo}** quer usar **{i['nome']}**.",
            conversa=conversa,
            item_id=i["id"],
            nome=i["nome"],
        )

    def chaves(self, quem: str, titulo: str, segredos: list[dict[str, str]]) -> dict[str, str]:
        """Só a alice-api: as chaves deste conector, para o ambiente do programa dele."""
        out = {}
        for s in segredos:
            como, i = self.chave_de(quem, titulo, s)
            if como == "ok" and i is not None and s.get("variavel"):
                out[s["variavel"]] = self.itens.entregar(i["id"], quem=quem, texto=f"{titulo} ligou com esta chave")
        return out

    # --- o clique dele ---------------------------------------------------------------------------------
    def resolver(self, pid: str, r: dict[str, Any], origem: Any) -> dict[str, Any]:
        """``prazo`` libera. ``valor`` guarda (com ``pasta_id``, ``vence_em`` e ``ciclo``) e libera, ou, com
        ``so_agora``, vale para este uso e não fica em lugar nenhum."""
        p = self.fila.obter(pid)
        if p is None or p["tipo"] != "segredo":
            raise KeyError(pid)
        if p["estado"] != PENDENTE:
            raise Conflito("este pedido já foi resolvido")
        d, prazo, valor = p["dados"], str(r.get("prazo") or "sempre"), str(r.get("valor") or "")
        novo: dict[str, Any] = {}
        if d["o_que"] in ("falta", "venceu", "campo_falta"):
            if not valor.strip():
                raise ValueError("escreva o valor")
            # antes de guardar qualquer coisa: no celular, sem a digital, nada anda
            self.fila.conferir_digital(p, origem)
        if d["o_que"] == "falta":
            i = self.itens.guardar(
                CHAVE,
                d["nome"],
                [("", valor)],
                serve=f"Usada pelo conector {d['quem_titulo']}",
                pasta_id=r.get("pasta_id") or None,
                vence_em=r.get("vence_em"),
                ciclo=r.get("ciclo"),
            )
            novo = {"item_id": i["id"]}
        elif d["o_que"] == "venceu":
            self.itens.trocar(d["item_id"], valor, vence_em=r.get("vence_em"), ciclo=r.get("ciclo"))
        elif d["o_que"] == "campo_falta":
            if r.get("so_agora"):
                novo, prazo = {"escondido": self.itens.esconder(f"pedido:{pid}", "campo", valor)}, VEZ
            else:
                self.itens.por_campo(d["item_id"], d["campo"], valor)
                prazo = VEZ
        if prazo == FRENTE and (f := self.frente_de(p["conversa_origem"] or "")):
            novo["frente"] = f
        self.fila.atualizar_dados(pid, {**novo, "prazo": prazo})
        return self.fila.aprovar(pid, origem=origem)

    def _executar(self, p: dict[str, Any]) -> dict[str, Any]:
        d = p["dados"]
        if d.get("escondido"):
            return {"liberado": VEZ}
        i = self.itens.obter(d["item_id"])
        c = self.itens.liberar(
            i["id"], quem=d["quem"], quem_titulo="Navegador da Alice" if d["quem"] == NAVEGADOR else d["quem_titulo"],
            prazo=d["prazo"], campo=d.get("campo") or "", onde=d.get("onde") or "",
            frente=d.get("frente") if d["prazo"] == FRENTE else None,
            sem_perguntar=i["tipo"] == LOGIN,
        )  # fmt: skip
        self.ao_mudar_chave(d["quem"])
        return {"liberado": d["prazo"], "ate": c["ate"]}

    # --- um campo num site ------------------------------------------------------------------------------
    def preencher(
        self, args: dict[str, Any], *, host: Callable[[], str], conversa: str, ao_usar: Callable[[str, str], None],
        espera: float | None = None, dormir: Callable[[float], None] = time.sleep,
    ) -> dict[str, Any]:  # fmt: skip
        """Os argumentos com os valores no lugar. Levanta ``Esperando`` quando falta o sim."""
        onde = host()
        usos: list[tuple[dict[str, Any], str, str, dict[str, Any] | None]] = []
        for nome, campo, para in dict.fromkeys(lugares(args)):
            pedido = None
            try:
                item, c = achar(self.itens, nome, campo)
                if item["situacao"] == "venceu":
                    raise Vencido(item["nome"], item["vence_em"])
                if not self.itens.valendo(item["id"], quem=NAVEGADOR, campo=c, onde=onde):
                    pedido = self.pedir_campo(item, c, onde, para, conversa)
            except Falta as e:
                if e.item is None or not e.campo:
                    raise
                item, c = e.item, e.campo
                pedido = self._ja_escreveu(item, c, onde) or self.pedir_campo_que_falta(item, c, onde, para, conversa)
            usos.append((item, c, nome_do_lugar(nome, campo), pedido))
        limite = time.monotonic() + (ESPERA if espera is None else espera)
        for n, (item, c, lugar, pedido) in enumerate(list(usos)):
            while pedido is not None and pedido["estado"] == PENDENTE and time.monotonic() < limite:
                dormir(1)
                pedido = self.fila.obter(pedido["id"])
            if pedido is not None and pedido["estado"] == PENDENTE:
                raise Esperando(pedido["id"])
            if pedido is not None and pedido["estado"] != FEITA:
                raise SemLicenca(f"ela não liberou {lugar}")
            usos[n] = (item, c, lugar, pedido)
        if host() != onde:  # a página mudou enquanto ele decidia
            raise SemLicenca("a página mudou de endereço; olhe de novo antes de preencher")
        valores: dict[tuple[str, str], str] = {}
        for item, c, _, pedido in usos:
            eid = ((pedido or {}).get("dados") or {}).get("escondido")
            if eid:
                valor = self.itens.abrir_escondido(eid)
                self.itens.largar_escondido(eid)
            else:
                valor = self.itens.entregar(
                    item["id"], quem=NAVEGADOR, campo=c, onde=onde, texto=f"preenchida em {onde}"
                )
            valores[(normal(item["nome"]), normal(c))] = valor
            ao_usar(nome_do_lugar(item["nome"], c), onde)

        def por(nome: str, campo: str) -> str:
            n = normal(nome)
            return valores.get((n, normal(campo))) or next(v for (a, _), v in valores.items() if a == n)

        return trocar(args, por)

    def _ja_escreveu(self, item: dict[str, Any], campo: str, onde: str) -> dict[str, Any] | None:
        """O "usar só agora" que chegou depois de ela desistir de esperar: vale na próxima tentativa, uma vez."""
        p = self.fila.por_dado("segredo", "chave_do_pedido", _chave("campo_falta", NAVEGADOR, item["id"], campo, onde))
        eid = ((p or {}).get("dados") or {}).get("escondido")
        return p if p is not None and p["estado"] == FEITA and eid and self.itens.escondido(eid) else None

    # --- numa mensagem -------------------------------------------------------------------------------------
    def completar(self, texto: str, *, para: str = "") -> str:
        """A mensagem como vai chegar. ``para``: quem recebe, quando é para valer (fica em "Onde já foi usado")."""

        def por(nome: str, campo: str) -> str:
            try:
                i, c = achar(self.itens, nome, campo)
                if i["situacao"] == "venceu":
                    raise Vencido(i["nome"], i["vence_em"])
                if not para:
                    return self.itens.valor_para_ele(i["id"], c)
                return self.itens.entregar(i["id"], quem=MENSAGEM, campo=c, aprovado=True,
                                           texto=f"na mensagem para {para} que você aprovou")  # fmt: skip
            except (Falta, SemLicenca, ItemInexistente) as e:
                raise Conflito(f"não deu para pôr {nome_do_lugar(nome, campo)}: {e}") from None
            except Vencido:
                raise Conflito(f"{nome} venceu; troque no cofre e aprove de novo") from None

        return trocar(texto, por) if "{{" in texto else texto


class Esperando(RuntimeError):
    def __init__(self, pid: str):
        super().__init__("espera o sim dela")
        self.pid = pid
