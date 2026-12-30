"""As peças pela porta de controle do supervisor (tela Este computador, aprovada em 19/12/2026).

``GET /pecas`` lista o que está instalado, a versão guardada para voltar, se a peça usa um serviço seu (modo
avançado) e a atualização que espera o seu sim, com o motivo. ``POST /pecas/<id>/<ação>`` faz uma de
cinco coisas: ``atualizar``, ``voltar`` (para a versão guardada), ``desinstalar`` (os dados da peça ficam),
``ficar`` (ficar na versão de agora: a atualização para de pedir até sair uma mais nova) e ``peca_da_alice``
(sair do serviço seu do modo avançado). :meth:`Pecas.atualizar_sozinhas` instala as atualizações que não pedem
o seu sim.

Atualizar e desinstalar levam tempo: rodam num fio próprio e ``GET /pecas`` mostra ``trabalhando`` até
terminar. Trocar de versão ou tirar uma peça pede a Alice religada, então quem chama passa ``religar``.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from alice_pecas import catalogo as cat_mod
from alice_pecas import manifesto as mf
from alice_pecas.estado import Estado
from alice_pecas.instalador import ErroInstalacao, Instalador

ACOES = ("atualizar", "voltar", "desinstalar", "ficar", "peca_da_alice")
_CACHE_S = 600


class AcaoInvalida(ValueError):
    """Pedido que não cabe no estado da peça (409 na porta de controle)."""


class Pecas:
    def __init__(
        self,
        base: Path,
        *,
        catalogo: Callable[[], cat_mod.Catalogo] | None = None,
        instalador: Callable[[cat_mod.Catalogo], Instalador] | None = None,
        registrar: Callable[[str, str, str], None] | None = None,
    ):
        self.base = Path(base)
        self.estado = Estado(self.base)
        self._catalogo = catalogo or (lambda: cat_mod.carregar(max_idade_s=3600))
        self._instalador = instalador or (lambda cat: Instalador(cat, self.base, avisar=lambda _t: None))
        self._registrar = registrar or (lambda _n, _p, _m: None)
        self._trava = threading.Lock()
        self._cat: tuple[float, cat_mod.Catalogo | None, str] | None = None
        self.trabalhando: dict[str, str] = {}  # id -> ação em andamento
        self.erros: dict[str, str] = {}  # id -> o último erro de uma ação
        self.progresso: dict[str, dict[str, int]] = {}  # id -> {"baixado", "total"} enquanto instala
        self.conferido_em: str | None = None  # quando o catálogo foi baixado e a assinatura conferida
        self._cancelar: set[str] = set()  # instalações que a pessoa cancelou (o download para no próximo bloco)

    # ------------------------------------------------------------------ catálogo
    def catalogo(self, *, novo: bool = False) -> tuple[cat_mod.Catalogo | None, str]:
        with self._trava:
            if novo or self._cat is None or time.monotonic() - self._cat[0] > _CACHE_S:
                try:
                    self._cat = (time.monotonic(), self._catalogo(), "")
                    self.conferido_em = time.strftime("%Y-%m-%dT%H:%M:%S%z")
                except (cat_mod.CatalogoInvalido, OSError) as e:
                    self._cat = (time.monotonic(), None, str(e))
            return self._cat[1], self._cat[2]

    # ------------------------------------------------------------------ listar
    def listar(self) -> dict[str, Any]:
        instaladas = self.estado.instaladas()
        cat, erro = self.catalogo()
        novas: dict[str, dict[str, Any]] = {}
        if cat is not None:
            for a in self._instalador(cat).atualizacoes():
                novas[a["id"]] = a
        pecas = []
        for pid, info in sorted(instaladas.items()):
            m = mf.de_dict(info["manifesto"]) if info.get("manifesto") else None
            nova = novas.get(pid)
            if nova and info.get("ficar_em") == nova["para"]:
                nova = None
            pecas.append(
                {
                    "id": pid,
                    "titulo": m.titulo if m else pid,
                    "versao": info.get("versao"),
                    "anterior": info.get("anterior"),
                    "ligada": bool(info.get("ligada")),
                    "servico_seu": bool(info.get("pasta_dev")),
                    "variante": info.get("variante"),
                    "atualizacao": {"para": nova["para"], "espera_voce": nova["espera_voce"]} if nova else None,
                    "atualizar_sozinha": info.get("atualizar_sozinha", True) is not False,
                    "trabalhando": self.trabalhando.get(pid),
                    "erro": self.erros.get(pid, ""),
                }
            )
        return {"pecas": pecas, "catalogo_erro": erro}

    # ------------------------------------------------------------------ atualizar sozinha
    def atualizar_sozinhas(self, religar: Callable[[], None]) -> list[str]:
        """As atualizações que não pedem o seu sim (mesmo modelo, mesma permissão, download do mesmo tamanho) vão
        sozinhas; as outras esperam em Este computador. Devolve as peças que começaram a atualizar."""
        cat, _ = self.catalogo(novo=True)
        if cat is None:
            return []
        feitas = []
        for a in self._instalador(cat).atualizacoes():
            pid = a["id"]
            info = self.estado.info(pid) or {}
            if a["espera_voce"] or pid in self.trabalhando or info.get("ficar_em") == a["para"]:
                continue
            if info.get("atualizar_sozinha") is False:  # "Atualizar sozinho" desligado no painel da peça
                continue
            self.trabalhando[pid] = "atualizar"
            self.erros.pop(pid, None)
            self._fazer(pid, "atualizar", religar, None)
            feitas.append(pid)
        return feitas

    # ------------------------------------------------------------------ instalar (Ajustes > Memória)
    def instalar(self, pid: str, *, religar: Callable[[], None], config: dict[str, str] | None = None) -> None:
        """Instala uma peça do catálogo que ainda não está no PC, num fio próprio; ``progresso`` mostra os bytes."""
        if pid in self.trabalhando:
            raise AcaoInvalida(f"{pid} já está em {self.trabalhando[pid]}")
        if self.estado.info(pid):
            raise AcaoInvalida(f"{pid} já está instalada")
        cat, erro = self.catalogo(novo=True)
        if cat is None:
            raise AcaoInvalida(f"catálogo indisponível: {erro}")
        try:
            m = cat.peca(pid)
        except (KeyError, cat_mod.CatalogoInvalido):
            raise AcaoInvalida(f"{pid} não está no catálogo") from None
        inst = self._instalador(cat)
        total = m.tamanho_download(inst.plataforma, inst.variante(m, inst.config_de(m, config)))
        self.progresso[pid] = {"baixado": 0, "total": int(total or 0)}
        self.trabalhando[pid] = "instalar"
        self.erros.pop(pid, None)
        threading.Thread(
            target=self._instalar, args=(pid, cat, config, religar), name=f"peca-{pid}", daemon=True
        ).start()

    def _instalar(self, pid: str, cat: cat_mod.Catalogo, config: dict[str, str] | None, religar: Callable[[], None]):
        prog = self.progresso[pid]

        def baixar(url: str, destino: Path, _avisar: Callable[[str], None]) -> None:
            import httpx

            with httpx.stream("GET", url, follow_redirects=True, timeout=httpx.Timeout(30, read=120)) as r:
                r.raise_for_status()
                with destino.open("wb") as f:
                    for bloco in r.iter_bytes(1 << 20):
                        if pid in self._cancelar:
                            raise ErroInstalacao("cancelado")
                        f.write(bloco)
                        prog["baixado"] += len(bloco)

        try:
            self._registrar("info", pid, "instalando")
            inst = self._instalador(cat)
            inst._baixar = baixar
            info = inst.instalar(pid, config=config, ligar=True)
            self._registrar("info", pid, f"instalada, versão {info['versao']}")
            religar()
        except Exception as e:  # noqa: BLE001 (um download pode falhar de vários jeitos; a tela mostra o erro)
            if pid in self._cancelar:
                self._registrar("info", pid, "instalação cancelada; o que já tinha baixado foi apagado")
            else:
                self.erros[pid] = str(e)
                self._registrar("erro", pid, f"não deu para instalar: {e}")
        finally:
            self._cancelar.discard(pid)
            self.trabalhando.pop(pid, None)
            self.progresso.pop(pid, None)

    def cancelar_instalacao(self, pid: str) -> None:
        """Para o download no próximo bloco; o instalador apaga o que já tinha baixado."""
        if self.trabalhando.get(pid) != "instalar":
            raise AcaoInvalida(f"{pid} não está instalando")
        self._cancelar.add(pid)

    def atualizar_sozinha(self, pid: str, sim: bool) -> None:
        """Liga ou desliga, para uma peça, as atualizações que não pedem o seu sim."""
        if not self.estado.info(pid):
            raise AcaoInvalida(f"{pid} não está instalada")
        with self.estado.mudar() as d:
            d["pecas"][pid]["atualizar_sozinha"] = bool(sim)
        self._registrar("info", pid, "atualiza sozinha" if sim else "só atualiza com o seu sim")

    def atualizar_sozinha_todas(self, sim: bool) -> None:
        """A chave de Versões do núcleo e das peças (Ajustes > Modo avançado): a mesma escolha em todas as peças."""
        for pid in self.estado.instaladas():
            self.atualizar_sozinha(pid, sim)

    # ------------------------------------------------------------------ agir
    def agir(
        self, pid: str, acao: str, *, religar: Callable[[], None], parar: Callable[[str], None] | None = None
    ) -> None:
        if acao not in ACOES:
            raise AcaoInvalida(f"ação desconhecida: {acao}")
        info = self.estado.info(pid)
        if not info:
            raise AcaoInvalida(f"{pid} não está instalada")
        if pid in self.trabalhando:
            raise AcaoInvalida(f"{pid} já está em {self.trabalhando[pid]}")
        if acao == "peca_da_alice" and not info.get("pasta_dev"):
            raise AcaoInvalida(f"{pid} já é a peça da Alice")
        if acao == "voltar" and not info.get("anterior"):
            raise AcaoInvalida(f"{pid} não tem versão anterior guardada")
        if acao in ("atualizar", "ficar") and info.get("pasta_dev"):
            raise AcaoInvalida(f"{pid} usa um serviço seu; atualize por lá")
        if acao == "ficar":
            cat, _ = self.catalogo()
            nova = next((a for a in self._instalador(cat).atualizacoes() if a["id"] == pid), None) if cat else None
            if not nova:
                raise AcaoInvalida(f"{pid} não tem atualização esperando")
            with self.estado.mudar() as d:
                d["pecas"][pid]["ficar_em"] = nova["para"]
            self._registrar("info", pid, f"fica na {info.get('versao')} (não atualiza para a {nova['para']})")
            return
        self.trabalhando[pid] = acao
        self.erros.pop(pid, None)
        threading.Thread(target=self._fazer, args=(pid, acao, religar, parar), name=f"peca-{pid}", daemon=True).start()

    def _fazer(self, pid: str, acao: str, religar: Callable[[], None], parar: Callable[[str], None] | None) -> None:
        try:
            if acao == "atualizar":
                cat, erro = self.catalogo(novo=True)
                if cat is None:
                    raise ErroInstalacao(f"catálogo indisponível: {erro}")
                self._registrar("info", pid, "atualizando")
                info = self._instalador(cat).instalar(pid, ligar=bool((self.estado.info(pid) or {}).get("ligada")))
                self._registrar("info", pid, f"atualizada para a {info['versao']}")
            elif acao == "voltar":
                info = self._instalador(cat_mod.Catalogo()).voltar(pid)
                self._registrar("info", pid, f"voltou para a {info['versao']}")
            elif acao == "peca_da_alice":
                # Sai do serviço seu (modo avançado): volta a versão guardada da Alice, ou instala a do catálogo.
                with self.estado.mudar() as d:
                    d["pecas"][pid].pop("pasta_dev", None)
                    versao = d["pecas"][pid].get("versao")
                if not (versao and self.estado.pasta_versao(pid, versao).is_dir()):
                    cat, erro = self.catalogo(novo=True)
                    if cat is None:
                        raise ErroInstalacao(f"catálogo indisponível: {erro}")
                    self._instalador(cat).instalar(pid, ligar=True)
                self._registrar("info", pid, "voltou para a peça da Alice")
            elif acao == "desinstalar":
                if parar:  # no Windows, a pasta de uma peça rodando não sai
                    parar(pid)
                self._instalador(cat_mod.Catalogo()).remover(pid)
                self._registrar("info", pid, "desinstalada (os dados ficaram guardados)")
            religar()
        except (ErroInstalacao, OSError, RuntimeError, KeyError) as e:
            self.erros[pid] = str(e)
            self._registrar("erro", pid, f"não deu para {acao}: {e}")
        finally:
            self.trabalhando.pop(pid, None)
