"""O supervisor da Alice com porta de controle: ``alice supervisor``.

Um processo que fica de pé enquanto o app de PC estiver aberto (ou como serviço do sistema) e cuida de ligar,
desligar e religar cada parte da Alice. Ele responde só em ``127.0.0.1``, numa porta livre, e só a quem mostra a
chave dele (``Authorization: Bearer``). A porta e o pid ficam em ``~/.alice/run/controle.json`` e a chave em
``~/.alice/run/controle.token``, os dois só do seu usuário. O app de PC e a linha de comando usam a mesma porta.

    GET  /estado                      a Alice e cada parte (funcionando, ligando, na fila, tentando de novo, parado)
    POST /ligar | /desligar | /reiniciar
    POST /partes/<nome>/reiniciar | /desligar | /tentar
    GET  /registros?parte=&so_problemas=1&linhas=300&para_copiar=1
    POST /sair                        desliga tudo e encerra o supervisor (o app de PC fechando)
    GET  /config                      o config.toml como está
    POST /config/conferir             {"texto"} → {"erros": [{"linha", "mensagem"}]}
    PUT  /config                      {"texto"}: confere, grava e reinicia a Alice
    GET  /memoria                     Ajustes > Memória: grafo, busca, peças, chaves (só se existem) e medição
    POST /memoria/grafo               {"ligado", "provedor", "limite_mes", "limite_dia"} (só o que mudou)
    GET  /conectores/cliente          Modo avançado: o cliente OAuth do Google é o seu? desde quando
    POST /conectores/cliente          {"texto"}: o JSON do Google Cloud vira o seu cliente (o da Alice fica guardado)
    POST /conectores/cliente/voltar   volta para o cliente da Alice
    POST /memoria/busca               {"jeito": pc|voyage|palavras, "modelos": lite|padrao, "aceito"}
    POST /memoria/chave               {"qual", "valor", "guardar"} → {"resultado": ok|recusou|rede}
    POST /memoria/banco/testar        {"endereco", "usuario", "senha", "docker"} → {"resultado": ok|recusou|...}
    POST /memoria/banco               os mesmos e "abrir_docker": usa o banco que já existe (só se conectar)
    POST /memoria/banco/voltar        volta para a peça da Alice (o grafo é montado de novo a partir do log)
    POST /docker/abrir                abre o Docker Desktop e tenta a Memória em grafo de novo
    POST /memoria/medir               {"testar"}: mede este PC (e a busca já ligada) num fio próprio
    POST /pecas/<id>/instalar         instala uma peça do catálogo; /memoria mostra o progresso
    POST /pecas/atualizar_sozinha     {"sim"}: liga ou desliga "Atualizar sozinha" em todas as peças de uma vez
    GET  /navegador                   o Navegador em Conectores: catálogo, versão, ligando, religando, Chrome
    POST /navegador/<ação>            ligar, cancelar, desligar, tentar, atualizar, ficar, voltar, desinstalar,
                                      atualizar_sozinha {"sim"}, usar_edge, visto (ver navegador_peca.py)
    GET  /voce | POST /voce {"nome"}  como a Alice chama a pessoa (vale na hora)
    GET  /grafo/reconstrucao          Modo avançado: a reconstrução do grafo (andando, parou e por quê, pronta)
    GET  /grafo/reconstrucao/estimativa?de_novo=1   lembranças, custo, tempo e o que sobra no mês
    POST /grafo/reconstrucao[/continuar|/parar]     apaga e reconstrói; segue de onde parou; para

Desligar uma parte vale até a próxima vez que a Alice ligar. Uma parte que cai é religada até 3 vezes, com 30 s
entre as tentativas (o :class:`~alice_lancador.cli.Religador`); depois fica "parado" até alguém pedir de novo.
"""

from __future__ import annotations

import contextlib
import hmac
import io
import json
import os
import re
import secrets
import signal
import threading
import time
import tomllib
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

from alice import pessoa
from alice_sistema import arquivos

from .config import RELAY_PADRAO, Config, carregar
from .conta import Conta, ContaErro
from .grafo_controle import Reconstrucao
from .memoria_controle import Memoria, testar_busca_ligada
from .navegador_peca import NavegadorPeca
from .pecas_controle import AcaoInvalida, Pecas
from .processos import Gerente

ESPERA_ENTRE_TENTATIVAS_S = 30
TENTATIVAS = 3
_HOST_LOCAL = re.compile(r"^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$")
_HORA = re.compile(r"^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) ?(.*)$")
_ERRO = re.compile(r"\b(error|erro|exception|traceback|fatal|critical)\b", re.I)
_AVISO = re.compile(r"\b(warn|warning|aviso)\b", re.I)
# Telefones: +55 11 91234-5678, (11) 91234-5678, 5511912345678@c.us e parecidos. Ficam de fora ao copiar.
_TELEFONE = re.compile(
    r"(?<![\w.])(?:\d{10,15}(?:@[cg]\.us)?|\+?\(?\d{2,3}\)?[\s.-]?(?:\d{2}[\s.-]?)?\d{4,5}[\s.-]?\d{4})(?![\w.])"
)


def agora_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


# --- situação de cada parte -------------------------------------------------------------------------------------


@dataclass
class Parte:
    nome: str
    titulo: str
    peca: bool
    situacao: str = "na_fila"  # na_fila, ligando, funcionando, tentando, parado, desligada, fora
    detalhe: str = ""
    desde: str = field(default_factory=agora_iso)
    caiu_em: str | None = None
    tentativa: int = 0
    proxima_em: float | None = None  # time.time() da próxima tentativa
    motivo: str = ""

    def mudar(self, situacao: str, **extra: Any) -> None:
        if situacao != self.situacao:
            self.desde = agora_iso()
        self.situacao = situacao
        for k, v in extra.items():
            setattr(self, k, v)

    def como_dict(self) -> dict[str, Any]:
        d = {
            "nome": self.nome,
            "titulo": self.titulo,
            "peca": self.peca,
            "situacao": self.situacao,
            "detalhe": self.detalhe,
            "desde": self.desde,
            "caiu_em": self.caiu_em,
            "tentativa": self.tentativa,
            "tentativas": TENTATIVAS,
            "motivo": self.motivo,
        }
        d["proxima_em_s"] = max(0, round(self.proxima_em - time.time())) if self.proxima_em else None
        return d


