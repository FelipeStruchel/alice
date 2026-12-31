"""Conectores instalados: servidores MCP com o manifesto do catálogo (server.json do registro do MCP com o
bloco ``alice`` em ``_meta``). Ver ``docs/conectores.md`` e ``docs/portao.md``.

O modelo nunca fala direto com um conector. O que o cliente MCP dele abre é o portão (``alice.portao.servidor``), que
decide a cada chamada: leitura passa, o que muda alguma coisa espera o sim, e o que o manifesto não lista não existe.
Uma ferramenta em ``confirmacao_no_conector`` não executa nada: o próprio conector só cria o pedido de aprovação.

``ALICE_CONECTORES``: vazio ou ausente liga todos os instalados; ``nenhum`` desliga todos; uma lista separada
por vírgulas liga só esses.
"""

from __future__ import annotations

import importlib
import json
import os
import sys
import threading
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from importlib.metadata import entry_points
from pathlib import Path
from typing import Any

from .conexoes import Conexoes, ErroConexao, pasta_alice

GRUPO = "alice.conectores"
META = "io.modelcontextprotocol.registry/publisher-provided"
RISCOS = ("leitura", "escrita_local", "escrita_conta", "age_fora", "gasta_dinheiro")


@dataclass(frozen=True)
class Conector:
    id: str
    titulo: str
    descricao: str
    manifesto: dict[str, Any]
    # o endereço do servidor dele, quando não sai do manifesto (o navegador, que já está ligado numa porta)
    alvo_proprio: Callable[[Any], Any] | None = None
    # uma peça da própria Alice, sem outro programa: ``local(pasta)`` diz as ferramentas e o jeito faz (``alice.mexer``)
    local: Callable[[Any], Any] | None = None
    fora: bool = False  # ligado por ele, de fora do catálogo: ninguém conferiu, tudo pergunta (``portao.fora``)

    @property
    def alice(self) -> dict[str, Any]:
        return self.manifesto["_meta"][META]["alice"]

    @property
    def login(self) -> dict[str, Any]:
        return self.alice.get("login") or {"tipo": "nenhum"}

    def risco(self, ferramenta: str) -> str:
        # Ferramenta que o manifesto não lista fica desligada; risco desconhecido vale como age_fora.
        r = (self.alice.get("ferramentas") or {}).get(ferramenta)
        return r if r in RISCOS else "age_fora"

    def oferece(self, ferramenta: str) -> bool:
        """Só o que está no manifesto; uma ferramenta nova que o conector trouxe sem avisar fica desligada."""
        return ferramenta in (self.alice.get("ferramentas") or {})

    @property
    def ferramentas(self) -> tuple[str, ...]:
        """As que o modelo pode pedir. Pedir não é fazer: quem decide é o portão."""
        return tuple(self.alice.get("ferramentas") or {})

    def ferramentas_qualificadas(self) -> list[str]:
        return [f"mcp__{self.id}__{f}" for f in self.ferramentas]

    @property
    def sem_ninguem(self) -> bool:
        """Se entra nas tarefas agendadas."""
        return self.alice.get("rotinas") != "nunca"

    @property
    def confirma_sozinho(self) -> frozenset[str]:
        """As que não executam: o próprio conector só cria o pedido (o convite da agenda)."""
        return frozenset(self.alice.get("confirmacao_no_conector") or [])

    @property
    def so_o_nucleo(self) -> frozenset[str]:
        """As que só a Alice usa, para desfazer; o modelo nem fica sabendo que existem."""
        return frozenset(self.alice.get("so_o_nucleo") or [])

    @property
    def segredos(self) -> list[dict[str, str]]:
        """As chaves que ele precisa, do cofre: o nome que aparece para ele e a variável de ambiente em que entra. (A
        conta do Google e parecidas não são daqui: quem cuida é ``alice.conexoes``.)"""
        return [s for s in self.alice.get("segredos") or [] if isinstance(s, dict) and s.get("variavel")]

    @property
    def icone(self) -> str:
        return str(self.alice.get("icone") or "plug")

    @property
    def acoes(self) -> dict[str, Any]:
        a = self.alice.get("acoes")
        return a if isinstance(a, dict) else {}

    def acao(self, ferramenta: str) -> dict[str, Any]:
        a = self.acoes.get(ferramenta)
        return a if isinstance(a, dict) else {}

    def frase_do_historico(self, ferramenta: str, args: dict[str, Any]) -> tuple[str, str]:
        """A linha de uma leitura no histórico, e o complemento. Vazia: não entra (uma conferida antes de mudar)."""
        from .portao.jeito import preencher

        a = self.acao(ferramenta)
        if a.get("historico") == "":
            return "", ""
        texto = preencher(str(a.get("historico") or ""), args) or self.frase(ferramenta)[1] or f"Usou {self.titulo}"
        return texto, preencher(str(a.get("historico_sub") or ""), args)

    def frase(self, ferramenta: str) -> tuple[str, str | None]:
        """O que a conversa mostra enquanto a ferramenta roda e a linha que fica depois: ``frases`` no
        manifesto ({"agora": ..., "depois": ...}). Sem frase própria, o nome do conector."""
        f = (self.alice.get("frases") or {}).get(ferramenta) or {}
        agora = f.get("agora") if isinstance(f.get("agora"), str) and f.get("agora") else f"Usando {self.titulo}"
        depois = f.get("depois") if isinstance(f.get("depois"), str) and f.get("depois") else f"Usou {self.titulo}"
        return agora, depois

    @property
    def instrucoes(self) -> str:
        return self.alice.get("instrucoes", "")

    def alvo(self, base: str | Path) -> Any:
        """Onde está o servidor MCP dele, para o portão abrir. Só caminhos, nunca segredos."""
        from .portao.ligacao import Alvo

        if self.alvo_proprio is not None:
            return self.alvo_proprio(base)
        ex = self.alice.get("execucao") or {}
        if self.fora:
            if ex.get("url"):
                return Alvo(url=ex["url"])
            return Alvo(comando=tuple(ex["comando"]), pasta=ex["pasta"], ambiente=ex.get("ambiente") or {},
                        herda_ambiente=False)  # fmt: skip
        if not ex.get("modulo"):
            raise ValueError(f"conector {self.id}: sem execucao.modulo")
        return Alvo(comando=(sys.executable, "-m", ex["modulo"]), ambiente={"ALICE_HOME": str(Path(base).expanduser())})

    def servidor_mcp(self, base: str | Path, contexto: dict[str, str] | None = None) -> dict[str, Any]:
        """Entrada de ``mcpServers``: o portão deste conector, nunca o conector. Vai num arquivo só do usuário, e mesmo
        assim sem segredo nenhum."""
        return {
            "command": sys.executable,
            "args": ["-m", "alice.portao.servidor", "--conector", self.id],
            "env": {"ALICE_HOME": str(Path(base).expanduser()), **(contexto or {})},
        }

    # --- configuração (campos simples com padrão; nunca segredo) -----------------------------
    def config(self, base: Path | None = None) -> dict[str, Any]:
        campos = self.alice.get("config") or {}
        salvo = _ler_json(_pasta(self.id, base) / "config.json")
        return {k: salvo.get(k, c.get("padrao")) for k, c in campos.items()}

    def salvar_config(self, novos: dict[str, Any], base: Path | None = None) -> dict[str, Any]:
        campos = self.alice.get("config") or {}
        atual = self.config(base)
        for k, v in novos.items():
            if k not in campos:
                raise ValueError(f"campo desconhecido: {k}")
            opcoes = campos[k].get("opcoes")
            if opcoes is not None and v not in opcoes:
                raise ValueError(f"{k} deve ser um de {opcoes}")
            atual[k] = v
        arq = _pasta(self.id, base) / "config.json"
        arq.parent.mkdir(parents=True, exist_ok=True)
        arq.write_text(json.dumps(atual, ensure_ascii=False, indent=2), encoding="utf-8")
        return atual


