"""Derivador com um motor de mentira em memória (sem graphiti-core, sem banco de grafo)."""

import asyncio
from datetime import UTC, datetime, timedelta

import pytest

from alice.grafo.custo import CustoExcedido, Limites, Preco, TravaCusto
from alice.grafo.derivador import Derivador, FatoGrafo, LacoAsync
from alice.memoria import Memoria
from alice.sqlite_repo import RepositorioSQLite

T = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)


class MotorMemoria:
    nome = "teste"

    def __init__(self, trava=None, falhar_em=None):
        self.episodios: dict[str, str] = {}  # ref -> texto
        self.ordem: list[str] = []
        self.trava, self.falhar_em = trava, falhar_em
        self.tokens = (0, 0)
        self.removidos: list[str] = []

    async def preparar(self):
        pass

    async def ingerir(self, janela):
        if self.trava is not None:
            r = self.trava.reservar(1000, 100)
            self.trava.concluir(r, tokens_saida=100, esquema_ok=True)
            self.tokens = (self.tokens[0] + 1200, self.tokens[1] + 90)
        if self.falhar_em and self.falhar_em in janela.texto:
            self.episodios["ref-" + janela.id] = "metade"  # sobra de uma tentativa que quebrou
            raise RuntimeError("motor caiu")
        ref = "ref-" + janela.id
        self.episodios[ref] = janela.texto
        self.ordem.append(janela.texto)
        return ref

    async def remover(self, ref):
        self.removidos.append(ref)
        return self.episodios.pop(ref, None) is not None

    async def remover_janela(self, janela_id):
        return int(await self.remover("ref-" + janela_id))

    async def buscar(self, consulta, limite):
        return [
            FatoGrafo(fato=t, relacao="R", valido_em=T, invalido_em=None, criado_em=T, expirado_em=None, refs_motor=[r])
            for r, t in self.episodios.items()
            if consulta in t
        ][:limite]

    async def limpar(self):
        self.episodios.clear()

    def uso_real(self):
        return self.tokens

    async def fechar(self):
        pass


@pytest.fixture
def mem(tmp_path):
    repo = RepositorioSQLite(tmp_path / "m.db")
    yield Memoria(repo)
    repo.fechar()


def reg(mem, texto, minutos, origem="conversa"):
    return mem.registrar(
        texto, origem=origem, escopo="pessoal", autor="felipe", ocorreu_em=T + timedelta(minutes=minutos)
    )


def rodar(coro):
    return asyncio.run(coro)


def test_deriva_em_ordem_e_nao_refaz(mem):
    reg(mem, "depois", 200)
    reg(mem, "antes um", 0)
    reg(mem, "antes dois", 5)
    motor = MotorMemoria()
    d = Derivador(mem.repo, motor)
    rel = rodar(d.derivar(fechar_abertas=True))
    assert (rel.janelas, rel.episodios, rel.aguardando) == (2, 3, 0)
    assert [t.split(": ", 1)[1].splitlines()[0] for t in motor.ordem] == ["antes um", "depois"]
    rel2 = rodar(d.derivar(fechar_abertas=True))
    assert rel2.janelas == 0 and len(motor.episodios) == 2


def test_janela_aberta_fica_para_depois(mem):
    reg(mem, "agora mesmo", 0)
    d = Derivador(mem.repo, MotorMemoria())
    rel = rodar(d.derivar(agora=T + timedelta(minutes=5)))
    assert (rel.janelas, rel.aguardando) == (0, 1)
    rel = rodar(d.derivar(agora=T + timedelta(hours=2)))
    assert rel.janelas == 1


def test_esquecer_tira_a_janela_e_refaz_com_o_que_sobrou(mem):
    a = reg(mem, "dentista na Rua das Acácias", 0)
    reg(mem, "Thor tomou vacina", 5)
    motor = MotorMemoria()
    d = Derivador(mem.repo, motor)
    avisados = []
    mem.ao_esquecer.append(avisados.append)
    rodar(d.derivar(fechar_abertas=True))
    assert any("Acácias" in t for t in motor.episodios.values())
    res = mem.esquecer([a.id])
    assert res["derivacoes"] == "em dia" and avisados == [[a.id]]
    rel = rodar(d.derivar(fechar_abertas=True))
    assert rel.removidas == 1 and rel.janelas == 1
    assert not any("Acácias" in t for t in motor.episodios.values())
    assert any("Thor" in t for t in motor.episodios.values())


def test_aviso_de_esquecer_que_falha_fica_pendente(mem):
    a = reg(mem, "segredo de família", 0)

    def quebra(_ids):
        raise RuntimeError("neo4j fora")

    mem.ao_esquecer.append(quebra)
    res = mem.esquecer([a.id])
    assert res["apagados"] == 1 and res["derivacoes"].startswith("pendente")


def test_busca_aponta_para_o_log_e_esconde_fonte_esquecida(mem):
    a = reg(mem, "Bruno trabalha na Moeda Azul", 0)
    motor = MotorMemoria()
    d = Derivador(mem.repo, motor)
    rodar(d.derivar(fechar_abertas=True))
    fatos = rodar(d.buscar("Bruno"))
    assert fatos and fatos[0].episodio_ids == [a.id]
    mem.repo.esquecer([a.id], "", "2026-12-19T00:00:00+00:00")  # esqueceu, mas o grafo ainda não sabe
    assert rodar(d.buscar("Bruno")) == []