class Supervisao:
    """O estado da Alice neste PC e as operações sobre ele. Uma operação por vez (ligar, desligar, reiniciar);
    o estado pode ser lido a qualquer momento."""

    def __init__(
        self,
        base: Path,
        *,
        gerente: Callable[[Config], Gerente] | None = None,
        espera_s: float = ESPERA_ENTRE_TENTATIVAS_S,
        avisar: Callable[[str], None] | None = None,
    ):
        self.base = Path(base)
        self._fabrica = gerente or (lambda cfg: Gerente(cfg))
        self.espera_s = espera_s
        self.estado = "desligada"  # desligada, ligando, ligada, desligando
        self.desde = agora_iso()
        self.como = ""
        self.partes: dict[str, Parte] = {}
        self.g: Gerente | None = None
        self._ativos: list[Any] = []
        self._desligadas: set[str] = set()  # pedidas por você; valem até a próxima vez que a Alice ligar
        self._trava = threading.RLock()  # protege o estado
        self._op = threading.Lock()  # uma operação de cada vez
        self._cancelar = threading.Event()
        self._fio: threading.Thread | None = None
        self.pasta_logs = self.base / "logs"
        self.pasta_logs.mkdir(parents=True, exist_ok=True)
        self._avisar = avisar or (lambda _t: None)
        self.fim = threading.Event()  # pedido de sair (POST /sair ou SIGTERM)
        self.ao_ligar: list[Callable[[], None]] = []  # depois de "Alice ligada" (a reconstrução do grafo continua)
        try:
            self.api_url = carregar(self.base, criar=False).api.url
        except (ValueError, OSError):
            self.api_url = "http://127.0.0.1:8766"

    # --- registro do próprio supervisor ------------------------------------------------------------------------
    def registrar(self, nivel: str, parte: str, msg: str) -> None:
        """Uma linha em ``logs/supervisor.log``. ``parte`` só entra no texto quando ele não fala dela."""
        if parte != "supervisor" and parte not in msg.lower():
            msg = f"{parte}: {msg}"
        linha = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {nivel} {msg}\n"
        with contextlib.suppress(OSError), (self.pasta_logs / "supervisor.log").open("a", encoding="utf-8") as f:
            f.write(linha)
        self._avisar(linha.rstrip())

    # --- leitura -----------------------------------------------------------------------------------------------
    def instantaneo(self) -> dict[str, Any]:
        with self._trava:
            partes = [p.como_dict() for p in self.partes.values()]
            for d in partes:  # o banco que já existia diz o que está fazendo enquanto liga (abrindo o Docker)
                c = next((c for c in self._ativos if c.nome == d["nome"]), None)
                if d["situacao"] == "ligando" and c is not None and getattr(c, "motivo", None):
                    d["motivo"] = c.motivo()
            problema = any(p["situacao"] == "parado" for p in partes)
            return {
                "alice": {
                    "estado": self.estado,
                    "desde": self.desde,
                    "como": self.como,
                    "problema": problema,
                    "versao": versao_alice(),
                    "api": self.api_url,
                },
                "partes": partes,
            }

    # --- operações ---------------------------------------------------------------------------------------------
    def ligar(self, como: str = "", *, esperar: bool = False) -> bool:
        """Começa a ligar em segundo plano. Devolve False se a Alice já está ligada ou ligando."""
        with self._trava:
            if self.estado in ("ligando", "ligada"):
                return False
            self.estado, self.desde, self.como = "ligando", agora_iso(), como
            self._cancelar.clear()
        self._fio = threading.Thread(target=self._ligar, name="ligar", daemon=True)
        self._fio.start()
        if esperar:
            self._fio.join()
        return True

    def _montar(self) -> list[Any]:
        from .cli import _pronto

        cfg = carregar(self.base)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            g = self._fabrica(cfg)
        for linha in buf.getvalue().splitlines():
            if linha.strip():
                self.registrar("aviso", "supervisor", linha.strip())
        g.carimbar = True
        self.g = g
        self.api_url = cfg.api.url
        ativos, fora = [], []
        for c in g.componentes:
            if c.nome == "no" and not g.no_registrado():
                fora.append((c, "Este PC ainda não está ligado a uma conta da Alice."))
                continue
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                ok = _pronto(cfg, c)
            if ok:
                ativos.append(c)
            else:
                fora.append((c, buf.getvalue().strip().removeprefix(f"{c.titulo}:").strip()))
        with self._trava:
            self.partes = {c.nome: Parte(c.nome, c.titulo, c.peca) for c in g.componentes}
            for c, motivo in fora:
                self.partes[c.nome].mudar("fora", motivo=motivo)
        return ativos

    def _ligar(self) -> None:
        with self._op:
            self._desligadas.clear()
            self.registrar("info", "supervisor", "ligando a Alice")
            try:
                ativos = self._montar()
            except Exception as ex:  # noqa: BLE001 (config errada, por exemplo: a Alice fica desligada e diz por quê)
                self.registrar("erro", "supervisor", f"não deu para ligar: {ex}")
                with self._trava:
                    self.estado, self.desde = "desligada", agora_iso()
                    self.como = f"erro: {ex}"
                return
            self._ativos = ativos
            for c in ativos:
                if self._cancelar.is_set():
                    break
                self._subir(c)
            with self._trava:
                cancelado = self._cancelar.is_set()
                if not cancelado:
                    self.estado, self.desde = "ligada", agora_iso()
            if not cancelado:
                self.registrar("info", "supervisor", "Alice ligada")
                for f in self.ao_ligar:
                    threading.Thread(target=f, daemon=True).start()

    def ambiente_grafo(self) -> tuple[str, dict[str, str]] | None:
        """O python e o ambiente da alice-api, quando a Alice está ligada com o grafo (para reconstruir)."""
        with self._trava:
            if self.estado != "ligada" or self.g is None:
                return None
            api = next((c for c in self._ativos if c.nome == "api"), None)
            if api is None or api.ambiente.get("ALICE_GRAFO") != "neo4j":
                return None
            return self.g.py, dict(api.ambiente)

    def _subir(self, c: Any) -> bool:
        p = self.partes[c.nome]
        with self._trava:
            p.mudar("ligando", motivo="")
        ok = self.g.iniciar(c, avisar=lambda t, c=c: self.registrar("info", c.nome, t.strip()))
        with self._trava:
            if ok:
                p.mudar("funcionando", tentativa=0, proxima_em=None, caiu_em=None, motivo="")
            else:
                motivo = (c.motivo() if getattr(c, "motivo", None) else "") or "não subiu"
                p.mudar("parado", motivo=motivo, tentativa=0)
                if c.nome != "api":
                    self.registrar("erro", c.nome, "não subiu; a Alice segue sem esta parte")
        if c.peca and getattr(self.g, "supervisor", None):
            self.g.supervisor.anotar(c.nome, "de_pe" if ok else "nao_subiu")
        return ok

    def desligar(self, como: str = "", *, esperar: bool = True) -> None:
        self._cancelar.set()

        def fazer() -> None:
            with self._op:
                with self._trava:
                    if self.estado == "desligada":
                        return
                    self.estado = "desligando"
                self.registrar("info", "supervisor", "desligando a Alice")
                for c in reversed(self._ativos):
                    if self.g is not None:
                        self.g.parar(c, avisar=lambda t, c=c: self.registrar("info", c.nome, t.strip()))
                with self._trava:
                    for p in self.partes.values():
                        if p.situacao != "fora":
                            p.mudar("desligada", proxima_em=None)
                    self.estado, self.desde, self.como = "desligada", agora_iso(), como
                self.registrar("info", "supervisor", "Alice desligada")

        if esperar:
            fazer()
        else:
            threading.Thread(target=fazer, name="desligar", daemon=True).start()

    def reiniciar(self, como: str = "") -> None:
        self.desligar(como)
        self.ligar(como)

    def _componente(self, nome: str) -> Any:
        for c in self._ativos:
            if c.nome == nome:
                return c
        raise KeyError(nome)

    def conferir_parte(self, nome: str, acao: str) -> Any:
        with self._trava:
            if self.estado != "ligada":
                raise EstadoErrado("a Alice não está ligada")
        try:
            c = self._componente(nome)
        except KeyError:
            raise EstadoErrado(f"{nome} não está entre as partes ligadas") from None
        if acao == "desligar" and nome == "api":
            raise EstadoErrado("a Alice (núcleo) não se desliga sozinha: use Desligar")
        return c

    def parte(self, nome: str, acao: str) -> None:
        """reiniciar, desligar ou tentar (de novo, depois de parado). Só com a Alice ligada."""
        c = self.conferir_parte(nome, acao)
        with self._op:
            p = self.partes[nome]
            if acao in ("desligar", "reiniciar"):
                self.g.parar(c, avisar=lambda t: self.registrar("info", nome, t.strip()))
            if acao == "desligar":
                self._desligadas.add(nome)
                with self._trava:
                    p.mudar("desligada", proxima_em=None, motivo="desligada por você até a Alice ligar de novo")
                self.registrar("info", nome, "desligada por você")
                return
            self._desligadas.discard(nome)
            self.registrar("info", nome, "subindo de novo, a pedido")
            self._subir(c)

    def acordar_no(self) -> None:
        """O acesso da conta saiu: sobe o nó agora, sem religar a Alice inteira."""
        with self._trava:
            if self.estado != "ligada" or self.g is None:
                return
        with self._op:
            if any(c.nome == "no" for c in self._ativos) or not self.g.no_registrado():
                return
            c = next((c for c in self.g.componentes if c.nome == "no"), None)
            if c is None:
                return
            self._ativos.append(c)
            self.registrar("info", "no", "este PC entrou numa conta com acesso: subindo o nó")
            self._subir(c)

    def parar_no(self) -> None:
        """Saiu da conta: o nó para e fica fora até entrar de novo."""
        with self._op:
            c = next((c for c in self._ativos if c.nome == "no"), None)
            if c is None or self.g is None:
                return
            self.g.parar(c, avisar=lambda t: self.registrar("info", "no", t.strip()))
            self._ativos.remove(c)
            with self._trava:
                if "no" in self.partes:
                    self.partes["no"].mudar("fora", motivo="Este PC saiu da conta da Alice.")

    # --- religar o que cai -------------------------------------------------------------------------------------
    def rodada(self) -> None:
        """Chamada a cada poucos segundos: confere cada parte ligada e religa o que caiu."""
        with self._trava:
            if self.estado != "ligada" or self.g is None:
                return
        for c in list(self._ativos):
            if self._cancelar.is_set():
                return
            p = self.partes.get(c.nome)
            if p is None or c.nome in self._desligadas or p.situacao in ("parado", "desligada", "fora"):
                continue
            if p.situacao == "tentando" and p.proxima_em and time.time() < p.proxima_em:
                continue
            if p.situacao == "funcionando" and not self.g.caiu(c):
                continue
            if not self._op.acquire(blocking=False):
                return  # uma operação (desligar, por exemplo) está acontecendo
            try:
                self._religar(c, p)
            finally:
                self._op.release()

    def _religar(self, c: Any, p: Parte) -> None:
        with self._trava:
            if p.situacao == "funcionando":
                p.caiu_em = agora_iso()
                self.registrar("aviso", "supervisor", f"{c.nome} caiu")
            n = p.tentativa + 1
            if n > TENTATIVAS:
                p.mudar("parado", proxima_em=None, motivo=f"não voltou depois de {TENTATIVAS} tentativas")
                self.registrar("erro", "supervisor", f"{c.nome} não voltou depois de {TENTATIVAS} tentativas; parado")
                if c.peca and getattr(self.g, "supervisor", None):
                    self.g.supervisor.anotar(c.nome, "nao_religou", tentativas=TENTATIVAS)
                return
            p.mudar("tentando", tentativa=n, proxima_em=None)
        self.registrar("aviso", "supervisor", f"{c.nome}: tentativa {n} de {TENTATIVAS}")
        ok = self.g.iniciar(c, avisar=lambda t: self.registrar("info", c.nome, t.strip()))
        with self._trava:
            if ok:
                p.mudar("funcionando", tentativa=0, proxima_em=None, caiu_em=None, motivo="")
                self.registrar("info", "supervisor", f"{c.nome} voltou")
            elif n >= TENTATIVAS:
                p.mudar("parado", proxima_em=None, motivo=f"não voltou depois de {TENTATIVAS} tentativas")
                self.registrar("erro", "supervisor", f"{c.nome} não voltou depois de {TENTATIVAS} tentativas; parado")
            else:
                p.proxima_em = time.time() + self.espera_s
                self.registrar("aviso", "supervisor", f"{c.nome}: nova tentativa em {self.espera_s:.0f} s")


