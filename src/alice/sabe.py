"""O que a Alice sabe: a lista de tudo o que ela guardou, com procurar, corrigir e esquecer (PC e celular).

A lista mostra o que foi dito, com as palavras de quem disse e de onde veio. Não é um resumo do modelo, e abrir a
tela não gasta nada. Ela junta quatro bancos: a memória (o que vale hoje), as conversas, a cópia do WhatsApp e as
frentes. O id de tudo é o da versão que vale; a origem se acha pela raiz (o que foi dito primeiro), porque
conversas, frentes e WhatsApp guardam aquele id.

As mensagens que não contam nada ("oi", perguntas para ela) ficam fora da lista e das respostas, e aparecem à parte.
"""

from __future__ import annotations

import logging
import re
import threading
import uuid
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import TYPE_CHECKING, Any

from .busca import _PARADAS
from .redacao import redigir
from .relevancia import _termos, sem_fato

if TYPE_CHECKING:
    from .nucleo import Nucleo

log = logging.getLogger(__name__)

POR_PAGINA = 30
MAX_RESULTADOS = 50
NA_HORA = 50  # até aqui, esquecer responde pronto; acima, roda sozinho e a tela acompanha
LOTE = 25
MAX_PARECIDAS = 3
_ORIGENS = {
    "conversa": "conversas",
    "whatsapp": "whatsapp",
    "frente": "relatorios",
    "entendi": "entendi",
    "arquivo": "arquivos",
    "pasta": "arquivos",
}
EU, ALICE = "felipe", "alice"


class NaoDa(ValueError):
    """O pedido não cabe mais: a lembrança mudou ou saiu."""


@dataclass(frozen=True)
class Filtros:
    """`de`: conversas, whatsapp, whatsapp:<conversa>, relatorios ou entendi. `quem`: quem disse. `frente`: o id, ou
    "nenhuma". `desde` e `ate`: dias (AAAA-MM-DD), os dois incluídos."""

    de: str = ""
    quem: str = ""
    frente: str = ""
    desde: str = ""
    ate: str = ""

    def __post_init__(self) -> None:
        for d in (self.desde, self.ate):
            if d:
                date.fromisoformat(d)  # ValueError se não for um dia

    def sem(self, campo: str) -> Filtros:
        v = {k: getattr(self, k) for k in ("de", "quem", "frente", "desde", "ate")}
        return Filtros(**{**v, campo: ""})

    @property
    def algum(self) -> bool:
        return bool(self.de or self.quem or self.frente or self.desde or self.ate)


@dataclass
class Lembranca:
    id: str
    raiz: str
    texto: str
    de: str  # conversas, whatsapp, relatorios, entendi ou outra
    quem: str  # quem disse (na anotação sobre a mensagem de outra pessoa, continua sendo ela)
    em: str
    dia: str  # no fuso deste computador
    chave: str  # a ordem na lista (a hora e, no mesmo segundo, quem chegou depois)
    corrigida_em: str | None = None
    conversa: dict[str, Any] | None = None  # onde ele contou (app)
    zap: dict[str, Any] | None = None  # a mensagem guardada do WhatsApp
    relatorio: dict[str, str] | None = None
    frentes: list[str] = field(default_factory=list)
    vazia: bool = False  # não conta nada


@dataclass
class _Foto:
    todas: list[Lembranca]
    por_id: dict[str, Lembranca]
    frentes: dict[str, dict[str, Any]]


@dataclass
class Andamento:
    id: str
    total: int
    feitas: int = 0
    faltaram: list[str] = field(default_factory=list)
    terminou: bool = False

    def como_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "total": self.total,
            "feitas": self.feitas,
            "faltaram": list(self.faltaram),
            "terminou": self.terminou,
        }


def _dia(iso: str) -> str:
    try:
        return datetime.fromisoformat(iso).astimezone().date().isoformat()
    except ValueError:
        return iso[:10]


def nome_da_conversa(zap: dict[str, Any]) -> str:
    """ "Festa da Bia" num grupo vira "Grupo Festa da Bia"."""
    nome = str(zap["nome"])
    return f"Grupo {nome}" if zap["grupo"] and not nome.lower().startswith("grupo") else nome


