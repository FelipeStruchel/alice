"""O Navegador em Conectores, pela porta de controle (canvas "Alice: navegador no app", aprovado em 20/12/2026).

``GET /navegador`` junta, para a linha do Navegador e as telas dele, o que está espalhado: a peça no catálogo e
no PC (versão, a anterior guardada, a atualização que espera o seu sim e o que ela muda), o andamento de "Ligar o
navegador" (baixando, conferindo, abrindo o Chrome da Alice, testando), a parte no supervisor (religando 2 de 3,
não religou) e se há um Chrome neste computador (ou um Edge). ``POST /navegador/<ação>`` faz:

* ``ligar``: instala do catálogo (ou só liga, se ela já está aqui), religa a Alice e testa abrindo e fechando uma
  página. ``cancelar`` para o download.
* ``desligar``: tira o navegador de Ligados até você ligar de novo (a peça fica no PC).
* ``tentar``: tenta religar depois de "Não religou".
* ``atualizar``, ``ficar``, ``voltar``, ``desinstalar``: os mesmos de Este computador.
* ``atualizar_sozinha`` (``{"sim": true|false}``): as correções entram sozinhas, ou esperam o seu sim.
* ``usar_edge``: a Alice passa a usar o Microsoft Edge deste computador, com um perfil só dela.
* ``instalar_chrome``, ``cancelar_chrome``, ``mostrar_senha``: o Chrome normal, pelo instalador oficial do Google
  (ver ``chrome.py``), e no fim o mesmo teste de ligar. ``vigiar_chrome``: você instala sozinho e a Alice percebe.

Nada aqui mostra caminho, porta ou token: o app só recebe o que a tela escreve.
"""

from __future__ import annotations

import contextlib
import json
import ntpath
import os
import posixpath
import shutil
import sys
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx

from alice_pecas.estado import Estado

from .chrome import InstaladorChrome
from .pecas_controle import AcaoInvalida, Pecas

ID = "navegador"
ACOES = (
    "ligar",
    "cancelar",
    "desligar",
    "tentar",
    "atualizar",
    "ficar",
    "voltar",
    "desinstalar",
    "atualizar_sozinha",
    "usar_edge",
    "instalar_chrome",
    "cancelar_chrome",
    "mostrar_senha",
    "vigiar_chrome",
)
ESPERA_PARTE_S = 120
VIGIA_CHROME_S = 2 * 3600  # "instale você mesmo": a Alice percebe sozinha por até 2 horas
FASES = ("baixando", "abrindo", "testando", "pronto", "erro", "falta_chrome")