class EstadoErrado(RuntimeError):
    pass


def versao_alice() -> str:
    from importlib.metadata import PackageNotFoundError, version

    try:
        return version("alice")
    except PackageNotFoundError:  # pragma: no cover (rodando da pasta, sem instalar)
        return "0.0.0"


# --- registros -----------------------------------------------------------------------------------------------


_UVICORN = {"INFO:": "info", "DEBUG:": "info", "WARNING:": "aviso", "ERROR:": "erro", "CRITICAL:": "erro"}


def _nivel(texto: str) -> tuple[str, str]:
    primeira, _, resto = texto.partition(" ")
    if primeira in ("info", "aviso", "erro"):
        return primeira, resto
    if primeira in _UVICORN:  # o "INFO:     " do uvicorn vira só o nível
        return _UVICORN[primeira], resto.lstrip()
    if _ERRO.search(texto):
        return "erro", texto
    if _AVISO.search(texto):
        return "aviso", texto
    return "info", texto


# Linha de acesso do uvicorn de um pedido que deu certo: '127.0.0.1:60202 - "GET /api/saude HTTP/1.1" 200 OK'.
_ACESSO_OK = re.compile(r'^\S+:\d+ - "[A-Z]+ \S+ HTTP/[\d.]+" [123]\d\d\b')


