"""Ponte entre o navegador da Alice (alice-navegador) e a fila de aprovação.

O navegador é outro processo, com um canal de controle em HTTP local (``127.0.0.1:7421``, token próprio em
``~/.config/alice-navegador/admin.token``). Ele avisa por eventos (SSE ``/eventos``) quando uma ação precisa do sim
do Felipe ou quando um passo é dele (login, código, desafio de imagem). Aqui cada pedido vira um item ``navegador``
na fila; o sim dele volta por ``/confirmar``, ``/devolvido``, ``/negar`` ou ``/preencher``.

Login digitado no app: os valores passam por ``preencher`` de passagem, direto para o navegador. Nunca são
gravados (SQLite, log, memória, conversa) nem repetidos em erro. Contrato completo no repositório do navegador,
``docs/confirmacao-pelo-app.md``.
"""

from __future__ import annotations

import base64
import contextlib
import json
import logging
import os
import re
import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx

from .aprovacoes import CANCELADA, FEITA, PENDENTE, RECUSADA, VENCIDA, Aprovacoes, Conflito, PedidoInexistente

log = logging.getLogger("alice.navegador")

CHAVES_LOGIN = ("usuario", "senha", "codigo")
_LIMITE_VALOR = 512


class NavegadorFora(RuntimeError):
    """O navegador não está rodando neste PC (ou não respondeu)."""


class ControleNavegador:
    """Cliente do canal de controle do navegador. Não guarda nada; só repassa."""

    def __init__(self, url: str, token: str, *, cliente: httpx.Client | None = None, timeout: float = 30):
        self.url = url.rstrip("/")
        self._cab = {"Authorization": f"Bearer {token}"}
        self._http = cliente or httpx.Client(timeout=timeout)

    @classmethod
    def do_config(cls, pasta: str | Path | None = None) -> ControleNavegador | None:
        """Lê porta e token da pasta de config do navegador. Sem token = navegador não instalado neste PC."""
        base = Path(pasta or os.environ.get("ALICE_NAV_CONFIG") or "~/.config/alice-navegador").expanduser()
        token_arq = base / "admin.token"
        if not token_arq.is_file():
            return None
        token = token_arq.read_text(encoding="utf-8").strip()
        if not token:
            return None
        porta = 7421
        with contextlib.suppress(OSError, ValueError, TypeError, AttributeError):
            porta = int(json.loads((base / "config.json").read_text(encoding="utf-8")).get("controle", porta))
        with contextlib.suppress(ValueError):  # como peça (etapa 7b), a porta é escolhida pela Alice
            porta = int(os.environ.get("ALICE_NAV_CONTROLE") or porta)
        return cls(f"http://127.0.0.1:{porta}", token)

    def _chamar(self, metodo: str, caminho: str, *, quem: str | None = None, corpo: Any = None) -> httpx.Response:
        cab = dict(self._cab)
        if quem:
            cab["X-Quem"] = quem
        try:
            return self._http.request(metodo, self.url + caminho, headers=cab, json=corpo)
        except httpx.HTTPError:
            raise NavegadorFora("o navegador da Alice não está rodando neste PC") from None

    def _json(self, metodo: str, caminho: str, **kw: Any) -> Any:
        r = self._chamar(metodo, caminho, **kw)
        try:
            dados = r.json() if r.content else None
        except ValueError:
            dados = None
        if r.status_code in (401, 403):
            raise NavegadorFora("o navegador recusou o token de controle")
        if r.status_code >= 500 or (r.status_code >= 400 and not isinstance(dados, dict)):
            raise NavegadorFora("o navegador não conseguiu responder")
        return dados

    def estado(self) -> dict[str, Any]:
        return self._json("GET", "/estado")

    def pendentes(self) -> list[dict[str, Any]]:
        return self._json("GET", "/pendentes") or []

    def logins(self) -> list[dict[str, Any]]:
        return self._json("GET", "/logins") or []

    def config(self) -> dict[str, Any]:
        return self._json("GET", "/config")

    def mudar_config(self, mudanca: dict[str, Any]) -> dict[str, Any]:
        r = self._chamar("POST", "/config", corpo=mudanca)
        if r.status_code == 400:
            raise ValueError(r.json().get("erro", "configuração inválida"))
        if r.status_code != 200:
            raise NavegadorFora("o navegador não conseguiu mudar a configuração")
        return r.json()

    def entrar(self, url: str) -> dict[str, Any]:
        return self._json("POST", "/entrar", corpo={"url": url})

    def parar(self) -> None:
        self._json("POST", "/parar")

    def retomar(self) -> None:
        self._json("POST", "/retomar")

    def confirmar(self, nid: str, quem: str) -> dict[str, Any]:
        return self._json("POST", f"/confirmar/{nid}", quem=quem)

    def negar(self, nid: str, quem: str) -> bool:
        return bool((self._json("POST", f"/negar/{nid}", quem=quem) or {}).get("ok"))

    def devolvido(self, nid: str, quem: str) -> bool:
        return bool((self._json("POST", f"/devolvido/{nid}", quem=quem) or {}).get("ok"))

    def janela(self, nid: str, quem: str) -> bool:
        return bool((self._json("POST", f"/janela/{nid}", quem=quem) or {}).get("ok"))

    def preencher(self, nid: str, valores: dict[str, str], enviar: bool, quem: str) -> dict[str, Any]:
        # 409 é resposta normal aqui (domínio mudou, campos mudaram): o corpo diz o que houve.
        r = self._chamar("POST", f"/preencher/{nid}", quem=quem, corpo={"valores": valores, "enviar": enviar})
        if r.status_code not in (200, 409):
            raise NavegadorFora("o navegador não conseguiu preencher")
        return r.json()

    def imagem(self, nid: str) -> tuple[bytes, str] | None:
        r = self._chamar("GET", f"/pendentes/{nid}/imagem")
        if r.status_code != 200:
            return None
        return r.content, r.headers.get("content-type", "image/jpeg")

    def eventos(self, parar: threading.Event) -> Iterator[dict[str, Any]]:
        """Eventos do navegador, um por vez. Termina quando a conexão cai (quem chama reconecta)."""
        try:
            with self._http.stream(
                "GET", self.url + "/eventos", headers=self._cab, timeout=httpx.Timeout(10, read=60)
            ) as r:
                if r.status_code != 200:
                    raise NavegadorFora("o navegador recusou os eventos")
                dados: list[str] = []
                for linha in r.iter_lines():
                    if parar.is_set():
                        return
                    if linha.startswith("data: "):
                        dados.append(linha[6:])
                    elif linha == "" and dados:
                        ev = _ler_evento(dados)
                        dados = []
                        if ev is not None:
                            yield ev
        except httpx.HTTPError:
            raise NavegadorFora("a conexão com o navegador caiu") from None


