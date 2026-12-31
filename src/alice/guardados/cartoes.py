"""O que liga a conversa ao cofre e aos dados: esconder o que parece segredo antes de qualquer coisa ver, e fazer o que
os cliques dele nos cartões pedem. Roda na alice-api, a única que abre o cofre.

Um cartão é uma linha de ``pergunta`` (``arquivos.db``). O valor de um dado aberto pode estar nela; o de um segredo,
nunca: fica o id do que está em ``escondido``, cifrado, no cofre.
"""

from __future__ import annotations

import contextlib
import json
import re
import sqlite3
import time
from collections.abc import Callable
from typing import TYPE_CHECKING, Any

from alice_sistema import presenca

from ..aprovacoes import PENDENTE
from ..arquivos.deposito import Problema, agora, novo_id
from ..cofre_itens import CHAVE, DADO, LOGIN, NOTA, ItemInexistente, JaExiste, normal, padrao_de
from ..redacao import redigir
from .dados import ABERTA, DISPENSADA, Dados, JaTem, texto_da_nota

if TYPE_CHECKING:
    from ..nucleo import Nucleo

# "guarda protegido", "salva no cofre", "coloca isso no cofre"
_PEDIU = re.compile(
    r"\b(guard|salv|anot|coloc|bot|p[õo]e|poe|registr)\w*\b.{0,60}\b(protegid[oa]|no cofre|em segredo)\b", re.I | re.S
)
_NUMERO = re.compile(r"(?<![\w.])\d[\d .\-/]{2,}\d(?!\w)")
_CREDENCIAL = re.compile(
    r"(?i)\b(senha|token|chave|segredo|password|api[_ -]?key)((?:\s+d[eoa]s?\s+[\wÀ-ú]+){0,2})\s*(?:[:=]|\bé\b|\bis\b)"
)
# o que passa rápido e não vale guardar
_SEM_OFERTA = ("codigo_verificacao", "url_credencial")
_PARECE = {
    "cpf": ("um CPF", "CPF"),
    "cartao": ("um número de cartão", "Cartão"),
    "numero": ("um número", "Número"),
    "github": ("uma chave", "Token do GitHub"),
    "anthropic": ("uma chave", "Chave da Anthropic"),
    "openai": ("uma chave", "Chave da OpenAI"),
    "slack": ("uma chave", "Token do Slack"),
    "aws": ("uma chave", "Chave da AWS"),
}
NUMEROS = ("cpf", "cartao", "numero")
PASTA_DAS_CHAVES = "Chaves de programas"
FOLGA = 60  # segundos em que não pergunta de novo quem é, para o mesmo item


def e_numero(tipo: str) -> bool:
    return tipo in NUMEROS


