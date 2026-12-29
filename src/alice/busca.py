"""Busca híbrida da memória: palavras (FTS5) + vetor, fusão por RRF e rerank.

Fluxo de uma busca:
  1. Indexa os episódios que ainda não têm vetor (derivação do log; o log nunca espera o serviço).
  2. Palavras: FTS5 com OU entre as palavras-chave, por radical (plural acha singular).
  3. Vetor: a pergunta com a instrução de consulta, cosseno contra todos os vetores (top-N).
  4. RRF junta as duas listas; um peso opcional por item entra aqui (ver `peso_item`).
  5. Rerank dos N candidatos na GPU e top-K. Os `k_minimo` melhores sempre passam (quem decide se
     respondem é a síntese, que diz "Não consta"); o corte do rerank só apara o que vem depois deles.
     Sem piso fixo de similaridade no vetor: numa medição anterior ele não generalizou, e na primeira
     rodada real um corte de 0,02 derrubou positivas com a lembrança certa em 1º lugar.
     `corte_relativo` (desligado por padrão) tira do mínimo o que ficar muito abaixo do 1º colocado;
     `alice-avaliar` mostra até onde dá para subir sem perder lembrança certa.
Mensagens sem fato (saudação, pergunta ao assistente; ver `alice.relevancia.sem_fato`) ficam no log mas
não voltam como lembrança: uma pergunta antiga é a vizinha mais parecida da pergunta nova e não responde nada.
Se o serviço cair, a busca segue só por palavras e a cobertura avisa, para a resposta dizer isso.
"""

from __future__ import annotations

import os
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from .relevancia import sem_fato
from .repositorio import Repositorio
from .vetorial import ErroServico, ServicoVetorial

_PARADAS = set(
    """
para como qual quais quando onde porque porém então também sobre entre depois antes ainda
isso isto esse essa esses essas aquele aquela meu minha meus minhas seu sua seus suas
você voce vocês nosso nossa estou está estão foram era eram sido tenho tinha tem têm
fazer fiz faz feito quero queria pode posso podia deve devo disse falei contei lembra
lembro lembrar alice mais menos muito muita muitos muitas pouco coisa coisas cada todo toda
todos todas mesmo mesma nada algo alguém ninguém sempre nunca hoje ontem amanhã aquilo
""".split()
)

TAMANHO_PASSAGEM = 1200  # caracteres mandados ao rerank por episódio


def palavras_chave(texto: str, limite: int = 8) -> list[str]:
    vistas: list[str] = []
    for p in re.findall(r"\w+", texto.lower()):
        if len(p) >= 4 and p not in _PARADAS and not p.isdigit() and p not in vistas:
            vistas.append(p)
    return vistas[:limite]


@dataclass
class Cobertura:
    """O que a busca pôde olhar. "Não consta" quer dizer "não está no que foi guardado"."""

    episodios: int
    com_vetor: int
    modo: str  # "palavras" | "palavras+vetor" | "palavras+vetor+rerank"
    avisos: list[str] = field(default_factory=list)

    def resumo(self) -> str:
        base = f"busquei em {self.episodios} lembranças ({self.com_vetor} com vetor), por {self.modo}"
        return base + ("; " + "; ".join(self.avisos) if self.avisos else "")


@dataclass
class ResultadoBusca:
    itens: list[dict[str, Any]]
    cobertura: Cobertura
    candidatos: list[str] = field(default_factory=list)  # ordem antes do rerank (diagnóstico)
    ordem_vetor: list[str] = field(default_factory=list)
    ordem_palavras: list[str] = field(default_factory=list)
    notas_rerank: dict[str, float] = field(default_factory=dict)  # nota de cada candidato (diagnóstico)


PesoItem = Callable[[dict[str, Any]], float]
Reordenar = Callable[[str, list[dict[str, Any]]], list[dict[str, Any]]]