def _ler_evento(linhas: list[str]) -> dict[str, Any] | None:
    try:
        ev = json.loads("\n".join(linhas))
    except ValueError:
        return None
    return ev if isinstance(ev, dict) else None


def _resumo(p: dict[str, Any]) -> str:
    dom = p.get("dominio") or "um site"
    if p.get("tipo") == "hand_off":
        if p.get("handoff") in ("login", "senha", "2fa"):
            return f"Entrar na sua conta em **{dom}**"
        return f"Um passo seu em **{dom}**: {p.get('motivo') or 'no navegador'}"
    nome = re.search(r'"([^"]+)"', p.get("elemento") or "")
    verbo = {"click": "Clicar em", "type": "Digitar em", "fill_form": "Digitar em", "select_option": "Escolher em"}
    if nome and p.get("acao") in verbo:
        return f"{verbo[p['acao']]} “{nome.group(1)}” em **{dom}**"
    return f"{p.get('efeito') or 'Uma ação'} em **{dom}**"


def _quem(p: dict[str, Any]) -> str:
    return "app-celular" if p.get("aprovado_onde") == "celular" else "app-pc"


class Navegador:
    """Liga os pedidos do navegador à fila: cria, fecha e executa. O laço de eventos roda numa thread."""

    def __init__(self, controle: ControleNavegador, aprovacoes: Aprovacoes):
        self.controle = controle
        self.fila = aprovacoes
        self._lock = threading.RLock()
        self.online = False
        self.parado = False
        self.conexao: dict[str, Any] = {"estado": "desconhecido"}
        aprovacoes.executores["navegador"] = self._executar
        aprovacoes.ao_recusar["navegador"] = self._ao_recusar

    # --- pedidos -------------------------------------------------------------------------------
    def _item(self, nid: str) -> dict[str, Any] | None:
        return self.fila.por_dado("navegador", "navegador_id", nid)

    def garantir(self, p: dict[str, Any]) -> dict[str, Any]:
        """O item da fila para um pedido do navegador (cria se ainda não existe)."""
        with self._lock:
            existente = self._item(p["id"])
            if existente is not None:
                return existente
            confirmacao = p.get("tipo") == "confirmacao"
            dados = {
                "navegador_id": p["id"],
                "pedido": "confirmacao" if confirmacao else "hand_off",
                "acao": p.get("acao"),
                "handoff": p.get("handoff"),
                "aba": p.get("aba"),
                "dominio": p.get("dominio"),
                "url": p.get("url"),
                "titulo": p.get("titulo"),
                "elemento": p.get("elemento"),
                "efeito": p.get("efeito"),
                "motivo": p.get("motivo"),
                "valores": p.get("valores") or [],
                "campos": p.get("campos") or [],
                "enviar": p.get("enviar"),
                "vence": p.get("vence"),
                "tem_imagem": bool(p.get("temImagem")),
                "sensivel": bool(p.get("sensivel")),
                # no celular, ação sensível pede a digital
                "digital": bool(p.get("sensivel")),
                "resumo": _resumo(p),
            }
            return self.fila.criar(
                "navegador",
                texto=p.get("efeito") or "",
                destino=p.get("dominio") or "",
                por_que=p.get("motivo") or "",
                dados=dados,
                # confirmação vence junto com a do navegador; passo dele (login, desafio) espera o que for
                vence_em=p.get("vence") if confirmacao else None,
            )

    def _fechar(self, nid: str, desfecho: str, quem: str | None, ev: dict[str, Any]) -> None:
        item = self._item(nid)
        if item is None or item["estado"] != PENDENTE:
            return
        if desfecho in ("confirmado", "devolvido", "preenchido"):
            nota = "Você entrou pela janela da Alice." if quem == "janela" else "Feito por outro caminho."
            self.fila.encerrar(item["id"], FEITA, nota)
        elif desfecho == "negado":
            self.fila.encerrar(item["id"], RECUSADA, "Recusado pelo navegador. Nada foi feito.")
        elif desfecho == "vencido":
            self.fila.encerrar(item["id"], VENCIDA, "Ficou sem resposta até o prazo e venceu. Nada foi feito.")
        elif ev.get("motivo") == "dominio_mudou":
            atual = ev.get("dominioAtual") or "outro site"
            self.fila.encerrar(
                item["id"],
                CANCELADA,
                f"A aba saiu de {item['destino'] or 'o site'} para {atual}. Nada foi preenchido nem feito.",
                dados={"dominio_atual": atual, "dominio_mudou": True},
            )
        else:
            self.fila.encerrar(
                item["id"], CANCELADA, "O navegador parou ou reiniciou antes da sua resposta. Nada foi feito."
            )

    def processar(self, ev: dict[str, Any]) -> None:
        """Um evento do navegador (ver o contrato em docs/confirmacao-pelo-app.md do alice-navegador)."""
        tipo = ev.get("tipo")
        if tipo == "pendentes":
            vivos = {p["id"] for p in ev.get("pedidos") or []}
            for p in ev.get("pedidos") or []:
                self.garantir(p)
            # o que está na fila e o navegador já não conhece: ele reiniciou, nada foi feito
            for item in self.fila.listar_estado(PENDENTE):
                nid = (item["dados"] or {}).get("navegador_id")
                if item["tipo"] == "navegador" and nid not in vivos:
                    self._fechar(nid, "cancelado", None, {})
        elif tipo == "pedido" and ev.get("pedido"):
            self.garantir(ev["pedido"])
        elif tipo == "resolvido" and ev.get("id"):
            self._fechar(ev["id"], ev.get("desfecho", "cancelado"), ev.get("quem"), ev)
        elif tipo == "parado":
            self.parado = True
        elif tipo == "retomado":
            self.parado = False
        elif tipo == "navegador":
            self.conexao = {"estado": ev.get("estado", "desconhecido"), "motivo": ev.get("motivo")}

    def laco(self, parar: threading.Event) -> None:
        """Fica ligado aos eventos do navegador; se cair, tenta de novo a cada 5 s."""
        while not parar.is_set():
            try:
                for ev in self.controle.eventos(parar):
                    self.online = True
                    self.processar(ev)
            except NavegadorFora:
                pass
            except Exception:  # noqa: BLE001 (o laço não pode morrer)
                log.exception("eventos do navegador")
            self.online = False
            parar.wait(5)

    # --- o sim dele ----------------------------------------------------------------------------
    def _executar(self, item: dict[str, Any]) -> None:
        d = item["dados"] or {}
        nid = d.get("navegador_id")
        if d.get("pedido") == "hand_off":
            if not self.controle.devolvido(nid, _quem(item)):
                raise RuntimeError("o navegador já não espera este passo")
            return
        r = self.controle.confirmar(nid, _quem(item))
        if (r or {}).get("status") == "erro":
            raise RuntimeError(_erro_acao(r))

    def _ao_recusar(self, item: dict[str, Any]) -> None:
        nid = (item["dados"] or {}).get("navegador_id")
        if nid:
            self.controle.negar(nid, _quem(item))

    def _pendente(self, pid: str) -> dict[str, Any]:
        item = self.fila.obter(pid)
        if item is None or item["tipo"] != "navegador":
            raise PedidoInexistente(pid)
        if item["estado"] != PENDENTE:
            raise Conflito("este pedido já foi resolvido")
        return item

    def preencher(self, pid: str, valores: dict[str, str], *, enviar: bool = True, onde: str = "pc") -> dict[str, Any]:
        """Login digitado no app. Os valores vão direto ao navegador e não ficam em lugar nenhum daqui."""
        item = self._pendente(pid)
        d = item["dados"] or {}
        if d.get("pedido") != "hand_off" or not d.get("campos"):
            raise Conflito("este pedido não tem campos para preencher pelo app")
        limpos = {k: v for k, v in (valores or {}).items() if k in CHAVES_LOGIN and isinstance(v, str) and v}
        if not limpos or any(len(v) > _LIMITE_VALOR for v in limpos.values()):
            raise ValueError("preencha pelo menos um campo")
        quem = "app-celular" if onde == "celular" else "app-pc"
        r = self.controle.preencher(d["navegador_id"], limpos, enviar, quem)
        del limpos, valores  # nada do que foi digitado segue daqui
        if r.get("status") == "ok":
            desfecho = r.get("desfecho", "preenchido")
            nota = {
                "entrou": "Você entrou pelo app.",
                "proximo_passo": "Preenchido. O site pediu mais um passo, que chegou como um pedido novo.",
            }.get(desfecho, "Preenchido pelo app, sem enviar.")
            with self._lock:
                feito = self.fila.encerrar(pid, FEITA, nota)
                proximo = self.garantir(r["proximo"]) if r.get("proximo") else None
            return {"desfecho": desfecho, "pedido": feito, "proximo": proximo}
        erro = r.get("erro")
        if erro == "dominio_mudou":
            self._fechar(d["navegador_id"], "cancelado", None, {"motivo": erro, "dominioAtual": r.get("dominioAtual")})
            return {"desfecho": "dominio_mudou", "pedido": self.fila.obter(pid), "proximo": None}
        if erro == "pedido_desconhecido":
            self._fechar(d["navegador_id"], "cancelado", None, {})
            raise Conflito("o navegador já não espera este login")
        raise Conflito(_erro_preencher(erro))

    def janela(self, pid: str, onde: str = "pc") -> bool:
        item = self._pendente(pid)
        quem = "app-celular" if onde == "celular" else "app-pc"
        return self.controle.janela((item["dados"] or {})["navegador_id"], quem)

    def imagem(self, pid: str) -> dict[str, str] | None:
        item = self.fila.obter(pid)
        if item is None or item["tipo"] != "navegador":
            raise PedidoInexistente(pid)
        if item["estado"] != PENDENTE:
            return None  # a foto só existe enquanto o pedido está aberto
        foto = self.controle.imagem((item["dados"] or {})["navegador_id"])
        if foto is None:
            return None
        conteudo, tipo = foto
        return {"tipo": tipo, "dados": base64.b64encode(conteudo).decode()}

    def entrar(self, url: str) -> dict[str, Any]:
        """Abre o site numa aba da Alice e devolve o item do login na fila."""
        r = self.controle.entrar(url)
        nid = (r or {}).get("id")
        if not nid:
            raise Conflito((r or {}).get("mensagem") or "o navegador não abriu o site")
        p = next((x for x in self.controle.pendentes() if x.get("id") == nid), None)
        if p is None:
            raise Conflito("o navegador não abriu o login")
        return self.garantir(p)

    # --- painel --------------------------------------------------------------------------------
    def resumo(self) -> dict[str, Any]:
        base: dict[str, Any] = {"instalado": True, "online": False, "conexao": self.conexao}
        try:
            est = self.controle.estado()
            self.parado = bool(est.get("parado"))
            base.update(
                online=True,
                parado=self.parado,
                modo=est.get("modo", "cdp"),
                logins=self.controle.logins(),
                config=self.controle.config(),
            )
        except NavegadorFora:
            pass
        return base


_ERROS_ACAO = {
    "confirmacao_negada": "o navegador já não espera esta ação (venceu ou foi recusada)",
    "confirmacao_vencida": "a ação venceu antes do sim",
    "navegador_indisponivel": "o navegador está parado ou desconectado",
    "dominio_mudou": "a aba mudou de site antes do sim; nada foi feito",
}

_ERROS_PREENCHER = {
    "campos_mudaram": "a página mudou desde a foto; digite direto na janela da Alice",
    "valores_invalidos": "algum campo não confere com a página; confira e tente de novo",
    "parado": "o navegador está parado; toque em Retomar antes",
    "erro_motor": "o navegador não conseguiu preencher a página",
}


def _erro_acao(r: dict[str, Any]) -> str:
    return _ERROS_ACAO.get(r.get("erro", ""), "o navegador não conseguiu fazer a ação")


def _erro_preencher(erro: str | None) -> str:
    return _ERROS_PREENCHER.get(erro or "", "o navegador não conseguiu preencher")