def ler_registros(
    pasta_logs: Path,
    partes: Iterable[str] | None = None,
    *,
    so_problemas: bool = False,
    linhas: int = 300,
    mascarar: Callable[[str], str] | None = None,
) -> list[dict[str, str]]:
    """As últimas linhas de cada parte, juntas na ordem do tempo. Linha sem hora (continuação de um erro) fica
    com a hora da anterior. ``mascarar`` tira segredos e telefones (para copiar)."""
    nomes = list(partes) if partes else sorted(p.stem for p in pasta_logs.glob("*.log"))
    todas: list[tuple[str, int, dict[str, str]]] = []
    for nome in nomes:
        arq = pasta_logs / f"{nome}.log"
        if not arq.is_file() or not re.fullmatch(r"[a-z0-9_-]+", nome):
            continue
        with arq.open("rb") as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - 512 * 1024))
            texto = f.read().decode("utf-8", errors="replace")
        hora, nivel = "", "info"
        for i, bruta in enumerate(texto.splitlines()[-(linhas * 2) :]):
            if not bruta.strip() or bruta.startswith("--- iniciado em"):
                continue
            m = _HORA.match(bruta)
            if m:
                hora = m.group(1)
                nivel, msg = _nivel(m.group(2))
            else:
                msg = bruta.rstrip()  # continuação (um traceback): a hora e o nível da linha de cima
            if _ACESSO_OK.match(msg):  # o acesso de cada pedido que deu certo (o app pergunta a cada 2 s) só polui
                continue
            d = {"hora": hora[11:], "data": hora[:10], "nivel": nivel, "parte": nome, "texto": msg}
            todas.append((hora, nome == "supervisor", i, d))
    todas.sort(key=lambda t: t[:3])  # no mesmo segundo, o supervisor por último: ele reage ao que as partes disseram
    out = [t[3] for t in todas if not so_problemas or t[3]["nivel"] != "info"][-linhas:]
    if mascarar:
        for d in out:
            d["texto"] = mascarar(d["texto"])
    return out


def mascarador(base: Path) -> Callable[[str], str]:
    """Tira dos registros o que estiver no cofre, os segredos reconhecíveis e os números de telefone."""
    from alice.redacao import redigir

    cofre = None
    if (base / "cofre.db").exists():
        try:
            from alice.cofre import Cofre

            cofre = Cofre(base / "cofre.db", base / "cofre.key")
        except Exception:  # noqa: BLE001 (sem a chave do cofre, segue com o resto da redação)
            cofre = None

    def mascarar(texto: str) -> str:
        if cofre is not None:
            texto = cofre.mascarar(texto)
        texto = redigir(texto).texto
        return _TELEFONE.sub("[telefone]", texto)

    return mascarar


