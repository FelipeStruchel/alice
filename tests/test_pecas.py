"""Peças instaláveis (etapa 7b): manifesto, catálogo assinado, instalador, estado, supervisor e religar."""

from __future__ import annotations

import base64
import io
import json
import shutil
import sys
import tarfile
import threading
import time
from pathlib import Path

import pytest

from alice_pecas import catalogo as cat_mod
from alice_pecas import manifesto as mf
from alice_pecas import medicao
from alice_pecas.estado import Estado
from alice_pecas.instalador import ErroInstalacao, Instalador, motivo_para_esperar, sha256
from alice_pecas.supervisor import Supervisor, porta_livre
from alice_sistema import arquivos

# Um servidor mínimo que cumpre a parte de saúde de um contrato: /saude com o token da peça.
SERVIDOR = r"""
import http.server, sys
porta, token_arq = int(sys.argv[1]), sys.argv[2]
token = open(token_arq, encoding="utf-8").read().strip()
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        ok = self.headers.get("Authorization") == "Bearer " + token
        self.send_response(200 if ok and self.path == "/saude" else 401)
        self.end_headers()
        self.wfile.write(b'{"contrato": "alice.busca/1"}')
    def log_message(self, *a):
        pass
class S(http.server.ThreadingHTTPServer):
    def server_bind(self):  # sem o getfqdn do HTTPServer, que no Mac pode levar dezenas de segundos
        import socketserver
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = "127.0.0.1", self.server_address[1]
S(("127.0.0.1", porta), H).serve_forever()
"""


class CofreFalso:
    def __init__(self):
        self.valores: dict[str, str] = {}

    def ler(self, nome):
        return self.valores.get(nome)

    def gravar(self, nome, valor, descricao, tipo="token"):
        self.valores[nome] = valor

    def apagar(self, nome):
        self.valores.pop(nome, None)


def _tar(arquivos: dict[str, bytes], raiz: str = "peca-1.0.0") -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as t:
        for nome, dados in arquivos.items():
            info = tarfile.TarInfo(f"{raiz}/{nome}")
            info.size = len(dados)
            t.addfile(info, io.BytesIO(dados))
    return buf.getvalue()


class Rede:
    """Downloads de mentira: cada URL https aponta para bytes guardados aqui."""

    def __init__(self):
        self.arquivos: dict[str, bytes] = {}
        self.pedidos: list[str] = []

    def por(self, url: str, dados: bytes) -> tuple[str, str]:
        self.arquivos[url] = dados
        import hashlib

        return url, hashlib.sha256(dados).hexdigest()

    def baixar(self, url, destino, _avisar):
        self.pedidos.append(url)
        destino.write_bytes(self.arquivos[url])


def _manifesto(rede: Rede, versao: str = "1.0.0", **extra) -> dict:
    url, sha = rede.por(
        f"https://exemplo.invalid/teste-{versao}.tar.gz",
        _tar({"servidor.py": SERVIDOR.encode(), "LEIA.txt": versao.encode()}, raiz=f"teste-{versao}"),
    )
    murl, msha = rede.por("https://exemplo.invalid/modelo/pesos.bin", b"pesos de mentira")
    m = {
        "id": "busca",
        "titulo": "Busca por sentido",
        "versao": versao,
        "contrato": "alice.busca/1",
        "fonte": "github.com/exemplo/teste",
        "pacotes": [{"plataforma": "todas", "url": url, "sha256": sha, "raiz": f"teste-{versao}"}],
        "baixar": [
            {
                "nome": "Modelo-Teste",
                "origem": "url",
                "url_base": "https://exemplo.invalid/modelo",
                "revisao": "abc123",
                "arquivos": [{"caminho": "pesos.bin", "sha256": msha, "tamanho": 16}],
            }
        ],
        "portas": {"porta": 0},
        "execucao": {
            "comando": ["{python}", "{pasta}/servidor.py", "{porta}", "{token_arquivo}"],
            "ambiente": {"SENHA": "{segredo.senha}"},
        },
        "segredos": ["senha"],
        "saude": {"http": "/saude"},
        "espera_segundos": 20,
        "config": {"onde": {"padrao": "auto", "opcoes": ["auto", "placa", "processador"]}},
    }
    m.update(extra)
    return m