def _pasta(cid: str, base: Path | None) -> Path:
    return (base or pasta_alice()) / "conectores" / cid


def _ler_json(arq: Path) -> dict[str, Any]:
    return json.loads(arq.read_text(encoding="utf-8")) if arq.exists() else {}


def de_manifesto(m: dict[str, Any]) -> Conector:
    try:
        a = m["_meta"][META]["alice"]
    except (KeyError, TypeError) as e:
        raise ValueError("manifesto sem o bloco alice em _meta") from e
    cid = a.get("id") or m["name"].rsplit("/", 1)[-1]
    if not cid.replace("-", "").replace("_", "").isalnum():
        raise ValueError(f"id de conector inválido: {cid!r}")
    return Conector(cid, m.get("title", cid), m.get("description", ""), m)


def _escolhidos(env: str | None) -> set[str] | None:
    env = (env or "").strip()
    if not env:
        return None
    if env == "nenhum":
        return set()
    return {n.strip() for n in env.split(",") if n.strip()}


def carregar(fontes: Iterable[Callable[[], Any]] | None = None, *, escolha: str | None = None) -> list[Conector]:
    """Conectores instalados e ligados. Um com defeito é pulado com aviso, sem derrubar a Alice."""
    if fontes is None:
        fontes = [ep.load for ep in entry_points(group=GRUPO)]
    quero = _escolhidos(escolha if escolha is not None else os.environ.get("ALICE_CONECTORES"))
    out: list[Conector] = []
    for fonte in fontes:
        try:
            carregado = fonte()
            c = de_manifesto(carregado() if callable(carregado) else carregado)
        except Exception as e:  # noqa: BLE001 (um conector com defeito não pode impedir a conversa)
            print(f"alice: conector ignorado ({type(e).__name__}: {e})", file=sys.stderr)
            continue
        if quero is None or c.id in quero:
            out.append(c)
    return out