class Busca:
    def __init__(
        self,
        repo: Repositorio,
        servico: ServicoVetorial | None = None,
        *,
        n_candidatos: int = 40,
        k_final: int = 6,
        k_minimo: int = 3,
        corte_rerank: float = 0.02,
        corte_relativo: float = 0.0,
        rrf_k: int = 60,
        peso_item: PesoItem | None = None,
        reordenar: Reordenar | None = None,
        pausa_apos_falha: float = 60.0,
        relogio: Callable[[], float] = time.monotonic,
    ):
        self.repo, self.servico = repo, servico
        self.n_candidatos, self.k_final, self.corte_rerank, self.rrf_k = n_candidatos, k_final, corte_rerank, rrf_k
        self.k_minimo = k_minimo
        # Fração da nota do 1º colocado que os outros do mínimo precisam ter (0 = desligado). O 1º sempre passa.
        self.corte_relativo = corte_relativo
        # Gancho para o status da frente (ativa/pausada/finalizada) e o bônus leve de escopo: um
        # multiplicador sobre a nota do RRF, 1.0 = neutro. Nunca filtra, só reordena.
        self.peso_item = peso_item
        # Ajuste das frentes finalizadas (ver alice.frentes_trabalho.PesoDasFrentes): mexe só na ordem do
        # resultado final, nunca em quais lembranças entram nele.
        self.reordenar = reordenar
        self.pausa_apos_falha, self._relogio = pausa_apos_falha, relogio
        self._pausado_ate = 0.0
        self._lock = threading.Lock()
        self._cache: tuple[tuple[int, int], list[str], np.ndarray] | None = None

    # ------------------------------------------------------------------ serviço com disjuntor

    def _servico_disponivel(self) -> bool:
        return self.servico is not None and self._relogio() >= self._pausado_ate

    def _falhou(self) -> None:
        # Depois de uma falha, nada de esperar timeout a cada mensagem: tenta de novo daqui a pouco.
        self._pausado_ate = self._relogio() + self.pausa_apos_falha

    # ------------------------------------------------------------------ indexação

    def indexar_pendentes(self, limite: int | None = 64, lote: int = 32) -> int:
        """Calcula vetores dos episódios que não têm. Devolve quantos salvou; 0 se o serviço estiver fora."""
        servico = self.servico
        if servico is None or not self._servico_disponivel():
            return 0
        feitos = 0
        while limite is None or feitos < limite:
            n = lote if limite is None else min(lote, limite - feitos)
            pend = self.repo.pendentes_vetor(servico.modelo, n)
            if not pend:
                break
            try:
                vets = servico.embed_documentos([p["texto"] for p in pend])
            except ErroServico:
                self._falhou()
                break
            itens = []
            for p, v in zip(pend, vets, strict=True):
                arr = np.asarray(v, dtype=np.float32)
                itens.append((p["id"], int(arr.shape[0]), arr.tobytes()))
            feitos += self.repo.salvar_vetores(servico.modelo, itens)
            if len(pend) < n:
                break
        return feitos

    def _matriz(self, modelo: str) -> tuple[list[str], np.ndarray]:
        """Matriz de vetores em memória. Só vetores novos (conversa do dia a dia): cresce sem reler tudo.
        Qualquer remoção (esquecer) ou troca: relê do banco."""
        assin = self.repo.assinatura_vetores(modelo)
        with self._lock:
            if self._cache and self._cache[0] == assin:
                return self._cache[1], self._cache[2]
            if self._cache and self._cache[2].size:
                (n0, seq0), ids0, m0 = self._cache
                novos = self.repo.vetores(modelo, desde_seq=seq0)
                if n0 + len(novos) == assin[0] and all(d == m0.shape[1] for _, d, _ in novos):
                    ids = ids0 + [i for i, _, _ in novos]
                    m = np.vstack([m0] + [np.frombuffer(b, dtype=np.float32)[None, :] for _, _, b in novos])
                    self._cache = (assin, ids, m)
                    return ids, m
            linhas = self.repo.vetores(modelo)
            dims = {d for _, d, _ in linhas}
            dim = max(dims, key=lambda d: sum(1 for _, x, _ in linhas if x == d)) if dims else 0
            ids = [i for i, d, _ in linhas if d == dim]
            m = (
                np.vstack([np.frombuffer(b, dtype=np.float32) for _, d, b in linhas if d == dim])
                if ids
                else np.zeros((0, 0), dtype=np.float32)
            )
            if len(ids) != assin[0]:  # dimensões misturadas: não dá para crescer depois com segurança
                assin = (-1, -1)
            self._cache = (assin, ids, m)
            return ids, m

    # ------------------------------------------------------------------ busca

    def buscar(
        self,
        consulta: str,
        *,
        limite: int | None = None,
        escopo: str | None = None,
        excluir: set[str] | frozenset[str] = frozenset(),
        permitidos: set[str] | None = None,
        termos: list[str] | None = None,
    ) -> ResultadoBusca:
        """`permitidos`: só estas lembranças (os filtros da tela). `termos`: as palavras a procurar, no lugar das que
        a conversa usaria (quem digita na tela procura também nome curto, como "Ana")."""
        k = max(1, min(limite or self.k_final, 100))
        n_cand = max(self.n_candidatos, k)
        avisos: list[str] = []
        configurado = self.servico is not None
        self.indexar_pendentes()  # uma falha aqui já põe o serviço em pausa
        if configurado and not self._servico_disponivel():
            avisos.append("serviço de vetor fora do ar, busca só por palavras")

        palavras = palavras_chave(consulta) if termos is None else termos
        n_palavras = n_cand if permitidos is None else 5000  # com filtro, corta só depois de filtrar
        ordem_palavras = [r["episodio_id"] for r in self.repo.buscar_ou(palavras, escopo, n_palavras)]
        if permitidos is not None:
            ordem_palavras = [i for i in ordem_palavras if i in permitidos][:n_cand]
        ordem_vetor: list[str] = []
        usou_vetor = False
        servico = self.servico
        if servico is not None and self._servico_disponivel() and consulta.strip():
            try:
                q = np.asarray(servico.embed_consulta(consulta), dtype=np.float32)
                ids, m = self._matriz(servico.modelo)
                if ids and m.shape[1] == q.shape[0]:
                    notas = m @ q
                    if permitidos is not None:
                        ordem_vetor = [ids[i] for i in np.argsort(-notas) if ids[i] in permitidos][:n_cand]
                    else:
                        top = np.argsort(-notas)[: n_cand * 2 if escopo else n_cand]
                        ordem_vetor = [ids[i] for i in top]
                usou_vetor = True
            except ErroServico:
                self._falhou()
                avisos.append("serviço de vetor fora do ar, busca só por palavras")
        elif not configurado:
            avisos.append("busca só por palavras (serviço de vetor desligado)")

        fundida: dict[str, float] = {}
        for lista in (ordem_palavras, ordem_vetor):
            for pos, eid in enumerate(lista, 1):
                if eid not in excluir:
                    fundida[eid] = fundida.get(eid, 0.0) + 1.0 / (self.rrf_k + pos)
        eps = self.repo.obter_episodios(list(fundida))
        eps = {i: e for i, e in eps.items() if e.get("corrigido_em") or not sem_fato(e["texto"])}
        if escopo is not None:
            eps = {i: e for i, e in eps.items() if e["escopo"] == escopo}
        if self.peso_item:
            for eid, ep in eps.items():
                fundida[eid] *= float(self.peso_item(ep))
        candidatos = sorted(eps, key=lambda i: (-fundida[i], _inverso(eps[i]["ocorreu_em"])))[:n_cand]

        usou_rerank = False
        notas: dict[str, float] = {}
        final: list[tuple[str, float | None]] = [(i, None) for i in candidatos]
        if candidatos and usou_vetor and self.servico and self.servico.rerank_ligado and self._servico_disponivel():
            try:
                notas_rr = self.servico.rerank(consulta, [eps[i]["texto"][:TAMANHO_PASSAGEM] for i in candidatos])
                notas = dict(zip(candidatos, (float(n) for n in notas_rr), strict=True))
                ordem = sorted(notas.items(), key=lambda x: -x[1])
                minimo = min(self.k_minimo, k)
                piso = ordem[0][1] * self.corte_relativo if ordem else 0.0
                final = ordem[:1] + [(i, n) for i, n in ordem[1:minimo] if n >= piso]
                final += [(i, n) for i, n in ordem[minimo:] if n >= max(self.corte_rerank, piso)]
                usou_rerank = True
            except ErroServico:
                self._falhou()
                avisos.append("sem rerank nesta busca (serviço fora do ar)")

        itens = []
        for eid, nota in final[:k]:
            it = dict(eps[eid])
            it["nota"] = round(nota if nota is not None else fundida[eid], 6)
            it["vias"] = [v for v, lst in (("palavras", ordem_palavras), ("vetor", ordem_vetor)) if eid in lst]
            itens.append(it)
        if self.reordenar and itens:
            itens = self.reordenar(consulta, itens)

        modo = "palavras" + ("+vetor" if usou_vetor else "") + ("+rerank" if usou_rerank else "")
        com_vetor = self.repo.assinatura_vetores(self.servico.modelo)[0] if self.servico else 0
        cob = Cobertura(
            episodios=self.repo.contar_episodios(), com_vetor=com_vetor, modo=modo, avisos=list(dict.fromkeys(avisos))
        )
        if usou_vetor and cob.com_vetor < cob.episodios:
            cob.avisos.append(f"{cob.episodios - cob.com_vetor} lembranças ainda sem vetor")
        return ResultadoBusca(
            itens=itens,
            cobertura=cob,
            candidatos=candidatos,
            ordem_vetor=ordem_vetor,
            ordem_palavras=ordem_palavras,
            notas_rerank=notas,
        )


def corte_relativo_do_ambiente() -> float:
    """ALICE_CORTE_RELATIVO (0 a 1). Padrão 0, desligado, até a avaliação no PC dizer um valor seguro."""
    try:
        v = float(os.environ.get("ALICE_CORTE_RELATIVO", "0"))
    except ValueError:
        return 0.0
    return v if 0 <= v < 1 else 0.0


def _inverso(iso: str) -> str:
    # desempate: do mais novo para o mais velho
    return "".join(chr(0x10FFFF - ord(c)) for c in iso)