def _catalogo_assinado(pasta: Path, manifestos: list[dict]) -> str:
    for m in manifestos:
        (pasta / "pecas" / m["id"]).mkdir(parents=True, exist_ok=True)
        (pasta / "pecas" / m["id"] / "peca.json").write_text(json.dumps(m), encoding="utf-8")
    priv, pub = cat_mod.chave_nova()
    conteudo = cat_mod.montar(pasta)
    (pasta / "catalogo.json").write_bytes(conteudo)
    (pasta / "catalogo.json.sig").write_text(cat_mod.assinar(conteudo, priv), encoding="utf-8")
    return pub


# ---------------------------------------------------------------------------------------------------- manifesto


def test_manifesto_valido_e_marcadores():
    m = mf.de_dict(_manifesto(Rede()))
    assert m.tipo == "busca" and m.runtime == "nenhum"
    vals = {"python": "py", "pasta": "/p", "porta": "9", "token_arquivo": "/t"}
    assert mf.trocar_comando(m.comando, vals, None) == ["py", "/p/servidor.py", "9", "/t"]


@pytest.mark.parametrize(
    ("mexer", "erro"),
    [
        ({"campo_novo": 1}, "campos desconhecidos"),
        ({"execucao": {"comando": ["x", "{segredo.senha}"]}}, "nunca na linha de comando"),
        ({"execucao": {"comando": ["{qualquer}"]}}, "marcador desconhecido"),
        ({"execucao": {"comando": ["{porta.bolt}"]}}, "não está em portas"),
        ({"id": "Busca"}, "id"),
        ({"versao": "1.0"}, "versão"),
        ({"pacotes": [{"url": "http://x/y", "sha256": "0" * 64}]}, "https"),
        ({"pacotes": [{"url": "https://x/y", "sha256": "abc"}]}, "sha256"),
    ],
)
def test_manifesto_recusa(mexer, erro):
    d = _manifesto(Rede())
    d.update(mexer)
    with pytest.raises(mf.ManifestoInvalido, match=erro):
        mf.de_dict(d)


def test_escolher_pacote_por_sistema_e_variante():
    sha = "0" * 64
    ps = [
        mf.Pacote("todas", "https://a/todas", sha),
        mf.Pacote("linux-x64", "https://a/linux-placa", sha, variante="placa"),
        mf.Pacote("linux-x64", "https://a/linux", sha),
    ]
    assert mf.escolher(ps, "linux-x64", "placa").url == "https://a/linux-placa"
    assert mf.escolher(ps, "linux-x64", "processador").url == "https://a/linux"
    assert mf.escolher(ps, "win-x64", "placa").url == "https://a/todas"


def test_comparar_versoes():
    assert mf.comparar_versoes("1.10.0", "1.9.9") == 1
    assert mf.comparar_versoes("0.10.0", "0.10.0-rc1") == 0


# ---------------------------------------------------------------------------------------------------- catálogo


def test_catalogo_assinado_confere_e_recusa_alterado(tmp_path):
    pub = _catalogo_assinado(tmp_path, [_manifesto(Rede())])
    cat = cat_mod.carregar(str(tmp_path), env={"ALICE_CATALOGO_CHAVES": pub}, cache=tmp_path / "cache")
    assert cat.peca("busca").versao == "1.0.0"
    assert cat.brutos["busca"]["id"] == "busca"
    adulterado = (tmp_path / "catalogo.json").read_bytes().replace(b"Busca por sentido", b"Busca falsificada")
    (tmp_path / "catalogo.json").write_bytes(adulterado)
    with pytest.raises(cat_mod.CatalogoInvalido, match="não confere"):
        cat_mod.carregar(str(tmp_path), env={"ALICE_CATALOGO_CHAVES": pub}, cache=tmp_path / "cache2")


