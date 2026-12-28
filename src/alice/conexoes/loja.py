"""As conexões deste PC: cliente OAuth de cada provedor, refresh tokens no cofre e o estado de cada conexão.

- Cofre: ``oauth-cliente:<provedor>`` (segredo do cliente, tipo outro) e ``conexao:<id>`` (refresh token,
  tipo token por enquanto). O valor nunca sai pela API nem chega ao modelo, e entra na redação como todo segredo.
- ``~/.alice/conexoes/``: o que não é segredo (client_id, conta, escopos concedidos, quando conectou).
"""

from __future__ import annotations

import json
import os
import threading
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path

import httpx

from alice_sistema import arquivos

from .erros import AcessoRecusado, NaoConectado, NaoConfigurado
from .guarda import Guarda, GuardaCofre
from .oauth import ClienteOAuth, FluxoConexao, post_token
from .provedores import PROVEDORES, Provedor

# O app de login oficial (o do dono da Alice), gravado no pacote só na hora de montar a versão oficial, a partir de
# um segredo do GitHub. O repositório é público e não traz este arquivo. Formato:
# {"google": {"client_id": "...", "client_secret": "...", "verificado": false}}
OFICIAL = Path(__file__).with_name("cliente_oficial.json")


def cliente_oficial(provedor: str) -> dict | None:
    """O cliente que veio com a versão oficial (ou o do arquivo em ALICE_CLIENTE_OFICIAL, para testar)."""
    arq = Path(os.environ["ALICE_CLIENTE_OFICIAL"]) if os.environ.get("ALICE_CLIENTE_OFICIAL") else OFICIAL
    try:
        c = json.loads(arq.read_text(encoding="utf-8")).get(provedor) or {}
    except (OSError, ValueError):
        return None
    return c if c.get("client_id") and c.get("client_secret") else None


def pasta_alice() -> Path:
    return Path(os.environ.get("ALICE_HOME", "~/.alice")).expanduser()


def _agora() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _ler(arq: Path) -> dict:
    return json.loads(arq.read_text(encoding="utf-8")) if arq.exists() else {}


def _gravar(arq: Path, dados: dict) -> None:
    arq.parent.mkdir(parents=True, exist_ok=True)
    arquivos.gravar_privado(arq, json.dumps(dados, ensure_ascii=False, indent=2))


@dataclass
class EstadoConexao:
    provedor: str = ""
    conta: str = ""
    escopos: list[str] = field(default_factory=list)
    conectado_em: str = ""
    precisa_reconectar: bool = False
    motivo: str = ""


