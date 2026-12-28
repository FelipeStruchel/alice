"""Reconstruir o grafo pela porta de controle (Ajustes > Modo avançado), com processos de mentira."""

import json
import threading
from datetime import UTC, datetime

import pytest

from alice_lancador.grafo_controle import Reconstrucao, motivo_de
from alice_lancador.pecas_controle import AcaoInvalida

AMB = {"ALICE_GRAFO": "neo4j", "ALICE_GRAFO_LIMITE_MES_USD": "5.00", "ALICE_GRAFO_LIMITE_DIA_USD": "1.00"}


class Processo:
    def __init__(self, argv, fim):
        self.argv, self._fim, self.codigo, self.terminado = argv, fim, None, False

    def poll(self):
        return self.codigo

    def wait(self, timeout=None):
        self._fim.wait(timeout or 5)
        if self.codigo is None:
            self.codigo = -15 if self.terminado else 0
        return self.codigo

    def terminate(self):
        self.terminado = True
        self._fim.set()

    def kill(self):
        self.terminate()


class Fabrica:
    """Cada chamada é um processo que escreve o andamento quando `terminar` manda."""

    def __init__(self, rec_dir):
        self.feitos: list[Processo] = []
        self.dir = rec_dir

    def __call__(self, argv, **kw):
        p = Processo(argv, threading.Event())
        p.env = kw["env"]
        self.feitos.append(p)
        return p

    def andar(self, total, feitas, gasto=0.0, *, fim=False, parou_por=None):
        arq = self.dir / "run" / "grafo-progresso.json"
        arq.write_text(
            json.dumps({"total": total, "feitas": feitas, "gasto_usd": gasto, "fim": fim, "parou_por": parou_por})
        )

    def terminar(self, rec):
        p = self.feitos[-1]
        p._fim.set()
        for _ in range(200):
            if not rec.rodando() and rec._proc is None:
                break
            threading.Event().wait(0.01)


@pytest.fixture
def rec(tmp_path):
    f = Fabrica(tmp_path)
    estado = {"amb": ("py", dict(AMB))}
    r = Reconstrucao(tmp_path, lambda: estado["amb"], popen=f)
    r.fabrica, r.estado_amb = f, estado
    return r


def test_motivos():
    assert motivo_de("trava de custo: limite de US$ 5.00 no mês (já gasto ~US$ 5.0)") == "limite_mes"
    assert motivo_de("trava de custo: limite de US$ 1.00 em 24 horas (já gasto ~US$ 1)") == "limite_dia"
    assert motivo_de("erro do motor na janela x: RuntimeError") == "erro"


def test_reconstroi_ate_o_fim(rec):
    rec.comecar()
    argv = rec.fabrica.feitos[0].argv
    assert argv[:4] == ["py", "-m", "alice.grafo.cli", "reconstruir"] and "--sim-gastar" in argv
    env = rec.fabrica.feitos[0].env
    assert env["ALICE_GRAFO_LIMITE_USD"] == "5.00" and int(env["ALICE_GRAFO_MAX_CHAMADAS"]) >= 100000
    rec.fabrica.andar(3900, 1240, 0.07)
    d = rec.dados()
    assert (d["fase"], d["feitas"], d["total"], d["gasto_usd"]) == ("andando", 1240, 3900, 0.07)
    with pytest.raises(AcaoInvalida):
        rec.comecar()
    rec.fabrica.andar(3900, 3900, 0.20, fim=True)
    rec.fabrica.terminar(rec)
    d = rec.dados()
    assert (d["fase"], d["feitas"], d["gasto_usd"], d["motivo"]) == ("pronta", 3900, 0.2, None) and d["fim"]


def test_parar_pela_tela(rec):
    rec.comecar()
    rec.fabrica.andar(3900, 1240, 0.07)
    d = rec.parar()
    assert (d["fase"], d["motivo"], d["feitas"]) == ("parou", "voce", 1240)
    assert rec.fabrica.feitos[0].terminado


def test_limite_do_mes_continua_ao_subir_o_limite_sem_apagar(rec):
    rec.comecar()
    rec.fabrica.andar(3900, 1240, 4.9, fim=True, parou_por="trava de custo: limite de US$ 5.00 no mês (x)")
    rec.fabrica.terminar(rec)
    d = rec.dados()
    assert (d["fase"], d["motivo"], d["mes"]) == ("parou", "limite_mes", datetime.now(UTC).astimezone().month)
    rec.vigiar_continuacao()
    assert len(rec.fabrica.feitos) == 1  # mesmo mês, mesmo limite: espera
    rec.estado_amb["amb"] = ("py", {**AMB, "ALICE_GRAFO_LIMITE_MES_USD": "8.00"})
    rec.vigiar_continuacao()
    p = rec.fabrica.feitos[-1]
    assert p.argv[3] == "derivar" and "--fechar-abertas" in p.argv
    rec.fabrica.andar(2660, 100, 0.01)
    d = rec.dados()
    assert (d["fase"], d["feitas"], d["total"], d["gasto_usd"]) == ("andando", 1340, 3900, 4.91)


def test_limite_de_24_horas_tenta_a_cada_hora(rec):
    agora = [10000.0]
    rec._relogio = lambda: agora[0]
    rec.comecar()
    rec.fabrica.andar(100, 10, 1.0, fim=True, parou_por="trava de custo: limite de US$ 1.00 em 24 horas (x)")
    rec.fabrica.terminar(rec)
    rec.vigiar_continuacao()
    assert len(rec.fabrica.feitos) == 2
    rec.fabrica.andar(90, 0, 0.0, fim=True, parou_por="trava de custo: limite de US$ 1.00 em 24 horas (x)")
    rec.fabrica.terminar(rec)
    agora[0] += 600
    rec.vigiar_continuacao()
    assert len(rec.fabrica.feitos) == 2  # tentou há 10 minutos
    agora[0] += 3600
    rec.vigiar_continuacao()
    assert len(rec.fabrica.feitos) == 3


def test_erro_e_fechar_no_meio(rec):
    rec.comecar()
    rec.fabrica.andar(3900, 1240, 0.07, fim=True, parou_por="erro do motor na janela j: RuntimeError: caiu")
    rec.fabrica.terminar(rec)
    assert (rec.dados()["fase"], rec.dados()["motivo"]) == ("parou", "erro")
    rec.vigiar_continuacao()
    assert len(rec.fabrica.feitos) == 1  # erro espera o Continuar
    rec.continuar()
    rec.fabrica.andar(2660, 60, 0.01)
    rec.encerrar()  # o app fechou no meio: o estado fica "andando"
    assert rec.dados()["fase"] == "andando"
    rec.vigiar_continuacao()  # a Alice ligou de novo
    assert rec.fabrica.feitos[-1].argv[3] == "derivar" and rec.dados()["feitas"] == 1300


def test_sem_alice_ou_grafo(rec):
    rec.estado_amb["amb"] = None
    assert rec.dados()["pode"] is False
    assert rec.estimativa() == {"erro": "desligado"}
    with pytest.raises(AcaoInvalida):
        rec.comecar()


def test_estimativa_guardada(rec):
    chamadas = []

    class R:
        returncode, stdout = 0, 'estimativa...\n{"lembrancas": 3900, "usd": 0.21, "minutos": 20}\n'

    rec._rodar = lambda argv, **kw: chamadas.append(argv) or R()
    assert rec.estimativa()["lembrancas"] == 3900
    rec.estimativa()
    assert len(chamadas) == 1 and chamadas[0][3:] == ["estimar", "--todas", "--json"]
    R.returncode = 1
    assert rec.estimativa(de_novo=True) == {"erro": "banco"}