def test_catalogo_sem_chave_diz_por_que(tmp_path, monkeypatch):
    # Uma Alice sem chave nenhuma (um fork que ainda não gerou a sua) recusa o catálogo e diz por quê.
    monkeypatch.setattr(cat_mod, "CHAVES", ())
    _catalogo_assinado(tmp_path, [_manifesto(Rede())])
    with pytest.raises(cat_mod.CatalogoInvalido, match="chave pública"):
        cat_mod.carregar(str(tmp_path), env={}, cache=tmp_path / "cache")


def test_chave_oficial_do_catalogo_e_uma_chave_ed25519():
    assert cat_mod.CHAVES
    for c in cat_mod.CHAVES:
        assert len(base64.b64decode(c, validate=True)) == 32


def test_catalogo_outra_chave_nao_serve(tmp_path):
    _catalogo_assinado(tmp_path, [_manifesto(Rede())])
    _, outra = cat_mod.chave_nova()
    with pytest.raises(cat_mod.CatalogoInvalido, match="não confere"):
        cat_mod.carregar(str(tmp_path), env={"ALICE_CATALOGO_CHAVES": outra}, cache=tmp_path / "cache")


def test_catalogo_sem_rede_usa_a_ultima_copia_conferida(tmp_path):
    fonte = tmp_path / "fonte"
    pub = _catalogo_assinado(fonte, [_manifesto(Rede())])
    env = {"ALICE_CATALOGO_CHAVES": pub}
    cat_mod.carregar(str(fonte), env=env, cache=tmp_path / "cache")
    shutil.rmtree(fonte)
    assert "busca" in cat_mod.carregar(str(fonte), env=env, cache=tmp_path / "cache").pecas


def test_catalogo_recusa_dependencia_que_falta(tmp_path):
    d = _manifesto(Rede(), depende=["grafo"])
    (tmp_path / "pecas" / "busca").mkdir(parents=True)
    (tmp_path / "pecas" / "busca" / "peca.json").write_text(json.dumps(d), encoding="utf-8")
    with pytest.raises(cat_mod.CatalogoInvalido, match="depende de grafo"):
        cat_mod.montar(tmp_path)


# ---------------------------------------------------------------------------------------------------- instalador


def _instalador(tmp_path, rede, manifestos, cofre=None):
    fonte = tmp_path / "catalogo"
    pub = _catalogo_assinado(fonte, manifestos)
    cat = cat_mod.carregar(str(fonte), env={"ALICE_CATALOGO_CHAVES": pub}, cache=tmp_path / "cache")
    return Instalador(
        cat,
        tmp_path / "alice",
        plataforma="linux-x64",
        baixar=rede.baixar,
        cofre=cofre or CofreFalso(),
        avisar=lambda _t: None,
    )


def test_instalar_baixa_confere_e_grava_o_estado(tmp_path):
    rede = Rede()
    inst = _instalador(tmp_path, rede, [_manifesto(rede)])
    info = inst.instalar("busca", aceleracao="nenhuma")
    base = tmp_path / "alice"
    pasta = base / "pecas" / "busca" / "1.0.0"
    assert (pasta / "servidor.py").is_file() and (pasta / ".alice-instalada").is_file()
    assert (base / "modelos" / "Modelo-Teste" / "abc123" / "pesos.bin").read_bytes() == b"pesos de mentira"
    assert info["ligada"] is True and info["config"] == {"onde": "auto"}
    assert inst.cofre().ler("peca:busca:senha")
    assert Estado(base).info("busca")["manifesto"]["id"] == "busca"
    # De novo: nada é baixado outra vez.
    rede.pedidos.clear()
    inst.instalar("busca")
    assert rede.pedidos == []


