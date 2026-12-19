from datetime import datetime, timezone

import pytest

from alice.memoria import Memoria
from alice.sqlite_repo import RepositorioSQLite

T = datetime(2026, 12, 18, 10, 0, tzinfo=timezone.utc)


@pytest.fixture
def mem(tmp_path):
    repo = RepositorioSQLite(tmp_path / "m.db")
    yield Memoria(repo)
    repo.fechar()


def reg(mem, texto, **kw):
    kw.setdefault("origem", "teste")
    kw.setdefault("escopo", "pessoal")
    kw.setdefault("autor", "felipe")
    kw.setdefault("ocorreu_em", T)
    return mem.registrar(texto, **kw)


def test_modo_wal_e_fts5(tmp_path):
    repo = RepositorioSQLite(tmp_path / "m.db")
    assert repo.pragma("journal_mode") == "wal"
    assert repo.tabelas() >= {"episodio", "tombstone", "fato", "entidade", "regra"}
    repo.fechar()


def test_reingerir_nao_duplica(mem):
    a = reg(mem, "Marcar dentista na terça")
    b = reg(mem, "Marcar dentista na terça")
    assert a.id == b.id
    assert a.novo is True and b.novo is False
    assert mem.repo.contar_episodios() == 1
    assert len(mem.recall("dentista")) == 1


def test_registra_so_texto_redigido(mem, tmp_path):
    segredo = "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"
    r = reg(mem, f"token do github {segredo} guardado")
    assert segredo not in mem.ver_fonte(r.id)["texto"]
    assert r.redacoes >= 1
    mem.repo.fechar()
    bruto = b"".join(p.read_bytes() for p in tmp_path.glob("m.db*"))
    assert segredo.encode() not in bruto


def test_reingerir_segredo_igual_nao_duplica(mem):
    t = "senha do wifi é Tr0ub4dor&3"
    assert reg(mem, t).id == reg(mem, t).id
    assert mem.repo.contar_episodios() == 1


def test_recall_lexical(mem):
    reg(mem, "Comprar leite e pão", ocorreu_em=T)
    reg(mem, "Reunião com a Ana sobre o orçamento da reforma", ocorreu_em=T.replace(hour=11))
    achados = mem.recall("orçamento reforma")
    assert [a["texto"] for a in achados] == ["Reunião com a Ana sobre o orçamento da reforma"]
    assert achados[0]["episodio_id"]
    assert mem.recall("orcamento")  # sem acento também acha
    assert mem.recall("") == []
    assert mem.recall('"') == []  # entrada hostil à sintaxe FTS não quebra
    assert mem.recall("a OR (") == []  # operadores viram termos, nada quebra


def test_recall_filtra_escopo(mem):
    reg(mem, "plano secreto de viagem", escopo="pessoal")
    reg(mem, "plano do projeto X", escopo="trabalho", ocorreu_em=T.replace(hour=12))
    assert len(mem.recall("plano")) == 2
    assert [a["escopo"] for a in mem.recall("plano", escopo="trabalho")] == ["trabalho"]


def test_ver_fonte(mem):
    r = reg(mem, "oi", ref_externa="wa-1", autor="ana")
    f = mem.ver_fonte(r.id)
    assert f["autor"] == "ana" and f["origem"] == "teste" and f["escopo"] == "pessoal"
    assert f["ocorreu_em"].startswith("2026-12-18T10:00")
    assert f["ingerido_em"]
    assert mem.ver_fonte("ep_nao_existe") is None


def test_esquecer_apaga_e_impede_reingestao(mem):
    r = reg(mem, "segredo de família que não quero guardar")
    assert mem.recall("família")
    res = mem.esquecer([r.id], motivo="pedido do Felipe")
    assert res["apagados"] == 1
    assert mem.ver_fonte(r.id) is None
    assert mem.recall("família") == []
    assert mem.repo.contar_episodios() == 0
    # reingestão do mesmo conteúdo é bloqueada
    de_novo = reg(mem, "segredo de família que não quero guardar")
    assert de_novo.id == r.id
    assert de_novo.novo is False and de_novo.bloqueado is True
    assert mem.repo.contar_episodios() == 0
    assert mem.recall("família") == []


def test_esquecer_idempotente_e_antes_de_existir(mem):
    r = reg(mem, "x")
    assert mem.esquecer([r.id])["apagados"] == 1
    assert mem.esquecer([r.id])["apagados"] == 0
    # tombstone vale mesmo para id que nunca foi gravado
    mem.esquecer(["ep_futuro"])
    assert mem.repo.tem_tombstone("ep_futuro")


def test_esquecer_remove_do_fts_de_verdade(tmp_path):
    repo = RepositorioSQLite(tmp_path / "m.db")
    m = Memoria(repo)
    r = reg(m, "palavraunicaxyz")
    m.esquecer([r.id])
    repo.fechar()
    bruto = b"".join(p.read_bytes() for p in tmp_path.glob("m.db*"))
    assert b"palavraunicaxyz" not in bruto


def test_esquecer_fato_sem_fonte_restante(mem):
    a = reg(mem, "Ana mora em Curitiba")
    b = reg(mem, "Ana confirmou: Curitiba", ocorreu_em=T.replace(hour=12))
    fid = mem.repo.inserir_fato("Ana mora em Curitiba", [a.id, b.id])
    mem.esquecer([a.id])
    assert mem.repo.fato_existe(fid)  # ainda tem a fonte b
    mem.esquecer([b.id])
    assert not mem.repo.fato_existe(fid)  # órfão some junto
