"""O manifesto de uma peça (``peca.json``) e os marcadores que ele usa.

Um manifesto diz de onde baixar a peça em cada sistema, com que hash, que runtime ela usa, que modelos baixa, como
ela roda, como saber se está de pé e o que ela precisa de segredo. Ele nunca diz um caminho do computador de
alguém: tudo é marcador, trocado pela Alice na hora de rodar.

Marcadores (em ``execucao``, ``preparar``, ``saude`` e ``arquivos``):

=====================  ==============================================================================
``{pasta}``            onde a versão instalada mora (``~/.alice/pecas/<id>/<versão>``)
``{dados}``            os dados da peça, que sobrevivem à atualização (``~/.alice/pecas/<id>/dados``)
``{modelos}``          ``~/.alice/modelos``; ``{modelo.<nome>}`` é a pasta de um modelo de ``baixar``
``{python}``           o Python do ambiente da peça (runtime ``python``)
``{node}``/``{npm}``   o Node portátil da Alice (``{npm}`` vira mais de um argumento)
``{java}``             o Java da peça (runtime ``java``); ``{java_home}`` é a pasta dele
``{porta}``            a porta principal; ``{porta.<nome>}`` as outras de ``portas``
``{token_arquivo}``    o arquivo do token desta peça (o núcleo usa o mesmo para falar com ela)
``{config.<campo>}``   o valor escolhido de um campo de ``config``
``{variante}``         ``placa`` ou ``processador``, para quem tem pacote ou modelo por variante
``{segredo.<nome>}``   só em ``ambiente``, ``preparar`` e ``primeira_vez``: um segredo da peça, no cofre
=====================  ==============================================================================
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

ID = re.compile(r"^[a-z][a-z0-9-]{1,39}$")
VERSAO = re.compile(r"^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$")
SHA256 = re.compile(r"^[0-9a-f]{64}$")
CONTRATO = re.compile(r"^alice\.[a-z]+/\d+$")
PLATAFORMAS = ("linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64", "win-x64", "win-arm64")
RUNTIMES = ("nenhum", "python", "node", "java")
VARIANTES = ("placa", "processador")
_MARCADOR = re.compile(r"\{([a-z_]+(?:\.[A-Za-z0-9_.-]+)?)\}")
_SIMPLES = {"pasta", "dados", "modelos", "python", "node", "npm", "java", "java_home", "porta", "token_arquivo"}
_SIMPLES |= {"variante"}
_COMPOSTOS = {"porta", "config", "modelo", "segredo"}


class ManifestoInvalido(ValueError):
    pass


def _exigir(cond: bool, msg: str) -> None:
    if not cond:
        raise ManifestoInvalido(msg)


def _https(url: Any, onde: str) -> str:
    """https://, ou file:// num catálogo de teste lido de uma pasta (o catálogo confere que o oficial não tem)."""
    _exigir(
        isinstance(url, str) and url.startswith(("https://", "file://")) and " " not in url,
        f"{onde}: precisa ser https://",
    )
    return url


def _sha(valor: Any, onde: str) -> str:
    _exigir(isinstance(valor, str) and bool(SHA256.match(valor)), f"{onde}: sha256 com 64 letras de 0-9a-f")
    return valor


def _sobra(dados: Mapping[str, Any], conhecidos: set[str], onde: str) -> None:
    sobra = set(dados) - conhecidos
    _exigir(not sobra, f"{onde}: campos desconhecidos: {', '.join(sorted(sobra))}")


@dataclass(frozen=True)
class Pacote:
    """Um arquivo para baixar: o pacote da peça num sistema, um lock de dependências ou um runtime."""

    plataforma: str  # um de PLATAFORMAS, ou "todas"
    url: str
    sha256: str
    tamanho: int | None = None
    raiz: str = ""  # pasta de dentro do pacote que vira a pasta da peça ("" = o pacote já é a pasta)
    variante: str = ""  # "" = serve para as duas

    @classmethod
    def de(cls, d: Mapping[str, Any], onde: str) -> Pacote:
        _exigir(isinstance(d, Mapping), f"{onde}: precisa ser um objeto")
        _sobra(d, {"plataforma", "url", "sha256", "tamanho", "raiz", "variante"}, onde)
        plat = d.get("plataforma", "todas")
        _exigir(plat == "todas" or plat in PLATAFORMAS, f"{onde}: plataforma desconhecida {plat!r}")
        var = d.get("variante", "")
        _exigir(var in ("", *VARIANTES), f"{onde}: variante desconhecida {var!r}")
        raiz = d.get("raiz", "")
        _exigir(isinstance(raiz, str) and ".." not in raiz.split("/") and not raiz.startswith("/"), f"{onde}: raiz")
        tam = d.get("tamanho")
        _exigir(tam is None or (isinstance(tam, int) and tam >= 0), f"{onde}: tamanho em bytes")
        return cls(plat, _https(d.get("url"), onde), _sha(d.get("sha256"), onde), tam, raiz, var)

    def serve(self, plataforma: str, variante: str | None = None) -> bool:
        return self.plataforma in ("todas", plataforma) and (not self.variante or variante in (None, self.variante))