class Guardados:
    def __init__(self, nucleo: Nucleo, dados: Dados, *, pedir: Callable[[str], str] = presenca.pedir):
        self.n, self.dados, self._pedir = nucleo, dados, pedir
        self._confirmados: dict[str, float] = {}

    @property
    def itens(self):  # noqa: ANN201
        return self.n.cofre.itens

    # --- antes de a mensagem dele chegar ao modelo ---------------------------------------------------
    def receber(self, conversa: str, texto: str) -> str:
        """A mensagem como vai para o log, a memória e o modelo. O que parece segredo sai dela e fica cifrado à parte,
        por um dia, para ele poder guardar no cofre sem colar de novo."""
        r = redigir(self.n.cofre.mascarar(texto))
        limpo, valores = r.texto, [(t, v) for t, v in r.valores if t not in _SEM_OFERTA]
        pediu = bool(_PEDIU.search(texto))
        if pediu and not valores:

            def tirar(m: re.Match[str]) -> str:
                valores.append(("numero", m.group(0).strip()))
                return "[REDIGIDO:numero]"

            limpo = _NUMERO.sub(tirar, limpo)
        for tipo, valor in valores[:5]:
            self.itens.esconder(conversa, tipo, valor, pediu=pediu)
        return limpo

    def _nome_do_escondido(self, tipo: str, texto: str) -> tuple[str, str]:
        if tipo in _PARECE:
            return _PARECE[tipo]
        if m := _CREDENCIAL.search(texto):
            nome = " ".join((m.group(1) + m.group(2)).split())
            return ("uma senha" if normal(m.group(1)) == "senha" else "uma chave"), nome[:1].upper() + nome[1:]
        return "uma chave", "Chave"

    def cartoes_do_escondido(self, conversa: str, resposta: str, texto: str) -> str:
        """Os cartões do que foi escondido e ainda não tem um (inclusive o de uma resposta que não terminou), e o que a
        Alice precisa saber para responder."""
        a = self.n.arquivos
        if a is None:
            return ""
        com_cartao = {json.loads(r["dados"]).get("escondido") for r in a.q(
            "SELECT dados FROM pergunta WHERE conversa_id=? AND tipo='escondido'", (conversa,))}  # fmt: skip
        novos = [e for e in self.itens.escondidos(conversa) if e["id"] not in com_cartao]
        for e in novos:
            parece, nome = self._nome_do_escondido(e["tipo"], texto)
            self._cartao(conversa, resposta, "escondido", escondido=e["id"], parece=parece, nome=nome,
                         marca=f"[REDIGIDO:{e['tipo']}]", numero=e_numero(e["tipo"]), pediu=bool(e["pediu"]),
                         )  # fmt: skip
        if not novos:
            return ""
        if novos[0]["pediu"]:
            return (
                "[ela pediu para guardar protegido, e o valor já foi separado sem você ver. Chame guardar_o_escondido "
                "com o nome e o campo que ela disse, sem pedir o valor de novo.]"
            )
        parece = self._nome_do_escondido(novos[0]["tipo"], texto)[0]
        return (
            f"[a mensagem trazia algo que parece {parece}; foi escondido e você não viu. Os botões para guardar no "
            "cofre aparecem embaixo da sua resposta: diga em uma frase que escondeu e pergunte se guarda lá, onde você "
            "não lê. Não peça o valor.]"
        )

    # --- cartões ------------------------------------------------------------------------------------
    def _cartao(self, conversa: str, resposta: str, tipo: str, *, mensagem: int | None = None, **dados: Any) -> str:
        assert self.n.arquivos is not None  # noqa: S101
        qid = novo_id()
        self.n.arquivos.x(
            "INSERT INTO pergunta(id,resposta,conversa_id,mensagem_id,tipo,dados,em) VALUES (?,?,?,?,?,?,?)",
            (qid, resposta, conversa, mensagem, tipo, json.dumps(dados, ensure_ascii=False), agora()))  # fmt: skip
        return qid

    def _ler(self, qid: str) -> dict[str, Any]:
        assert self.n.arquivos is not None  # noqa: S101
        r = self.n.arquivos.q("SELECT * FROM pergunta WHERE id=?", (qid,))
        if not r:
            raise Problema("inexistente", "Isto não existe mais.")
        return {**dict(r[0]), "dados": json.loads(r[0]["dados"])}

    def _mudar(self, qid: str, resolvida: str | None, *, tipo: str = "", **mais: Any) -> None:
        assert self.n.arquivos is not None  # noqa: S101
        q = self._ler(qid)
        self.n.arquivos.x("UPDATE pergunta SET resolvida=?, tipo=?, dados=? WHERE id=?",
                          (resolvida, tipo or q["tipo"], json.dumps(q["dados"] | mais, ensure_ascii=False),
                           qid))  # fmt: skip

    def publico(self, qid: str) -> dict[str, Any]:
        q = self._ler(qid)
        return {"id": q["id"], "tipo": q["tipo"], "resolvida": q["resolvida"], **q["dados"]}

    def depois_da_resposta(self, conversa: str, resposta: str) -> None:
        """Guarda o que ela pediu para guardar com o valor na própria mensagem. O que o modelo não resolveu vira os
        botões de sempre."""
        a = self.n.arquivos
        if a is None:
            return
        for r in a.q("SELECT id, dados FROM pergunta WHERE resposta=? AND tipo='cofre_guardar_ja'", (resposta,)):
            d = json.loads(r["dados"])
            a.x("DELETE FROM pergunta WHERE id=?", (r["id"],))
            de = next((q for q in a.q("SELECT id, dados FROM pergunta WHERE resposta=? AND tipo='escondido'"
                                      " AND resolvida IS NULL", (resposta,))
                       if json.loads(q["dados"])["escondido"] == d["escondido"]), None)  # fmt: skip
            if de is not None:
                with contextlib.suppress(Problema, ItemInexistente, ValueError):
                    self._escondido_no_cofre(de["id"], d["item"], d["nome"], d["campo"], d.get("pasta", ""))
        for q in a.q(
            "SELECT id FROM pergunta WHERE resposta=? AND tipo='escondido' AND resolvida IS NULL", (resposta,)
        ):
            self._mudar(q["id"], None, pediu=False)
        self._chaves_vencidas(conversa, resposta)

    def _chaves_vencidas(self, conversa: str, resposta: str) -> None:
        """Um conector parou porque a chave venceu: o botão Trocar a chave fica embaixo da resposta."""
        if self.n.aprovacoes is None or self.n.arquivos is None:
            return
        ja = {json.loads(r["dados"])["pedido"] for r in self.n.arquivos.q(
            "SELECT dados FROM pergunta WHERE conversa_id=? AND tipo='cofre_trocar'", (conversa,))}  # fmt: skip
        for p in self.n.aprovacoes.da_origem(conversa, (PENDENTE,)):
            d = p["dados"] or {}
            if p["tipo"] == "segredo" and d.get("o_que") == "venceu" and p["id"] not in ja:
                self._cartao(conversa, resposta, "cofre_trocar", pedido=p["id"], item=d["item_id"], nome=d["nome"])

    def agir(self, qid: str, acao: str, c: dict[str, Any], *, conversa_ok: bool = True) -> dict[str, Any]:
        """Um clique num cartão. Devolve o cartão como ficou e os que nasceram dele."""
        q = self._ler(qid)
        fazer = getattr(self, f"_{q['tipo']}__{acao}", None)
        if fazer is None:
            raise Problema("acao", "Este botão não vale mais.")
        if q["resolvida"] is not None and acao not in ("desfazer", "esquecer", "corrigir", "proteger", "nao"):
            raise Problema("resolvida", "Você já respondeu isto.")
        antes = self._ids_da(q)
        try:
            fazer(q, q["dados"], c)
        except JaTem as e:
            raise Problema("ja_tem", str(e), dado=e.dado) from None
        except JaExiste as e:
            raise Problema("ja_existe", str(e), id=e.id) from None
        except ItemInexistente:
            raise Problema("passou", "Isto já saiu da conversa. Cole de novo, direto no cofre.") from None
        except KeyError:
            raise Problema("inexistente", "Isto não está mais guardado.") from None
        novos = [i for i in self._ids_da(q) if i not in antes]
        return {"cartao": self.publico(qid), "novos": [self.publico(i) for i in novos]}

    def _ids_da(self, q: dict[str, Any]) -> list[str]:
        assert self.n.arquivos is not None  # noqa: S101
        return [r["id"] for r in self.n.arquivos.q("SELECT id FROM pergunta WHERE resposta=? ORDER BY rowid",
                                                   (q["resposta"],))]  # fmt: skip

    @staticmethod
    def _da_conversa(q: dict[str, Any]) -> dict[str, Any]:
        return {"tipo": "conversa", "conversa": q["conversa_id"], "em": q["em"]}

    # dado guardado: Corrigir, Proteger, Não guardar
    def _dado_guardado__corrigir(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        novo = self.dados.editar(d["dado"], valor=str(c.get("valor") or ""))
        self._mudar(q["id"], None, valor=novo["valor"])

    def _dado_guardado__nao(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self.dados.apagar(d["dado"])
        self._mudar(q["id"], "nao")

    def _dado_guardado__proteger(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        r = self.proteger(d["dado"], esquecer=bool(c.get("esquecer")))
        self._mudar(q["id"], "protegido", valor="", item=r["item"], no_cofre=r["nome"])

    # o valor mudou: Trocar, Deixar como está
    def _dado_trocar__trocar(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self.dados.guardar(d["sobre"], d["nome"], d["valor"], de=self._da_conversa(q), trocar=True)
        self._mudar(q["id"], "trocado")

    def _dado_trocar__nao(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self._mudar(q["id"], "nao")

    # veio de outra pessoa
    def _dado_guardar__guardar(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        novo = self.dados.guardar(d["sobre"], d["nome"], d["valor"], de=d.get("de"), trocar=bool(c.get("trocar")))
        self._mudar(q["id"], None, tipo="dado_guardado", dado=novo["id"], sobre=novo["sobre"])

    def _dado_guardar__nao(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self._mudar(q["id"], "nao")

    # ela não tem o valor: ele escreve
    def _dado_escrever__guardar(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        novo = self.dados.guardar(d["sobre"], d["nome"], str(c.get("valor") or ""), trocar=bool(c.get("trocar")))
        self._mudar(q["id"], None, tipo="dado_guardado", dado=novo["id"], sobre=novo["sobre"], valor=novo["valor"])

    # nota sugerida
    def _nota_sugerida__guardar(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        segredos = [(n, v) for n, v in d["linhas"] if n in d.get("protegidos", [])]
        texto = c.get("texto") or texto_da_nota([[n, v] for n, v in d["linhas"] if n not in d.get("protegidos", [])])
        r = self.dados.guardar_sugestao(d["sugestao"], nome=c.get("nome") or None, texto=texto)
        itens = []
        for nome, valor in segredos:
            itens.append(self._no_cofre(DADO, r["nome"], nome, valor)["item"])
        limpas = [[n, "" if n in d.get("protegidos", []) else v] for n, v in d["linhas"]]
        self._mudar(q["id"], "guardada", nota=r["id"], nome=r["nome"], itens=itens, linhas=limpas)
        for _, valor in segredos:
            self._ja_sabia(q, valor)

    def _nota_sugerida__nao(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self.dados.marcar_sugestao(d["sugestao"], DISPENSADA)
        self._mudar(q["id"], "nao")

    def _nota_sugerida__desfazer(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        if q["resolvida"] == "guardada":
            self.dados.apagar_nota(d["nota"])
        self.dados.marcar_sugestao(d["sugestao"], ABERTA)
        self._mudar(q["id"], None)

    def _nota_completar__guardar(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self.dados.completar_nota(d["nota"], d["texto"])
        self._mudar(q["id"], "guardada")

    def _nota_completar__nao(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self._mudar(q["id"], "nao")

    # escondido: cofre, aberto, apagar, não era segredo
    def _escondido__cofre(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        if d["numero"]:
            self._escondido_no_cofre(q["id"], DADO, "Documentos" if d["nome"] == "CPF" else d["nome"], d["nome"], "")
        else:
            self._escondido_no_cofre(q["id"], CHAVE, d["nome"], "", PASTA_DAS_CHAVES)

    def _escondido__aberto(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        if not d["numero"]:
            raise Problema("acao", "Uma chave não fica aberta. Guarde no cofre.")
        valor = self.itens.abrir_escondido(d["escondido"])
        nome = d["nome"] if self.dados.achar("Documentos", d["nome"]) is None else (
            self.dados.nome_livre("Documentos", d["nome"]))  # fmt: skip
        novo = self.dados.guardar("Documentos", nome, valor, de=self._da_conversa(q))
        self.itens.largar_escondido(d["escondido"])
        self._mudar(q["id"], None, tipo="dado_guardado", dado=novo["id"], sobre=novo["sobre"], nome=novo["nome"],
                    valor=novo["valor"])  # fmt: skip

    def _escondido__apagar(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self.itens.largar_escondido(d["escondido"])
        self._mudar(q["id"], "apagado")

    def _escondido__nao_era(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        valor = self.itens.abrir_escondido(d["escondido"])
        if q["mensagem_id"]:
            self.n.conversas.desfazer_escondido(q["mensagem_id"], d["marca"], valor)
        self.itens.largar_escondido(d["escondido"])
        self._mudar(q["id"], "nao_era")
        self.n.largar_sessoes(q["em"])  # a próxima resposta lê a mensagem como ela ficou

    def _escondido_no_cofre(self, qid: str, tipo: str, nome: str, campo: str, pasta: str) -> None:
        q = self._ler(qid)
        valor = self.itens.abrir_escondido(q["dados"]["escondido"])
        r = self._no_cofre(tipo, nome, campo, valor, pasta)
        self.itens.largar_escondido(q["dados"]["escondido"])
        self._mudar(qid, None, tipo="cofre_guardou", **r)
        self._ja_sabia(q, valor)

    def _no_cofre(self, tipo: str, nome: str, campo: str, valor: str, pasta: str = "") -> dict[str, Any]:
        """Guarda e diz onde ficou. Num dado que já existe, vira mais um campo; num nome ocupado, ganha um número."""
        it = self.itens
        existe = it.achar(nome)
        if tipo == DADO and existe is not None and existe["tipo"] == DADO:
            tem = {normal(x) for x in existe["campos"]}
            base, n = campo, 2
            while normal(campo) in tem:
                campo, n = f"{base} {n}", n + 1
            item = it.por_campo(existe["id"], campo, valor)
        else:
            base, n = nome, 2
            while it.achar(nome) is not None:
                nome, n = f"{base} {n}", n + 1
            pid = it.pasta_chamada(pasta)["id"] if pasta else None
            item = it.guardar(tipo, nome, [(campo, valor)], pasta_id=pid)
        return {"item": item["id"], "nome": item["nome"], "campo": campo if tipo == DADO else "",
                "pasta": (item["pasta"] or {}).get("nome", "")}  # fmt: skip

    # colar direto no cofre
    def _cofre_pedir__guardar(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        tipo = d["item"]
        item = self.itens.guardar(
            tipo, d["nome"], [(d.get("campo") or "", str(c.get("valor") or ""))], site=str(c.get("site") or d["site"]),
            usuario=str(c.get("usuario") or ""), pasta_id=c.get("pasta_id") or None, vence_em=c.get("vence_em"),
            ciclo=c.get("ciclo"),
        )  # fmt: skip
        self._mudar(q["id"], None, tipo="cofre_guardou", item=item["id"], nome=item["nome"],
                    campo=d.get("campo") or "", pasta=(item["pasta"] or {}).get("nome", ""))  # fmt: skip
        if tipo == DADO:
            self._ja_sabia(q, str(c.get("valor") or ""))

    def _cofre_pedir__nao(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self._mudar(q["id"], "nao")

    def guardou_login(self, conversa: str, resposta: str, item: dict[str, Any]) -> None:
        self._cartao(conversa, resposta, "cofre_guardou", item=item["id"], nome=item["nome"], campo="",
                     pasta=(item["pasta"] or {}).get("nome", ""))  # fmt: skip

    # ela já sabia
    def _ja_sabia(self, q: dict[str, Any], valor: str) -> None:
        achadas = self.onde_contou(valor)
        if achadas:
            self._cartao(q["conversa_id"], q["resposta"], "ja_sabia", mensagem=q["mensagem_id"],
                         episodios=[m["episodio_id"] for m in achadas], dia=achadas[0]["em"],
                         n=len(achadas))  # fmt: skip

    def _ja_sabia__esquecer(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self.n.sabe.esquecer_mensagens(d["episodios"])
        self._sem_rastro()
        self._mudar(q["id"], "esquecida")

    def _ja_sabia__nao(self, q: dict[str, Any], d: dict[str, Any], c: dict[str, Any]) -> None:
        self._mudar(q["id"], "nao")

    def onde_contou(self, valor: str) -> list[dict[str, Any]]:
        """As mensagens dele que ainda trazem este valor, da mais nova para a mais velha."""
        return self.n.conversas.que_dizem(padrao_de(valor)) if len(valor.strip()) >= 4 else []

    # --- trocar quem lê ------------------------------------------------------------------------------
    def proteger(self, did: str, *, esquecer: bool = False) -> dict[str, Any]:
        """De aberto para protegido: o valor vai para o cofre, num item com o nome do grupo."""
        d = self.dados.dado(did)
        if d["cofre_id"]:
            raise Problema("ja_protegido", "Este dado já está no cofre.")
        r = self._no_cofre(DADO, d["sobre"], d["nome"], d["valor"])
        contou = self.onde_contou(d["valor"])
        self.dados.proteger(did, r["item"])
        self._tirar_dos_cartoes([d["valor"], *(v["valor"] for v in d["versoes"])])
        if esquecer and contou:
            self.n.sabe.esquecer_mensagens([m["episodio_id"] for m in contou])
        self.n.largar_sessoes("")  # o modelo pode ter lido o valor em qualquer conversa
        self._sem_rastro()
        return r

    def _tirar_dos_cartoes(self, valores: list[str]) -> None:
        """Os cartões antigos da conversa guardavam o valor aberto; agora ele é do cofre."""
        a = self.n.arquivos
        if a is None:
            return

        def sem(v: Any) -> Any:
            if isinstance(v, str):
                for valor in valores:
                    v = v.replace(valor, "") if valor else v
                return v
            if isinstance(v, list):
                return [sem(x) for x in v]
            return {k: sem(x) for k, x in v.items()} if isinstance(v, dict) else v

        for r in a.q("SELECT id, dados FROM pergunta WHERE tipo LIKE 'dado_%' OR tipo LIKE 'nota_%'"):
            antes = json.loads(r["dados"])
            if (depois := sem(antes)) != antes:
                a.x("UPDATE pergunta SET dados=? WHERE id=?", (json.dumps(depois, ensure_ascii=False), r["id"]))

    def _sem_rastro(self) -> None:
        """O SQLite deixa o texto antigo no arquivo -wal até juntar; aqui ele junta e esvazia na hora."""
        for nome in ("dados.db", "arquivos.db", "conversas.db", "memoria.db"):
            db = self.dados.pasta / nome
            if db.exists():
                with contextlib.suppress(sqlite3.Error), contextlib.closing(sqlite3.connect(db, timeout=2)) as con:
                    con.execute("PRAGMA wal_checkpoint(TRUNCATE)")

    def proteger_nota(self, nid: str) -> dict[str, Any]:
        n = self.dados.nota(nid)
        item = self.itens.guardar(NOTA, n["nome"], [("", n["texto"])])
        self.dados.apagar_nota(nid)
        self._tirar_dos_cartoes([li for x in n["texto"].splitlines() if len(li := x.strip()) >= 8])
        self.n.largar_sessoes("")
        self._sem_rastro()
        return item

    def deixar_ler(self, iid: str, campo: str = "") -> dict[str, Any]:
        """De protegido para aberto. Quem chama já confirmou que é ele."""
        it = self.itens
        item = it.obter(iid)
        if item["tipo"] == NOTA:
            r = self.dados.criar_nota(item["nome"], it.mostrar(iid))
            it.apagar(iid)
            return {"tipo": "nota", **r}
        if item["tipo"] != DADO:
            raise Problema("tipo", "Senha e chave ficam sempre no cofre.")
        nome = next((x for x in item["campos"] if normal(x) == normal(campo)), "")
        if not nome:
            raise ItemInexistente(campo)
        d = self.dados.desproteger(item["nome"], nome, it.mostrar(iid, nome))
        if len(item["campos"]) == 1:
            it.apagar(iid)
        else:
            it.editar(iid, campos=[{"nome": x, "antes": x} for x in item["campos"] if x != nome])
        return {"tipo": "dado", **d}

    def apagou_do_cofre(self, iid: str) -> None:
        self.dados.saiu_do_cofre(iid)

    # --- é ele mesmo? -----------------------------------------------------------------------------------
    def confirmar(self, motivo: str, *, chave: str, celular: bool, com: str | None, mesmo_assim: bool = False) -> None:
        """Antes de um valor aparecer. No PC, quem pergunta é o sistema; no celular, o aparelho já perguntou.
        ``mesmo_assim`` só vale num computador que não tem como perguntar, e quem descobre isso é daqui."""
        if celular:
            if com not in ("digital", "pin"):
                raise Problema("confirme", "Confirme com a digital ou o PIN do celular.")
            return
        if time.monotonic() - self._confirmados.get(chave, -1e9) < FOLGA:
            return
        r = self._pedir(motivo)
        if r == presenca.NAO:
            raise Problema("nao_confirmou", "Não confirmei que é você. Nada foi mostrado.")
        if r == presenca.INDISPONIVEL and not mesmo_assim:
            raise Problema("sem_digital", "Este computador não tem digital nem senha para eu pedir.")
        self._confirmados[chave] = time.monotonic()


__all__ = ["LOGIN", "Guardados", "e_numero"]