def termos_da_busca(q: str) -> list[str]:
    """As palavras que ele digitou, com nome curto e número, sem as que ligam frases."""
    vistas = dict.fromkeys(p for p in re.findall(r"\w+", q.lower()) if len(p) >= 2 and p not in _PARADAS)
    fortes = [p for p in vistas if len(p) >= 3 or p.isdigit()]
    return (fortes or list(vistas))[:12]


class Sabe:
    def __init__(self, nucleo: Nucleo):
        self.n = nucleo
        self._lock = threading.RLock()
        self._assinatura: tuple | None = None
        self._foto: _Foto | None = None
        self._vazias: dict[str, bool] = {}
        self._andamentos: dict[str, Andamento] = {}
        self.em_segundo_plano: Callable[[Callable[[], None]], object] = lambda f: threading.Thread(
            target=f, name="esquecer", daemon=True
        ).start()

    # ------------------------------------------------------------------ a foto do que vale agora

    def foto(self) -> _Foto:
        """Tudo o que vale hoje, já com a origem. Só relê quando algum dos bancos mudou."""
        n = self.n
        repo = n.memoria.repo
        zap = n.whatsapp
        mapa_frentes = n.frentes.mapa_de_frentes() if n.frentes is not None else ({}, {})
        frentes = {f["id"]: f for f in n.frentes.listar_simples()} if n.frentes is not None else {}
        conversas = n.conversas.onde()
        assinatura = (
            repo.assinatura_log(),
            zap.assinatura() if zap is not None else None,
            datetime.now().astimezone().utcoffset(),
        )
        with self._lock:
            if self._foto is None or assinatura != self._assinatura:
                self._foto = self._montar()
                self._assinatura = assinatura
            foto = self._foto
        apps, zaps = mapa_frentes
        for x in foto.todas:  # frentes e nomes de conversa mudam sem mexer na memória
            ligadas = apps.get(x.raiz, []) + (zaps.get(x.zap["id"], []) if x.zap else [])
            x.frentes = [f for f in dict.fromkeys(ligadas) if f in frentes]
            x.conversa = conversas.get(x.raiz)
        foto.frentes = frentes
        return foto

    def _montar(self) -> _Foto:
        n = self.n
        repo = n.memoria.repo
        antiga_de = repo.correcoes()
        onde_zap = n.whatsapp.onde() if n.whatsapp is not None else {}
        relatorios = n.frentes.relatorios_guardados() if n.frentes is not None else {}
        linhas = repo.listar_validos()
        raizes: dict[str, str] = {}
        for r in linhas:
            raiz = r["episodio_id"]
            while raiz in antiga_de:
                raiz = antiga_de[raiz]
            raizes[r["episodio_id"]] = raiz
        dos_corrigidos = repo.obter_episodios([v for k, v in raizes.items() if k != v])
        todas = []
        for r in linhas:
            eid, raiz = r["episodio_id"], raizes[r["episodio_id"]]
            if eid not in self._vazias:
                self._vazias[eid] = r["corrigido_em"] is None and sem_fato(r["texto"])
            todas.append(
                Lembranca(
                    id=eid,
                    raiz=raiz,
                    texto=r["texto"],
                    de=_ORIGENS.get(r["origem"], "outra"),
                    quem=dos_corrigidos[raiz]["autor"] if raiz in dos_corrigidos else r["autor"],
                    em=r["ocorreu_em"],
                    dia=_dia(r["ocorreu_em"]),
                    chave=f"{r['ocorreu_em']}|{r['seq']:012d}",
                    corrigida_em=r["corrigido_em"],
                    zap=onde_zap.get(raiz),
                    relatorio=relatorios.get(raiz),
                    vazia=self._vazias[eid],
                )
            )
        vivos = {x.id for x in todas}
        self._vazias = {k: v for k, v in self._vazias.items() if k in vivos}
        return _Foto(todas, {x.id: x for x in todas}, {})

    @staticmethod
    def _passa(x: Lembranca, f: Filtros) -> bool:
        if f.de:
            tipo, _, conversa = f.de.partition(":")
            if x.de != tipo or (conversa and (x.zap is None or x.zap["conversa"] != conversa)):
                return False
        if f.quem and x.quem != f.quem:
            return False
        if f.frente and (bool(x.frentes) if f.frente == "nenhuma" else f.frente not in x.frentes):
            return False
        return not ((f.desde and x.dia < f.desde) or (f.ate and x.dia > f.ate))

    # ------------------------------------------------------------------ listar

    def _frentes(self, foto: _Foto, ids: Iterable[str]) -> list[dict[str, Any]]:
        return [{k: foto.frentes[i][k] for k in ("id", "nome", "inicial", "cor", "status")} for i in ids]

    def _publica(self, foto: _Foto, x: Lembranca) -> dict[str, Any]:
        return {
            "tipo": "lembranca",
            "id": x.id,
            "texto": x.texto,
            "de": x.de,
            "quem": x.quem,
            "em": x.em,
            "dia": x.dia,
            "corrigida_em": x.corrigida_em,
            "conversa": (
                {
                    "id": x.conversa["conversa_id"],
                    "titulo": x.conversa["titulo"] or "Conversa",
                    "mensagem_id": x.conversa["mensagem_id"],
                }
                if x.conversa
                else None
            ),
            "whatsapp": {"id": x.zap["conversa"], "nome": nome_da_conversa(x.zap)} if x.zap else None,
            "relatorio": x.relatorio,
            **({"fonte": self.n.fonte_do_arquivo(x.id)} if x.de == "arquivos" else {}),
            "frentes": self._frentes(foto, x.frentes),
        }

    def _linhas(self, foto: _Foto, itens: list[Lembranca]) -> list[dict[str, Any]]:
        """As linhas da lista: cada lembrança é uma, e as mensagens de uma conversa do WhatsApp no mesmo dia, outra."""
        blocos: dict[tuple[str, str], list[Lembranca]] = {}
        for x in itens:
            if x.zap:
                blocos.setdefault((x.zap["conversa"], x.dia), []).append(x)
        feitos: set[tuple[str, str]] = set()
        out: list[dict[str, Any]] = []
        for x in itens:
            chave = (x.zap["conversa"], x.dia) if x.zap else None
            if chave is None or len(blocos[chave]) == 1:
                out.append({**self._publica(foto, x), "chave": x.chave})
                continue
            if chave in feitos:
                continue
            feitos.add(chave)
            msgs = blocos[chave]  # da mais nova para a mais velha
            amostra = max(msgs, key=lambda m: min(len(m.texto), 140))
            out.append(
                {
                    "tipo": "whatsapp",
                    "chave": x.chave,
                    "conversa": {"id": chave[0], "nome": nome_da_conversa(msgs[0].zap)},  # type: ignore[arg-type]
                    "dia": x.dia,
                    "n": len(msgs),
                    "inicio": msgs[-1].em,
                    "fim": msgs[0].em,
                    "amostra": {"quem": amostra.quem, "texto": amostra.texto},
                    "frentes": self._frentes(foto, dict.fromkeys(f for m in msgs for f in m.frentes)),
                }
            )
        return out

    def listar(self, f: Filtros, *, antes: str = "", limite: int = POR_PAGINA, com: str = "") -> dict[str, Any]:
        """Uma página da lista, da mais nova para a mais velha. `antes`: o `proxima` da página anterior. `com`: uma
        lembrança que a página precisa alcançar, por mais velha que seja (quem chega pela nota da conversa)."""
        foto = self.foto()
        dentro = [x for x in foto.todas if self._passa(x, f)]
        itens = [x for x in dentro if not x.vazia]
        linhas = self._linhas(foto, itens)
        if antes:
            linhas = [x for x in linhas if x["chave"] < antes]
        n = max(1, min(limite, 500))
        alvo = foto.por_id.get(self.n.memoria.repo.versao_que_vale(com)) if com else None
        if alvo is not None:
            n = max(n, sum(1 for x in linhas if x["chave"] >= alvo.chave) + 1)
        pagina = linhas[:n]
        zaps = [x for x in itens if x.de == "whatsapp"]
        zap = self.n.whatsapp
        return {
            "total": len(itens),
            "tudo": sum(1 for x in foto.todas if not x.vazia),
            "whatsapp": {
                "mensagens": len(zaps),
                "conversas": len({x.zap["conversa"] for x in zaps if x.zap}),
                "pausado": zap is not None and zap.pausado,
                "pausado_desde": zap.pausado_desde() if zap is not None else None,
            },
            "vazias": len(dentro) - len(itens),
            "linhas": pagina,
            "alvo": (
                {"id": alvo.id, "conversa": alvo.zap["conversa"] if alvo.zap else None, "dia": alvo.dia}
                if alvo is not None and self._passa(alvo, f)
                else None
            ),
            "proxima": pagina[-1]["chave"] if len(linhas) > len(pagina) else None,
        }

    def contar(self, f: Filtros) -> int:
        return sum(1 for x in self.foto().todas if not x.vazia and self._passa(x, f))

    def vazias(self, f: Filtros, limite: int = 200) -> list[dict[str, Any]]:
        """As mensagens que não contam nada, para ele ver o que ficou de fora."""
        foto = self.foto()
        return [self._publica(foto, x) for x in foto.todas if x.vazia and self._passa(x, f)][:limite]

    def do_dia(self, conversa: str, dia: str, f: Filtros) -> list[dict[str, Any]]:
        """As mensagens de uma conversa do WhatsApp num dia, na ordem em que chegaram."""
        foto = self.foto()
        return [
            self._publica(foto, x)
            for x in reversed(foto.todas)
            if x.zap and x.zap["conversa"] == conversa and x.dia == dia and not x.vazia and self._passa(x, f)
        ]

    def opcoes(self, f: Filtros) -> dict[str, Any]:
        """As escolhas de cada filtro, com quantas lembranças cada uma mostra junto com os outros filtros ligados."""
        foto = self.foto()
        uteis = [x for x in foto.todas if not x.vazia]
        de = [x for x in uteis if self._passa(x, f.sem("de"))]
        quem = Counter(x.quem for x in uteis if self._passa(x, f.sem("quem")))
        fr = [x for x in uteis if self._passa(x, f.sem("frente"))]
        por_tipo = Counter(x.de for x in de)
        conversas: dict[str, dict[str, Any]] = {}
        for x in uteis:
            if x.zap:
                cid = x.zap["conversa"]
                conversas.setdefault(cid, {"id": cid, "nome": nome_da_conversa(x.zap), "n": 0})
        for x in de:
            if x.zap:
                conversas[x.zap["conversa"]]["n"] += 1
        frentes = Counter(i for x in fr for i in x.frentes)
        pessoas = sorted({x.quem for x in uteis} - {EU, ALICE}, key=lambda p: (-quem[p], p.lower()))
        ordem = ("conversas", "whatsapp", "relatorios", "entendi", "arquivos")
        tipos = [t for t in ordem if any(x.de == t for x in uteis)]
        disseram = {EU} | {x.quem for x in uteis}
        return {
            "de": {
                "todos": len(de),
                "tipos": [{"id": t, "n": por_tipo[t]} for t in tipos],
                "whatsapp": sorted(conversas.values(), key=lambda c: (-c["n"], c["nome"].lower())),
            },
            "quem": [{"id": p, "n": quem[p]} for p in [EU, *pessoas, ALICE] if p in disseram],
            "frentes": [
                {"id": i, "nome": x["nome"], "n": frentes[i]}
                for i, x in sorted(foto.frentes.items(), key=lambda kv: kv[1]["nome"].lower())
            ],
            "sem_frente": sum(1 for x in fr if not x.frentes),
        }

    # ------------------------------------------------------------------ procurar

    def procurar(self, q: str, f: Filtros) -> dict[str, Any]:
        """As mais parecidas primeiro. Com o serviço de busca, pelo sentido; sem ele, só pelas palavras."""
        foto = self.foto()
        dentro = {x.id for x in foto.todas if not x.vazia and self._passa(x, f)}
        res = self.n.busca.buscar(
            q, limite=MAX_RESULTADOS + 1, permitidos=dentro if f.algum else None, termos=termos_da_busca(q)
        )
        itens = [it for it in res.itens if it["episodio_id"] in dentro]
        if "rerank" in res.cobertura.modo:  # os três melhores sempre vêm; aqui, o que não tem nada a ver sai
            itens = [it for it in itens if it["nota"] >= self.n.busca.corte_rerank or "palavras" in it["vias"]]
        return {
            "itens": [self._publica(foto, foto.por_id[it["episodio_id"]]) for it in itens[:MAX_RESULTADOS]],
            "cortou": len(itens) > MAX_RESULTADOS,
            "so_palavras": "vetor" not in res.cobertura.modo,
        }

    def parecidas(self, episodio_id: str, texto: str | None = None) -> list[dict[str, Any]]:
        """Outras lembranças que dizem quase o mesmo que esta (ou que a versão antiga dela, em `texto`)."""
        foto = self.foto()
        x = foto.por_id.get(episodio_id)
        if x is None:
            return []
        base = texto or x.texto
        res = self.n.busca.buscar(base, limite=8, excluir=frozenset([episodio_id]))
        meus = _termos(base)
        out = []
        for it in res.itens:
            outra = foto.por_id.get(it["episodio_id"])
            if outra is None or outra.vazia:
                continue
            delas = _termos(outra.texto)
            comuns = len(meus & delas)
            # divide palavras de verdade com ela; a nota do rerank sozinha não basta (assunto perto não é o mesmo)
            if comuns >= 2 and comuns / max(1, min(len(meus), len(delas))) >= 0.34:
                out.append(self._publica(foto, outra))
        return out[:MAX_PARECIDAS]

    # ------------------------------------------------------------------ uma lembrança aberta

    def ver(self, episodio_id: str) -> dict[str, Any] | None:
        """De onde veio, com o que foi dito em volta, onde ela usou, e a versão antiga se ele corrigiu."""
        repo = self.n.memoria.repo
        foto = self.foto()
        x = foto.por_id.get(repo.versao_que_vale(episodio_id))
        if x is None:
            return None
        em_volta: list[dict[str, Any]] = []
        if x.conversa:
            for m in self.n.conversas.em_volta(x.conversa["mensagem_id"]):
                em_volta.append(
                    {
                        "quem": m["papel"],
                        "texto": m["texto"],
                        "em": m["em"],
                        "esta": m["id"] == x.conversa["mensagem_id"],
                        "apagada": bool(m["apagada"]),
                    }
                )
        elif x.zap and self.n.whatsapp is not None:
            for m in self.n.whatsapp.em_volta(x.zap["id"]):
                quem = EU if m["de_mim"] else m["autor"]
                em_volta.append(
                    {"quem": quem, "texto": m["texto"], "em": m["em"], "esta": m["id"] == x.zap["id"], "apagada": False}
                )
        usos = self.n.conversas.usos(repo.versoes([x.id]))
        antiga = None
        antiga_id = repo.versao_antiga(x.id)
        if antiga_id and (ep := repo.obter_episodio(antiga_id)):
            antiga = {"texto": ep["texto"], "quem": ep["autor"], "em": ep["ocorreu_em"]}
        ultimo = usos[0] if usos else None
        return {
            **self._publica(foto, x),
            "em_volta": em_volta,
            "usos": {
                "respostas": len(usos),
                "ultima": {
                    "conversa_id": ultimo["conversa_id"],
                    "titulo": ultimo["titulo"] or "Conversa",
                    "mensagem_id": ultimo["mensagem_id"],
                    "em": ultimo["em"],
                }
                if ultimo
                else None,
            },
            "antiga": antiga,
        }

    # ------------------------------------------------------------------ corrigir

    def corrigir(self, episodio_id: str, texto: str) -> dict[str, Any]:
        repo = self.n.memoria.repo
        antes = repo.obter_episodio(episodio_id)
        if antes is None or repo.versao_que_vale(episodio_id) != episodio_id:
            raise NaoDa("essa lembrança mudou ou saiu da memória; abra de novo")
        mascarado = self.n.cofre.mascarar(texto.strip())
        limpo = redigir(mascarado)
        if not limpo.texto:
            raise NaoDa("escreva o que vale")
        if limpo.texto == antes["texto"]:
            raise NaoDa("o texto está igual ao de antes")
        reg = self.n.memoria.corrigir(episodio_id, limpo.texto)
        if reg is None:
            raise NaoDa("essa lembrança mudou ou saiu da memória; abra de novo")
        foto = self.foto()
        return {
            "lembranca": self._publica(foto, foto.por_id[reg.id]),
            "tirou_segredo": limpo.contagem > 0 or mascarado != texto.strip(),
            "antiga_id": episodio_id,
        }

    def parecidas_da_antiga(self, episodio_id: str) -> list[dict[str, Any]]:
        """Depois de corrigir: outras lembranças que ainda dizem o que a versão antiga dizia."""
        antiga = self.n.memoria.repo.versao_antiga(episodio_id)
        ep = self.n.memoria.repo.obter_episodio(antiga) if antiga else None
        return self.parecidas(episodio_id, ep["texto"]) if ep else []

    def voltar(self, episodio_id: str) -> dict[str, Any]:
        """ "Voltar à antiga" e o Desfazer da correção: a versão dele sai e a de antes volta a valer."""
        antiga = self.n.memoria.voltar_a_antiga(episodio_id)
        if antiga is None:
            raise NaoDa("essa lembrança mudou ou saiu da memória; abra de novo")
        foto = self.foto()
        return self._publica(foto, foto.por_id[antiga])

    # ------------------------------------------------------------------ esquecer

    def escolhidas(
        self,
        ids: Iterable[str] = (),
        blocos: Iterable[tuple[str, str]] = (),
        filtro: Filtros | None = None,
        *,
        do_filtro: bool = False,
        vazias: bool = False,
    ) -> list[Lembranca]:
        """O que ele marcou: linhas, blocos do WhatsApp (conversa e dia, com o filtro da tela), tudo o que o filtro
        mostra (`do_filtro`) ou as que não contam nada (`vazias`)."""
        f = filtro or Filtros()
        foto = self.foto()
        marcadas = set(ids)
        dias = set(blocos)

        def entra(x: Lembranca) -> bool:
            if x.id in marcadas:
                return True
            if not self._passa(x, f):
                return False
            if x.vazia:
                return vazias
            return do_filtro or bool(x.zap and (x.zap["conversa"], x.dia) in dias)

        return [x for x in foto.todas if entra(x)]

    def previa(self, itens: list[Lembranca]) -> dict[str, Any]:
        """O que a pergunta de esquecer várias mostra antes do sim."""
        foto = self.foto()
        conversas = {x.conversa["conversa_id"]: x.conversa["titulo"] or "Conversa" for x in itens if x.conversa}
        return {
            "total": len(itens),
            "resumo": self._linhas(foto, itens)[:5],
            "conversas": [{"id": k, "titulo": v} for k, v in conversas.items()],
            "whatsapp": sum(1 for x in itens if x.de == "whatsapp"),
            "corrigidas": sum(1 for x in itens if x.corrigida_em),
            "de": min((x.dia for x in itens), default=None),
            "ate": max((x.dia for x in itens), default=None),
        }

    def esquecer(self, itens: list[Lembranca], *, na_conversa: bool = False) -> dict[str, Any]:
        """Esquece de verdade: memória, busca, cópia do WhatsApp, frentes e, se ele marcou, a mensagem na conversa.
        Até `NA_HORA`, responde pronto; acima disso, roda sozinho e a tela acompanha pelo id."""
        a = Andamento(uuid.uuid4().hex, len(itens))
        with self._lock:
            for velho in [k for k, v in self._andamentos.items() if v.terminou][:-10]:
                del self._andamentos[velho]
            self._andamentos[a.id] = a
        if len(itens) <= NA_HORA:
            self._esquecer(a, itens, na_conversa)
        else:
            self.em_segundo_plano(lambda: self._esquecer(a, itens, na_conversa))
        return a.como_dict()

    def andamento(self, aid: str) -> dict[str, Any] | None:
        a = self._andamentos.get(aid)
        return a.como_dict() if a else None

    def _esquecer(self, a: Andamento, itens: list[Lembranca], na_conversa: bool) -> None:
        repo = self.n.memoria.repo
        feitos: list[str] = []
        try:
            for i in range(0, len(itens), LOTE):
                parte = itens[i : i + LOTE]
                ids = [x.id for x in parte]
                try:
                    todos = repo.versoes(ids)
                    if na_conversa:  # antes da memória: se falhar aqui, ela continua na lista e dá para repetir
                        self._apagar_nas_conversas([x.raiz for x in parte])
                    self.n.memoria.esquecer(ids, "pedido dele na tela", propagar=False)
                    feitos += todos
                    a.feitas += len(parte)
                except Exception:
                    log.exception("não consegui esquecer %d lembranças", len(parte))
                    a.faltaram += ids
            if feitos:
                self.n.memoria.avisar_derivacoes(feitos)
        finally:
            a.terminou = True

    def esquecer_mensagens(self, episodio_ids: list[str]) -> None:
        """Estas mensagens somem da conversa e da memória (o valor foi para o cofre e ele não quer que ela saiba)."""
        ids = list(dict.fromkeys(episodio_ids))
        self._apagar_nas_conversas(ids)
        self.n.memoria.esquecer(ids, "foi para o cofre")

    def _apagar_nas_conversas(self, raizes: list[str]) -> None:
        for cid in self.n.conversas.apagar_mensagens(raizes):
            self.n.levar_nome(cid)