def test_hash_errado_nao_deixa_nada(tmp_path):
    rede = Rede()
    d = _manifesto(rede)
    rede.arquivos[d["pacotes"][0]["url"]] = b"outra coisa"
    inst = _instalador(tmp_path, rede, [d])
    with pytest.raises(ErroInstalacao, match="não confere"):
        inst.instalar("busca")
    assert not (tmp_path / "alice" / "pecas" / "busca" / "1.0.0").exists()
    assert Estado(tmp_path / "alice").info("busca") is None


def test_atualizar_guarda_a_anterior_e_volta(tmp_path):
    rede = Rede()
    cofre = CofreFalso()
    _instalador(tmp_path / "a", rede, [_manifesto(rede, "1.0.0")], cofre).instalar("busca")
    base = tmp_path / "a" / "alice"
    novo = _instalador(tmp_path / "b", rede, [_manifesto(rede, "1.1.0")], cofre)
    novo.base, novo.estado = base, Estado(base)
    info = novo.instalar("busca")
    assert info["versao"] == "1.1.0" and info["anterior"] == "1.0.0"
    assert (base / "pecas" / "busca" / "1.0.0").is_dir()
    novo.voltar("busca")
    assert Estado(base).info("busca")["versao"] == "1.0.0"
    assert Estado(base).manifesto("busca").versao == "1.0.0"


def test_remover_guarda_os_dados(tmp_path):
    rede = Rede()
    inst = _instalador(tmp_path, rede, [_manifesto(rede)])
    inst.instalar("busca")
    dados = tmp_path / "alice" / "pecas" / "busca" / "dados"
    (dados / "meu.txt").write_text("fica", encoding="utf-8")
    inst.remover("busca")
    assert (dados / "meu.txt").exists() and not (tmp_path / "alice" / "pecas" / "busca" / "1.0.0").exists()
    inst.remover("busca", apagar_dados=True)
    assert not dados.exists()


def test_variante_pela_aceleracao_e_pela_escolha(tmp_path):
    rede = Rede()
    d = _manifesto(rede)
    d["baixar"][0]["variante"] = "placa"
    m = mf.de_dict(d)
    inst = _instalador(tmp_path, rede, [d])
    assert inst.variante(m, {"onde": "auto"}, "nvidia") == "placa"
    assert inst.variante(m, {"onde": "auto"}, "nenhuma") == "processador"
    assert inst.variante(m, {"onde": "processador"}, "nvidia") == "processador"
    assert m.modelos("processador") == []


def test_atualizacao_que_espera_voce():
    rede = Rede()
    velho = mf.de_dict(_manifesto(rede, "1.0.0"))
    assert motivo_para_esperar(velho, mf.de_dict(_manifesto(rede, "1.0.1")), "linux-x64", None) == ""
    outro_modelo = _manifesto(rede, "1.1.0")
    outro_modelo["baixar"][0]["revisao"] = "def456"
    assert "modelo" in motivo_para_esperar(velho, mf.de_dict(outro_modelo), "linux-x64", None)
    mais_segredo = _manifesto(rede, "1.1.0", segredos=["senha", "outra"])
    assert "permissão" in motivo_para_esperar(velho, mf.de_dict(mais_segredo), "linux-x64", None)


# ---------------------------------------------------------------------------------------------------- supervisor