# --- config.toml pela tela ----------------------------------------------------------------------------------


def conferir_config(texto: str, base: Path) -> list[dict[str, Any]]:
    """Os erros do texto como a tela mostra: linha e o que está errado, em português."""
    try:
        dados = tomllib.loads(texto)
    except tomllib.TOMLDecodeError as e:
        m = re.search(r"line (\d+)", str(e))
        return [{"linha": int(m.group(1)) if m else None, "mensagem": "o arquivo não está no formato TOML."}]
    from . import config as cfgmod

    erros: list[dict[str, Any]] = []
    secoes = {
        "embedding": cfgmod.ConfigEmbedding,
        "api": cfgmod.ConfigApi,
        "no": cfgmod.ConfigNo,
        "whatsapp": cfgmod.ConfigWhatsApp,
        "navegador": cfgmod.ConfigNavegador,
    }
    for nome, valor in dados.items():
        if nome not in secoes:
            erros.append({"linha": _linha_da_secao(texto, nome), "mensagem": f"a seção [{nome}] não existe."})
            continue
        if not isinstance(valor, dict):
            erros.append({"linha": _linha_da_chave(texto, None, nome), "mensagem": f"{nome} precisa ser uma seção."})
            continue
        cls = secoes[nome]
        for chave, v in valor.items():
            if chave == "ambiente" and nome == "api":
                continue
            if chave not in cls.__dataclass_fields__:
                linha = _linha_da_chave(texto, nome, chave)
                erros.append({"linha": linha, "mensagem": f"{chave} não existe em [{nome}]."})
                continue
            padrao = cls.__dataclass_fields__[chave].default
            if isinstance(padrao, bool) and not isinstance(v, bool):
                erros.append(
                    {"linha": _linha_da_chave(texto, nome, chave), "mensagem": f"{chave} precisa ser true ou false."}
                )
            elif (
                isinstance(padrao, (int, float))
                and not isinstance(padrao, bool)
                and (isinstance(v, bool) or not isinstance(v, (int, float)))
            ):
                exemplo = 30 if "espera" in chave else padrao
                erros.append(
                    {
                        "linha": _linha_da_chave(texto, nome, chave),
                        "mensagem": f"{chave} precisa ser um número, como {exemplo}.",
                    }
                )
            elif isinstance(padrao, str) and not isinstance(v, str):
                erros.append(
                    {
                        "linha": _linha_da_chave(texto, nome, chave),
                        "mensagem": f"{chave} precisa ser um texto, entre aspas.",
                    }
                )
    return erros


def _linha_da_secao(texto: str, secao: str) -> int | None:
    for i, linha in enumerate(texto.splitlines(), 1):
        if re.match(rf"^\s*\[\s*{re.escape(secao)}\s*[\].]", linha):
            return i
    return None


def _linha_da_chave(texto: str, secao: str | None, chave: str) -> int | None:
    dentro = secao is None
    for i, linha in enumerate(texto.splitlines(), 1):
        s = linha.strip()
        if s.startswith("["):
            dentro = secao is not None and bool(re.match(rf"^\[\s*{re.escape(secao)}\s*\]", s))
            continue
        if dentro and re.match(rf"^{re.escape(chave)}\s*=", s):
            return i
    return None


# --- a porta de controle -------------------------------------------------------------------------------------


@dataclass
class Porta:
    porta: int
    token: str
    servidor: ThreadingHTTPServer


def arquivos_controle(base: Path) -> tuple[Path, Path]:
    run = Path(base) / "run"
    return run / "controle.json", run / "controle.token"


def ler_controle(base: Path) -> tuple[str, str] | None:
    """(url, token) do supervisor que está rodando, ou None."""
    info, tok = arquivos_controle(base)
    try:
        d = json.loads(info.read_text(encoding="utf-8"))
        token = arquivos.ler_privado(tok, nome="a chave do supervisor").strip()
    except (OSError, ValueError):
        return None
    return f"http://127.0.0.1:{int(d['porta'])}", token


def _religar_se_ligada(sup: Supervisao) -> None:
    if sup.estado in ("ligada", "ligando"):
        sup.reiniciar("peças")


def _parar_parte(sup: Supervisao, nome: str) -> None:
    with contextlib.suppress(EstadoErrado, KeyError, ValueError):
        sup.conferir_parte(nome, "desligar")
        sup.parte(nome, "desligar")


def _parte(sup: Supervisao, nome: str) -> dict[str, Any] | None:
    p = sup.partes.get(nome)
    return p.como_dict() if p else None


def _tentar_parte(sup: Supervisao, nome: str) -> None:
    """Tentar de novo depois de "Não religou" (o mesmo de Este computador)."""
    sup.conferir_parte(nome, "tentar")
    threading.Thread(target=sup.parte, args=(nome, "tentar"), daemon=True).start()


def sobre(base: Path) -> dict[str, Any]:
    """O que Este computador mostra além das partes: quem pensa e a ligação com o celular (o relay)."""
    try:
        cfg = carregar(base, criar=False)
        llm = cfg.api.ambiente.get("ALICE_LLM", "claude-cli")
        no_ativo = cfg.no.ativo
    except (ValueError, OSError):
        llm, no_ativo = "claude-cli", False
    relay = None
    with contextlib.suppress(OSError, ValueError):
        relay = json.loads((base / "no" / "no.json").read_text(encoding="utf-8")).get("relay")
    nomes = {
        "claude-cli": ("Claude", "Com a sua assinatura."),
        "falso": ("Modelo de teste", "Responde um texto fixo, sem rede."),
    }
    nome, detalhe = nomes.get(llm, (llm, ""))
    return {"llm": {"id": llm, "nome": nome, "detalhe": detalhe}, "relay": relay, "no_ativo": no_ativo}