def achar_chrome(
    plataforma: str = sys.platform,
    env: dict[str, str] | None = None,
    existe: Callable[[str], bool] = os.path.exists,
    no_path: Callable[[str], str | None] = shutil.which,
) -> dict[str, Any]:
    """O mesmo que o ``acharChrome`` do alice-navegador, para quando ele ainda não está rodando: se há um Chrome
    (ou Chromium) e se há um Edge, sem caminhos."""
    env = dict(os.environ if env is None else env)
    nome = None
    edge = False
    if plataforma.startswith("win"):
        raizes = [env.get(k) for k in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA")]
        raizes = [r for r in raizes if r]
        # os caminhos no jeito do sistema pedido (ntpath/posixpath), não do que roda o teste
        if any(existe(ntpath.join(r, "Google", "Chrome", "Application", "chrome.exe")) for r in raizes):
            nome = "Chrome"
        edge = any(existe(ntpath.join(r, "Microsoft", "Edge", "Application", "msedge.exe")) for r in raizes)
    elif plataforma == "darwin":
        for raiz in ("/Applications", posixpath.join(env.get("HOME", ""), "Applications")):
            if existe(posixpath.join(raiz, "Google Chrome.app")):
                nome = "Chrome"
                break
            if existe(posixpath.join(raiz, "Chromium.app")):
                nome = "Chromium"
        edge = existe("/Applications/Microsoft Edge.app")
    else:
        for exe, n in (
            ("google-chrome", "Chrome"),
            ("google-chrome-stable", "Chrome"),
            ("chromium", "Chromium"),
            ("chromium-browser", "Chromium"),
        ):
            if no_path(exe):
                nome = n
                break
        edge = bool(no_path("microsoft-edge") or no_path("microsoft-edge-stable"))
    return {"achado": nome is not None, "nome": nome, "edge": edge}


class NavegadorPeca:
    def __init__(
        self,
        base: Path,
        pecas: Pecas,
        *,
        parte: Callable[[], dict[str, Any] | None],
        religar: Callable[[], None],
        tentar: Callable[[], None],
        parar: Callable[[str], None] | None = None,
        chamar: Callable[[str, str], tuple[int, dict[str, Any]]] | None = None,
        chrome: Callable[[], dict[str, Any]] = achar_chrome,
        registrar: Callable[[str, str, str], None] | None = None,
        espera_parte_s: float = ESPERA_PARTE_S,
        instalador_chrome: InstaladorChrome | None = None,
        vigia_intervalo_s: float = 5,
    ):
        self.base = Path(base)
        self.pecas = pecas
        self.estado: Estado = pecas.estado
        self._parte = parte
        self._religar = religar
        self._tentar = tentar
        self._parar = parar
        self._chamar = chamar or self._chamar_navegador
        self._chrome = chrome
        self._registrar = registrar or (lambda _n, _p, _m: None)
        self._espera = espera_parte_s
        self._trava = threading.Lock()
        self.ligando: dict[str, Any] | None = None  # {"fase", "erro", "desde"} de "Ligar o navegador"
        self.chrome_inst = instalador_chrome or InstaladorChrome(registrar=self._registrar)
        self._vigia_intervalo = vigia_intervalo_s
        self._vigiando = False

    # ------------------------------------------------------------------ o canal de controle do navegador
    def _chamar_navegador(self, metodo: str, rota: str) -> tuple[int, dict[str, Any]]:
        """Fala com o canal de controle do navegador (porta escolhida pela Alice, token nos dados da peça)."""
        try:
            portas = json.loads((self.base / "run" / "pecas" / f"{ID}.json").read_text(encoding="utf-8"))
            token = (self.estado.pasta_dados(ID) / "admin.token").read_text(encoding="utf-8").strip()
        except (OSError, ValueError):
            return 0, {}
        if not token or "controle" not in portas:
            return 0, {}
        try:
            r = httpx.request(
                metodo,
                f"http://127.0.0.1:{int(portas['controle'])}{rota}",
                headers={"Authorization": f"Bearer {token}"},
                timeout=60,
            )
            return r.status_code, (r.json() if r.content else {})
        except (httpx.HTTPError, ValueError):
            return 0, {}

    # ------------------------------------------------------------------ ler
    def _no_catalogo(self) -> dict[str, Any] | None:
        cat, _ = self.pecas.catalogo()
        if cat is None or ID not in cat.pecas:
            return None
        m = cat.peca(ID)
        inst = self.pecas._instalador(cat)
        tamanho = 0
        with contextlib.suppress(Exception):
            tamanho = int(m.tamanho_download(inst.plataforma, None) or 0)
        return {
            "versao": m.versao,
            "download_bytes": tamanho,
            "novidades": [dict(n) for n in m.novidades],
            "publicado_em": cat.gerado_em,
        }

    def chrome(self, online: bool) -> dict[str, Any]:
        if online:
            codigo, est = self._chamar("GET", "/estado")
            if codigo == 200 and isinstance(est.get("chrome"), dict):
                c = est["chrome"]
                return {"achado": bool(c.get("achado")), "nome": c.get("nome"), "edge": bool(c.get("edge"))}
        return self._chrome()

    def dados(self) -> dict[str, Any]:
        info = self.estado.info(ID) or {}
        lista = next((p for p in self.pecas.listar()["pecas"] if p["id"] == ID), None)
        cat = self._no_catalogo()
        parte = self._parte()
        online = bool(parte and parte.get("situacao") == "funcionando")
        atualizacao = None
        if lista and lista.get("atualizacao"):
            atualizacao = dict(lista["atualizacao"])
            atualizacao["novidades"] = cat["novidades"] if cat and cat["versao"] == atualizacao["para"] else []
        config = info.get("config") or {}
        chrome = self.chrome(online)
        if not chrome["achado"] and info.get("ligada"):
            self._vigiar()  # se você instalar o Chrome por fora, a Alice percebe e liga
        return {
            "no_catalogo": cat is not None,
            "catalogo": {k: cat[k] for k in ("versao", "download_bytes", "publicado_em")} if cat else None,
            "conferido_em": self.pecas.conferido_em,
            "instalada": bool(info),
            "ligada": bool(info.get("ligada")),
            "versao": info.get("versao"),
            "anterior": info.get("anterior"),
            "atualizacao": atualizacao,
            "atualizar_sozinha": info.get("atualizar_sozinha", True) is not False,
            "trabalhando": self.pecas.trabalhando.get(ID),
            "progresso": self.pecas.progresso.get(ID),
            "erro": self.pecas.erros.get(ID, ""),
            "ligando": dict(self.ligando) if self.ligando else None,
            "parte": _parte_publica(parte),
            "chrome": chrome,
            "usa": "edge" if config.get("navegador") == "edge" else "chrome",
            "instalar_chrome": self.chrome_inst.dados() if not chrome["achado"] or self.chrome_inst.estado else None,
        }

    # ------------------------------------------------------------------ agir
    def agir(self, acao: str, corpo: dict[str, Any] | None = None) -> None:
        if acao not in ACOES:
            raise AcaoInvalida(f"ação desconhecida: {acao}")
        corpo = corpo or {}
        info = self.estado.info(ID)
        if acao == "ligar":
            return self.ligar()
        if acao == "cancelar":
            return self.pecas.cancelar_instalacao(ID)
        if acao == "instalar_chrome":
            try:
                return self.chrome_inst.instalar(depois=self._depois_do_chrome)
            except RuntimeError as e:
                raise AcaoInvalida(str(e)) from None
        if acao == "cancelar_chrome":
            try:
                return self.chrome_inst.cancelar()
            except RuntimeError as e:
                raise AcaoInvalida(str(e)) from None
        if acao == "mostrar_senha":
            return self.chrome_inst.mostrar_senha()
        if acao == "vigiar_chrome":
            return self._vigiar()
        if not info:
            raise AcaoInvalida("o navegador não está neste computador")
        if acao == "desligar":
            self.estado.ligar(ID, False)
            self.ligando = None
            self._registrar("info", ID, "desligado por você (continua neste computador)")
            threading.Thread(target=self._religar, name="navegador-desligar", daemon=True).start()
            return None
        if acao == "tentar":
            self._tentar()
            return None
        if acao == "atualizar_sozinha":
            return self.pecas.atualizar_sozinha(ID, bool(corpo.get("sim")))
        if acao == "usar_edge":
            if not self.chrome(online=False)["edge"]:
                raise AcaoInvalida("não achei o Microsoft Edge neste computador")
            self.estado.ajustar(ID, "navegador", "edge")
            self._registrar("info", ID, "passa a usar o Microsoft Edge, com um perfil só da Alice")
            return self._ligar_e_testar(religar=True, ja_instalada=True)
        self.pecas.agir(ID, acao, religar=self._religar, parar=self._parar)
        if acao == "desinstalar":
            # O painel diz: apaga a peça e o Chrome da Alice, com as sessões; as regras de cada site ficam.
            threading.Thread(target=self._apagar_perfil, name="navegador-perfil", daemon=True).start()
        return None

    def _apagar_perfil(self) -> None:
        while self.pecas.trabalhando.get(ID) == "desinstalar":
            time.sleep(0.2)
        if self.estado.info(ID):
            return  # não desinstalou (o erro aparece na tela)
        perfil = self.estado.pasta_dados(ID) / "perfil"
        if perfil.is_dir():
            shutil.rmtree(perfil, ignore_errors=True)
            self._registrar("info", ID, "o Chrome da Alice e as sessões dos sites foram apagados")

    def ligar(self) -> None:
        """Instala do catálogo e liga, ou só liga se a peça já está aqui (você desligou uma vez)."""
        with self._trava:
            if self.pecas.trabalhando.get(ID) or (
                self.ligando and self.ligando["fase"] in ("baixando", "abrindo", "testando")
            ):
                raise AcaoInvalida("o navegador já está ligando")
            info = self.estado.info(ID)
            if info and info.get("ligada") and (self.ligando is None or self.ligando["fase"] == "pronto"):
                raise AcaoInvalida("o navegador já está ligado")  # depois de um erro, ligar é tentar de novo
            self._fase("baixando" if not info else "abrindo")
        if info:
            if not info.get("ligada"):
                self.estado.ligar(ID, True)
                self._registrar("info", ID, "ligado por você")
            self._ligar_e_testar(religar=True, ja_instalada=True)
            return
        try:
            self.pecas.instalar(ID, religar=lambda: self._ligar_e_testar(religar=True, ja_instalada=False))
        except AcaoInvalida:
            self.ligando = None
            raise
        threading.Thread(target=self._vigiar_download, name="navegador-download", daemon=True).start()

    def _vigiar_download(self) -> None:
        """Se o download falhar ou for cancelado, a tela de ligar volta (ou mostra o erro)."""
        while self.pecas.trabalhando.get(ID) == "instalar":
            time.sleep(0.2)
        if self.ligando and self.ligando["fase"] == "baixando":
            erro = self.pecas.erros.get(ID, "")
            self.ligando = {"fase": "erro", "erro": erro, "desde": _agora()} if erro else None

    def _ligar_e_testar(self, *, religar: bool, ja_instalada: bool) -> None:
        def correr() -> None:
            self._fase("abrindo")
            if religar:
                self._religar()
            fim = time.monotonic() + self._espera
            while time.monotonic() < fim:
                p = self._parte() or {}
                if p.get("situacao") == "funcionando":
                    break
                if p.get("situacao") == "parado":
                    self._fase("erro", p.get("motivo") or "o navegador não abriu")
                    return
                time.sleep(0.5)
            else:
                self._fase("erro", "o navegador não respondeu a tempo")
                return
            self._fase("testando")
            codigo, r = self._chamar("POST", "/testar")
            if codigo == 200 and r.get("ok"):
                self._fase("pronto")
                self.chrome_inst.estado = None
                self._registrar("info", ID, "ligado e testado: abriu e fechou uma página")
            elif "chrome_ausente" in str(r.get("erro", "")):
                self._fase("falta_chrome")
                self._registrar("aviso", ID, "falta o Chrome neste computador")
            else:
                self._fase("erro", _sem_codigo(str(r.get("erro") or "o navegador não respondeu ao teste")))
                self._registrar("erro", ID, f"o teste não passou: {r.get('erro') or codigo}")

        if ja_instalada:
            threading.Thread(target=correr, name="navegador-ligar", daemon=True).start()
        else:
            correr()  # já no fio da instalação

    def _depois_do_chrome(self) -> None:
        """O Chrome entrou: liga o navegador (ou só testa, se ele já estava ligado esperando o Chrome)."""
        info = self.estado.info(ID)
        if info and info.get("ligada"):
            self._ligar_e_testar(religar=False, ja_instalada=False)
        else:
            with contextlib.suppress(AcaoInvalida):
                self.ligar()

    def _vigiar(self) -> None:
        with self._trava:
            if self._vigiando:
                return
            self._vigiando = True

        def vigiar() -> None:
            try:
                fim = time.monotonic() + VIGIA_CHROME_S
                while time.monotonic() < fim:
                    if self.chrome_inst.estado and self.chrome_inst.estado["fase"] not in ("erro",):
                        return  # a Alice está instalando: o fim da instalação já liga
                    if self._chrome()["achado"]:
                        self._registrar("info", ID, "achei o Chrome neste computador")
                        self._depois_do_chrome()
                        return
                    time.sleep(self._vigia_intervalo)
            finally:
                self._vigiando = False

        threading.Thread(target=vigiar, name="vigiar-chrome", daemon=True).start()

    def _fase(self, fase: str, erro: str = "") -> None:
        self.ligando = {"fase": fase, "erro": erro, "desde": _agora()}

    def visto(self) -> None:
        """A pessoa viu "O navegador está ligado" (ou o erro): a linha volta ao estado de sempre."""
        if self.ligando and self.ligando["fase"] in ("pronto", "erro", "falta_chrome"):
            self.ligando = None


def _parte_publica(p: dict[str, Any] | None) -> dict[str, Any] | None:
    if not p:
        return None
    return {k: p.get(k) for k in ("situacao", "desde", "caiu_em", "tentativa", "tentativas", "motivo")}


def _sem_codigo(erro: str) -> str:
    """Tira o código do começo ("navegador_indisponivel: o Chrome...") para a frase da tela."""
    cab, _, resto = erro.partition(": ")
    return resto if resto and cab.replace("_", "").isalpha() and cab.islower() else erro


def _agora() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")
