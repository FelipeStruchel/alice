"""Rotas do cofre, de Dados e notas e dos cartões deles na conversa.

Nenhuma rota devolve senha nem chave. O valor de um dado protegido ou de uma nota só sai por ``mostrar``, que antes
confirma que é ele: no PC, quem pergunta é o sistema; no celular, o aparelho. O nó repassa estas rotas, cifradas.
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

from .api_arquivos import e_celular
from .arquivos.deposito import Problema
from .cofre_itens import CHAVE, LOGIN, NOTA, ItemInexistente, JaExiste, NaoFuncionou, SemLicenca, Vencido
from .guardados.cartoes import Guardados
from .guardados.dados import DISPENSADA, SOLTOS, DadoInexistente, JaTem
from .nucleo import Nucleo

Com = Literal["digital", "pin"]
# as chaves da própria Alice que ele vê no cofre; trocar é em Ajustes
DA_CASA = {"chave:voyage": ("Busca na nuvem", "Usada pela memória da Alice", "Memória")}


class Campo(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    valor: str = Field(default="", max_length=20_000)
    antes: str | None = Field(default=None, max_length=80)


class Validade(BaseModel):
    vence_em: str | None = Field(default=None, max_length=10)
    ciclo: int | None = Field(default=None, ge=1, le=3660)


class NovoItem(Validade):
    tipo: Literal["login", "chave", "dado", "nota"]
    nome: str = Field(min_length=1, max_length=80)
    site: str = Field(default="", max_length=300)
    usuario: str = Field(default="", max_length=200)
    serve: str = Field(default="", max_length=300)
    campos: list[Campo] = Field(max_length=30)
    pasta_id: str | None = Field(default=None, max_length=40)


class EditarItem(BaseModel):
    nome: str | None = Field(default=None, min_length=1, max_length=80)
    site: str | None = Field(default=None, max_length=300)
    usuario: str | None = Field(default=None, max_length=200)
    serve: str | None = Field(default=None, max_length=300)
    nota: str | None = Field(default=None, max_length=20_000)
    campos: list[Campo] | None = Field(default=None, max_length=30)
    pasta_id: str | None = Field(default=None, max_length=40)
    vence_em: str | None = Field(default=None, max_length=10)
    ciclo: int | None = Field(default=None, ge=1, le=3660)


class NovoValor(Validade):
    valor: str = Field(min_length=1, max_length=20_000)
    mesmo_assim: bool = False


class Mostrar(BaseModel):
    campo: str = Field(default="", max_length=80)
    copiar: bool = False
    confirmado_com: Com | None = None
    mesmo_assim: bool = False


class Mover(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)
    pasta_id: str | None = Field(default=None, max_length=40)


class Nome(BaseModel):
    nome: str = Field(max_length=80)


class NovoDado(BaseModel):
    sobre: str = Field(default="", max_length=80)
    campos: list[Campo] = Field(min_length=1, max_length=30)
    quem: Literal["alice", "eu"] = "alice"
    trocar: bool = False
    com_numero: bool = False


class Grupo(BaseModel):
    sobre: str = Field(min_length=1, max_length=80)
    novo: str = Field(min_length=1, max_length=80)
    campos: list[Campo] = Field(max_length=60)


class EditarDado(BaseModel):
    sobre: str | None = Field(default=None, max_length=80)
    nome: str | None = Field(default=None, max_length=80)
    valor: str | None = Field(default=None, max_length=500)


class Proteger(BaseModel):
    esquecer: bool = False


class Nota(BaseModel):
    nome: str | None = Field(default=None, max_length=80)
    texto: str | None = Field(default=None, max_length=20_000)
    quem: Literal["alice", "eu"] = "alice"


class Ligado(BaseModel):
    ligado: bool


class Clique(BaseModel):
    """O que vai junto de um clique num cartão."""

    valor: str | None = Field(default=None, max_length=20_000)
    usuario: str | None = Field(default=None, max_length=200)
    site: str | None = Field(default=None, max_length=300)
    nome: str | None = Field(default=None, max_length=80)
    texto: str | None = Field(default=None, max_length=20_000)
    pasta_id: str | None = Field(default=None, max_length=40)
    vence_em: str | None = Field(default=None, max_length=10)
    ciclo: int | None = Field(default=None, ge=1, le=3660)
    esquecer: bool = False
    trocar: bool = False


class Liberar(BaseModel):
    prazo: Literal["vez", "frente", "dias", "sempre"] = "sempre"
    valor: str | None = Field(default=None, max_length=20_000)
    so_agora: bool = False
    pasta_id: str | None = Field(default=None, max_length=40)
    vence_em: str | None = Field(default=None, max_length=10)
    ciclo: int | None = Field(default=None, ge=1, le=3660)
    confirmado_com: Com | None = None


def rotas_guardados(app: FastAPI, nucleo: Nucleo) -> None:
    def ligado() -> None:
        if nucleo.guardados is None:
            raise HTTPException(404, "não encontrado")

    rotas = APIRouter(dependencies=[Depends(ligado)])
    g: Guardados = nucleo.guardados  # type: ignore[assignment]
    it = nucleo.cofre.itens

    async def _nao_deu(_: Request, e: Exception):  # noqa: ANN202
        from fastapi.responses import JSONResponse

        status, corpo = 409, {"erro": str(e).strip("'")}
        if isinstance(e, JaExiste):
            corpo |= {"codigo": "ja_existe", "id": e.id}
        elif isinstance(e, JaTem):
            corpo |= {"codigo": "ja_tem", "dado": e.dado}
        elif isinstance(e, ItemInexistente | DadoInexistente):
            status, corpo = 404, {"erro": "Isto não está mais guardado.", "codigo": "inexistente"}
        elif isinstance(e, Vencido):
            corpo |= {"codigo": "venceu"}
        else:
            status, corpo["codigo"] = 403, "nao_pode"
        return JSONResponse(corpo, status_code=status)

    for tipo in (JaExiste, JaTem, ItemInexistente, DadoInexistente, SemLicenca, Vencido):
        app.add_exception_handler(tipo, _nao_deu)

    def _campos(cs: list[Campo]) -> list[tuple[str, str]]:
        return [(c.nome, c.valor) for c in cs]

    def _valido(fazer):  # noqa: ANN001, ANN202
        try:
            return fazer()
        except (JaExiste, JaTem, Problema, NaoFuncionou):
            raise
        except ValueError as e:
            raise Problema("valor", str(e)) from None

    # --- cofre --------------------------------------------------------------------------------------------
    def _da_casa() -> list[dict[str, Any]]:
        return [
            {"nome": DA_CASA[s["nome"]][0], "serve": DA_CASA[s["nome"]][1], "quem": DA_CASA[s["nome"]][2],
             "criado_em": s["criado_em"]} for s in nucleo.cofre.listar() if s["nome"] in DA_CASA
        ]  # fmt: skip

    @rotas.get("/api/cofre")
    def cofre() -> dict[str, Any]:
        return {"itens": it.listar(), "pastas": it.pastas(), "da_casa": _da_casa()}

    @rotas.get("/api/cofre/avisos")
    def avisos() -> list[dict[str, Any]]:
        """O que venceu ou vence logo e ele não deixou para amanhã, para a tela Avisos."""
        return it.vencendo()

    @rotas.post("/api/cofre", status_code=201)
    def guardar(n: NovoItem) -> dict[str, Any]:
        r = _valido(lambda: it.guardar(n.tipo, n.nome, _campos(n.campos), site=n.site, usuario=n.usuario, serve=n.serve,
                                       pasta_id=n.pasta_id, vence_em=n.vence_em, ciclo=n.ciclo))  # fmt: skip
        return r

    @rotas.get("/api/cofre/itens/{iid}")
    def item(iid: str) -> dict[str, Any]:
        return it.obter(iid)

    @rotas.patch("/api/cofre/itens/{iid}")
    def editar(iid: str, e: EditarItem) -> dict[str, Any]:
        m = e.model_dump(exclude_unset=True)
        return _valido(lambda: it.editar(iid, **m))

    @rotas.post("/api/cofre/itens/{iid}/valor")
    def trocar(iid: str, v: NovoValor) -> dict[str, Any]:
        quem = [c["quem"] for c in it.quem_pode(iid)]

        def testar() -> str | None:
            for q in quem:
                nucleo.chave_mudou(q)
            return None if v.mesmo_assim else next((m for q in quem if (m := nucleo.testar_chave(q))), None)

        try:
            r = _valido(lambda: it.trocar(iid, v.valor, vence_em=v.vence_em, ciclo=v.ciclo, testar=testar))
        except NaoFuncionou as e:
            for q in quem:  # a antiga voltou a valer
                nucleo.chave_mudou(q)
            raise Problema("nao_funcionou", str(e)) from None
        nucleo.encerrar_trocas(iid)
        return r

    @rotas.post("/api/cofre/itens/{iid}/adiar")
    def adiar(iid: str) -> dict[str, Any]:
        it.adiar(iid)
        return it.obter(iid)

    def _confirmar(request: Request, m: Mostrar, iid: str, motivo: str) -> str:
        cel = e_celular(request)
        g.confirmar(motivo, chave=iid, celular=cel, com=m.confirmado_com, mesmo_assim=m.mesmo_assim)
        return "celular" if cel else "PC"

    @rotas.post("/api/cofre/itens/{iid}/mostrar")
    def mostrar(iid: str, m: Mostrar, request: Request) -> dict[str, str]:
        i = it.obter(iid)
        if i["tipo"] in (LOGIN, CHAVE):
            raise SemLicenca("a senha e a chave não aparecem de novo, nem para você")
        onde = _confirmar(request, m, iid, f"mostrar {i['nome']}, do cofre da Alice")
        return {"valor": it.mostrar(iid, m.campo, onde=onde, copiar=m.copiar)}

    @rotas.post("/api/cofre/itens/{iid}/deixar-ler")
    def deixar_ler(iid: str, m: Mostrar, request: Request) -> dict[str, Any]:
        i = it.obter(iid)
        _confirmar(request, m, iid, f"tirar {i['nome']} do cofre da Alice")
        return _valido(lambda: g.deixar_ler(iid, m.campo))

    @rotas.delete("/api/cofre/itens/{iid}", status_code=204)
    def apagar(iid: str) -> None:
        quem = [c["quem"] for c in it.quem_pode(iid)]
        it.apagar(iid)
        g.apagou_do_cofre(iid)
        for q in quem:
            nucleo.chave_mudou(q)

    @rotas.delete("/api/cofre/liberacoes/{cid}")
    def tirar(cid: str) -> dict[str, Any]:
        i, quem = it.tirar(cid)
        nucleo.chave_mudou(quem)
        return i

    @rotas.post("/api/cofre/mover")
    def mover(m: Mover) -> dict[str, int]:
        return {"movidos": it.mover(m.ids, m.pasta_id)}

    @rotas.post("/api/cofre/pastas", status_code=201)
    def criar_pasta(n: Nome) -> dict[str, Any]:
        return _valido(lambda: it.criar_pasta(n.nome))

    @rotas.patch("/api/cofre/pastas/{pid}")
    def renomear_pasta(pid: str, n: Nome) -> dict[str, Any]:
        return _valido(lambda: it.renomear_pasta(pid, n.nome))

    @rotas.delete("/api/cofre/pastas/{pid}", status_code=204)
    def apagar_pasta(pid: str) -> None:
        it.apagar_pasta(pid)

    # --- dados e notas --------------------------------------------------------------------------------------
    def _de(de: dict[str, Any]) -> dict[str, Any]:
        """De onde veio, com o nome que a conversa tem hoje. Uma conversa apagada não aparece."""
        if cid := de.get("conversa"):
            conv = nucleo.conversas.obter(cid)
            return {**de, "conversa": cid if conv else None, "titulo": conv["titulo"] if conv else ""}
        return de

    @rotas.get("/api/dados")
    def dados(q: str = "") -> dict[str, Any]:
        r = g.dados.listar(q[:200])
        for grupo in r["grupos"]:
            grupo["itens"] = [{**d, "de": _de(d["de"])} for d in grupo["itens"]]
        sug = [{**s, "de": _de(s["de"])} for s in g.dados.sugestoes()] if not q else []
        return {**r, "sugestoes": sug, "sugerir": g.dados.sugerir_ligado(), "vazio": not (r["grupos"] or r["notas"])}

    @rotas.post("/api/dados", status_code=201)
    def novo_dado(n: NovoDado) -> dict[str, Any]:
        if n.quem == "eu":
            sobre = " ".join(n.sobre.split()) or SOLTOS
            existe = it.achar(sobre)
            if existe is None or existe["tipo"] != "dado":
                return {"item": _valido(lambda: it.guardar("dado", sobre, _campos(n.campos)))["id"]}
            for nome, valor in _campos(n.campos):
                if any(nome.casefold() == c.casefold() for c in existe["campos"]):
                    raise JaExiste(f"{existe['nome']} já tem {nome}, no cofre.", existe["id"])
                _valido(lambda nome=nome, valor=valor: it.por_campo(existe["id"], nome, valor))
            return {"item": existe["id"]}
        for c in n.campos:  # confere tudo antes de gravar o primeiro
            if not c.valor.strip():
                raise Problema("valor", f"Escreva o valor de {c.nome} ou tire este campo.")
            ja = g.dados.achar(n.sobre, c.nome)
            if ja is not None and not (n.trocar or n.com_numero):
                if ja["cofre_id"]:
                    raise JaExiste(f"{ja['sobre']}, {ja['nome']} está protegido, no cofre.", ja["cofre_id"])
                if ja["valor"] != c.valor.strip():
                    raise JaTem(ja)
        out = []
        for c in n.campos:
            nome = c.nome
            if n.com_numero and g.dados.achar(n.sobre, nome) is not None:
                nome = g.dados.nome_livre(n.sobre, nome)
            out.append(_valido(lambda nome=nome, c=c: g.dados.guardar(n.sobre, nome, c.valor, trocar=n.trocar)))
        return {"dados": out}

    @rotas.put("/api/dados/grupo")
    def editar_grupo(d: Grupo) -> dict[str, Any]:
        """A janela Editar de um grupo: o nome dele e cada linha. ``antes``: o nome que a linha tinha; o que não veio
        continua lá (apagar é linha por linha, com pergunta)."""
        if d.novo.strip() != d.sobre.strip():
            _valido(lambda: g.dados.renomear_grupo(d.sobre, d.novo))
        for c in d.campos:
            ja = g.dados.achar(d.novo, c.antes) if c.antes else None
            if ja is None:
                _valido(lambda c=c: g.dados.guardar(d.novo, c.nome, c.valor))
            else:
                valor = None if ja["cofre_id"] else c.valor
                _valido(lambda c=c, ja=ja, valor=valor: g.dados.editar(ja["id"], nome=c.nome, valor=valor))
        return {"ok": True}

    @rotas.patch("/api/dados/{did}")
    def editar_dado(did: str, e: EditarDado) -> dict[str, Any]:
        return _valido(lambda: g.dados.editar(did, sobre=e.sobre, nome=e.nome, valor=e.valor))

    @rotas.delete("/api/dados/{did}", status_code=204)
    def apagar_dado(did: str) -> None:
        g.dados.apagar(did)

    @rotas.get("/api/dados/{did}/proteger")
    def antes_de_proteger(did: str) -> dict[str, Any]:
        """Onde ele contou o valor, para a pergunta "Esquecer também a mensagem"."""
        d = g.dados.dado(did)
        achadas = g.onde_contou(d["valor"]) if d["valor"] else []
        conv = nucleo.conversas.obter(achadas[0]["conversa_id"]) if achadas else None
        return {"mensagens": len(achadas), "titulo": conv["titulo"] if conv else ""}

    @rotas.post("/api/dados/{did}/proteger")
    def proteger(did: str, p: Proteger) -> dict[str, Any]:
        return g.proteger(did, esquecer=p.esquecer)

    @rotas.post("/api/notas", status_code=201)
    def nova_nota(n: Nota) -> dict[str, Any]:
        if n.quem == "eu":
            return {"item": _valido(lambda: it.guardar(NOTA, n.nome or "", [("", n.texto or "")]))["id"]}
        return _valido(lambda: g.dados.criar_nota(n.nome or "", n.texto or ""))

    @rotas.get("/api/notas/{nid}")
    def nota(nid: str) -> dict[str, Any]:
        n = g.dados.nota(nid)
        usos = []
        for u in n["usos"]:
            conv = nucleo.conversas.obter(u["conversa"]) if u["conversa"] else None
            if conv is not None:
                usos.append({"conversa": u["conversa"], "titulo": conv["titulo"], "em": u["em"]})
        return {**n, "de": _de(n["de"]), "usos": usos}

    @rotas.get("/api/notas/{nid}/versoes/{vid}")
    def versao(nid: str, vid: int) -> dict[str, Any]:
        return g.dados.versao(nid, vid)

    @rotas.patch("/api/notas/{nid}")
    def editar_nota(nid: str, n: Nota) -> dict[str, Any]:
        _valido(lambda: g.dados.editar_nota(nid, nome=n.nome, texto=n.texto))
        return nota(nid)

    @rotas.delete("/api/notas/{nid}", status_code=204)
    def apagar_nota(nid: str) -> None:
        g.dados.apagar_nota(nid)

    @rotas.post("/api/notas/{nid}/proteger")
    def proteger_nota(nid: str) -> dict[str, Any]:
        return {"item": g.proteger_nota(nid)["id"]}

    @rotas.post("/api/sugestoes/{sid}/guardar", status_code=201)
    def guardar_sugestao(sid: str, n: Nota) -> dict[str, Any]:
        return _valido(lambda: g.dados.guardar_sugestao(sid, nome=n.nome, texto=n.texto))

    @rotas.post("/api/sugestoes/{sid}/dispensar")
    def dispensar(sid: str) -> dict[str, Any]:
        return g.dados.marcar_sugestao(sid, DISPENSADA)

    @rotas.post("/api/sugestoes/{sid}/desfazer")
    def desfazer(sid: str) -> dict[str, Any]:
        return g.dados.marcar_sugestao(sid, "aberta")

    @rotas.put("/api/sugestoes")
    def sugerir(v: Ligado) -> dict[str, bool]:
        g.dados.ligar_sugestoes(v.ligado)
        return {"sugerir": v.ligado}

    # --- cartões da conversa -----------------------------------------------------------------------------------
    @rotas.post("/api/guardados/{qid}/{acao}")
    def clicar(qid: str, acao: str, c: Clique) -> dict[str, Any]:
        return _valido(lambda: g.agir(qid, acao, c.model_dump()))

    app.include_router(rotas)
