"""A conta deste PC no servidor da Alice (o relay): entrar com o Google ou com código por e-mail, a situação do
pedido de acesso, o nó ligado à conta quando o acesso sai e, para quem cuida do servidor, os pedidos de acesso.

O app de PC chega aqui pela porta de controle do supervisor (``/conta...``). A sessão fica em
``~/.alice/conta.json`` (0600). Sem conta, a Alice funciona só neste PC: só o celular depende dela.
"""

from __future__ import annotations

import contextlib
import json
import platform
import socket
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx

from alice import pessoa
from alice_sistema import arquivos

ARQUIVO = "conta.json"
SAIU = "saiu-da-conta"  # dentro de no/: o nó fica registrado (as chaves e os aparelhos), mas não sobe
TEMPO = 15


class ContaErro(RuntimeError):
    """Algo que a tela mostra como veio: ``codigo`` diz qual aviso, ``dados`` traz o resto (segundos, tentativas)."""

    def __init__(self, codigo: str, mensagem: str = "", **dados: Any):
        super().__init__(mensagem or codigo)
        self.codigo, self.dados = codigo, dados


def sistema() -> str:
    return {"Windows": "Windows", "Darwin": "Mac", "Linux": "Linux"}.get(platform.system(), platform.system())


def maquina() -> str:
    return socket.gethostname().split(".")[0][:80]


