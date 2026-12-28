"""Testar a conexão com um banco de grafo que já existe: um servidor Bolt de mentira, no protocolo de verdade."""

import socket
import struct
import threading

import pytest

from alice_lancador import banco_grafo as bg


def _empacotar(v):
    return bg._empacotar(v)


class Neo4jFalso:
    """Responde ao aperto de mão, HELLO/LOGON, RUN e PULL como um Neo4j."""

    def __init__(self, *, versao_bolt=(5, 4), servidor="Neo4j/5.26.0", senha="certa", nos=12480):
        self.versao_bolt, self.servidor, self.senha, self.nos = versao_bolt, servidor, senha, nos
        self.s = socket.socket()
        self.s.bind(("127.0.0.1", 0))
        self.s.listen(4)
        self.porta = self.s.getsockname()[1]
        self.vistos: list[int] = []
        threading.Thread(target=self._aceitar, daemon=True).start()

    @property
    def endereco(self):
        return f"bolt://127.0.0.1:{self.porta}"

    def _aceitar(self):
        while True:
            try:
                c, _ = self.s.accept()
            except OSError:
                return
            threading.Thread(target=self._atender, args=(c,), daemon=True).start()

    @staticmethod
    def _ler(c, n):
        b = b""
        while len(b) < n:
            p = c.recv(n - len(b))
            if not p:
                raise EOFError
            b += p
        return b

    def _mensagem(self, c):
        corpo = b""
        while True:
            (n,) = struct.unpack(">H", self._ler(c, 2))
            if n == 0:
                break
            corpo += self._ler(c, n)
        return bg._Leitor(corpo).valor()

    @staticmethod
    def _mandar(c, sig, *campos):
        corpo = bytes([0xB0 | len(campos), sig]) + b"".join(_empacotar(x) for x in campos)
        c.sendall(struct.pack(">H", len(corpo)) + corpo + b"\x00\x00")

    def _atender(self, c):
        try:
            assert self._ler(c, 4) == b"\x60\x60\xb0\x17"
            self._ler(c, 16)
            major, minor = self.versao_bolt
            c.sendall(bytes([0, 0, minor, major]))
            if major == 0:
                return
            while True:
                _, sig, campos = self._mensagem(c)
                self.vistos.append(sig)
                if sig == 0x01:
                    auth = campos[0] if (major, minor) < (5, 1) else None
                    if auth and auth.get("credentials") != self.senha:
                        self._mandar(c, 0x7F, {"code": "Neo.ClientError.Security.Unauthorized", "message": "não"})
                        return
                    self._mandar(c, 0x70, {"server": self.servidor, "connection_id": "bolt-1"})
                elif sig == 0x6A:
                    if campos[0].get("credentials") != self.senha:
                        self._mandar(c, 0x7F, {"code": "Neo.ClientError.Security.Unauthorized", "message": "não"})
                        return
                    self._mandar(c, 0x70, {})
                elif sig == 0x10:
                    self._mandar(c, 0x70, {"fields": ["count(n)"]})
                elif sig == 0x3F:
                    self._mandar(c, 0x71, [self.nos])
                    self._mandar(c, 0x70, {"type": "r"})
                elif sig == 0x02:
                    return
        except (EOFError, OSError, AssertionError):
            pass
        finally:
            c.close()

    def fechar(self):
        self.s.close()


@pytest.fixture
def neo():
    n = Neo4jFalso()
    yield n
    n.fechar()


def test_conectou(neo):
    assert bg.testar(neo.endereco, "neo4j", "certa") == {"resultado": "ok", "nos": 12480, "versao": "5.26"}
    assert 0x6A in neo.vistos  # Bolt 5.1+: a senha vai no LOGON, não no HELLO


def test_senha_errada(neo):
    assert bg.testar(neo.endereco, "neo4j", "errada") == {"resultado": "recusou"}


def test_bolt_4_e_versao_antiga():
    n = Neo4jFalso(versao_bolt=(4, 4), servidor="Neo4j/4.4.30")
    try:
        assert bg.testar(n.endereco, "neo4j", "certa") == {"resultado": "versao", "versao": "4.4"}
        assert bg.testar(n.endereco, "neo4j", "errada") == {"resultado": "recusou"}
    finally:
        n.fechar()
    n = Neo4jFalso(versao_bolt=(0, 0))
    try:
        assert bg.testar(n.endereco, "neo4j", "certa")["resultado"] == "versao"
    finally:
        n.fechar()


def test_numeros_grandes_e_textos_longos():
    n = Neo4jFalso(nos=3_000_000_000)
    try:
        assert bg.testar(n.endereco, "neo4j" * 10, "certa")["nos"] == 3_000_000_000
    finally:
        n.fechar()


