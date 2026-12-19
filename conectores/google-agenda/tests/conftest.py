"""Conector com o Google falso do núcleo e o cofre em memória: nenhum teste fala com a API real."""

from __future__ import annotations

import pytest

from alice.conexoes import ClienteOAuth, Conexoes, GuardaMemoria
from alice.conexoes.falso import GoogleFalso
from alice.conexoes.loja import EstadoConexao
from alice_google_agenda.extras import Extras


@pytest.fixture
def google() -> GoogleFalso:
    return GoogleFalso()


@pytest.fixture
def conexoes(tmp_path, google):
    c = Conexoes(tmp_path, guarda=GuardaMemoria(), http=google.cliente())
    c.registrar_cliente("google", ClienteOAuth("cid.apps", "seg"))
    return c


def conectar(conexoes: Conexoes, google: GoogleFalso) -> None:
    """Deixa a agenda conectada sem passar pelo navegador."""
    conexoes.guarda.gravar("conexao:google-agenda", google.refresh_valido, "")
    conexoes._salvar_estado(
        "google-agenda", EstadoConexao("google", "dono@exemplo.com", [], "2026-12-19T15:00:00+00:00")
    )


@pytest.fixture
def x(tmp_path, conexoes, google):
    conectar(conexoes, google)
    e = Extras(tmp_path, conexoes)
    yield e
    e.fechar()
