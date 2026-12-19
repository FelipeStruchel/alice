"""Erros das conexões. ``codigo`` é o que a tela e o modelo recebem."""

from __future__ import annotations


class ErroConexao(RuntimeError):
    codigo = "erro"


class NaoConfigurado(ErroConexao):
    """O cliente OAuth do provedor ainda não foi registrado pelo dono da Alice."""

    codigo = "nao_configurado"


class NaoConectado(ErroConexao):
    codigo = "nao_conectado"


class AcessoRecusado(ErroConexao):
    """O serviço não aceita mais o acesso (removido pela pessoa, senha trocada, token vencido)."""

    codigo = "precisa_conectar_de_novo"


class ConexaoFalhou(ErroConexao):
    codigo = "conexao_falhou"
