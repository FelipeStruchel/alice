"""Os cartões que a Alice deixa na conversa: lembrete, tarefa agendada, mudar ou apagar um lembrete, e o atalho para
um pedido que foi para Aprovações.

O caminho: o modelo chama uma ferramenta ``propor_*`` (``alice.mcp_server``), que só grava uma ``proposta``. No fim
da resposta, ``Cartoes.fechar_resposta`` junta o que foi proposto naquela resposta em cartões presos à mensagem.
Nada é criado, mudado ou apagado antes do clique dele (``aceitar``).

O que a tela recebe (``ver``) é calculado na hora: o mesmo cartão, aberto dias depois, diz que a hora passou, que o
lembrete já foi feito ou que ele foi apagado, em vez de oferecer algo que não vale mais.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from .agendador import QuandoInvalido, QuandoPassou, Regra, entender, iso
from .lembretes import (
    ANTES_DO_COMPROMISSO,
    LembreteInexistente,
    Lembretes,
    NaoVale,
    _hora,
    _id,
    _parede,
    as_hora,
    ddmm,
    era_para,
    maiuscula,
    no_meio,
    quando_escrito,
    quando_na_frase,
    quando_no_cartao,
    repete_texto,
)


def propor(lembretes: Lembretes, tipo: str, dados: dict[str, Any]) -> None:
    """Grava a proposta do modelo. Só isto roda no processo da ferramenta."""
    lembretes._x(
        "INSERT INTO proposta(tipo,dados,criada_em) VALUES (?,?,?)",
        (tipo, json.dumps(dados, ensure_ascii=False), iso(lembretes.agora())),
    )


class Cartoes:
    def __init__(
        self,
        lembretes: Lembretes,
        frentes: Any = None,  # alice.frentes.Frentes
        *,
        pedido: Callable[[str], dict[str, Any] | None] | None = None,
        agenda: Callable[[], Any] | None = None,
    ):
        """`pedido`: id -> o pedido da fila, como o cartão mostra (``aprovacoes.no_cartao``).
        `agenda`: o painel de um conector que marca compromissos,
        conectado agora, ou None."""
        self.lb, self.frentes = lembretes, frentes
        self.pedido = pedido or (lambda _pid: None)
        self.agenda = agenda or (lambda: None)

    # ------------------------------------------------------------------ fim da resposta

    def fechar_resposta(
        self, conversa_id: str, mensagem_id: int, desde: str, pedidos: list[str] | None = None
    ) -> list[dict[str, Any]]:
        """Prende à mensagem o que foi proposto desde `desde`, e devolve os cartões como a tela mostra."""
        lb = self.lb
        with lb._lock:
            rows = lb._q("SELECT * FROM proposta WHERE criada_em>=? ORDER BY id", (desde,))
            # O que é mais antigo que `desde` pode ser de outra conversa que ainda está respondendo: fica. Se era
            # de uma resposta que parou no meio, nunca mais entra num cartão, e sai depois de uma hora.
            agora = lb.agora()
            lb._x("DELETE FROM proposta WHERE criada_em>=? OR criada_em<?", (desde, iso(agora - timedelta(hours=1))))
        soltos: list[tuple[str, list[dict[str, Any]]]] = []
        juntos: list[dict[str, Any]] = []
        for r in rows:
            item = self._item(r["tipo"], json.loads(r["dados"]), agora)
            if item is None:
                continue
            inteiro = r["tipo"] == "lembrete" and item.get("em") and not item.get("passou")
            if inteiro and not item.get("evento_em"):
                if juntos and any(j["titulo"] == item["titulo"] and j["em"] == item["em"] for j in juntos):
                    continue  # o modelo chamou duas vezes para o mesmo
                juntos.append(item)
            else:
                soltos.append((r["tipo"], [item]))
        if juntos:
            soltos.insert(0, ("lembrete", juntos))
        soltos += [("pedido", [{"pedido": pid}]) for pid in pedidos or []]
        out = []
        for tipo, itens in soltos:
            cid = _id()
            lb._x(
                "INSERT INTO cartao(id,conversa_id,mensagem_id,tipo,itens,criado_em) VALUES (?,?,?,?,?,?)",
                (cid, conversa_id, mensagem_id, tipo, json.dumps(itens, ensure_ascii=False), iso(agora)),
            )
            if (v := self.ver(cid)) is not None:
                out.append(v)
        return out

    def _item(self, tipo: str, d: dict[str, Any], agora: datetime) -> dict[str, Any] | None:
        """Uma proposta conferida: o "quando" entendido aqui, com o relógio e o fuso dele."""
        if tipo in ("mudar", "apagar"):
            try:
                alvo = self.lb.obter(str(d["lembrete"]))
            except LembreteInexistente:
                return None
            item = {"lembrete": alvo["id"], "titulo": alvo["titulo"], "de": alvo["em"]}
            if tipo == "apagar":
                return item
            novo = self._quando(str(d.get("quando") or ""), agora)
            return None if novo is None or "em" not in novo else {**item, **novo}
        item = {
            "titulo": maiuscula(" ".join(str(d.get("titulo") or "").split()))[:200],
            "frente_id": d.get("frente_id") or None,
        }
        if not item["titulo"]:
            return None
        quando = str(d.get("quando") or "").strip()
        if not quando:
            return item if tipo == "lembrete" else None
        novo = self._quando(quando, agora)
        if novo is None:
            return item if tipo == "lembrete" else None
        item |= novo
        if tipo == "lembrete" and d.get("compromisso") and not item.get("passou"):
            em = datetime.fromisoformat(item["em"])
            antes = em - ANTES_DO_COMPROMISSO
            if not Regra.de_json(item["regra"]).repete:
                item["evento_em"] = item["em"]
                if antes > agora:
                    p = _parede(antes, self.lb.fuso)
                    regra = Regra("uma_vez", p.hour, p.minute, data=p.date())
                    item |= {"em": iso(antes), "regra": regra.para_json()}
        return item

    def _quando(self, quando: str, agora: datetime) -> dict[str, Any] | None:
        fuso = self.lb.fuso
        try:
            regra = entender(quando, agora, fuso)
        except QuandoPassou as e:
            p = _parede(e.era, fuso)
            amanha = _parede(agora, fuso).date() + timedelta(days=1)
            regra = Regra("uma_vez", p.hour, p.minute, data=amanha)
            em = regra.proxima(agora, fuso)
            assert em is not None  # noqa: S101
            return {"passou": iso(e.era), "em": iso(em), "regra": regra.para_json()}
        except QuandoInvalido:
            return None
        em = regra.proxima(agora, fuso)
        return {"em": iso(em), "regra": regra.para_json()} if em else None

    # ------------------------------------------------------------------ ver

    def _linha(self, cid: str) -> dict[str, Any]:
        r = self.lb._q("SELECT * FROM cartao WHERE id=?", (cid,))
        if not r:
            raise LembreteInexistente(cid)
        d = dict(r[0])
        d["itens"], d["resultado"] = json.loads(d["itens"]), json.loads(d["resultado"])
        return d

    def da_conversa(self, conversa_id: str) -> dict[int, list[dict[str, Any]]]:
        out: dict[int, list[dict[str, Any]]] = {}
        for r in self.lb._q(
            "SELECT id, mensagem_id FROM cartao WHERE conversa_id=? ORDER BY mensagem_id, rowid", (conversa_id,)
        ):
            if (v := self.ver(r["id"])) is not None:
                out.setdefault(r["mensagem_id"], []).append(v)
        return out

    def _frente(self, fid: str | None) -> dict[str, Any] | None:
        f = self.lb._frente(fid) if fid else None
        return f if f and f.get("status") != "finalizada" else None

    def _item_na_tela(self, i: dict[str, Any], agora: datetime) -> dict[str, Any]:
        fuso = self.lb.fuso
        out: dict[str, Any] = {
            "titulo": i["titulo"], "em": i.get("em"), "frente": self._frente(i.get("frente_id")), "repete": False,
            "negrito": "", "resto": "", "quando": "",
        }  # fmt: skip
        if i.get("de"):  # mudar ou apagar um que já existe: a hora de hoje dele
            out["linha"] = maiuscula(quando_na_frase(datetime.fromisoformat(i["de"]), agora, fuso))
        if not i.get("em"):
            return out
        regra, em = Regra.de_json(i["regra"]), datetime.fromisoformat(i["em"])
        out["repete"] = regra.repete
        out["quando"] = quando_escrito(regra, em, fuso, agora)
        out["negrito"], out["resto"] = quando_no_cartao(regra, em, agora, fuso)
        hoje = _parede(agora, fuso).date()
        # Na lista de vários: "Amanhã, às 9:00", "Quinta, 31/12, às 14:00".
        out["linha"] = (
            f"{maiuscula(repete_texto(regra))}, {as_hora(_parede(em, fuso))}"
            if regra.repete
            else maiuscula(quando_na_frase(em, agora, fuso))
        )
        if i.get("evento_em"):
            ev, av = _parede(datetime.fromisoformat(i["evento_em"]), fuso), _parede(em, fuso)
            out["evento"] = maiuscula(quando_na_frase(ev, agora, fuso)) + "."
            out["negrito"] = f"Te aviso 1 hora antes, {as_hora(av)}." if av < ev else "Te aviso na hora."
            out["resto"] = ""
        if i.get("passou"):
            era = _parede(datetime.fromisoformat(i["passou"]), fuso)
            out["negrito"] = f"Amanhã, {as_hora(_parede(em, fuso))}?"
            out["resto"] = f"{maiuscula(era_para(era, agora, fuso).replace(', ', ' '))} já passou."
        if i.get("de"):
            de = _parede(datetime.fromisoformat(i["de"]), fuso)
            p = _parede(em, fuso)
            mesmo_dia = de.date() == p.date()
            out["dia"] = maiuscula(no_dia_curto(p.date(), hoje)) if mesmo_dia else ""
            out["antes"] = as_hora(de) if mesmo_dia else quando_na_frase(de, agora, fuso)
            out["depois"] = as_hora(p) if mesmo_dia else quando_na_frase(em, agora, fuso)
            out["botao_sim"] = (
                f"Mudar para {_hora(p.hour, p.minute) if mesmo_dia else quando_na_frase(em, agora, fuso)}"
            )
            out["botao_nao"] = f"Deixar {as_hora(de)}" if mesmo_dia else f"Deixar {quando_na_frase(de, agora, fuso)}"
        return out

    def ver(self, cid: str) -> dict[str, Any] | None:
        """O cartão como a tela mostra agora. None: não há mais o que mostrar (o pedido sumiu da fila)."""
        c = self._linha(cid)
        agora = self.lb.agora()
        base = {"id": c["id"], "tipo": c["tipo"], "itens": [], "parecido": None, "agenda": False}
        if c["tipo"] == "pedido":
            p = self.pedido(c["itens"][0]["pedido"])
            if p is None:
                return None
            if p["estado"] == "pendente":
                return {**base, "situacao": "pronto", "pedido": p}
            return {**base, "situacao": "resolvido", "pedido": p, "partes": [f"{p['titulo']}: ", p["fim"], "."]}
        base["itens"] = [self._item_na_tela(i, agora) for i in c["itens"]]
        if c["status"] == "aceito":
            return {**base, **self._aceito(c, agora)}
        if c["status"] == "recusado":
            return {**base, "situacao": "recusado", "frase": self._frase_recusado(c, agora)}
        if c["tipo"] in ("mudar", "apagar"):
            return {**base, **self._sobre_um(c, agora)}
        item = c["itens"][0]
        if len(c["itens"]) == 1 and not item.get("em"):
            return {**base, "situacao": "sem_hora"}
        vencidos = [i for i in c["itens"] if datetime.fromisoformat(i["em"]) <= agora]
        repete = Regra.de_json(item["regra"]).repete
        if len(vencidos) == len(c["itens"]) and not repete:
            em = datetime.fromisoformat(item.get("passou") or item["em"])
            coisa = "a tarefa não foi agendada" if c["tipo"] == "tarefa" else "o lembrete não foi criado"
            if len(c["itens"]) > 1:
                coisa = "os lembretes não foram criados"
            return {**base, "situacao": "antigo", "frase": f"Era para {era_para(em, agora, self.lb.fuso)}, e {coisa}."}
        if item.get("passou"):
            return {**base, "situacao": "passou"}
        if c["tipo"] == "lembrete" and len(c["itens"]) == 1:
            igual = self.lb.parecido(item["titulo"], datetime.fromisoformat(item["em"]))
            if igual is not None:
                em = datetime.fromisoformat(igual["em"])
                frase = quando_na_frase(em, agora, self.lb.fuso).replace(", às", " às").replace(", à ", " à ")
                base["parecido"] = f"{no_meio(igual['titulo'])}, {frase}."
                return {**base, "situacao": "igual"}
            base["agenda"] = bool(item.get("evento_em")) and self.agenda() is not None
        return {**base, "situacao": "pronto"}

    def _sobre_um(self, c: dict[str, Any], agora: datetime) -> dict[str, Any]:
        """Cartão que muda ou apaga um lembrete que já existe."""
        i = c["itens"][0]
        try:
            alvo = self.lb.obter(i["lembrete"])
        except LembreteInexistente:
            return {"situacao": "apagado", "frase": f"Lembrete apagado: {no_meio(i['titulo'])}."}
        if alvo["status"] != "ativo":
            return self._fim_do_lembrete(alvo["id"], agora)
        if c["tipo"] == "mudar" and datetime.fromisoformat(i["em"]) <= agora:
            em = datetime.fromisoformat(i["em"])
            return {"situacao": "antigo", "frase": f"Era para {era_para(em, agora, self.lb.fuso)}, e nada mudou."}
        return {"situacao": "pronto"}

    def _fim_do_lembrete(self, lid: str, agora: datetime) -> dict[str, Any]:
        r = self.lb._linha(lid)
        titulo = r["titulo"]
        if r["status"] == "feito" and r["feito_em"]:
            em = datetime.fromisoformat(r["feito_em"])
            p = _parede(em, self.lb.fuso)
            dia = ddmm(p.date(), _parede(agora, self.lb.fuso).date())
            return {"situacao": "feito", "partes": [f"{titulo}: ", "feito", f" em {dia}, {as_hora(p)}."]}
        return {"situacao": "apagado", "frase": f"Lembrete apagado: {no_meio(titulo)}."}

    def _aceito(self, c: dict[str, Any], agora: datetime) -> dict[str, Any]:
        res, fuso = c["resultado"], self.lb.fuso
        extra = {"agenda_ficou": res.get("agenda")} if res.get("agenda") else {}
        if c["tipo"] == "tarefa" and res.get("tarefa"):
            return {
                "situacao": "agendado",
                "partes": ["", "Tarefa agendada", f": {no_meio(c['itens'][0]['titulo'])}. {res['quando']}"],
            }
        ids = res.get("lembretes") or []
        vivos = []
        for lid in ids:
            try:
                r = self.lb.obter(lid)
            except LembreteInexistente:
                continue
            if r["status"] == "ativo":
                vivos.append(r)
        if not vivos:
            fim = self._fim_do_lembrete(ids[0], agora) if ids else {"situacao": "recusado", "frase": ""}
            return {**fim, "desfazer": c["tipo"] == "apagar"}
        if c["tipo"] == "mudar":
            r = vivos[0]
            em = quando_na_frase(datetime.fromisoformat(r["em"]), agora, fuso)
            partes = ["", "Lembrete mudado", f" para {em}: {no_meio(r['titulo'])}."]
            return {"situacao": "mudado", "partes": partes, "lembrete": r["id"]}
        if len(ids) > 1:
            nomes = "; ".join(no_meio(r["titulo"]) for r in vivos)
            feitos = f"{len(vivos)} lembretes criados" if len(vivos) > 1 else "Lembrete criado"
            return {
                "situacao": "criado",
                "partes": [
                    "",
                    feitos,
                    f": {nomes}.",
                ],
                **extra,
            }
        r = vivos[0]
        em = datetime.fromisoformat(r["em"])
        quando = quando_na_frase(em, agora, fuso)
        if em <= agora:
            quando = era_para(em, agora, fuso)
        if r["repete"]:
            quando = f"{r['repete_texto'][:1].lower()}{r['repete_texto'][1:]}, {as_hora(_parede(em, fuso))}"
        return {
            "situacao": "criado",
            "partes": ["", "Lembrete criado", f" para {quando}: {no_meio(r['titulo'])}."],
            "lembrete": r["id"],
            **extra,
        }

    def _frase_recusado(self, c: dict[str, Any], agora: datetime) -> str:
        nomes = "; ".join(no_meio(i["titulo"]) for i in c["itens"])
        if c["resultado"].get("fiquei"):
            return f"Fiquei com o lembrete que já existia: {c['resultado']['fiquei']}"
        if c["tipo"] in ("mudar", "apagar"):
            return f"Lembrete mantido: {nomes}."
        if c["tipo"] == "tarefa":
            return f"Tarefa não agendada: {nomes}."
        return f"{'Lembretes não criados' if len(c['itens']) > 1 else 'Lembrete não criado'}: {nomes}."

    # ------------------------------------------------------------------ os cliques

    def _guardar(self, cid: str, **campos: Any) -> None:
        for k in ("itens", "resultado"):
            if k in campos:
                campos[k] = json.dumps(campos[k], ensure_ascii=False)
        nomes = ", ".join(f"{k}=?" for k in campos)
        self.lb._x(f"UPDATE cartao SET {nomes} WHERE id=?", (*campos.values(), cid))  # noqa: S608

    def aceitar(
        self,
        cid: str,
        *,
        titulo: str | None = None,
        quando: str | None = None,
        frente_id: str | None = None,
        mudou_frente: bool = False,
        quais: list[int] | None = None,
        na_agenda: bool = False,
        so_lembrar: bool = False,
    ) -> dict[str, Any]:
        """O clique em Criar (ou Agendar, Mudar, Apagar). `titulo`, `quando` e `frente_id`: o que ele mudou no
        próprio cartão. `quais`: os marcados, num cartão com vários. Clicar duas vezes não cria dois."""
        lb = self.lb
        with lb._lock:
            c = self._linha(cid)
            if c["status"] == "aceito" or c["tipo"] == "pedido":
                return self.ver(cid)  # type: ignore[return-value]
            agora = lb.agora()
            if c["tipo"] in ("mudar", "apagar"):
                i = c["itens"][0]
                if c["tipo"] == "apagar":
                    r = lb.apagar(i["lembrete"])
                else:
                    r = lb.editar(
                        i["lembrete"],
                        quando=quando
                        or quando_escrito(Regra.de_json(i["regra"]), datetime.fromisoformat(i["em"]), lb.fuso),
                    )
                res = {"lembretes": [i["lembrete"]], "acao": r["acao"]}
                self._guardar(cid, status="aceito", resultado=res)
                return self.ver(cid)  # type: ignore[return-value]
            itens = c["itens"]
            if titulo is not None or quando is not None or mudou_frente:
                itens = [self._com_mudancas(itens[0], titulo, quando, frente_id, mudou_frente, agora)]
            escolhidos = [i for n, i in enumerate(itens) if quais is None or n in quais]
            if not escolhidos:
                raise ValueError("Marque pelo menos um.")
            if any(not i.get("em") or datetime.fromisoformat(i["em"]) <= agora for i in escolhidos):
                # "Criar mesmo assim" num cartão velho ou sem hora: ele volta a perguntar em vez de criar no passado.
                self._guardar(cid, status="pendente")
                return self.ver(cid)  # type: ignore[return-value]
            if c["tipo"] == "tarefa" and not so_lembrar:
                res = self._agendar(escolhidos[0], agora)
            else:
                res = {"lembretes": [self._criar(i, c["conversa_id"]) for i in escolhidos]}
            self._guardar(cid, status="aceito", itens=escolhidos, resultado=res)
        if na_agenda and c["tipo"] == "lembrete":  # fora da trava: fala com o Google
            res["agenda"] = self._marcar_na_agenda(escolhidos[0])
            self._guardar(cid, resultado=res)
        return self.ver(cid)  # type: ignore[return-value]

    def _com_mudancas(
        self, i: dict[str, Any], titulo: str | None, quando: str | None, frente_id: str | None, mudou_frente: bool,
        agora: datetime,
    ) -> dict[str, Any]:  # fmt: skip
        i = dict(i)
        if titulo is not None:
            if not titulo.strip():
                raise ValueError("Diga o que lembrar.")
            i["titulo"] = " ".join(titulo.split())[:200]
        if mudou_frente:
            i["frente_id"] = self.lb._conferir_frente(frente_id)
        if quando is not None and (not i.get("em") or not self.lb.mesmo_quando(quando, i["regra"], i["em"])):
            regra = entender(quando, agora, self.lb.fuso)  # QuandoInvalido sobe com a frase
            em = regra.proxima(agora, self.lb.fuso)
            assert em is not None  # noqa: S101
            for k in ("passou", "evento_em"):
                i.pop(k, None)
            i |= {"em": iso(em), "regra": regra.para_json()}
        return i

    def _criar(self, i: dict[str, Any], conversa_id: str) -> str:
        frente = self._frente(i.get("frente_id"))
        r = self.lb._gravar(
            i["titulo"],
            Regra.de_json(i["regra"]),
            datetime.fromisoformat(i["em"]),
            frente_id=frente["id"] if frente else None,
            conversa_id=conversa_id,
            evento_em=datetime.fromisoformat(i["evento_em"]) if i.get("evento_em") else None,
        )
        return r["id"]

    def _agendar(self, i: dict[str, Any], agora: datetime) -> dict[str, Any]:
        if self.frentes is None or not self._frente(i.get("frente_id")):
            raise NaoVale("A frente dessa tarefa não existe mais. Escolha outra ou peça só um lembrete.")
        regra, em = Regra.de_json(i["regra"]), datetime.fromisoformat(i["em"])
        t = self.frentes.agendar(i["frente_id"], i["titulo"], quando_escrito(regra, em, self.lb.fuso))
        negrito, resto = quando_no_cartao(regra, em, agora, self.lb.fuso)
        return {"tarefa": t["id"], "quando": f"{negrito} {resto}".strip().rstrip(".") + "."}

    def _marcar_na_agenda(self, i: dict[str, Any]) -> str:
        """ "ok" ou "falhou". O lembrete já foi criado: a agenda fora do ar não desfaz isso."""
        painel = self.agenda()
        if painel is None:
            return "falhou"
        inicio = _parede(datetime.fromisoformat(i.get("evento_em") or i["em"]), self.lb.fuso)
        try:
            painel.marcar(i["titulo"], inicio.isoformat(timespec="minutes"))
        except Exception:  # noqa: BLE001 (sem conexão, acesso caído: a tela diz que não marcou)
            return "falhou"
        return "ok"

    def recusar(self, cid: str) -> dict[str, Any]:
        """Agora não, Manter, Deixar às 9:00 ou Ficar com o que já tenho."""
        with self.lb._lock:
            c = self._linha(cid)
            if c["status"] == "pendente" and c["tipo"] != "pedido":
                v = self.ver(cid) or {}
                res = {"fiquei": v["parecido"]} if v.get("situacao") == "igual" else {}
                self._guardar(cid, status="recusado", resultado=res)
        return self.ver(cid)  # type: ignore[return-value]

    def desfazer(self, cid: str) -> dict[str, Any]:
        """Desfaz o clique: o criado é apagado, o mudado volta, o apagado volta."""
        with self.lb._lock:
            c = self._linha(cid)
            if c["status"] != "aceito":
                return self.ver(cid)  # type: ignore[return-value]
            res = c["resultado"]
            if c["tipo"] in ("mudar", "apagar"):
                self.lb.desfazer(res["acao"])
                self._guardar(cid, status="pendente", resultado={})
                return self.ver(cid)  # type: ignore[return-value]
            if res.get("tarefa") and self.frentes is not None:
                self.frentes.cancelar_tarefa(res["tarefa"])
            for lid in res.get("lembretes") or []:
                try:
                    self.lb.apagar(lid)
                except (LembreteInexistente, NaoVale):
                    continue  # já foi feito ou apagado em Avisos
            self._guardar(cid, status="recusado", resultado={})
        return self.ver(cid)  # type: ignore[return-value]


def no_dia_curto(d: Any, hoje: Any) -> str:
    """ "amanhã" ou "quinta, 31/12"."""
    from .lembretes import DIAS, dia_relativo

    return dia_relativo(d, hoje) or f"{DIAS[d.weekday()]}, {ddmm(d, hoje)}"
