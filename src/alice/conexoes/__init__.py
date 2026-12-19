"""Conexões com serviços de fora (login OAuth e tokens no cofre), peça genérica do gateway de conectores.

Um conector declara no manifesto o provedor e os escopos (``_meta…alice.login``); o núcleo faz o login
(escolher a conta e aceitar), guarda o refresh token no cofre (item ``conexao:<id>``) e entrega ao
conector só um access token de vida curta. A mesma peça serve Agenda, Contatos, Gmail e Drive na mesma
conta Google: o cliente OAuth é um só por provedor, e cada conector tem a sua conexão com os seus escopos
(o Google não soma escopos depois num app de computador).

Ver ``docs/conectores.md``.
"""

from .erros import AcessoRecusado, ConexaoFalhou, ErroConexao, NaoConectado, NaoConfigurado
from .guarda import Guarda, GuardaCofre, GuardaMemoria
from .loja import Conexoes, EstadoConexao, pasta_alice
from .oauth import ClienteOAuth, FluxoConexao, Resultado, ler_json_do_google
from .provedores import PROVEDORES, Provedor

__all__ = [
    "PROVEDORES",
    "AcessoRecusado",
    "ClienteOAuth",
    "ConexaoFalhou",
    "Conexoes",
    "ErroConexao",
    "EstadoConexao",
    "FluxoConexao",
    "Guarda",
    "GuardaCofre",
    "GuardaMemoria",
    "NaoConectado",
    "NaoConfigurado",
    "Provedor",
    "Resultado",
    "ler_json_do_google",
    "pasta_alice",
]