class Conexoes:
    def __init__(
        self,
        base: Path | None = None,
        *,
        guarda: Guarda | None = None,
        http: httpx.Client | None = None,
        relogio: Callable[[], float] = time.time,
    ):
        self.base = base or pasta_alice()
        self.pasta = self.base / "conexoes"
        self.guarda = guarda or GuardaCofre(self.base)
        self.http = http or httpx.Client()
        self._relogio = relogio
        self._tokens: dict[str, tuple[str, float]] = {}  # access tokens só em memória
        self._lock = threading.Lock()

    # --- cliente OAuth (passo do dono, uma vez por provedor) -----------------------------------
    def registrar_cliente(self, provedor: str, cliente: ClienteOAuth, *, proprio: bool = False) -> None:
        """``proprio``: o cliente do projeto do Google Cloud da pessoa (modo avançado), no lugar do da Alice. O da
        Alice fica guardado ao lado para "Voltar para o da Alice", e as contas conectadas com ele precisam ser
        conectadas de novo (o refresh token é de um cliente só)."""
        self._provedor(provedor)
        d = _ler(self.pasta / "clientes.json")
        atual = d.get(provedor, {})
        if proprio and atual.get("client_id") and not atual.get("proprio"):
            segredo = self.guarda.ler(f"oauth-cliente:{provedor}")
            if segredo:
                desc = f"Cliente OAuth da Alice ({provedor}), guardado"
                self.guarda.gravar(f"oauth-cliente-alice:{provedor}", segredo, desc, "outro")
                d[f"{provedor}:alice"] = {"client_id": atual["client_id"]}
        trocou = bool(atual.get("client_id")) and atual.get("client_id") != cliente.client_id
        self.guarda.gravar(
            f"oauth-cliente:{provedor}",
            cliente.client_secret,
            f"Cliente OAuth {'seu' if proprio else 'da Alice'} ({provedor})",
            "outro",
        )
        d[provedor] = {"client_id": cliente.client_id, **({"proprio": True, "desde": _agora()} if proprio else {})}
        _gravar(self.pasta / "clientes.json", d)
        if trocou:
            self._pedir_reconectar(provedor, "o cliente OAuth mudou; conecte de novo em Conectores")

    def cliente_proprio(self, provedor: str) -> dict:
        """Para Ajustes > Modo avançado: se o cliente é o da pessoa, e desde quando."""
        c = _ler(self.pasta / "clientes.json").get(provedor, {})
        return {"proprio": bool(c.get("proprio")), "desde": c.get("desde") if c.get("proprio") else None}

    def voltar_para_o_da_alice(self, provedor: str) -> None:
        d = _ler(self.pasta / "clientes.json")
        if not d.get(provedor, {}).get("proprio"):
            return
        guardado = d.pop(f"{provedor}:alice", None)
        segredo = self.guarda.ler(f"oauth-cliente-alice:{provedor}") if guardado else None
        if guardado and segredo:
            self.guarda.gravar(f"oauth-cliente:{provedor}", segredo, f"Cliente OAuth da Alice ({provedor})", "outro")
            d[provedor] = {"client_id": guardado["client_id"]}
        else:  # sem o da Alice guardado: fica sem cliente, como antes de importar
            d.pop(provedor, None)
            self.guarda.apagar(f"oauth-cliente:{provedor}")
        self.guarda.apagar(f"oauth-cliente-alice:{provedor}")
        _gravar(self.pasta / "clientes.json", d)
        self._pedir_reconectar(provedor, "o cliente OAuth mudou; conecte de novo em Conectores")

    def _pedir_reconectar(self, provedor: str, motivo: str) -> None:
        for arq in sorted(self.pasta.glob("*.json")):
            if arq.name == "clientes.json":
                continue
            cid = arq.stem
            e = self.estado(cid)
            if e.provedor == provedor and self.conectada(cid):
                e.precisa_reconectar, e.motivo = True, motivo
                self._salvar_estado(cid, e)

    def _proprio(self, provedor: str) -> str:
        return _ler(self.pasta / "clientes.json").get(provedor, {}).get("client_id", "")

    def tem_cliente(self, provedor: str) -> bool:
        """Há um app de login para o provedor: o próprio (modo avançado, ``alice-conexao registrar-cliente``) ou o
        que veio com a versão oficial. Sem nenhum, o conector some da tela Conectores."""
        return bool(self._proprio(provedor)) or cliente_oficial(provedor) is not None

    def aviso_nao_verificado(self, provedor: str) -> bool:
        """O Google mostra "não verificou este app" enquanto confere o app oficial. Com o app próprio, não sei."""
        oficial = cliente_oficial(provedor)
        return not self._proprio(provedor) and oficial is not None and not oficial.get("verificado")

    def cliente(self, provedor: str) -> ClienteOAuth:
        cid = self._proprio(provedor)
        if cid:
            segredo = self.guarda.ler(f"oauth-cliente:{provedor}")
            if segredo:
                return ClienteOAuth(cid, segredo)
        oficial = cliente_oficial(provedor)
        if oficial:
            return ClienteOAuth(oficial["client_id"], oficial["client_secret"])
        raise NaoConfigurado(f"esta instalação da Alice não tem a ligação com o {self._provedor(provedor).titulo}")

    @staticmethod
    def _provedor(nome: str) -> Provedor:
        if nome not in PROVEDORES:
            raise NaoConfigurado(f"provedor de login desconhecido: {nome}")
        return PROVEDORES[nome]

    # --- estado de uma conexão --------------------------------------------------------------
    def estado(self, cid: str) -> EstadoConexao:
        d = _ler(self.pasta / f"{cid}.json")
        return EstadoConexao(**{k: v for k, v in d.items() if k in EstadoConexao.__dataclass_fields__})

    def conectada(self, cid: str) -> bool:
        return bool(self.guarda.ler(f"conexao:{cid}"))

    def _salvar_estado(self, cid: str, e: EstadoConexao) -> None:
        _gravar(self.pasta / f"{cid}.json", asdict(e))

    # --- conectar -----------------------------------------------------------------------------
    def fluxo(
        self,
        cid: str,
        provedor: str,
        escopos_curtos: list[str],
        *,
        descobrir_conta: Callable[[str], str] | None = None,
        titulo: str = "",
    ) -> FluxoConexao:
        p = self._provedor(provedor)
        escopos = [p.escopo(e) for e in escopos_curtos]

        def ao_conectar(refresh: str, access: str, concedidos: list[str]) -> str:
            conta = ""
            if descobrir_conta:
                try:
                    conta = descobrir_conta(access)
                except Exception:  # noqa: BLE001 (a conta só serve para mostrar; não derruba a conexão)
                    conta = ""
            rotulo = " · ".join(x for x in (titulo or cid, conta) if x)
            # tipo token por enquanto: o tipo "conexao" chega com as telas do cofre completo (fatia 7)
            self.guarda.gravar(f"conexao:{cid}", refresh, f"Conexão {rotulo}", "token")
            self._salvar_estado(cid, EstadoConexao(provedor, conta, concedidos, _agora()))
            with self._lock:
                self._tokens[cid] = (access, self._relogio() + 3000)
            return conta

        return FluxoConexao(p, self.cliente(provedor), escopos, self.http, ao_conectar)

    # --- usar ---------------------------------------------------------------------------------
    def token(self, cid: str, *, forcar: bool = False) -> str:
        """Access token de vida curta, renovado pelo núcleo. O refresh token não sai daqui."""
        with self._lock:
            atual = self._tokens.get(cid)
            if atual and not forcar and self._relogio() < atual[1] - 60:
                return atual[0]
            e = self.estado(cid)
            refresh = self.guarda.ler(f"conexao:{cid}")
            if not refresh or not e.provedor:
                raise NaoConectado("não está conectado")
            p = self._provedor(e.provedor)
            cliente = self.cliente(e.provedor)
            try:
                corpo = post_token(
                    self.http,
                    p,
                    {
                        "grant_type": "refresh_token",
                        "refresh_token": refresh,
                        "client_id": cliente.client_id,
                        "client_secret": cliente.client_secret,
                    },
                )
            except AcessoRecusado as erro:
                e.precisa_reconectar, e.motivo = True, str(erro)
                self._salvar_estado(cid, e)
                raise
            if e.precisa_reconectar:
                e.precisa_reconectar, e.motivo = False, ""
                self._salvar_estado(cid, e)
            self._tokens[cid] = (corpo["access_token"], self._relogio() + float(corpo.get("expires_in", 3600)))
            return corpo["access_token"]

    def revogar(self, cid: str) -> bool:
        """Desconecta: avisa o provedor (melhor esforço) e apaga do cofre. True se o provedor confirmou."""
        e = self.estado(cid)
        refresh = self.guarda.ler(f"conexao:{cid}")
        confirmou = False
        if refresh and e.provedor in PROVEDORES:
            try:
                r = self.http.post(PROVEDORES[e.provedor].url_revogar, data={"token": refresh}, timeout=20)
                confirmou = r.status_code == 200
            except httpx.HTTPError:
                confirmou = False
        self.guarda.apagar(f"conexao:{cid}")
        with self._lock:
            self._tokens.pop(cid, None)
        (self.pasta / f"{cid}.json").unlink(missing_ok=True)
        return confirmou