def escolher(pacotes: list[Pacote], plataforma: str, variante: str | None = None) -> Pacote | None:
    """O pacote mais específico para o sistema e a variante: o do sistema antes do "todas"."""
    bons = [p for p in pacotes if p.serve(plataforma, variante)]
    bons.sort(key=lambda p: (p.plataforma == "todas", not p.variante))
    return bons[0] if bons else None


@dataclass(frozen=True)
class ArquivoModelo:
    caminho: str
    sha256: str
    tamanho: int | None = None


@dataclass(frozen=True)
class Modelo:
    """Um modelo baixado para ``~/.alice/modelos/<nome>/<revisão>``, arquivo por arquivo, cada um com hash."""

    nome: str
    origem: str  # "huggingface" ou "url"
    revisao: str
    arquivos: tuple[ArquivoModelo, ...]
    repo: str = ""
    url_base: str = ""
    variante: str = ""

    @classmethod
    def de(cls, d: Mapping[str, Any], onde: str) -> Modelo:
        _exigir(isinstance(d, Mapping), f"{onde}: precisa ser um objeto")
        _sobra(d, {"nome", "origem", "repo", "url_base", "revisao", "arquivos", "variante"}, onde)
        nome = d.get("nome")
        _exigir(isinstance(nome, str) and bool(re.match(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$", nome)), f"{onde}: nome")
        origem = d.get("origem")
        _exigir(origem in ("huggingface", "url"), f"{onde}: origem é huggingface ou url")
        rev = d.get("revisao")
        _exigir(isinstance(rev, str) and bool(re.match(r"^[0-9A-Za-z._-]{1,64}$", rev)), f"{onde}: revisao fixa")
        repo, base = d.get("repo", ""), d.get("url_base", "")
        if origem == "huggingface":
            _exigir(isinstance(repo, str) and bool(re.match(r"^[\w.-]+/[\w.-]+$", repo)), f"{onde}: repo dono/nome")
        else:
            base = _https(base, f"{onde}.url_base")
        arqs = d.get("arquivos")
        _exigir(isinstance(arqs, list) and arqs, f"{onde}: arquivos")
        lista = []
        for i, a in enumerate(arqs):
            o = f"{onde}.arquivos[{i}]"
            _exigir(isinstance(a, Mapping), f"{o}: objeto")
            _sobra(a, {"caminho", "sha256", "tamanho"}, o)
            cam = a.get("caminho")
            _exigir(
                isinstance(cam, str) and cam and not cam.startswith("/") and ".." not in cam.split("/"),
                f"{o}: caminho relativo",
            )
            lista.append(ArquivoModelo(cam, _sha(a.get("sha256"), o), a.get("tamanho")))
        var = d.get("variante", "")
        _exigir(var in ("", *VARIANTES), f"{onde}: variante")
        return cls(nome, origem, rev, tuple(lista), repo, base, var)

    def url(self, arquivo: ArquivoModelo) -> str:
        if self.origem == "huggingface":
            return f"https://huggingface.co/{self.repo}/resolve/{self.revisao}/{arquivo.caminho}"
        return self.url_base.rstrip("/") + "/" + arquivo.caminho

    @property
    def tamanho(self) -> int:
        return sum(a.tamanho or 0 for a in self.arquivos)


@dataclass(frozen=True)
class Saude:
    http: str = ""  # caminho, ex. "/saude"
    tcp: bool = False  # só conferir que a porta aceita conexão
    porta: str = "porta"  # qual porta de "portas"
    token: bool = True  # manda o token da peça no Authorization

    @classmethod
    def de(cls, d: Mapping[str, Any]) -> Saude:
        _exigir(isinstance(d, Mapping), "saude: precisa ser um objeto")
        _sobra(d, {"http", "tcp", "porta", "token"}, "saude")
        http, tcp = d.get("http", ""), bool(d.get("tcp", False))
        _exigir(bool(http) != tcp, "saude: use http (um caminho) ou tcp: true")
        _exigir(not http or (isinstance(http, str) and http.startswith("/")), "saude.http: começa com /")
        return cls(http, tcp, d.get("porta", "porta"), bool(d.get("token", True)))


@dataclass(frozen=True)
class CampoConfig:
    padrao: str
    opcoes: tuple[str, ...] = ()


@dataclass(frozen=True)
class Manifesto:
    id: str
    titulo: str
    versao: str
    contrato: str
    fonte: str
    pacotes: tuple[Pacote, ...]
    runtime: str = "nenhum"
    runtime_versao: str = ""
    requisitos_python: tuple[Pacote, ...] = ()  # locks com hash por variante (runtime python)
    baixar: tuple[Modelo, ...] = ()
    requisitos: Mapping[str, Any] = field(default_factory=dict)
    portas: Mapping[str, int] = field(default_factory=lambda: {"porta": 0})
    comando: tuple[str, ...] = ()
    ambiente: Mapping[str, str] = field(default_factory=dict)
    preparar: tuple[tuple[str, ...], ...] = ()
    primeira_vez: tuple[tuple[str, ...], ...] = ()  # antes da primeira subida, já com portas e arquivos
    arquivos: tuple[tuple[str, str], ...] = ()
    saude: Saude = field(default_factory=Saude)
    espera_segundos: float = 60
    config: Mapping[str, CampoConfig] = field(default_factory=dict)
    segredos: tuple[str, ...] = ()
    depende: tuple[str, ...] = ()
    alice_minima: str = "0.0.0"
    descricao: str = ""
    sob_demanda: bool = False  # só instala quando ligada (WhatsApp, navegador, transcrição)
    # O que esta versão muda, para a tela "versão nova que espera você": ({"tipo": "novo"|"correcao", "titulo",
    # "texto"}, ...). Opcional: sem ele, a tela mostra só o motivo da espera.
    novidades: tuple[Mapping[str, str], ...] = ()

    @property
    def tipo(self) -> str:
        return self.contrato.split("/")[0].removeprefix("alice.")

    def pacote(self, plataforma: str, variante: str | None = None) -> Pacote | None:
        return escolher(list(self.pacotes), plataforma, variante)

    def modelos(self, variante: str | None) -> list[Modelo]:
        return [m for m in self.baixar if not m.variante or m.variante == variante]

    def tamanho_download(self, plataforma: str, variante: str | None) -> int:
        p = self.pacote(plataforma, variante)
        return (p.tamanho or 0 if p else 0) + sum(m.tamanho for m in self.modelos(variante))

    def variantes(self) -> set[str]:
        return {x.variante for x in (*self.pacotes, *self.requisitos_python, *self.baixar) if x.variante}


def _lista_str(v: Any, onde: str) -> tuple[str, ...]:
    _exigir(isinstance(v, list) and all(isinstance(x, str) for x in v), f"{onde}: lista de textos")
    return tuple(v)


def _novidades(v: Any) -> tuple[Mapping[str, str], ...]:
    _exigir(isinstance(v, list), "novidades: lista")
    saida = []
    for i, n in enumerate(v):
        _exigir(isinstance(n, Mapping), f"novidades[{i}]: objeto")
        _sobra(n, {"tipo", "titulo", "texto"}, f"novidades[{i}]")
        _exigir(isinstance(n.get("titulo"), str) and n["titulo"].strip() != "", f"novidades[{i}].titulo")
        _exigir(n.get("tipo", "novo") in ("novo", "correcao"), f"novidades[{i}].tipo: novo ou correcao")
        _exigir(isinstance(n.get("texto", ""), str), f"novidades[{i}].texto")
        saida.append({"tipo": n.get("tipo", "novo"), "titulo": n["titulo"], "texto": n.get("texto", "")})
    return tuple(saida)


def _versao(v: Any, onde: str) -> str:
    _exigir(isinstance(v, str) and bool(VERSAO.match(v)), f"{onde}: versão no formato 1.2.3")
    return v


def de_dict(d: Mapping[str, Any]) -> Manifesto:
    """Confere e monta um manifesto. Campo desconhecido é erro: um erro de digitação não passa calado."""
    _exigir(isinstance(d, Mapping), "o manifesto precisa ser um objeto")
    conhecidos = {
        "id", "titulo", "versao", "contrato", "fonte", "pacotes", "runtime", "requisitos_python", "baixar",
        "requisitos", "portas", "execucao", "preparar", "primeira_vez", "arquivos", "saude", "espera_segundos",
        "config", "segredos", "depende", "alice_minima", "descricao", "sob_demanda", "novidades",
    }  # fmt: skip
    _sobra(d, conhecidos, "manifesto")
    pid = d.get("id")
    _exigir(isinstance(pid, str) and bool(ID.match(pid)), "id: letras minúsculas, números e hífen")
    titulo = d.get("titulo")
    _exigir(isinstance(titulo, str) and titulo.strip() != "", "titulo")
    contrato = d.get("contrato")
    _exigir(isinstance(contrato, str) and bool(CONTRATO.match(contrato)), "contrato: alice.<tipo>/<versão>")
    pacotes = d.get("pacotes", [])
    _exigir(isinstance(pacotes, list), "pacotes: lista")
    rt = d.get("runtime", {"tipo": "nenhum"})
    _exigir(isinstance(rt, Mapping), "runtime: objeto")
    _sobra(rt, {"tipo", "versao"}, "runtime")
    _exigir(rt.get("tipo", "nenhum") in RUNTIMES, f"runtime.tipo: um de {', '.join(RUNTIMES)}")
    exe = d.get("execucao", {})
    _exigir(isinstance(exe, Mapping), "execucao: objeto")
    _sobra(exe, {"comando", "ambiente"}, "execucao")
    comando = _lista_str(exe.get("comando", []), "execucao.comando")
    _exigir(bool(comando), "execucao.comando: precisa dizer como rodar")
    amb = exe.get("ambiente", {})
    _exigir(isinstance(amb, Mapping) and all(isinstance(v, str) for v in amb.values()), "execucao.ambiente")
    portas = d.get("portas", {"porta": 0})
    _exigir(
        isinstance(portas, Mapping)
        and "porta" in portas
        and all(isinstance(v, int) and 0 <= v < 65536 for v in portas.values()),
        'portas: {"porta": padrão, ...} (0 = qualquer livre)',
    )
    arquivos = d.get("arquivos", [])
    _exigir(isinstance(arquivos, list), "arquivos: lista")
    arqs = []
    for i, a in enumerate(arquivos):
        _exigir(isinstance(a, Mapping), f"arquivos[{i}]: objeto")
        _sobra(a, {"caminho", "conteudo"}, f"arquivos[{i}]")
        cam, cont = a.get("caminho"), a.get("conteudo")
        _exigir(
            isinstance(cam, str) and cam.startswith("{dados}/") and ".." not in cam, f"arquivos[{i}]: em {{dados}}/"
        )
        _exigir(isinstance(cont, str), f"arquivos[{i}].conteudo")
        arqs.append((cam, cont))
    cfg_bruta = d.get("config", {})
    _exigir(isinstance(cfg_bruta, Mapping), "config: objeto")
    cfg = {}
    for k, v in cfg_bruta.items():
        _exigir(isinstance(v, Mapping) and isinstance(v.get("padrao"), str), f"config.{k}: {{padrao, opcoes}}")
        _sobra(v, {"padrao", "opcoes"}, f"config.{k}")
        ops = _lista_str(v.get("opcoes", []), f"config.{k}.opcoes")
        _exigir(not ops or v["padrao"] in ops, f"config.{k}: o padrão precisa estar nas opções")
        cfg[k] = CampoConfig(v["padrao"], ops)
    segredos = _lista_str(d.get("segredos", []), "segredos")
    _exigir(all(re.match(r"^[a-z][a-z0-9_]{0,30}$", s) for s in segredos), "segredos: nomes simples")
    m = Manifesto(
        id=pid,
        titulo=titulo,
        versao=_versao(d.get("versao"), "versao"),
        contrato=contrato,
        fonte=str(d.get("fonte", "")),
        pacotes=tuple(Pacote.de(p, f"pacotes[{i}]") for i, p in enumerate(pacotes)),
        runtime=rt.get("tipo", "nenhum"),
        runtime_versao=str(rt.get("versao", "")),
        requisitos_python=tuple(
            Pacote.de(p, f"requisitos_python[{i}]") for i, p in enumerate(d.get("requisitos_python", []))
        ),
        baixar=tuple(Modelo.de(b, f"baixar[{i}]") for i, b in enumerate(d.get("baixar", []))),
        requisitos=dict(d.get("requisitos", {})),
        portas=dict(portas),
        comando=comando,
        ambiente=dict(amb),
        preparar=tuple(_lista_str(c, f"preparar[{i}]") for i, c in enumerate(d.get("preparar", []))),
        primeira_vez=tuple(_lista_str(c, f"primeira_vez[{i}]") for i, c in enumerate(d.get("primeira_vez", []))),
        arquivos=tuple(arqs),
        saude=Saude.de(d.get("saude", {"http": "/saude"})),
        espera_segundos=float(d.get("espera_segundos", 60)),
        config=cfg,
        segredos=segredos,
        depende=_lista_str(d.get("depende", []), "depende"),
        alice_minima=_versao(d.get("alice_minima", "0.0.0"), "alice_minima"),
        descricao=str(d.get("descricao", "")),
        sob_demanda=bool(d.get("sob_demanda", False)),
        novidades=_novidades(d.get("novidades", [])),
    )
    _exigir(m.saude.porta in m.portas, f"saude.porta: {m.saude.porta!r} não está em portas")
    _exigir(m.runtime == "python" or not m.requisitos_python, "requisitos_python só com runtime python")
    _conferir_marcadores(m)
    return m


def _conferir_marcadores(m: Manifesto) -> None:
    def ok(texto: str, onde: str, *, segredo: bool) -> None:
        for nome in _MARCADOR.findall(texto):
            raiz, _, resto = nome.partition(".")
            if not resto:
                _exigir(nome in _SIMPLES, f"{onde}: marcador desconhecido {{{nome}}}")
                continue
            _exigir(raiz in _COMPOSTOS, f"{onde}: marcador desconhecido {{{nome}}}")
            if raiz == "porta":
                _exigir(resto in m.portas, f"{onde}: {{{nome}}} não está em portas")
            elif raiz == "config":
                _exigir(resto in m.config, f"{onde}: {{{nome}}} não está em config")
            elif raiz == "modelo":
                _exigir(any(b.nome == resto for b in m.baixar), f"{onde}: {{{nome}}} não está em baixar")
            else:
                _exigir(segredo, f"{onde}: segredo só em ambiente e preparar, nunca na linha de comando")
                _exigir(resto in m.segredos, f"{onde}: {{{nome}}} não está em segredos")

    for i, a in enumerate(m.comando):
        ok(a, f"execucao.comando[{i}]", segredo=False)
    for k, v in m.ambiente.items():
        ok(v, f"execucao.ambiente.{k}", segredo=True)
    for i, c in enumerate(m.preparar):
        for a in c:
            ok(a, f"preparar[{i}]", segredo=True)
    # Um passo de uma vez só (definir a senha inicial do banco, por exemplo) pode levar o segredo: é a única
    # linha de comando em que ele aparece, por alguns segundos, num programa que só escuta em 127.0.0.1.
    for i, c in enumerate(m.primeira_vez):
        for a in c:
            ok(a, f"primeira_vez[{i}]", segredo=True)
    ok(m.saude.http, "saude.http", segredo=False)


def contem_segredo(texto: str) -> bool:
    return any(n.startswith("segredo.") for n in _MARCADOR.findall(texto))


def trocar(texto: str, valores: Mapping[str, str], *, estrito: bool = True) -> str:
    """Troca os marcadores. Nos ``arquivos`` (estrito=False) chaves que não são marcador ficam como estão."""

    def um(m: re.Match[str]) -> str:
        nome = m.group(1)
        if nome in valores:
            return valores[nome]
        if estrito:
            raise ManifestoInvalido(f"marcador sem valor: {{{nome}}}")
        return m.group(0)

    return _MARCADOR.sub(um, texto)


def trocar_comando(argv: tuple[str, ...], valores: Mapping[str, str], npm: list[str] | None) -> list[str]:
    """Como :func:`trocar`, mas ``{npm}`` sozinho num argumento vira os argumentos do npm."""
    saida: list[str] = []
    for a in argv:
        if a == "{npm}":
            if not npm:
                raise ManifestoInvalido("a peça usa o npm, mas o Node da Alice não está instalado")
            saida += npm
        else:
            saida.append(trocar(a, valores))
    return saida


def comparar_versoes(a: str, b: str) -> int:
    """-1, 0 ou 1. Só os três números contam (o resto é rótulo)."""

    def nums(v: str) -> tuple[int, ...]:
        return tuple(int(x) for x in re.split(r"[-+]", v, maxsplit=1)[0].split(".")[:3])

    x, y = nums(a), nums(b)
    return (x > y) - (x < y)
