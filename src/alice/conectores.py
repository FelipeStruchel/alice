"""Conectores instalados: servidores MCP com o manifesto do catálogo (server.json do registro do MCP com o
bloco ``alice`` em ``_meta``). Ver ``docs/conectores.md`` e o doc "Alice: conectores e módulos".

Antes do gateway (fatia 7), o núcleo entrega cada conector ao cliente MCP do modelo e libera só as
ferramentas que o portão deixaria passar sem perguntar: ``leitura``, ``escrita_local`` e ``escrita_conta``
(algo só seu, como um evento sem convidados; aprovado em 19/12/2026 como "passa direto com aviso"). Uma
``age_fora`` só entra se o manifesto diz que o próprio conector a transforma em pedido de aprovação
(``confirmacao_no_conector``): ela não executa, devolve ``precisa_aprovacao`` e só o dono confirma, por um
caminho que o modelo não enxerga. ``gasta_dinheiro`` fica de fora.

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
LIVRES = ("leitura", "escrita_local", "escrita_conta")


@dataclass(frozen=True)
class Conector:
    id: str
    titulo: str
    descricao: str
    manifesto: dict[str, Any]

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

    @property
    def ferramentas(self) -> tuple[str, ...]:
        """As que o modelo pode chamar hoje, sem o gateway."""
        confirma = set(self.alice.get("confirmacao_no_conector") or [])
        out = []
        for nome in self.alice.get("ferramentas") or {}:
            r = self.risco(nome)
            if r in LIVRES or (r == "age_fora" and nome in confirma):
                out.append(nome)
        return tuple(out)

    def ferramentas_qualificadas(self) -> list[str]:
        return [f"mcp__{self.id}__{f}" for f in self.ferramentas]

    @property
    def ferramentas_de_leitura(self) -> tuple[str, ...]:
        """Só as que o manifesto marca como ``leitura`` (rodar sem ninguém olhando, como a tarefa agendada)."""
        return tuple(n for n in self.alice.get("ferramentas") or {} if self.risco(n) == "leitura")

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

    def servidor_mcp(self, base: str | Path) -> dict[str, Any]:
        """Entrada de ``mcpServers``. Só caminhos, nunca segredos: vai na linha de comando do cliente MCP."""
        modulo = (self.alice.get("execucao") or {}).get("modulo")
        if not modulo:
            raise ValueError(f"conector {self.id}: sem execucao.modulo")
        return {"command": sys.executable, "args": ["-m", modulo], "env": {"ALICE_HOME": str(Path(base).expanduser())}}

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

    def estado(self) -> dict[str, Any]:
        login = self.c.login
        e = self.conexoes.estado(self.c.id)
        if login.get("tipo") != "oauth":
            situacao = "conectado"
        elif not self.conexoes.tem_cliente(login["provedor"]):
            situacao = "sem_cliente"
        elif not self.conexoes.conectada(self.c.id):
            situacao = "desconectado"
        else:
            situacao = "reconectar" if e.precisa_reconectar else "conectado"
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
