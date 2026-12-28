"""Derivador: leva as janelas do log ao motor de grafo e mantém os dois de acordo.

Regras:
  - O log manda. O motor só recebe o que está no log; o que sai do log (esquecer) sai do motor.
  - Cada janela vira um episódio no motor com o id da janela como nome, então refazer não duplica.
  - As janelas vão em ordem cronológica, uma por vez: a linha do tempo do Graphiti depende disso, e a trava
    de custo acerta o gasto real depois de cada janela.
  - Esquecer: tudo que tem tombstone no log e ainda aparece numa janela derivada faz a janela sair do motor;
    os episódios que sobraram dela voltam a ficar pendentes e viram uma janela nova na próxima derivação.
    Isso roda no começo de toda derivação, então uma falha do motor na hora do esquecer não deixa resto.
"""

from __future__ import annotations

import asyncio
import threading
from collections.abc import Callable, Coroutine
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Protocol, TypeVar

from ..repositorio import EstadoDerivacao
from .custo import CustoExcedido, Estimativa, Preco, TravaCusto, estimar
from .janelas import LACUNA_PADRAO, Janela, montar_janelas

T = TypeVar("T")


@dataclass
class FatoGrafo:
    """Um fato (aresta) do grafo, com a validade no tempo e as fontes no log."""

    fato: str
    relacao: str
    valido_em: datetime | None
    invalido_em: datetime | None
    criado_em: datetime | None
    expirado_em: datetime | None
    refs_motor: list[str]
    nota: float = 0.0
    episodio_ids: list[str] = field(default_factory=list)
    inicio_pela_fonte: bool = False  # valido_em veio da data da fonte no log, não do modelo de extração

    @property
    def vigente(self) -> bool:
        return self.invalido_em is None and self.expirado_em is None


class MotorGrafo(Protocol):
    nome: str

    async def remover_janela(self, janela_id: str) -> int:
        """Tira do motor qualquer episódio com o id desta janela (sobra de tentativa interrompida)."""

    async def preparar(self) -> None: ...

    async def ingerir(self, janela: Janela) -> str: ...

    async def remover(self, ref_motor: str) -> bool:
        """Tira o episódio e o que só ele sustentava. Idempotente: False se já não estava lá."""

    async def buscar(self, consulta: str, limite: int) -> list[FatoGrafo]: ...

    async def limpar(self) -> None:
        """Apaga todo o grafo da Alice (reconstrução)."""

    def uso_real(self) -> tuple[int, int]:
        """Tokens de entrada e de saída contados pelo provedor desde o começo (0, 0 se não contar)."""

    async def fechar(self) -> None: ...


@dataclass
class Relatorio:
    janelas: int = 0
    episodios: int = 0
    removidas: int = 0
    aguardando: int = 0  # janelas ainda abertas (conversa em andamento) ou não processadas
    parou_por: str | None = None
    gasto_usd: float = 0.0
    chamadas: int = 0
    esquema_valido: float | None = None
    novas_tentativas: int = 0
    erros: list[str] = field(default_factory=list)

    @property
    def completa(self) -> bool:
        """Todas as janelas fechadas entraram no grafo, sem parada no meio."""
        return self.parou_por is None and self.aguardando == 0

    def resumo(self) -> str:
        s = (
            f"{self.janelas} janelas ({self.episodios} episódios) no grafo, {self.removidas} removidas por esquecer, "
            f"{self.aguardando} aguardando; {self.chamadas} chamadas, ~US$ {self.gasto_usd:.4f}"
        )
        if self.esquema_valido is not None:
            s += f", esquema válido em {self.esquema_valido:.0%}"
        if self.novas_tentativas:
            s += f", {self.novas_tentativas} novas tentativas por erro passageiro do provedor"
        if self.parou_por:
            s += f"; parou: {self.parou_por}"
        return s