def test_trava_para_e_limpa_a_janela_pela_metade(mem):
    for i in range(4):
        reg(mem, f"assunto {i}", i * 100)
    trava = TravaCusto(Preco(1.0, 1.0), "m", Limites(usd_execucao=0.0025, usd_dia=1), livro=mem.repo)
    motor = MotorMemoria(trava)
    d = Derivador(mem.repo, motor, trava)
    rel = rodar(d.derivar(fechar_abertas=True))
    assert rel.parou_por and "trava de custo" in rel.parou_por
    assert rel.janelas == 2 and rel.aguardando == 2
    assert len(motor.episodios) == 2
    gastos = mem.repo.gastos("grafo-extracao")
    assert len(gastos) == 2 and all(g["estimado"] == 0 for g in gastos)  # acertado pelo real
    assert rel.gasto_usd == pytest.approx(sum(g["usd"] for g in gastos))


def test_erro_do_motor_para_sem_pular_a_ordem(mem):
    reg(mem, "primeiro", 0)
    reg(mem, "quebra aqui", 100)
    reg(mem, "terceiro", 200)
    motor = MotorMemoria(falhar_em="quebra")
    d = Derivador(mem.repo, motor)
    rel = rodar(d.derivar(fechar_abertas=True))
    assert rel.janelas == 1 and "motor caiu" in rel.parou_por
    assert len(motor.episodios) == 1  # a sobra da janela que quebrou foi tirada
    motor.falhar_em = None
    assert rodar(d.derivar(fechar_abertas=True)).janelas == 2


def test_reconstruir_apaga_e_refaz(mem):
    reg(mem, "um", 0)
    reg(mem, "dois", 100)
    motor = MotorMemoria()
    d = Derivador(mem.repo, motor)
    rodar(d.derivar(fechar_abertas=True))
    motor.episodios["lixo"] = "sobra antiga"
    rel = rodar(d.reconstruir())
    assert rel.janelas == 2 and "lixo" not in motor.episodios


def test_estimar_aprende_com_o_livro(mem):
    for i in range(4):
        reg(mem, "x" * 100, i * 100)
    trava = TravaCusto(Preco(1.0, 1.0), "m", livro=mem.repo)
    d = Derivador(mem.repo, MotorMemoria(trava), trava)
    assert d.estimar(Preco(1.0, 1.0)).fonte_multiplicador == "spike da Ariadne"
    rodar(d.derivar(fechar_abertas=True, max_janelas=3))
    e = d.estimar(Preco(1.0, 1.0))
    assert e.janelas == 1 and "livro" in e.fonte_multiplicador


def test_origens_filtram_o_que_vai_ao_grafo(mem):
    reg(mem, "conversa normal", 0)
    reg(mem, "saída de ferramenta", 5, origem="ferramenta")
    motor = MotorMemoria()
    d = Derivador(mem.repo, motor, origens=["conversa"])
    rodar(d.derivar(fechar_abertas=True))
    assert len(motor.episodios) == 1 and "conversa normal" in next(iter(motor.episodios.values()))


def test_laco_async_roda_e_fecha():
    laco = LacoAsync()

    async def dobro(x):
        return x * 2

    assert laco.rodar(dobro(21)) == 42
    laco.fechar()


def test_custo_excedido_e_runtime_error():
    assert issubclass(CustoExcedido, RuntimeError)


def test_estimativa_nao_mistura_modelos_e_reconstrucao_conta_tudo(mem):
    for i in range(4):
        reg(mem, "x" * 100, i * 100)
    trava = TravaCusto(Preco(0.0, 0.0), "falso", livro=mem.repo)
    d = Derivador(mem.repo, MotorMemoria(trava), trava)
    rodar(d.derivar(fechar_abertas=True))
    assert d.estimar(Preco(1.0, 1.0)).janelas == 0
    e = d.estimar(Preco(1.0, 1.0), todas=True, modelo="pago")
    assert e.janelas == 4 and e.fonte_multiplicador == "spike da Ariadne" and e.usd > 0


def test_fato_sem_data_herda_a_data_da_fonte_no_log(mem):
    a = reg(mem, "Internet da Fibrax com 600 mega", 0)
    motor = MotorMemoria()
    d = Derivador(mem.repo, motor)
    rodar(d.derivar(fechar_abertas=True))
    original = motor.buscar

    async def sem_data(consulta, limite):
        fatos = await original(consulta, limite)
        for f in fatos:
            f.valido_em = None
        return fatos

    motor.buscar = sem_data
    f = rodar(d.buscar("Fibrax"))[0]
    assert f.valido_em == datetime.fromisoformat(mem.repo.obter_episodio(a.id)["ocorreu_em"])
    assert f.inicio_pela_fonte


def test_reconstruir_conta_o_andamento(mem, tmp_path):
    from alice.grafo.cli import _progresso

    reg(mem, "um", 0)
    reg(mem, "dois", 2)
    reg(mem, "tres", 100)
    d = Derivador(mem.repo, MotorMemoria())
    vistos: list[tuple[int, int]] = []
    rodar(d.reconstruir(ao_avancar=lambda rel, total: vistos.append((rel.episodios, total))))
    assert vistos == [(0, 3), (2, 3), (3, 3)]

    arq = tmp_path / "progresso.json"
    gravar = _progresso(arq)
    rel = rodar(d.reconstruir(ao_avancar=gravar))
    gravar(rel, None, fim=True)
    import json

    assert json.loads(arq.read_text()) == {"total": 3, "feitas": 3, "gasto_usd": 0.0, "fim": True, "parou_por": None}