def servir(
    sup: Supervisao,
    base: Path,
    porta: int = 0,
    pecas: Pecas | None = None,
    memoria: Memoria | None = None,
    conta: Conta | None = None,
    reconstrucao: Reconstrucao | None = None,
    navegador: NavegadorPeca | None = None,
) -> Porta:
    token = secrets.token_urlsafe(32)
    base = Path(base)

    class Tratador(BaseHTTPRequestHandler):
        server_version = "alice-supervisor"
        sys_version = ""

        def log_message(self, *_a: Any) -> None:  # sem barulho no terminal
            return

        def _responder(self, status: int, corpo: Any = None) -> None:
            dados = b"" if corpo is None else json.dumps(corpo, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(dados)))
            self.end_headers()
            self.wfile.write(dados)

        def _autorizado(self) -> bool:
            if not _HOST_LOCAL.match(self.headers.get("Host", "")):
                self._responder(403, {"erro": "host não permitido"})
                return False
            if self.headers.get("Origin"):  # nenhuma página da web fala com o supervisor
                self._responder(403, {"erro": "origem não permitida"})
                return False
            cab = self.headers.get("Authorization", "")
            if not (cab.startswith("Bearer ") and hmac.compare_digest(cab[7:].strip().encode(), token.encode())):
                self._responder(401, {"erro": "falta a chave do supervisor"})
                return False
            return True

        def _corpo(self) -> dict[str, Any]:
            n = int(self.headers.get("Content-Length") or 0)
            if n > 256 * 1024:
                raise ValueError("corpo grande demais")
            dados = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(dados, dict):
                raise ValueError("corpo inválido")
            return dados

        def do_GET(self) -> None:  # noqa: N802
            if not self._autorizado():
                return
            u = urlsplit(self.path)
            q = {k: v[-1] for k, v in parse_qs(u.query).items()}
            if u.path == "/estado":
                return self._responder(200, sup.instantaneo())
            if u.path == "/registros":
                partes = [p for p in q.get("parte", "").split(",") if p] or None
                return self._responder(
                    200,
                    {
                        "linhas": ler_registros(
                            sup.pasta_logs,
                            partes,
                            so_problemas=q.get("so_problemas") == "1",
                            linhas=min(int(q.get("linhas") or 300), 2000),
                            mascarar=mascarador(base) if q.get("para_copiar") == "1" else None,
                        ),
                        "pasta": str(sup.pasta_logs),
                    },
                )
            if u.path == "/sobre":
                return self._responder(200, sobre(base))
            if u.path == "/pecas":
                return self._responder(200, pecas.listar() if pecas else {"pecas": [], "catalogo_erro": ""})
            if u.path == "/memoria" and memoria:
                return self._responder(200, memoria.dados())
            if u.path == "/navegador" and navegador:
                return self._responder(200, navegador.dados())
            if u.path == "/voce":
                return self._responder(200, {"nome": pessoa.nome(base)})
            if u.path == "/grafo/reconstrucao" and reconstrucao:
                return self._responder(200, reconstrucao.dados())
            if u.path == "/grafo/reconstrucao/estimativa" and reconstrucao:
                return self._responder(200, reconstrucao.estimativa(de_novo=q.get("de_novo") == "1"))
            if u.path == "/conectores/cliente":
                return self._responder(200, _conexoes(base).cliente_proprio("google"))
            if conta and u.path == "/conta":
                return self._responder(200, conta.dados(atualizar=q.get("atualizar") == "1"))
            if conta and u.path == "/conta/pedidos":
                return self._conta(lambda: conta.pedidos())
            if u.path == "/config":
                arq = base / "config.toml"
                texto = arq.read_text(encoding="utf-8") if arq.exists() else ""
                return self._responder(200, {"texto": texto, "arquivo": str(arq)})
            return self._responder(404, {"erro": "não existe"})

        def do_POST(self) -> None:  # noqa: N802
            if not self._autorizado():
                return
            try:
                corpo = self._corpo()
            except ValueError as e:
                return self._responder(400, {"erro": str(e)})
            como = str(corpo.get("como") or "")[:40]
            caminho = urlsplit(self.path).path
            if caminho == "/ligar":
                return self._responder(202 if sup.ligar(como) else 200, sup.instantaneo())
            if caminho == "/desligar":
                sup.desligar(como, esperar=False)
                return self._responder(202, sup.instantaneo())
            if caminho == "/reiniciar":
                threading.Thread(target=sup.reiniciar, args=(como,), daemon=True).start()
                return self._responder(202, sup.instantaneo())
            if caminho == "/config/conferir":
                return self._responder(200, {"erros": conferir_config(str(corpo.get("texto", "")), base)})
            if caminho == "/docker/abrir":  # Este computador, Docker 2: abre o Docker Desktop e tenta o grafo de novo
                from .banco_grafo import abrir_docker

                if not abrir_docker():
                    return self._responder(409, {"erro": "não consegui abrir o Docker Desktop"})
                with contextlib.suppress(EstadoErrado):
                    sup.conferir_parte("grafo", "tentar")
                    threading.Thread(target=sup.parte, args=("grafo", "tentar"), daemon=True).start()
                return self._responder(202, sup.instantaneo())
            m = re.fullmatch(r"/partes/([a-z0-9_-]+)/(reiniciar|desligar|tentar)", caminho)
            if m:
                try:
                    sup.conferir_parte(*m.groups())
                except EstadoErrado as e:
                    return self._responder(409, {"erro": str(e)})
                threading.Thread(target=sup.parte, args=m.groups(), daemon=True).start()
                return self._responder(202, sup.instantaneo())
            if pecas and caminho == "/pecas/atualizar_sozinha":
                pecas.atualizar_sozinha_todas(corpo.get("sim") is True)
                return self._responder(200, pecas.listar())
            m = re.fullmatch(r"/pecas/([a-z0-9_-]+)/(atualizar|voltar|desinstalar|ficar|peca_da_alice)", caminho)
            if m and pecas:
                try:
                    pecas.agir(
                        *m.groups(), religar=lambda: _religar_se_ligada(sup), parar=lambda n: _parar_parte(sup, n)
                    )
                except AcaoInvalida as e:
                    return self._responder(409, {"erro": str(e)})
                return self._responder(202, pecas.listar())
            if navegador and (m := re.fullmatch(r"/navegador/([a-z_]+)", caminho)):
                try:
                    if m.group(1) == "visto":
                        navegador.visto()
                    else:
                        navegador.agir(m.group(1), corpo)
                except (AcaoInvalida, EstadoErrado, KeyError) as e:
                    return self._responder(409, {"erro": str(e).strip("'")})
                return self._responder(202, navegador.dados())
            if pecas and (m := re.fullmatch(r"/pecas/([a-z0-9_-]+)/instalar", caminho)):
                try:
                    pecas.instalar(m.group(1), religar=lambda: _religar_se_ligada(sup))
                except AcaoInvalida as e:
                    return self._responder(409, {"erro": str(e)})
                return self._responder(202, memoria.dados() if memoria else pecas.listar())
            if memoria and caminho.startswith("/memoria"):
                return self._memoria(caminho, corpo)
            if reconstrucao and (m := re.fullmatch(r"/grafo/reconstrucao(/continuar|/parar)?", caminho)):
                acao = {None: reconstrucao.comecar, "/continuar": reconstrucao.continuar, "/parar": reconstrucao.parar}
                try:
                    return self._responder(200, acao[m.group(1)]())
                except AcaoInvalida as e:
                    return self._responder(409, {"erro": str(e)})
            if caminho == "/voce":  # o nome vale na hora: os prompts leem o arquivo a cada conversa
                try:
                    return self._responder(200, {"nome": pessoa.gravar_nome(str(corpo.get("nome", "")), base)})
                except ValueError as e:
                    return self._responder(409, {"erro": str(e)})
            if caminho == "/conectores/cliente":  # Modo avançado: Cliente OAuth próprio
                from alice.conexoes import NaoConfigurado, ler_json_do_google

                try:
                    cliente = ler_json_do_google(str(corpo.get("texto", "")))
                except NaoConfigurado:
                    return self._responder(409, {"erro": "arquivo"})
                c = _conexoes(base)
                c.registrar_cliente("google", cliente, proprio=True)
                return self._responder(200, c.cliente_proprio("google"))
            if caminho == "/conectores/cliente/voltar":
                c = _conexoes(base)
                c.voltar_para_o_da_alice("google")
                return self._responder(200, c.cliente_proprio("google"))
            if conta and caminho.startswith("/conta/"):
                return self._rota_conta(caminho, corpo)
            if caminho == "/sair":  # o app de PC fecha: desliga tudo e o supervisor sai (igual nos 3 sistemas)
                sup.fim.set()
                return self._responder(202, {"saindo": True})
            return self._responder(404, {"erro": "não existe"})

        def _conta(self, f: Any) -> None:
            try:
                return self._responder(200, f())
            except ContaErro as e:
                return self._responder(409, {"erro": e.codigo, "mensagem": str(e), **e.dados})

        def _rota_conta(self, caminho: str, corpo: dict[str, Any]) -> None:
            if conta is None:
                return self._responder(404, {"erro": "não existe"})
            acoes = {
                "/conta/google": lambda: conta.google(corpo.get("maquina")),
                "/conta/email": lambda: conta.email(str(corpo.get("email", ""))[:254], corpo.get("maquina")),
                "/conta/email/reenviar": conta.reenviar,
                "/conta/codigo": lambda: conta.codigo(str(corpo.get("codigo", ""))[:12]),
                "/conta/cancelar": conta.cancelar,
                "/conta/sair": conta.sair,
                "/conta/tentar": lambda: conta.dados(atualizar=True),
            }
            if caminho in acoes:
                return self._conta(acoes[caminho])
            m = re.fullmatch(r"/conta/pedidos/([A-Za-z0-9_-]{1,80})/(aprovar|recusar|tirar)", caminho)
            if m:
                return self._conta(lambda: conta.responder(m[1], m[2], str(corpo.get("mensagem", ""))[:300]))
            return self._responder(404, {"erro": "não existe"})

        def _memoria(self, caminho: str, corpo: dict[str, Any]) -> None:
            if memoria is None:
                return self._responder(404, {"erro": "não existe"})

            def religar() -> None:
                threading.Thread(target=_religar_se_ligada, args=(sup,), daemon=True).start()

            try:
                if caminho == "/memoria/grafo":
                    memoria.mudar_grafo(corpo, religar)
                elif caminho == "/memoria/busca":
                    memoria.escolher_busca(
                        str(corpo.get("jeito", "")), corpo.get("modelos"), bool(corpo.get("aceito")), religar
                    )
                elif caminho == "/memoria/banco/testar":  # o banco do grafo que já existe
                    return self._responder(200, memoria.testar_banco(corpo))
                elif caminho == "/memoria/banco":
                    r = memoria.usar_banco(corpo, religar)
                    if r.get("resultado") != "ok":
                        return self._responder(409, {"erro": "teste", **r})
                elif caminho == "/memoria/banco/voltar":
                    memoria.voltar_para_peca(religar, reconstrucao.pedir if reconstrucao else lambda: None)
                elif caminho == "/memoria/chave":
                    r = memoria.chave(
                        str(corpo.get("qual", "")),
                        str(corpo.get("valor", "")),
                        guardar=bool(corpo.get("guardar")),
                        religar=religar,
                    )
                    return self._responder(200, r)
                elif caminho == "/memoria/medir":
                    memoria.medir(testar_busca_ligada(base) if corpo.get("testar") else None)
                    return self._responder(202, memoria.dados())
                else:
                    return self._responder(404, {"erro": "não existe"})
            except AcaoInvalida as e:
                return self._responder(409, {"erro": str(e)})
            return self._responder(200, memoria.dados())

        def do_PUT(self) -> None:  # noqa: N802
            if not self._autorizado():
                return
            if urlsplit(self.path).path != "/config":
                return self._responder(404, {"erro": "não existe"})
            try:
                texto = str(self._corpo().get("texto", ""))
            except ValueError as e:
                return self._responder(400, {"erro": str(e)})
            erros = conferir_config(texto, base)
            if erros:
                return self._responder(422, {"erros": erros})
            arq = base / "config.toml"
            arq.write_text(texto, encoding="utf-8")
            sup.registrar("info", "supervisor", "config.toml salvo pela tela; reiniciando")
            if sup.estado in ("ligada", "ligando"):
                threading.Thread(target=sup.reiniciar, args=("ajustes",), daemon=True).start()
            return self._responder(200, {"salvo": True})

    srv = ThreadingHTTPServer(("127.0.0.1", porta), Tratador)
    srv.daemon_threads = True
    info, tok = arquivos_controle(base)
    arquivos.criar_pasta_privada(info.parent)
    with contextlib.suppress(FileNotFoundError):
        tok.unlink()
    arquivos.gravar_privado(tok, token + "\n", exclusivo=True)
    arquivos.gravar_privado(
        info,
        json.dumps({"porta": srv.server_address[1], "pid": os.getpid(), "inicio": agora_iso()}),
    )
    threading.Thread(target=srv.serve_forever, name="controle", daemon=True).start()
    return Porta(srv.server_address[1], token, srv)


