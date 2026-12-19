import asyncio
import json

import pytest

from alice.mcp_server import criar_servidor


def chama(srv, nome, args):
    res = asyncio.run(srv.call_tool(nome, args))
    assert not res.is_error, res
    sc = res.structured_content
    # dict vem direto; lista e None vêm embrulhados em {"result": ...}
    return sc["result"] if set(sc) == {"result"} else sc


def test_ferramentas_expostas(tmp_path):
    srv = criar_servidor(tmp_path / "m.db")
    nomes = {t.name for t in asyncio.run(srv.list_tools())}
    assert {"registrar", "recall", "ver_fonte", "esquecer"} <= nomes


def test_fluxo_completo_via_mcp(tmp_path):
    srv = criar_servidor(tmp_path / "m.db")
    a = chama(srv, "registrar", {"texto": "ideia: app de receitas", "origem": "app", "escopo": "pessoal"})
    b = chama(
        srv,
        "registrar",
        {"texto": "ideia: app de receitas", "origem": "app", "escopo": "pessoal", "ocorreu_em": a["ocorreu_em"]},
    )
    assert a["id"] == b["id"] and b["novo"] is False
    achados = chama(srv, "recall", {"consulta": "receitas"})
    assert len(achados) == 1 and achados[0]["episodio_id"] == a["id"]
    assert chama(srv, "ver_fonte", {"episodio_id": a["id"]})["origem"] == "app"
    assert chama(srv, "esquecer", {"episodio_ids": [a["id"]]})["apagados"] == 1
    assert chama(srv, "recall", {"consulta": "receitas"}) == []
    c = chama(
        srv,
        "registrar",
        {"texto": "ideia: app de receitas", "origem": "app", "escopo": "pessoal", "ocorreu_em": a["ocorreu_em"]},
    )
    assert c["bloqueado"] is True