class Derivador:
    def __init__(
        self,
        repo: EstadoDerivacao,
        motor: MotorGrafo,
        trava: TravaCusto | None = None,
        *,
        origens: list[str] | None = None,
        lacuna: timedelta = LACUNA_PADRAO,
    ):
        self.repo, self.motor, self.trava = repo, motor, trava
        self.nome = motor.nome
        self.origens, self.lacuna = origens, lacuna
        self._lock = asyncio.Lock()

    def janelas_pendentes(
        self, *, fechar_abertas: bool = False, agora: datetime | None = None, todas: bool = False
    ) -> list[Janela]:
        """Janelas ainda não derivadas; com `todas`, as de todo o log (o que uma reconstrução derivaria)."""
        eps = self.repo.pendentes_derivacao("" if todas else self.nome, self.origens)
        return montar_janelas(eps, agora=agora, lacuna=self.lacuna, fechar_abertas=fechar_abertas)

    def estimar(
        self, preco: Preco, *, fechar_abertas: bool = True, todas: bool = False, modelo: str | None = None
    ) -> Estimativa:
        janelas = self.janelas_pendentes(fechar_abertas=fechar_abertas, todas=todas)
        chars = {j["janela_id"]: j["caracteres"] for j in self.repo.janelas_derivadas(self.nome)}
        # Gasto real (não estimado) deste modelo em janelas que estão no grafo: US$ por caractere medido.
        pares = [
            (g["usd"], chars[g["ref"]])
            for g in self.repo.gastos("grafo-extracao")
            if not g["estimado"] and g["ref"] in chars and (modelo is None or g["modelo"] == modelo)
        ]
        total_chars = sum(c for _, c in pares)
        por_char = sum(u for u, _ in pares) / total_chars if total_chars else None
        return estimar(janelas, preco, usd_por_caractere_medido=por_char, janelas_medidas=len(pares))

    async def esquecer_pendentes(self) -> int:
        """Tira do motor as janelas que têm episódio esquecido no log. Devolve quantas saíram."""
        feitas = 0
        for j in self.repo.janelas_com_esquecidos(self.nome):
            await self.motor.remover(j["ref_motor"])
            self.repo.desmarcar_janela(self.nome, j["janela_id"])
            feitas += 1
        return feitas

    async def derivar(
        self,
        *,
        fechar_abertas: bool = False,
        max_janelas: int | None = None,
        agora: datetime | None = None,
        ao_avancar: Callable[[Relatorio, int], None] | None = None,
    ) -> Relatorio:
        """``ao_avancar(relatório, episódios da fila)``: chamado no começo e depois de cada janela (o modo avançado
        mostra "Reconstruindo: 1.240 de 3.900 lembranças")."""
        async with self._lock:
            rel = Relatorio()
            await self.motor.preparar()
            rel.removidas = await self.esquecer_pendentes()
            janelas = self.janelas_pendentes(fechar_abertas=fechar_abertas, agora=agora)
            abertas = len(self.janelas_pendentes(fechar_abertas=True, agora=agora)) - len(janelas)
            fila = janelas if max_janelas is None else janelas[:max_janelas]
            total = sum(len(j.episodio_ids) for j in fila)
            if ao_avancar:
                ao_avancar(rel, total)
            for janela in fila:
                antes = self.motor.uso_real()
                try:
                    ref = await self.motor.ingerir(janela)
                except CustoExcedido as e:
                    rel.parou_por = f"trava de custo: {e}"
                    await self._desfazer(janela, antes, rel)
                    break
                except Exception as e:  # o motor falhou nesta janela: para, para não pular a ordem do tempo
                    rel.parou_por = f"erro do motor na janela {janela.id}: {type(e).__name__}: {e}"
                    rel.erros.append(rel.parou_por)
                    await self._desfazer(janela, antes, rel)
                    break
                self._fechar_gasto(janela, antes, rel)
                self.repo.marcar_derivada(
                    self.nome,
                    janela_id=janela.id,
                    ref_motor=ref,
                    conversa=janela.conversa,
                    inicio=janela.inicio.isoformat(),
                    fim=janela.fim.isoformat(),
                    caracteres=janela.caracteres,
                    episodio_ids=list(janela.episodio_ids),
                )
                rel.janelas += 1
                rel.episodios += len(janela.episodio_ids)
                if ao_avancar:
                    if self.trava is not None:
                        rel.gasto_usd = self.trava.gasto_execucao
                    ao_avancar(rel, total)
            rel.aguardando = len(janelas) - rel.janelas + abertas
            if self.trava is not None:
                rel.chamadas = self.trava.chamadas
                rel.gasto_usd = self.trava.gasto_execucao
                rel.esquema_valido = self.trava.taxa_esquema_valido()
                rel.novas_tentativas = self.trava.novas_tentativas
            return rel

    def _fechar_gasto(self, janela: Janela, antes: tuple[int, int], rel: Relatorio) -> None:
        if self.trava is None:
            return
        depois = self.motor.uso_real()
        real = (depois[0] - antes[0], depois[1] - antes[1])
        self.trava.fechar_janela(janela.id, None if real == (0, 0) else real)

    async def _desfazer(self, janela: Janela, antes: tuple[int, int], rel: Relatorio) -> None:
        """Janela que não terminou: registra o que já foi gasto nela e tira do motor o que ficou pela metade."""
        self._fechar_gasto(janela, antes, rel)
        try:
            await self.motor.remover_janela(janela.id)
        except Exception as e:  # sem o motor no ar, a próxima derivação tenta de novo (acha pelo id da janela)
            rel.erros.append(f"não consegui limpar a janela {janela.id}: {type(e).__name__}")

    async def reconstruir(
        self, *, max_janelas: int | None = None, ao_avancar: Callable[[Relatorio, int], None] | None = None
    ) -> Relatorio:
        """Apaga o grafo inteiro e deriva de novo a partir do log (o log é a fonte)."""
        async with self._lock:
            await self.motor.preparar()
            await self.motor.limpar()
            self.repo.limpar_derivacao(self.nome)
        return await self.derivar(fechar_abertas=True, max_janelas=max_janelas, ao_avancar=ao_avancar)

    async def buscar(self, consulta: str, limite: int = 10) -> list[FatoGrafo]:
        """Fatos do grafo, cada um com os episódios do log que o sustentam. Fato cuja fonte saiu do log
        (esquecida e ainda não propagada) não volta."""
        fatos = await self.motor.buscar(consulta, limite)
        mapa = self.repo.episodios_por_ref(self.nome, sorted({r for f in fatos for r in f.refs_motor}))
        vivos = []
        for f in fatos:
            f.episodio_ids = [e for r in f.refs_motor for e in mapa.get(r, [])]
            if f.episodio_ids:
                vivos.append(f)
        # Fato sem data de início (o modelo de extração nem sempre põe) herda a da primeira fonte no log: sem
        # data, "vale o que começou depois" não tem como decidir entre dois fatos que ainda valem.
        sem_data = [f for f in vivos if f.valido_em is None]
        if sem_data:
            eps = self.repo.obter_episodios(sorted({e for f in sem_data for e in f.episodio_ids}))
            for f in sem_data:
                datas = [eps[e]["ocorreu_em"] for e in f.episodio_ids if e in eps]
                if datas:
                    f.valido_em = datetime.fromisoformat(min(datas))
                    f.inicio_pela_fonte = True
        return vivos


class LacoAsync:
    """Um laço do asyncio numa thread própria, para usar o motor (async) a partir de código síncrono.

    O driver do Neo4j fica preso ao laço em que foi criado, então todo uso do mesmo motor passa por aqui.
    """

    def __init__(self) -> None:
        self._laco = asyncio.new_event_loop()
        self._thread = threading.Thread(target=self._laco.run_forever, name="alice-grafo", daemon=True)
        self._thread.start()

    def rodar(self, coro: Coroutine[Any, Any, T], timeout: float | None = None) -> T:
        return asyncio.run_coroutine_threadsafe(coro, self._laco).result(timeout)

    def fechar(self) -> None:
        if self._laco.is_running():
            self._laco.call_soon_threadsafe(self._laco.stop)
            self._thread.join(timeout=5)
        if not self._laco.is_running():
            self._laco.close()