def _conexoes(base: Path) -> Any:
    from alice.conexoes import Conexoes

    return Conexoes(base)


def _relay_da_config(base: Path) -> str:
    try:
        return carregar(base, criar=False).no.relay
    except Exception:  # noqa: BLE001 (config com erro: a conta usa o servidor de sempre)
        return RELAY_PADRAO


def ja_rodando(base: Path) -> bool:
    c = ler_controle(base)
    if c is None:
        return False
    import httpx

    try:
        return httpx.get(c[0] + "/estado", headers={"Authorization": f"Bearer {c[1]}"}, timeout=2).status_code == 200
    except httpx.HTTPError:
        return False


def supervisor(base: Path, *, ligar: bool = False, porta: int = 0) -> int:
    """``alice supervisor``: fica de pé até ser parado (o app de PC fecha, ou SIGTERM)."""
    if ja_rodando(base):
        print("O supervisor da Alice já está rodando neste PC.")
        return 0
    sup = Supervisao(base, avisar=lambda t: print(t, flush=True))
    pecas = Pecas(base, registrar=sup.registrar)
    conta = Conta(
        base,
        lambda: _relay_da_config(base),
        ao_aprovar=lambda: threading.Thread(target=sup.acordar_no, daemon=True).start(),
        ao_sair=lambda: threading.Thread(target=sup.parar_no, daemon=True).start(),
    )
    memoria = Memoria(base, pecas, registrar=sup.registrar)

    def log_do_grafo() -> Path:  # o erro aparece em Registros, na parte da peça Memória em grafo
        pid = memoria.peca("grafo")
        return sup.pasta_logs / f"{pid['id'] if pid else 'grafo'}.log"

    rec = Reconstrucao(base, sup.ambiente_grafo, registrar=sup.registrar, arquivo_log=log_do_grafo)
    sup.ao_ligar.append(rec.vigiar_continuacao)
    rec.comecar_vigia(sup.fim)
    navegador = NavegadorPeca(
        base,
        pecas,
        parte=lambda: _parte(sup, "navegador"),
        religar=lambda: _religar_se_ligada(sup),
        tentar=lambda: _tentar_parte(sup, "navegador"),
        parar=lambda n: _parar_parte(sup, n),
        registrar=sup.registrar,
    )
    p = servir(sup, base, porta, pecas=pecas, memoria=memoria, conta=conta, reconstrucao=rec, navegador=navegador)
    print(f"Supervisor da Alice em 127.0.0.1:{p.porta}", flush=True)
    fim = sup.fim
    for sinal in (signal.SIGTERM, signal.SIGINT):
        with contextlib.suppress(ValueError, OSError):
            signal.signal(sinal, lambda *_: fim.set())
    if ligar:
        sup.ligar("ao abrir")

    def atualizar_pecas() -> None:  # 5 min depois de abrir e a cada 6 h
        espera = 300.0
        while not fim.wait(espera):
            espera = 6 * 3600
            try:
                pecas.atualizar_sozinhas(lambda: _religar_se_ligada(sup))
            except Exception as ex:  # noqa: BLE001 (sem rede ou catálogo fora do ar: tenta na próxima)
                sup.registrar("aviso", "supervisor", f"não deu para procurar atualizações das peças: {ex}")

    threading.Thread(target=atualizar_pecas, name="atualizar-pecas", daemon=True).start()
    with contextlib.suppress(KeyboardInterrupt):
        while not fim.wait(5):
            try:
                sup.rodada()
            except Exception as ex:  # noqa: BLE001 (o supervisor não cai por causa de uma parte)
                sup.registrar("erro", "supervisor", f"conferência falhou: {ex}")
    p.servidor.shutdown()
    rec.encerrar()
    sup.desligar("supervisor parado")
    info, tok = arquivos_controle(base)
    for arq in (info, tok):
        arq.unlink(missing_ok=True)
    return 0
