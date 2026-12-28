"""Preço, estimativa e trava de custo da extração do grafo.

Lição de uma medição anterior: sem preço configurado a trava fica cega. Por isso um modelo sem preço conhecido não
roda: ou ele está na tabela abaixo, ou o preço vem de ALICE_GRAFO_PRECO="entrada,saida" (US$ por milhão
de tokens). A tabela é só um ponto de partida; confira antes de gastar.

A trava funciona em duas camadas:
  1. Antes de cada chamada ao modelo, reserva o custo estimado (tokens do prompt + uma saída típica).
     Se o gasto do dia, o desta execução ou o número de chamadas passar do limite, a chamada não sai.
  2. Depois de cada janela, o gasto estimado é acertado pelo que o provedor contou de verdade
     (tokens de entrada e de saída), e o livro de gastos no SQLite guarda o valor real.
"""

from __future__ import annotations

import math
import os
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Protocol

from .janelas import Janela


@dataclass(frozen=True)
class Preco:
    entrada: float  # US$ por milhão de tokens de entrada
    saida: float  # US$ por milhão de tokens de saída

    def custo(self, tokens_entrada: int, tokens_saida: int) -> float:
        return (tokens_entrada * self.entrada + tokens_saida * self.saida) / 1_000_000


# Preços de tabela, conferidos nas páginas oficiais em 2026-12-19 (camada paga "Standard", sem desconto de
# cache nem de lote). DeepSeek: preço de pico (o fora de pico é metade). Gemini: a saída inclui os tokens de
# "pensamento"; a camada gratuita usa os dados para treinar.
PRECOS_CONFERIDOS_EM = "2026-12-19"
PRECOS_PADRAO: dict[str, Preco] = {
    "gpt-6-luna": Preco(0.10, 0.50),
    "gemini-3.8-flash": Preco(0.75, 3.75),
    "gemini-3.6-flash": Preco(0.75, 3.75),
    "gemini-3.5-flash-lite": Preco(0.30, 2.50),
    "gemini-3.1-flash-lite": Preco(0.25, 1.50),
    "gemini-2.5-flash-lite": Preco(0.10, 0.40),
    "deepseek-flash": Preco(0.30, 1.20),
    "falso": Preco(0.0, 0.0),
}
# Mudanças de preço já anunciadas: a partir da data, vale o preço novo (a trava nunca usa o velho depois dela).
PRECOS_A_PARTIR: dict[str, list[tuple[str, Preco]]] = {
    "gemini-3.8-flash": [("2027-01-01", Preco(1.50, 7.50))],
    "gemini-3.6-flash": [("2027-01-01", Preco(1.50, 7.50))],
}

# Média de uma medição anterior: o Graphiti gastou ~60 vezes os tokens do texto ingerido
# (extração, deduplicação, resumo e invalidação). A estimativa usa isso até o livro ter dado real.
MULTIPLICADOR_ENTRADA = 55.0
MULTIPLICADOR_SAIDA = 5.0
# Prompts do Graphiti têm ~2 mil tokens de instrução fixa; uma janela pequena paga isso várias vezes.
CHAMADAS_POR_JANELA = 6
TOKENS_FIXOS_POR_CHAMADA = 2000
SAIDA_TIPICA_POR_CHAMADA = 600


class SemPreco(RuntimeError):
    pass


class CustoExcedido(RuntimeError):
    """A trava barrou a chamada. Nada foi gasto nela."""


def estimar_tokens(texto_ou_tamanho: str | int) -> int:
    """Tokens aproximados de um texto em português (~3,5 caracteres por token, arredondando para cima)."""
    n = texto_ou_tamanho if isinstance(texto_ou_tamanho, int) else len(texto_ou_tamanho)
    return math.ceil(n / 3.5)


def preco_do_modelo(modelo: str, env: Mapping[str, str] | None = None, hoje: datetime | None = None) -> Preco:
    env = os.environ if env is None else env
    bruto = (env.get("ALICE_GRAFO_PRECO") or "").strip()
    if bruto:
        try:
            entrada, saida = (float(x) for x in bruto.split(","))
        except ValueError as e:
            raise SemPreco(f'ALICE_GRAFO_PRECO={bruto!r} inválido; use "entrada,saida" em US$ por milhão') from e
        if entrada < 0 or saida < 0:
            raise SemPreco("preço negativo em ALICE_GRAFO_PRECO")
        return Preco(entrada, saida)
    if modelo in PRECOS_PADRAO:
        dia = (hoje or datetime.now(UTC)).date().isoformat()
        preco = PRECOS_PADRAO[modelo]
        for desde, novo in PRECOS_A_PARTIR.get(modelo, []):
            if dia >= desde:
                preco = novo
        return preco
    raise SemPreco(
        f'não sei o preço de {modelo!r}; defina ALICE_GRAFO_PRECO="entrada,saida" (US$ por milhão de tokens). '
        "Sem preço a trava de custo não funciona, então a extração não roda."
    )