def instrucoes(conectores: Iterable[Conector]) -> str:
    return "\n\n".join(c.instrucoes for c in conectores if c.instrucoes)


# --- a tela Conectores --------------------------------------------------------------------------


class Painel:
    """Estado e ações de um conector para a alice-api. Conectar começa só no PC."""

    def __init__(self, conector: Conector, conexoes: Conexoes, base: Path | None = None):
        self.c, self.conexoes, self.base = conector, conexoes, base or conexoes.base
        self.nome = conector.id
        self._extras = self._carregar_extras()
        self._fluxo = None
        self._anotado = False
        self._lock = threading.Lock()

    def _carregar_extras(self) -> Any:
        alvo = self.c.alice.get("extras")
        if not alvo:
            return None
        modulo, _, classe = alvo.partition(":")
        return getattr(importlib.import_module(modulo), classe)(self.base, self.conexoes)

    def _extra(self, nome: str, *args: Any, padrao: Any = None, **kw: Any) -> Any:
        f = getattr(self._extras, nome, None) if self._extras else None
        return f(*args, **kw) if f else padrao

    def situacao(self) -> str:
        login = self.c.login
        if login.get("tipo") != "oauth":
            return "conectado"
        if not self.conexoes.tem_cliente(login["provedor"]):
            return "sem_cliente"
        if not self.conexoes.conectada(self.c.id):
            return "desconectado"
        return "reconectar" if self.conexoes.estado(self.c.id).precisa_reconectar else "conectado"

    def estado(self) -> dict[str, Any]:
        login, situacao = self.c.login, self.situacao()
        e = self.conexoes.estado(self.c.id)
        ligado = situacao in ("conectado", "reconectar")
        cfg = self.c.config(self.base)
        campos = self.c.alice.get("config") or {}
        return {
            "nome": self.c.id,
            "titulo": self.c.titulo,
            "descricao": self.c.descricao,
            "situacao": situacao,
            "conta": e.conta if ligado else "",
            "conectado_em": e.conectado_em if ligado else "",
            "motivo": e.motivo if situacao == "reconectar" else "",
            "aviso_nao_verificado": login.get("tipo") == "oauth"
            and situacao != "sem_cliente"
            and self.conexoes.aviso_nao_verificado(login["provedor"]),
            "escopos": [{"escopo": s["escopo"], "porque": s.get("porque", "")} for s in login.get("escopos", [])],
            "preferencias": cfg,
            "lembretes_possiveis": (campos.get("lembrete_minutos") or {}).get("opcoes", []),
            "atividade": self._extra("atividade", padrao=[]),
            "pendentes": self._extra("pendentes", padrao=[]),
            "conexao": self.conexao(),
        }

    def conectar(self) -> dict[str, Any]:
        login = self.c.login
        if login.get("tipo") != "oauth":
            raise ErroConexao("este conector não usa login")
        with self._lock:
            if self._fluxo and self._fluxo.resultado is None:
                self._fluxo.cancelar()  # um pedido por vez: o novo substitui o antigo
            fluxo = self.conexoes.fluxo(
                self.c.id,
                login["provedor"],
                [s["escopo"] for s in login.get("escopos", [])],
                descobrir_conta=(lambda t: self._extra("conta", t, padrao="")) if self._extras else None,
                titulo=self.c.titulo,
            )
            url = fluxo.iniciar()
            self._fluxo, self._anotado = fluxo, False
        return {"url": url, "fase": "aguardando"}

    def conexao(self) -> dict[str, Any]:
        f = self._fluxo
        if f is None:
            return {"fase": "nenhuma"}
        if f.resultado is None:
            return {"fase": "aguardando"}
        if f.resultado.ok:
            if not self._anotado:  # o histórico ganha a conexão (e a leitura de teste) uma vez
                self._anotado = True
                self._extra("ao_conectar", f.resultado.conta)
            return {"fase": "conectado", "conta": f.resultado.conta}
        return {"fase": "erro", "erro": f.resultado.erro}

    def cancelar(self) -> None:
        with self._lock:
            if self._fluxo and self._fluxo.resultado is None:
                self._fluxo.cancelar()
            self._fluxo = None

    def desconectar(self) -> dict[str, Any]:
        self.cancelar()
        confirmou = self.conexoes.revogar(self.c.id)
        self._extra("ao_desconectar")
        return {"servico_confirmou": confirmou}

    def preferencias(self, novas: dict[str, Any]) -> dict[str, Any]:
        self.c.salvar_config(novas, self.base)
        return self.estado()

    def marca_compromissos(self) -> bool:
        """Conectado e sabe marcar um compromisso só dele (``extras.marcar``), como a Google Agenda."""
        return hasattr(self._extras, "marcar") and self.estado()["situacao"] == "conectado"

    def marcar(self, titulo: str, inicio: str) -> dict[str, Any]:
        """O clique dele em "Marcar também na Google Agenda"."""
        return self._extras.marcar(titulo, inicio)

    def aprovar(self, pid: str) -> dict[str, Any]:
        if not self._extras:
            raise KeyError(pid)
        return self._extras.aprovar(pid)

    def recusar(self, pid: str, motivo: str = "") -> dict[str, Any]:
        if not self._extras:
            raise KeyError(pid)
        return self._extras.recusar(pid, motivo)

    def para_entender_info(self) -> dict[str, Any] | None:
        """Como o conector se apresenta no cartão "O que eu entendi" (``PARA_ENTENDER`` nos extras), ou None se ele
        não tem o que a Alice possa ler no primeiro dia."""
        info = getattr(self._extras, "PARA_ENTENDER", None) if self._extras else None
        return dict(info) if isinstance(info, dict) and info.get("nome") and info.get("origem") else None

    def para_entender(self) -> dict[str, Any] | None:
        """O que ler no primeiro dia: ``{"linhas": [...]}`` (por exemplo, os eventos dos próximos 60 dias)."""
        return self._extra("para_entender")

    def fechar(self) -> None:
        self.cancelar()
        self._extra("fechar")


def paineis(conectores: Iterable[Conector], conexoes: Conexoes) -> list[Painel]:
    out = []
    for c in conectores:
        try:
            out.append(Painel(c, conexoes))
        except Exception as e:  # noqa: BLE001 (o painel de um conector com defeito não derruba a API)
            print(f"alice: painel do conector {c.id} ignorado ({type(e).__name__}: {e})", file=sys.stderr)
    return out
