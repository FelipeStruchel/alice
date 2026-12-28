"""O grafo pronto para usar a partir de código síncrono (núcleo, API, CLI) e a configuração por ambiente.

  ALICE_GRAFO                 neo4j | falkordb | off   (padrão: off; o núcleo só liga o grafo se pedido)
  ALICE_NEO4J_URI             padrão bolt://127.0.0.1:7687
  ALICE_NEO4J_USUARIO         padrão neo4j
  ALICE_NEO4J_SENHA_ARQUIVO   arquivo modo 600 com a senha (ou ALICE_NEO4J_SENHA, menos seguro)
  ALICE_FALKORDB_HOST / ALICE_FALKORDB_PORTA   para o FalkorDB (usado nos testes locais)
  ALICE_GRAFO_ORIGENS         origens do log que vão ao grafo, separadas por vírgula (padrão: todas)
mais as do modelo de extração (`provedores`) e da trava (`custo`): ALICE_GRAFO_LIMITE_USD,
ALICE_GRAFO_LIMITE_DIA_USD, ALICE_GRAFO_LIMITE_MES_USD, ALICE_GRAFO_MAX_CHAMADAS.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from datetime import datetime
from typing import Any

from alice_sistema import arquivos

from ..sqlite_repo import RepositorioSQLite
from ..vetorial import ServicoVetorial
from .custo import Estimativa, Limites, Preco, TravaCusto, preco_do_modelo
from .derivador import Derivador, FatoGrafo, LacoAsync, Relatorio

TIMEOUT_BUSCA = 20.0
TIMEOUT_ESQUECER = 120.0


class ErroConfig(RuntimeError):
    pass


def _senha(env: Mapping[str, str]) -> str:
    arq = (env.get("ALICE_NEO4J_SENHA_ARQUIVO") or "").strip()
    if arq:
        caminho = os.path.expanduser(arq)
        try:
            return arquivos.ler_privado(caminho, nome="arquivo de senha do Neo4j").strip()
        except arquivos.ArquivoAberto as e:
            raise ErroConfig(str(e)) from None
        except OSError:
            raise ErroConfig("arquivo de senha do Neo4j não encontrado (ALICE_NEO4J_SENHA_ARQUIVO)") from None
    senha = (env.get("ALICE_NEO4J_SENHA") or "").strip()
    if not senha:
        raise ErroConfig("falta a senha do Neo4j: ALICE_NEO4J_SENHA_ARQUIVO (modo 600) ou ALICE_NEO4J_SENHA")
    return senha


def criar_driver(env: Mapping[str, str] | None = None, *, grupo: str = "alice") -> Any:
    env = os.environ if env is None else env
    banco = (env.get("ALICE_GRAFO") or "neo4j").strip().lower()
    if banco == "falkordb":
        from graphiti_core.driver.falkordb_driver import FalkorDriver

        return FalkorDriver(
            host=env.get("ALICE_FALKORDB_HOST", "localhost"),
            port=int(env.get("ALICE_FALKORDB_PORTA", "6379")),
            database=grupo,  # no FalkorDB cada grupo é um grafo; as consultas diretas vão para este
        )
    if banco != "neo4j":
        raise ErroConfig(f"ALICE_GRAFO={banco!r}: use neo4j, falkordb ou off")
    from graphiti_core.driver.neo4j_driver import Neo4jDriver

    return Neo4jDriver(
        env.get("ALICE_NEO4J_URI", "bolt://127.0.0.1:7687"), env.get("ALICE_NEO4J_USUARIO", "neo4j"), _senha(env)
    )


def ligado(env: Mapping[str, str] | None = None) -> bool:
    env = os.environ if env is None else env
    return (env.get("ALICE_GRAFO") or "off").strip().lower() not in ("", "off", "0", "nao", "não")


class GrafoAlice:
    """Derivador + motor Graphiti num laço próprio. Use `fechar()` no fim."""

    def __init__(
        self,
        repo: RepositorioSQLite,
        servico: ServicoVetorial,
        *,
        provedor: str | None = None,
        modelo: str | None = None,
        limites: Limites | None = None,
        env: Mapping[str, str] | None = None,
        grupo: str = "alice",
        cliente: Any = None,
        driver: Any = None,
    ):
        from .motor_graphiti import ClienteComTrava, MotorGraphiti
        from .provedores import criar_cliente

        env = os.environ if env is None else env
        self.repo = repo
        if cliente is None:
            cliente, self.provedor, self.modelo = criar_cliente(provedor, modelo, env)
        else:
            self.provedor, self.modelo = None, modelo or "falso"
        self.preco: Preco = preco_do_modelo(self.modelo, env)
        self.trava = TravaCusto(self.preco, self.modelo, limites or Limites.do_ambiente(env), livro=repo)
        origens = [o.strip() for o in (env.get("ALICE_GRAFO_ORIGENS") or "").split(",") if o.strip()] or None
        self.laco = LacoAsync()

        async def montar() -> Derivador:
            drv = driver if driver is not None else criar_driver(env, grupo=grupo)
            motor = MotorGraphiti(drv, ClienteComTrava(cliente, self.trava), servico, modelo=self.modelo, grupo=grupo)
            return Derivador(repo, motor, self.trava, origens=origens)

        self.derivador: Derivador = self.laco.rodar(montar())

    @property
    def gasta_dinheiro(self) -> bool:
        return self.preco.entrada > 0 or self.preco.saida > 0

    def estimar(self, *, fechar_abertas: bool = True, todas: bool = False) -> Estimativa:
        return self.derivador.estimar(self.preco, fechar_abertas=fechar_abertas, todas=todas, modelo=self.modelo)

    def derivar(
        self,
        *,
        fechar_abertas: bool = False,
        max_janelas: int | None = None,
        agora: datetime | None = None,
        ao_avancar: Any = None,
    ) -> Relatorio:
        return self.laco.rodar(
            self.derivador.derivar(
                fechar_abertas=fechar_abertas, max_janelas=max_janelas, agora=agora, ao_avancar=ao_avancar
            )
        )

    def reconstruir(self, *, max_janelas: int | None = None, ao_avancar: Any = None) -> Relatorio:
        return self.laco.rodar(self.derivador.reconstruir(max_janelas=max_janelas, ao_avancar=ao_avancar))

    def buscar(self, consulta: str, limite: int = 8) -> list[FatoGrafo]:
        return self.laco.rodar(self.derivador.buscar(consulta, limite), timeout=TIMEOUT_BUSCA)

    def esquecer_agora(self, _ids: list[str] | None = None) -> int:
        """Propaga ao grafo o que já foi esquecido no log (chamado logo depois do esquecer)."""

        async def tirar() -> int:
            await self.derivador.motor.preparar()
            return await self.derivador.esquecer_pendentes()

        return self.laco.rodar(tirar(), timeout=TIMEOUT_ESQUECER)

    def contar(self) -> dict[str, int]:
        return self.laco.rodar(self.derivador.motor.contar())  # type: ignore[attr-defined]

    def limpar(self) -> None:
        async def tudo() -> None:
            await self.derivador.motor.preparar()
            await self.derivador.motor.limpar()

        self.laco.rodar(tudo())
        self.repo.limpar_derivacao(self.derivador.nome)

    def fechar(self) -> None:
        try:
            self.laco.rodar(self.derivador.motor.fechar(), timeout=10)
        finally:
            self.laco.fechar()