@dataclass
class Estimativa:
    janelas: int
    caracteres: int
    tokens_entrada: int
    tokens_saida: int
    usd: float
    fonte_multiplicador: str  # "medição anterior" ou "livro de gastos (n janelas)"

    def resumo(self) -> str:
        def n(x: int) -> str:
            return f"{x:,}".replace(",", ".")

        return (
            f"{self.janelas} janelas, {n(self.caracteres)} caracteres -> ~{n(self.tokens_entrada)} tokens de entrada "
            f"e ~{n(self.tokens_saida)} de saída, ~US$ {self.usd:.4f} (multiplicador: {self.fonte_multiplicador})"
        )


def estimar(
    janelas: list[Janela], preco: Preco, *, usd_por_caractere_medido: float | None = None, janelas_medidas: int = 0
) -> Estimativa:
    """Custo esperado para derivar estas janelas. Se o livro já tem gasto real de janelas passadas, usa a
    média real por caractere (mais fiel ao modelo e ao texto do que o número do spike)."""
    chars = sum(j.caracteres for j in janelas)
    tok = estimar_tokens(chars)
    entrada = int(tok * MULTIPLICADOR_ENTRADA + len(janelas) * CHAMADAS_POR_JANELA * TOKENS_FIXOS_POR_CHAMADA)
    saida = int(tok * MULTIPLICADOR_SAIDA + len(janelas) * CHAMADAS_POR_JANELA * SAIDA_TIPICA_POR_CHAMADA)
    if usd_por_caractere_medido is not None and janelas_medidas >= 3:
        return Estimativa(
            len(janelas),
            chars,
            entrada,
            saida,
            chars * usd_por_caractere_medido,
            f"livro de gastos ({janelas_medidas} janelas)",
        )
    return Estimativa(len(janelas), chars, entrada, saida, preco.custo(entrada, saida), "medição anterior")


class LivroGastos(Protocol):
    def registrar_gasto(
        self,
        *,
        uso: str,
        modelo: str,
        chamadas: int,
        tokens_entrada: int,
        tokens_saida: int,
        usd: float,
        estimado: bool,
        ref: str | None,
    ) -> None: ...

    def gasto_desde(self, quando_iso: str, uso: str) -> float: ...


def inicio_do_mes(agora: datetime) -> datetime:
    """Começo do mês corrente (UTC), de onde o limite por mês conta."""
    return agora.astimezone(UTC).replace(day=1, hour=0, minute=0, second=0, microsecond=0)


@dataclass
class Limites:
    usd_execucao: float = 0.50
    usd_dia: float = 1.00
    usd_mes: float = 5.00  # tela aprovada Ajustes > Memória: "Limite por mês (US$)"
    chamadas_execucao: int = 2000

    @classmethod
    def do_ambiente(cls, env: Mapping[str, str] | None = None) -> Limites:
        env = os.environ if env is None else env
        p = cls()
        if env.get("ALICE_GRAFO_LIMITE_USD"):
            p.usd_execucao = float(env["ALICE_GRAFO_LIMITE_USD"])
        if env.get("ALICE_GRAFO_LIMITE_DIA_USD"):
            p.usd_dia = float(env["ALICE_GRAFO_LIMITE_DIA_USD"])
        if env.get("ALICE_GRAFO_LIMITE_MES_USD"):
            p.usd_mes = float(env["ALICE_GRAFO_LIMITE_MES_USD"])
        if env.get("ALICE_GRAFO_MAX_CHAMADAS"):
            p.chamadas_execucao = int(env["ALICE_GRAFO_MAX_CHAMADAS"])
        return p


@dataclass
class Reserva:
    usd: float
    tokens_entrada: int


@dataclass
class _Janela:
    chamadas: int = 0
    tokens_entrada: int = 0
    tokens_saida: int = 0
    usd: float = 0.0