def _peca_de_pasta(tmp_path) -> tuple[Path, Instalador]:
    """A peça rodando de uma pasta (modo avançado), com o Python dos testes no lugar do ambiente dela."""
    rede = Rede()
    d = _manifesto(
        rede,
        runtime={"tipo": "python", "versao": "3.13"},
        arquivos=[{"caminho": "{dados}/conf/peca.conf", "conteudo": "dados={dados}\nporta={porta}\nliteral={x}\n"}],
        primeira_vez=[
            ["{python}", "-c", "import sys; open(sys.argv[1], 'w').write(sys.argv[2])", "{dados}/pv", "{segredo.senha}"]
        ],
    )
    inst = _instalador(tmp_path, rede, [d])
    dev = tmp_path / "dev"
    dev.mkdir()
    (dev / "servidor.py").write_text(SERVIDOR, encoding="utf-8")
    inst.usar_pasta("busca", dev)
    return dev, inst


def test_supervisor_monta_pelo_manifesto(tmp_path):
    dev, inst = _peca_de_pasta(tmp_path)
    sup = Supervisor(tmp_path / "alice", cofre=inst.cofre())
    ((m, info),) = sup.ligadas()
    d = sup.montar(m, info)
    porta = d["portas"]["porta"]
    # "{pasta}/servidor.py": no Windows a barra fica misturada, o que o Windows aceita.
    assert [Path(a) for a in d["comando"][:2]] == [Path(sys.executable), dev.resolve() / "servidor.py"]
    assert d["comando"][2:] == [str(porta), str(d["token"])]
    assert d["ambiente"]["SENHA"] == inst.cofre().ler("peca:busca:senha")
    assert "SENHA" not in " ".join(d["comando"])
    # A mesma porta da próxima vez, enquanto estiver livre.
    assert Supervisor(tmp_path / "alice", cofre=inst.cofre()).montar(m, info)["portas"]["porta"] == porta
    amb = sup.ambiente_api({"busca": d})
    assert amb["ALICE_SERVICO_URL"] == f"http://127.0.0.1:{porta}" and amb["ALICE_BUSCA"] == "pc"


def test_ambiente_api_voyage_e_palavras(tmp_path):
    est = Estado(tmp_path)
    est.escolher_busca("voyage", modelo="voyage-4-lite", rerank="rerank-3")
    amb = Supervisor(tmp_path).ambiente_api({})
    assert amb == {"ALICE_BUSCA": "voyage", "ALICE_VOYAGE_MODELO": "voyage-4-lite", "ALICE_VOYAGE_RERANK": "rerank-3"}
    est.escolher_busca("palavras")
    assert Supervisor(tmp_path).ambiente_api({}) == {"ALICE_BUSCA": "palavras"}
    with pytest.raises(ValueError):
        est.escolher_busca("exportia")


def test_porta_preferida_ocupada_vai_para_outra():
    import socket

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()
        ocupada = s.getsockname()[1]
        assert porta_livre(ocupada) != ocupada


def api_porta(c) -> str:
    return c.detalhe().rsplit(":", 1)[-1]


def test_lancador_sobe_e_para_a_peca(tmp_path, monkeypatch):
    from alice_lancador.config import carregar
    from alice_lancador.processos import Gerente

    _, inst = _peca_de_pasta(tmp_path)
    cofre = inst.cofre()
    monkeypatch.setattr("alice_pecas.supervisor.Instalador.cofre", lambda _self: cofre)
    cfg = carregar(tmp_path / "alice")
    g = Gerente(cfg)
    c = g.componente("busca")
    assert c.peca
    api = g.componente("api")
    assert api.ambiente["ALICE_SERVICO_URL"].startswith("http://127.0.0.1:")
    avisos: list[str] = []
    try:
        subiu = g.iniciar(c, avisar=avisos.append)
        if not subiu:
            import httpx

            log = g.arquivo_log("busca")
            texto = log.read_text(encoding="utf-8", errors="replace") if log.exists() else "sem log"
            try:
                tentativa = repr(httpx.get(f"http://127.0.0.1:{api_porta(c)}/saude", timeout=3))
            except httpx.HTTPError as e:
                tentativa = repr(e)
            import psutil

            estado = "sem pid"
            pid_arq = g.arquivo_pid("busca")
            if pid_arq.exists():
                pr = psutil.Process(int(pid_arq.read_text()))
                estado = f"{pr.status()} {pr.cmdline()} {pr.net_connections()} filhos={pr.children(recursive=True)}"
            pytest.fail(f"a peça não subiu: {avisos} / log: {texto} / pedido direto: {tentativa} / {estado}")
        assert g.situacao(c).de_pe
        dados = tmp_path / "alice" / "pecas" / "busca" / "dados"
        conf = (dados / "conf" / "peca.conf").read_text(encoding="utf-8")
        assert f"dados={dados.as_posix()}" in conf and "literal={x}" in conf
        assert (dados / "pv").read_text(encoding="utf-8") == cofre.ler("peca:busca:senha")
        assert (dados / ".primeira-vez-feita").exists()
    finally:
        g.parar(c, avisar=lambda _t: None)
    for _ in range(40):
        if not c.saude():
            break
        time.sleep(0.25)
    assert not c.saude()


