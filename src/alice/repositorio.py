"""Interface de repositório: o resto da Alice só conhece isto.

Trocar SQLite por Postgres = escrever outra classe que cumpre este Protocol.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal, Protocol

Resultado = Literal["inserido", "existente", "bloqueado"]


@dataclass(frozen=True)
class EpisodioNovo:
    id: str
    origem: str
    escopo: str
    autor: str
    ocorreu_em: str  # ISO 8601 UTC
    ingerido_em: str  # ISO 8601 UTC
    texto: str  # já redigido
    ref_externa: str | None = None
    redacoes: int = 0


class Repositorio(Protocol):
    def inserir_episodio(self, ep: EpisodioNovo) -> Resultado:
        """Atômico: bloqueado se há tombstone, existente se o id já está, senão inserido."""

    def obter_episodio(self, episodio_id: str) -> dict[str, Any] | None: ...

    def buscar(self, consulta: str, escopo: str | None, limite: int) -> list[dict[str, Any]]:
        """Busca lexical. Cada item traz episodio_id."""

    def buscar_ou(self, termos: list[str], escopo: str | None, limite: int) -> list[dict[str, Any]]:
        """Busca lexical com OU entre os termos (radical por prefixo), melhores primeiro."""

    def obter_episodios(self, ids: list[str]) -> dict[str, dict[str, Any]]: ...

    # Vetores: derivação do log, apagados junto com o episódio.
    def pendentes_vetor(self, modelo: str, limite: int) -> list[dict[str, Any]]: ...

    def salvar_vetores(self, modelo: str, itens: list[tuple[str, int, bytes]]) -> int: ...

    def vetores(self, modelo: str, desde_seq: int = 0) -> list[tuple[str, int, bytes]]: ...

    def assinatura_vetores(self, modelo: str) -> tuple[int, int]: ...

    def esquecer(self, episodio_ids: list[str], motivo: str, agora: str) -> int:
        """Atômico: grava tombstone de cada id, apaga os episódios, os vetores deles e os fatos
        que ficarem sem fonte. Devolve quantos episódios foram apagados."""

    def tem_tombstone(self, episodio_id: str) -> bool: ...

    # Correções: a versão nova vale; a antiga fica no log e não volta em busca, contagem, vetor nem grafo.
    def corrigir(self, antiga_id: str, nova: EpisodioNovo, em: str) -> bool: ...

    def desfazer_correcao(self, nova_id: str, agora: str) -> str | None: ...

    def versao_antiga(self, episodio_id: str) -> str | None: ...

    def raiz(self, episodio_id: str) -> str: ...

    def versao_que_vale(self, episodio_id: str) -> str: ...

    def versoes(self, episodio_ids: list[str]) -> list[str]: ...

    def correcoes(self) -> dict[str, str]: ...

    def listar_validos(self) -> list[dict[str, Any]]:
        """O que vale hoje, da mais nova para a mais velha (tela "O que a Alice sabe")."""

    def assinatura_log(self) -> tuple[int, int, int, str]: ...

    def contar_episodios(self) -> int: ...

    def inserir_fato(self, texto: str, episodio_ids: list[str]) -> str: ...

    def fato_existe(self, fato_id: str) -> bool: ...

    def fechar(self) -> None: ...


class EstadoDerivacao(Protocol):
    """O que um derivador (grafo, etapa 6) precisa do log. O RepositorioSQLite cumpre isto também."""

    def pendentes_derivacao(self, derivador: str, origens: list[str] | None = None) -> list[dict[str, Any]]: ...

    def marcar_derivada(
        self,
        derivador: str,
        *,
        janela_id: str,
        ref_motor: str,
        conversa: str,
        inicio: str,
        fim: str,
        caracteres: int,
        episodio_ids: list[str],
    ) -> None: ...

    def janelas_derivadas(self, derivador: str) -> list[dict[str, Any]]: ...

    def janelas_com_esquecidos(self, derivador: str) -> list[dict[str, Any]]: ...

    def episodios_por_ref(self, derivador: str, refs: list[str]) -> dict[str, list[str]]: ...

    def desmarcar_janela(self, derivador: str, janela_id: str) -> None: ...

    def limpar_derivacao(self, derivador: str) -> int: ...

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

    def gastos(self, uso: str, limite: int = 1000) -> list[dict[str, Any]]: ...

    def obter_episodios(self, ids: list[str]) -> dict[str, dict[str, Any]]: ...