@dataclass
class TravaCusto:
    """Trava de custo e de chamadas de uma execução. Segura entre tarefas do asyncio e entre threads."""

    preco: Preco
    modelo: str
    limites: Limites = field(default_factory=Limites)
    livro: LivroGastos | None = None
    uso: str = "grafo-extracao"
    relogio: Callable[[], datetime] = lambda: datetime.now(UTC)

    def __post_init__(self) -> None:
        self._lock = threading.Lock()
        self.gasto_execucao = 0.0  # já acertado pelo real
        self.chamadas = 0
        self.reservado = 0.0
        self.esquema_valido = 0
        self.esquema_invalido = 0
        self.novas_tentativas = 0  # erros passageiros do provedor (429, 503) que esperaram e tentaram de novo
        self.ultimo_erro_passageiro: str | None = None
        self._janela = _Janela()
        self._gasto_dia_inicial = self._gasto_dia()
        self._gasto_mes_inicial = self._gasto_mes()

    def _gasto_mes(self) -> float:
        if self.livro is None:
            return 0.0
        return self.livro.gasto_desde(inicio_do_mes(self.relogio()).isoformat(timespec="microseconds"), self.uso)

    def _gasto_dia(self) -> float:
        if self.livro is None:
            return 0.0
        desde = (self.relogio() - timedelta(hours=24)).isoformat(timespec="microseconds")
        return self.livro.gasto_desde(desde, self.uso)

    def gasto_total(self) -> float:
        return self.gasto_execucao + self._janela.usd

    def reservar(self, tokens_entrada: int, tokens_saida: int = SAIDA_TIPICA_POR_CHAMADA) -> Reserva:
        usd = self.preco.custo(tokens_entrada, tokens_saida)
        with self._lock:
            projetado = self.gasto_total() + self.reservado + usd
            if self.chamadas + 1 > self.limites.chamadas_execucao:
                raise CustoExcedido(f"limite de {self.limites.chamadas_execucao} chamadas nesta execução")
            if projetado > self.limites.usd_execucao:
                gasto = self.gasto_total()
                raise CustoExcedido(
                    f"limite de US$ {self.limites.usd_execucao:.2f} nesta execução (gasto ~US$ {gasto:.4f})"
                )
            if self._gasto_dia_inicial + projetado > self.limites.usd_dia:
                raise CustoExcedido(
                    f"limite de US$ {self.limites.usd_dia:.2f} em 24 horas "
                    f"(já gasto ~US$ {self._gasto_dia_inicial + self.gasto_total():.4f})"
                )
            if self._gasto_mes_inicial + projetado > self.limites.usd_mes:
                raise CustoExcedido(
                    f"limite de US$ {self.limites.usd_mes:.2f} no mês "
                    f"(já gasto ~US$ {self._gasto_mes_inicial + self.gasto_total():.4f})"
                )
            self.chamadas += 1
            self.reservado += usd
            return Reserva(usd, tokens_entrada)

    def anotar_nova_tentativa(self, erro: str) -> None:
        with self._lock:
            self.novas_tentativas += 1
            self.ultimo_erro_passageiro = erro

    def concluir(self, reserva: Reserva, *, tokens_saida: int, esquema_ok: bool | None) -> None:
        """Libera a reserva e soma o custo estimado da chamada (o real vem no fechamento da janela)."""
        with self._lock:
            self.reservado = max(0.0, self.reservado - reserva.usd)
            self._janela.chamadas += 1
            self._janela.tokens_entrada += reserva.tokens_entrada
            self._janela.tokens_saida += tokens_saida
            self._janela.usd += self.preco.custo(reserva.tokens_entrada, tokens_saida)
            if esquema_ok is True:
                self.esquema_valido += 1
            elif esquema_ok is False:
                self.esquema_invalido += 1

    def fechar_janela(self, ref: str | None, real: tuple[int, int] | None = None) -> float:
        """Grava no livro o gasto da janela: o real contado pelo provedor, se houver, senão a estimativa."""
        with self._lock:
            j, self._janela = self._janela, _Janela()
        if j.chamadas == 0:
            return 0.0
        estimado = real is None or real == (0, 0)
        tin, tout = (j.tokens_entrada, j.tokens_saida) if estimado else real  # type: ignore[misc]
        usd = self.preco.custo(tin, tout)
        with self._lock:
            self.gasto_execucao += usd
        if self.livro is not None:
            self.livro.registrar_gasto(
                uso=self.uso,
                modelo=self.modelo,
                chamadas=j.chamadas,
                tokens_entrada=tin,
                tokens_saida=tout,
                usd=usd,
                estimado=estimado,
                ref=ref,
            )
        return usd

    def taxa_esquema_valido(self) -> float | None:
        total = self.esquema_valido + self.esquema_invalido
        return None if total == 0 else self.esquema_valido / total