def test_religar_tres_vezes_e_desistir(tmp_path):
    from alice_lancador.cli import Religador

    class G:
        def __init__(self):
            self.subidas = 0

        def caiu(self, _c):
            return True

        def iniciar(self, _c):
            self.subidas += 1
            return False

    class C:
        nome, titulo, peca = "busca", "Busca", True

    sup = Supervisor(tmp_path)
    g = G()
    r = Religador([C()], g, sup, espera_s=0)
    for _ in range(6):
        r.rodada()
    assert g.subidas == 3
    assert sup.situacao()["busca"]["situacao"] == "nao_religou"


# ---------------------------------------------------------------------------------------------------- medição


def test_recomendar():
    forte = medicao.Perfil("linux", "x86_64", 8, 16, 12.0, 16.0, ["avx2"])
    assert medicao.recomendar(forte)["marcado"] == "pc"
    fraco = medicao.Perfil("linux", "x86_64", 2, 2, 1.5, 4.0, [])
    r = medicao.recomendar(fraco)
    assert r["pc"] == "nao_recomendado" and r["marcado"] == "voyage" and "núcleos" in r["motivo"]
    lento = medicao.recomendar(forte, {"busca_s": 3.2, "embedding_s": 0.2, "rerank_s": 3.0})
    assert lento["pc"] == "nao_recomendado" and "3.2" in lento["motivo"]
    placa = medicao.Perfil("windows", "amd64", 8, 16, 12.0, 32.0, ["avx2"], aceleracao="nvidia", placa="RTX")
    assert medicao.recomendar(placa) == {
        "pc": "recomendado",
        "onde": "placa",
        "marcado": "pc",
        "motivo": "roda na placa de vídeo",
    }


def test_testar_busca_mede_uma_busca():
    from alice.vetorial import ServicoFalso

    s = ServicoFalso()
    t = medicao.testar_busca(s)
    assert set(t) == {"embedding_s", "rerank_s", "busca_s"}
    assert ("rerank", 15) in s.chamadas


def test_sha256(tmp_path):
    (tmp_path / "x").write_bytes(b"abc")
    assert sha256(tmp_path / "x") == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"


# ---------------------------------------------------------------------------------------------------- jeito de busca


def test_criar_servico_pelo_jeito_escolhido():
    from alice.vetorial import ErroServico, ServicoHTTP, criar_servico
    from alice.voyage import ServicoVoyage

    assert criar_servico({"ALICE_BUSCA": "palavras", "ALICE_SERVICO_URL": "http://x"}) is None
    s = criar_servico(
        {"ALICE_BUSCA": "voyage"}, ler_segredo=lambda n: "pa-chave-de-teste" if n == "chave:voyage" else None
    )
    assert isinstance(s, ServicoVoyage)
    assert (s.modelo_embed, s.modelo_rerank) == ("voyage-4-lite", "rerank-3")
    assert isinstance(criar_servico({"ALICE_BUSCA": "pc", "ALICE_SERVICO_URL": "http://127.0.0.1:1"}), ServicoHTTP)
    with pytest.raises(ErroServico):
        criar_servico({"ALICE_BUSCA": "exportia"})