class Conta:
    ultimo_erro: str | None = None  # "recusou" ou "google": o último pedido do Google não entrou

    def __init__(
        self,
        base: Path,
        relay_padrao: Callable[[], str],
        *,
        http: httpx.Client | None = None,
        ao_aprovar: Callable[[], None] | None = None,
        ao_sair: Callable[[], None] | None = None,
    ):
        self.base = Path(base)
        self._relay_padrao = relay_padrao
        self.http = http or httpx.Client(timeout=TEMPO)
        self.ao_aprovar, self.ao_sair = ao_aprovar, ao_sair
        self._trava = threading.Lock()
        self.entrada: dict[str, Any] | None = None  # pedido de entrar em andamento
        self.servidor: dict[str, Any] | None = None  # o /v1/saude da última vez
        self.servidor_erro = False
        self.no_erro = ""

    # --- arquivos ------------------------------------------------------------------------------------
    @property
    def _arquivo(self) -> Path:
        return self.base / ARQUIVO

    def _ler(self) -> dict[str, Any]:
        try:
            d = json.loads(self._arquivo.read_text(encoding="utf-8"))
            return d if isinstance(d, dict) else {}
        except (OSError, ValueError):
            return {}

    def _gravar(self, dados: dict[str, Any]) -> None:
        arquivos.gravar_privado(self._arquivo, json.dumps(dados, ensure_ascii=False, indent=2))

    def _no(self) -> dict[str, Any]:
        try:
            return json.loads((self.base / "no" / "no.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def relay(self) -> str:
        """O servidor da conta: o de uma conta já entrada, o do nó já registrado, ou o da configuração."""
        return (self._ler().get("relay") or self._no().get("relay") or self._relay_padrao()).rstrip("/")

    # --- falar com o relay ---------------------------------------------------------------------------
    def _pedir(self, metodo: str, caminho: str, *, sessao: bool = False, **kw: Any) -> httpx.Response:
        cab = kw.pop("headers", {})
        if sessao:
            s = self._ler().get("sessao")
            if not s:
                raise ContaErro("sem_conta", "este PC não entrou numa conta")
            cab["Authorization"] = f"Bearer {s}"
        try:
            r = self.http.request(metodo, f"{self.relay()}{caminho}", headers=cab, **kw)
        except httpx.HTTPError as e:
            self.servidor_erro = True
            raise ContaErro("servidor", "não consegui falar com o servidor da Alice") from e
        self.servidor_erro = False
        if r.status_code == 401 and sessao:  # a sessão foi encerrada no servidor: fica sem conta
            self._esquecer()
            raise ContaErro("sem_conta", "a sessão terminou; entre de novo")
        return r

    @staticmethod
    def _json(r: httpx.Response) -> dict[str, Any]:
        try:
            d = r.json()
            return d if isinstance(d, dict) else {}
        except ValueError:
            return {}

    def conferir_servidor(self) -> dict[str, Any] | None:
        try:
            r = self._pedir("GET", "/v1/saude")
        except ContaErro:
            self.servidor = None
            return None
        self.servidor = self._json(r) if r.status_code == 200 else None
        self.servidor_erro = self.servidor is None
        return self.servidor

    # --- o estado que a tela mostra ------------------------------------------------------------------
    def dados(self, *, atualizar: bool = False) -> dict[str, Any]:
        if atualizar or self.servidor is None:
            self.conferir_servidor()
            if atualizar and self._ler().get("sessao"):
                with contextlib.suppress(ContaErro):
                    self.atualizar()
        salvo = self._ler()
        no = self._no()
        entrada = dict(self.entrada) if self.entrada else None
        if entrada:
            entrada.pop("segredo", None)
            if entrada.get("reenviar_em"):
                entrada["reenviar_em_s"] = max(0, int(entrada["reenviar_em"] - time.time()))
        relay = self.relay()
        return {
            "relay": relay,
            "servidor": salvo.get("servidor") or relay.split("://")[-1],
            "servidor_fora": self.servidor_erro,
            "entrar": (self.servidor or {}).get("entrar") or {"google": False, "email": False},
            "conta": salvo.get("conta"),
            "entrada": entrada,
            "aviso": self.ultimo_erro,
            "maquina": maquina(),
            "sistema": sistema(),
            "no": {
                "registrado": bool(no.get("no_id")),
                "nome": no.get("nome") or "",
                "ligado": bool(no.get("no_id")) and not (self.base / "no" / SAIU).exists(),
                "erro": self.no_erro,
            },
        }

    def _entrou(self, resposta: dict[str, Any]) -> None:
        self._gravar(
            {
                "relay": self.relay(),
                "servidor": self.relay().split("://")[-1],
                "sessao": resposta["sessao"],
                "conta": resposta["conta"],
                "atualizado_em": int(time.time()),
            }
        )
        self.entrada = None
        if resposta["conta"].get("situacao") == "aprovada":
            self.ligar_no()

    def _esquecer(self) -> None:
        with contextlib.suppress(FileNotFoundError):
            self._arquivo.unlink()

    def atualizar(self) -> dict[str, Any] | None:
        """Relê a conta no servidor. Quando o acesso sai, liga o nó."""
        salvo = self._ler()
        if not salvo.get("sessao"):
            return None
        r = self._pedir("GET", "/v1/conta", sessao=True)
        if r.status_code != 200:
            return salvo.get("conta")
        conta = self._json(r).get("conta")
        antes = (salvo.get("conta") or {}).get("situacao")
        salvo.update(conta=conta, atualizado_em=int(time.time()))
        self._gravar(salvo)
        if conta and conta.get("situacao") == "aprovada" and (antes != "aprovada" or not self._no_ligado()):
            self.ligar_no()
        return conta

    # --- entrar com o Google -------------------------------------------------------------------------
    def _corpo(self) -> dict[str, str]:
        return {"nome": pessoa.nome(self.base), "maquina": self.nome_pc or maquina(), "sistema": sistema()}

    nome_pc = ""  # "Nome deste computador" (passo Sua conta): o nome do nó no celular e na lista de aparelhos

    def mudar_nome_pc(self, nome: str | None) -> None:
        limpo = " ".join(str(nome or "").split())[:80]
        if limpo:
            self.nome_pc = limpo

    def google(self, nome_pc: str | None = None) -> dict[str, Any]:
        self.mudar_nome_pc(nome_pc)
        r = self._pedir("POST", "/v1/entrar/google", json=self._corpo())
        if r.status_code != 200:
            raise ContaErro("google", self._json(r).get("erro", "o servidor não abriu o Google"))
        d = self._json(r)
        endereco = str(d.get("endereco", ""))
        if not endereco.startswith(f"{self.relay()}/"):  # o PC só abre páginas do próprio servidor
            raise ContaErro("google", "endereço inesperado do servidor")
        self.ultimo_erro = None
        with self._trava:
            self.entrada = {
                "metodo": "google",
                "pedido": d["pedido"],
                "segredo": d["segredo"],
                "endereco": endereco,
                "vale_ate": d.get("vale_ate"),
                "erro": None,
            }
        threading.Thread(target=self._esperar_google, args=(d["pedido"],), daemon=True).start()
        return self.dados()

    def _esperar_google(self, pedido: str) -> None:
        while True:
            e = self.entrada
            if not e or e.get("pedido") != pedido:
                return  # cancelou ou começou outro
            if e.get("vale_ate") and time.time() > e["vale_ate"]:
                self.entrada = None  # passou dos 10 minutos: a tela volta para os botões, sem erro
                return
            try:
                r = self._pedir("POST", f"/v1/entrar/{pedido}/esperar", json={"segredo": e["segredo"]}, timeout=40)
            except ContaErro:
                time.sleep(5)
                continue
            d = self._json(r)
            if self.entrada is not e:
                return
            if d.get("situacao") == "entrou":
                self._entrou(d)
                return
            if d.get("situacao") == "erro":
                self.entrada = None
                self.ultimo_erro = "recusou" if d.get("erro") == "recusou" else "google"
                return

    # --- entrar com código por e-mail -----------------------------------------------------------------
    def email(self, endereco: str, nome_pc: str | None = None) -> dict[str, Any]:
        self.mudar_nome_pc(nome_pc)
        corpo: dict[str, Any] = {**self._corpo(), "email": endereco.strip()}
        e = self.entrada
        if e and e.get("metodo") == "email" and e.get("email") == endereco.strip().lower():
            corpo.update(pedido=e["pedido"], segredo=e["segredo"])
        r = self._pedir("POST", "/v1/entrar/email", json=corpo)
        d = self._json(r)
        if r.status_code == 429 and d.get("erro") == "cedo":
            raise ContaErro("cedo", "", reenviar_em_s=d.get("reenviar_em_s", 45))
        if r.status_code != 200:
            raise ContaErro(str(d.get("erro") or "envio"), str(d.get("mensagem") or ""))
        with self._trava:
            self.entrada = {
                "metodo": "email",
                "email": endereco.strip().lower(),
                "pedido": d["pedido"],
                "segredo": d["segredo"],
                "reenviar_em": time.time() + int(d.get("reenviar_em_s", 45)),
                "vale_ate": d.get("vale_ate"),
                "erro": None,
            }
        self.ultimo_erro = None
        return self.dados()

    def reenviar(self) -> dict[str, Any]:
        e = self.entrada
        if not e or e.get("metodo") != "email":
            raise ContaErro("pedido", "não há código pedido")
        return self.email(e["email"])

    def codigo(self, codigo: str) -> dict[str, Any]:
        e = self.entrada
        if not e or e.get("metodo") != "email":
            raise ContaErro("pedido", "não há código pedido")
        r = self._pedir(
            "POST", "/v1/entrar/email/conferir", json={"pedido": e["pedido"], "segredo": e["segredo"], "codigo": codigo}
        )
        d = self._json(r)
        if r.status_code == 200 and d.get("situacao") == "entrou":
            self._entrou(d)
            return self.dados()
        erro = str(d.get("erro") or "nao_confere")
        if erro == "travado":
            raise ContaErro("travado", "", travado_ate=d.get("travado_ate"))
        raise ContaErro(erro, "", restam=d.get("restam"))

    def cancelar(self) -> dict[str, Any]:
        self.entrada = None
        self.ultimo_erro = None
        return self.dados()

    # --- o nó ligado à conta -------------------------------------------------------------------------
    def _no_ligado(self) -> bool:
        return bool(self._no().get("no_id")) and not (self.base / "no" / SAIU).exists()

    def ligar_no(self) -> None:
        """Com o acesso aprovado: registra a chave deste PC na conta (ou leva para a conta o nó que já existia) e
        avisa o supervisor para subir o nó."""
        from alice_no.cli import RegistroFalhou, registrar_no
        from alice_no.estado import Estado

        salvo = self._ler()
        estado = Estado(self.base / "no")
        nome = self.nome_pc or self._no().get("nome") or maquina()
        try:
            if estado.registrado and estado.relay != self.relay():
                raise RegistroFalhou(f"este PC já está ligado a outro servidor ({estado.relay})")
            registrar_no(
                estado, self.relay(), None, nome, http=self.http, sessao=salvo.get("sessao"), de_novo=estado.registrado
            )
        except RegistroFalhou as e:
            self.no_erro = str(e)
            return
        self.no_erro = ""
        with contextlib.suppress(FileNotFoundError):
            (self.base / "no" / SAIU).unlink()
        if self.ao_aprovar:
            self.ao_aprovar()

    def sair(self) -> dict[str, Any]:
        """Sair da conta: o celular para de achar este PC. Conversas e memória ficam; as chaves do nó também, para
        entrar de novo sem parear o celular outra vez."""
        with contextlib.suppress(ContaErro):
            self._pedir("POST", "/v1/conta/sair", sessao=True)
        self._esquecer()
        self.entrada = None
        if self._no().get("no_id"):
            arquivos.gravar_privado(self.base / "no" / SAIU, "")
        if self.ao_sair:
            self.ao_sair()
        return self.dados()

    # --- pedidos de acesso (só quem cuida do servidor) ------------------------------------------------
    def pedidos(self) -> dict[str, Any]:
        r = self._pedir("GET", "/v1/pedidos", sessao=True)
        if r.status_code != 200:
            raise ContaErro("pedidos", self._json(r).get("erro", "sem acesso aos pedidos"))
        return self._json(r)

    def responder(self, conta_id: str, acao: str, mensagem: str = "") -> dict[str, Any]:
        if acao not in ("aprovar", "recusar", "tirar"):
            raise ContaErro("acao", "ação desconhecida")
        corpo = {"mensagem": mensagem} if acao == "recusar" else None
        r = self._pedir("POST", f"/v1/pedidos/{conta_id}/{acao}", sessao=True, json=corpo)
        if r.status_code != 200:
            raise ContaErro("pedidos", self._json(r).get("erro", "não deu"))
        return self.pedidos()
