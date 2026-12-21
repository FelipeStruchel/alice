"""alice-assinaturas: as privadas vão só pela entrada do gh secret set, nunca para a tela."""

from __future__ import annotations

import base64
import subprocess

from alice.assinaturas import _chaves, criar


class GhFalso:
    def __init__(self, existentes: dict[str, list[str]] | None = None, logado: bool = True):
        self.existentes = existentes or {}
        self.logado = logado
        self.gravados: dict[tuple[str, str], str] = {}

    def __call__(self, argv, entrada=None):
        argv = list(argv)
        ok = lambda out="": subprocess.CompletedProcess(argv, 0, out, "")  # noqa: E731
        if argv[:3] == ["gh", "auth", "status"]:
            return ok() if self.logado else subprocess.CompletedProcess(argv, 1, "", "não logado")
        if argv[:3] == ["gh", "secret", "list"]:
            repo = argv[argv.index("--repo") + 1]
            import json

            return ok(json.dumps([{"name": n} for n in self.existentes.get(repo, [])]))
        if argv[:3] == ["gh", "secret", "set"]:
            self.gravados[(argv[argv.index("--repo") + 1], argv[3])] = entrada
            return ok()
        raise AssertionError(argv)


def test_grava_as_duas_privadas_e_mostra_so_as_publicas():
    gh, saida = GhFalso(), []
    assert criar("eu/alice", "eu/conectores", rodar=gh, escrever=saida.append) == 0
    assert set(gh.gravados) == {
        ("eu/alice", "ALICE_TELAS_CHAVE_PRIVADA"),
        ("eu/conectores", "ALICE_CATALOGO_CHAVE_PRIVADA"),
    }
    texto = "\n".join(saida)
    for privada in gh.gravados.values():
        assert len(base64.b64decode(privada)) == 32
        assert privada not in texto  # a privada nunca aparece
    assert "telas:" in texto and "catálogo das peças:" in texto


def test_segredo_que_ja_existe_fica_como_esta_sem_trocar():
    gh, saida = GhFalso({"eu/alice": ["ALICE_TELAS_CHAVE_PRIVADA"]}), []
    assert criar("eu/alice", "eu/conectores", rodar=gh, escrever=saida.append) == 0
    assert ("eu/alice", "ALICE_TELAS_CHAVE_PRIVADA") not in gh.gravados
    assert any("ficou como estava" in s for s in saida)
    gh2 = GhFalso({"eu/alice": ["ALICE_TELAS_CHAVE_PRIVADA"]})
    criar("eu/alice", "eu/conectores", trocar=True, rodar=gh2, escrever=lambda _s: None)
    assert ("eu/alice", "ALICE_TELAS_CHAVE_PRIVADA") in gh2.gravados


def test_sem_login_nao_cria_nada():
    gh, saida = GhFalso(logado=False), []
    assert criar("eu/alice", "eu/conectores", rodar=gh, escrever=saida.append) == 1
    assert gh.gravados == {} and "gh auth login" in saida[0]


def test_as_chaves_sao_as_do_formato_das_telas_e_do_catalogo():
    from alice.telas import _assinatura_confere, assinar
    from alice_pecas import catalogo

    telas, cat = _chaves("a", "b")
    priv, pub = telas.criar()
    assert _assinatura_confere(b"x", assinar(b"x", priv), [pub])
    priv2, pub2 = cat.criar()
    catalogo.conferir(b"y", catalogo.assinar(b"y", priv2), [pub2])


def test_conferir_telas_diz_se_o_segredo_e_o_par_da_chave_sem_mostrar_o_segredo():
    from alice.assinaturas import conferir_telas
    from alice.telas import chave_nova

    priv, pub = chave_nova()
    saida: list[str] = []
    assert conferir_telas(priv, [pub], saida.append) == 0
    assert assinaturas_sem(priv, saida)
    assert conferir_telas("", [pub], saida.append) == 1
    assert conferir_telas("não é chave", [pub], saida.append) == 1
    assert conferir_telas(chave_nova()[0], [pub], saida.append) == 1
    assert assinaturas_sem(priv, saida)


def assinaturas_sem(segredo: str, linhas: list[str]) -> bool:
    return all(segredo not in linha for linha in linhas)