def test_ajustar_campo_da_peca(tmp_path):
    rede = Rede()
    inst = _instalador(tmp_path, rede, [_manifesto(rede, config={"numero": {"padrao": ""}, **_CONFIG_ONDE})])
    inst.instalar("busca", aceleracao="nenhuma")
    est = Estado(tmp_path / "alice")
    est.ajustar("busca", "numero", "5514999990000")
    assert est.info("busca")["config"]["numero"] == "5514999990000"
    with pytest.raises(ValueError, match="aceita"):
        est.ajustar("busca", "onde", "nuvem")
    with pytest.raises(ValueError, match="não tem o campo"):
        est.ajustar("busca", "cor", "azul")
    with pytest.raises(KeyError):
        est.ajustar("grafo", "numero", "1")


_CONFIG_ONDE = {"onde": {"padrao": "auto", "opcoes": ["auto", "placa", "processador"]}}


def test_manifesto_do_whatsapp_vale_para_a_alice(tmp_path):
    """O peca.json que o release do worker escreve passa pelo leitor de manifestos da Alice."""
    import importlib.util

    raiz = Path(__file__).resolve().parents[1]
    spec = importlib.util.spec_from_file_location("manifesto_wa", raiz / "whatsapp" / "ferramentas" / "manifesto.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    pacote = tmp_path / "alice-whatsapp-0.2.0.tar.gz"
    pacote.write_bytes(_tar({"index.js": b"//"}, raiz="alice-whatsapp-0.2.0"))
    dados = mod.manifesto("whatsapp-v0.2.0", "exemplo/alice", pacote)
    m = mf.de_dict(dados)
    assert m.contrato == "alice.whatsapp/1" and m.runtime == "node" and m.sob_demanda
    assert [p.plataforma for p in m.pacotes] == ["todas"]
    assert mf.escolher(list(m.pacotes), "linux-arm64") is not None  # JavaScript puro: serve em qualquer sistema
    with pytest.raises(SystemExit):
        mod.manifesto("whatsapp-v0.3.0", "exemplo/alice", pacote)


def test_grava_o_estado_enquanto_outra_parte_le(tmp_path):
    """No Windows, trocar um arquivo que alguém está lendo dá "acesso negado": com a tela perguntando o progresso,
    uma peça de 3,5 GB baixava inteira e se perdia na hora de anotar que chegou."""
    est = Estado(tmp_path)
    est.escolher_busca("palavras")
    abriu = threading.Event()

    def ler_devagar():
        with est.arquivo.open(encoding="utf-8") as f:
            abriu.set()
            time.sleep(0.4)
            f.read()

    leitor = threading.Thread(target=ler_devagar)
    leitor.start()
    abriu.wait(5)
    est.escolher_busca("pc")
    leitor.join()
    assert est.busca()["jeito"] == "pc"


def test_insiste_so_no_windows_e_so_por_um_tempo(tmp_path, monkeypatch):
    novo, alvo = tmp_path / "novo", tmp_path / "alvo"
    tentativas = []

    def negar(*_a):
        tentativas.append(1)
        raise PermissionError(13, "acesso negado")

    monkeypatch.setattr(arquivos.os, "replace", negar)
    monkeypatch.setattr(arquivos, "_ESPERA_WINDOWS_S", 0.1)
    monkeypatch.setattr(arquivos, "WINDOWS", False)
    with pytest.raises(PermissionError):
        arquivos.trocar(novo, alvo)
    assert len(tentativas) == 1
    monkeypatch.setattr(arquivos, "WINDOWS", True)
    with pytest.raises(PermissionError):
        arquivos.trocar(novo, alvo)
    assert len(tentativas) > 2