def test_nada_respondeu_e_docker_fechado(monkeypatch):
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    porta = s.getsockname()[1]
    s.close()
    end = f"bolt://127.0.0.1:{porta}"
    assert bg.testar(end, "neo4j", "x") == {"resultado": "sem_resposta"}
    monkeypatch.setattr(bg, "docker_rodando", lambda: False)
    assert bg.testar(end, "neo4j", "x", docker=True) == {"resultado": "docker_fechado"}
    monkeypatch.setattr(bg, "docker_rodando", lambda: True)
    assert bg.testar(end, "neo4j", "x", docker=True) == {"resultado": "sem_resposta"}
    assert not bg.respondendo(end)


def test_endereco_invalido():
    assert bg.testar("http://127.0.0.1:7474", "neo4j", "x")["resultado"] == "endereco"
    assert bg.endereco_valido("neo4j://localhost") == ("localhost", 7687)


# ------------------------------------------------------------------ Ajustes > Memória e o resto da Alice
class CofreFalso:
    def __init__(self):
        self.d = {}

    def ler(self, nome):
        return self.d.get(nome)

    def gravar(self, nome, valor, descricao, tipo="token"):
        self.d[nome] = valor

    def apagar(self, nome):
        self.d.pop(nome, None)


def _memoria(tmp_path):
    from alice_lancador.memoria_controle import Memoria
    from alice_lancador.pecas_controle import Pecas
    from alice_pecas import catalogo as cat_mod

    pecas = Pecas(tmp_path, catalogo=lambda: cat_mod.Catalogo(), instalador=lambda _c: None)
    cofre = CofreFalso()
    return Memoria(tmp_path, pecas, cofre=cofre), cofre


# Valores de mentira, só deste teste (nenhum é senha de verdade).
CERTA, ERRADA = "certa", "errada"


def _pedido(endereco, palavra):
    return dict(endereco=endereco, usuario="neo4j", docker=True, abrir_docker=True, **{"senha": palavra})


def test_usar_o_banco_que_ja_existe_e_voltar(tmp_path, neo):
    m, cofre = _memoria(tmp_path)
    religou, pedidos = [], []
    corpo = _pedido(neo.endereco, ERRADA)
    assert m.usar_banco(corpo, lambda: religou.append(1))["resultado"] == "recusou"
    assert m.dados()["grafo"]["banco"] is None and religou == [] and not cofre.d
    corpo = _pedido(neo.endereco, CERTA)
    assert m.usar_banco(corpo, lambda: religou.append(1))["resultado"] == "ok"
    b = m.dados()["grafo"]["banco"]
    assert (b["endereco"], b["usuario"], b["docker"], b["abrir_docker"]) == (neo.endereco, "neo4j", True, True)
    assert "senha" not in b and cofre.d["banco-grafo:senha"] == "certa" and religou == [1]
    # testar de novo sem digitar a senha usa a guardada
    assert m.testar_banco({"endereco": neo.endereco, "usuario": "neo4j", "senha": ""})["resultado"] == "ok"

    m.voltar_para_peca(lambda: religou.append(2), lambda: pedidos.append(1))
    assert m.dados()["grafo"]["banco"] is None and "banco-grafo:senha" not in cofre.d
    assert pedidos == [1] and religou[-1] == 2


def test_a_alice_api_recebe_o_banco_que_ja_existe(tmp_path):
    from alice_pecas.estado import Estado
    from alice_pecas.supervisor import Supervisor

    cofre = CofreFalso()
    cofre.d.update({"chave:gemini": "AIza-x", "banco-grafo:senha": "s3"})
    Estado(tmp_path).mudar_banco_grafo({"endereco": "bolt://127.0.0.1:7688", "usuario": "ana"})
    sup = Supervisor(tmp_path, cofre=cofre)
    amb = sup.ambiente_api({})
    assert amb["ALICE_NEO4J_URI"] == "bolt://127.0.0.1:7688"
    assert amb["ALICE_NEO4J_USUARIO"] == "ana" and amb["ALICE_NEO4J_SENHA"] == "s3"


def test_parte_do_banco_que_ja_existe_abre_o_docker(monkeypatch):
    abertos = []
    monkeypatch.setattr(bg, "docker_rodando", lambda: False)
    monkeypatch.setattr(bg, "docker_instalado", lambda: True)
    monkeypatch.setattr(bg, "abrir_docker", lambda: abertos.append(1) or True)
    g = bg.GrafoExistente({"endereco": "bolt://127.0.0.1:1", "usuario": "u", "docker": True, "abrir_docker": True})
    assert g.abrir() and g.motivo == "abrindo_docker" and abertos == [1]
    g.nao_subiu()
    assert g.motivo == "docker_nao_abriu"
    monkeypatch.setattr(bg, "docker_rodando", lambda: True)
    g.nao_subiu()
    assert g.motivo == "docker_sem_grafo"
    monkeypatch.setattr(bg, "docker_rodando", lambda: False)
    monkeypatch.setattr(bg, "docker_instalado", lambda: False)
    assert not g.abrir() and g.motivo == "docker_desinstalado"
    sem = bg.GrafoExistente({"endereco": "bolt://127.0.0.1:1", "usuario": "u", "docker": False})
    assert not sem.abrir() and sem.motivo == ""
