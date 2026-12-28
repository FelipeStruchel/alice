"""Reconstruir o grafo pelo app de PC (Ajustes > Modo avançado).

A reconstrução roda ``alice-grafo reconstruir`` num processo próprio, com o mesmo ambiente da alice-api (provedor,
chave, banco do grafo e limites), e grava o andamento num arquivo que a tela lê. Quando para no limite do mês ou
de 24 horas, a Alice continua sozinha de onde parou (``alice-grafo derivar``), sem apagar de novo: no mês seguinte,
quando as 24 horas passam ou quando você sobe o limite em Memória. Se o app ou o PC fecha no meio, ela continua
quando a Alice liga de novo.

O estado fica em ``~/.alice/run/grafo-reconstrucao.json``:

    fase     "andando" | "parou" | "pronta"
    motivo   (parou) "voce" | "limite_mes" | "limite_dia" | "erro"
"""

from __future__ import annotations

import contextlib
import json
import os
import subprocess
import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from alice_sistema import processos

from .pecas_controle import AcaoInvalida

ESTIMATIVA_S = 300  # o custo fica guardado por 5 minutos (quadro 7)
ESPERA_ESTIMATIVA_S = 180
TENTAR_DIA_S = 3600  # parou no limite de 24 horas: tenta continuar a cada hora
VIGIA_S = 300

# Ambiente de quem roda: (python, ambiente da alice-api) ou None quando não dá (Alice ou grafo desligados).
Ambiente = Callable[[], "tuple[str, dict[str, str]] | None"]


def agora_iso() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def motivo_de(parou_por: str | None) -> str:
    """O texto do derivador vira o motivo que a tela mostra."""
    if not parou_por:
        return "erro"
    if "no mês" in parou_por:
        return "limite_mes"
    if "em 24 horas" in parou_por:
        return "limite_dia"
    return "erro"


class Reconstrucao:
    def __init__(
        self,
        base: Path,
        ambiente: Ambiente,
        *,
        registrar: Callable[[str, str, str], None] | None = None,
        arquivo_log: Callable[[], Path] | None = None,
        popen: Callable[..., Any] = subprocess.Popen,
        rodar: Callable[..., Any] = subprocess.run,
        relogio: Callable[[], float] = time.time,
    ):
        self.base = Path(base)
        self.pasta = self.base / "run"
        self.pasta.mkdir(parents=True, exist_ok=True)
        self.arquivo = self.pasta / "grafo-reconstrucao.json"
        self.progresso = self.pasta / "grafo-progresso.json"
        self._ambiente = ambiente
        self._registrar = registrar or (lambda _n, _p, _m: None)
        self._arquivo_log = arquivo_log or (lambda: self.base / "logs" / "grafo-reconstrucao.log")
        self._popen, self._rodar, self._relogio = popen, rodar, relogio
        self._trava = threading.RLock()
        self._proc: Any = None
        self._estimativa: tuple[float, dict[str, Any]] | None = None
        self._tentou_dia = 0.0

    # ------------------------------------------------------------------ arquivo de estado
    def _ler(self) -> dict[str, Any]:
        try:
            return json.loads(self.arquivo.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def _gravar(self, d: dict[str, Any]) -> None:
        tmp = self.arquivo.with_suffix(".tmp")
        tmp.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self.arquivo)

    def _progresso(self) -> dict[str, Any]:
        try:
            return json.loads(self.progresso.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def _somar(self, d: dict[str, Any]) -> dict[str, Any]:
        """O estado com o andamento do processo de agora somado ao que já tinha entrado antes."""
        p = self._progresso()
        out = dict(d)
        if not p:  # o processo ainda não escreveu nada: o que já tinha entrado antes
            out.setdefault("feitas", d.get("base_feitas", 0))
            out.setdefault("gasto_usd", d.get("base_gasto", 0.0))
        else:
            out["feitas"] = d.get("base_feitas", 0) + int(p.get("feitas", 0))
            out["total"] = d.get("base_feitas", 0) + int(p.get("total", d.get("total", 0) - d.get("base_feitas", 0)))
            out["gasto_usd"] = round(d.get("base_gasto", 0.0) + float(p.get("gasto_usd", 0.0)), 4)
        return out

    # ------------------------------------------------------------------ o que a tela lê
    def rodando(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def dados(self) -> dict[str, Any]:
        with self._trava:
            d = self._ler()
            if d.get("fase") == "pedida":  # vai começar quando a Alice ligar: para a tela, já está andando
                d = {**d, "fase": "andando", "feitas": 0, "gasto_usd": 0.0}
            out = self._somar(d) if d.get("fase") == "andando" and "base_feitas" in d else d
            return {
                "pode": self._ambiente() is not None,
                **{k: out.get(k) for k in ("fase", "motivo", "feitas", "total", "gasto_usd", "inicio", "fim", "mes")},
                "limite_mes": out.get("limite_mes"),
                "limite_dia": out.get("limite_dia"),
            }

    def estimativa(self, *, de_novo: bool = False) -> dict[str, Any]:
        """``alice-grafo estimar --todas --json``: lembranças, custo, tempo e o que sobra no mês (quadros 4 e 9)."""
        guardada = self._estimativa
        if guardada and not de_novo and self._relogio() - guardada[0] < ESTIMATIVA_S:
            return guardada[1]
        amb = self._ambiente()
        if amb is None:
            return {"erro": "desligado"}
        py, env = amb
        try:
            r = self._rodar(  # noqa: S603 (o próprio núcleo, no python da Alice)
                [py, "-m", "alice.grafo.cli", "estimar", "--todas", "--json"],
                env={**os.environ, **env},
                capture_output=True,
                text=True,
                timeout=ESPERA_ESTIMATIVA_S,
                check=False,
                **processos.sem_janela(),
            )
            dados = json.loads(r.stdout.strip().splitlines()[-1]) if r.returncode == 0 and r.stdout.strip() else None
        except (OSError, ValueError, subprocess.TimeoutExpired, IndexError):
            dados = None
        if not isinstance(dados, dict):
            self._registrar("erro", "grafo", "não consegui calcular o custo de reconstruir o grafo")
            return {"erro": "banco"}
        self._estimativa = (self._relogio(), dados)
        return dados

    # ------------------------------------------------------------------ agir
    def comecar(self) -> dict[str, Any]:
        """Apaga o grafo e monta de novo (o botão "Apagar e reconstruir")."""
        with self._trava:
            if self.rodando():
                raise AcaoInvalida("o grafo já está sendo reconstruído")
            self._iniciar(
                "reconstruir", {"fase": "andando", "inicio": agora_iso(), "base_feitas": 0, "base_gasto": 0.0}
            )
            self._estimativa = None
            return self.dados()

    def continuar(self) -> dict[str, Any]:
        """Segue de onde parou, sem apagar (o botão "Continuar" e a continuação sozinha)."""
        with self._trava:
            if self.rodando():
                raise AcaoInvalida("o grafo já está sendo reconstruído")
            d = self._ler()
            if not d.get("fase"):
                raise AcaoInvalida("não há reconstrução para continuar")
            if d.get("fase") == "andando":  # fechou no meio: o que o arquivo de andamento tem já entrou
                d = self._somar(d)
            self._iniciar(
                "derivar",
                {
                    "fase": "andando",
                    "inicio": d.get("inicio") or agora_iso(),
                    "base_feitas": int(d.get("feitas") or 0),
                    "base_gasto": float(d.get("gasto_usd") or 0.0),
                    "total": int(d.get("total") or 0),
                },
            )
            return self.dados()

    def pedir(self) -> None:
        """Monta o grafo de novo quando a Alice ligar (voltou para a peça: o grafo dela começa vazio)."""
        with self._trava:
            if not self.rodando():
                self._gravar({"fase": "pedida", "inicio": agora_iso()})

    def parar(self) -> dict[str, Any]:
        """Para a reconstrução andando, ou cancela a continuação sozinha depois de um limite."""
        with self._trava:
            d = self._ler()
            proc = self._proc
            if self.rodando():
                d = self._somar(d)
                d.update(fase="parou", motivo="voce", fim=agora_iso())
                self._gravar(d)  # antes de matar: o vigia vê "voce" e não troca por erro
                proc.terminate()
            elif d.get("fase") in ("parou", "pedida"):
                d.update(fase="parou", motivo="voce", feitas=d.get("feitas") or 0, total=d.get("total") or 0)
                self._gravar(d)
        if proc is not None:
            with contextlib.suppress(subprocess.TimeoutExpired):
                proc.wait(timeout=10)
            if proc.poll() is None:
                proc.kill()
        self._registrar("info", "grafo", "reconstrução do grafo parada pela tela")
        return self.dados()

    def _iniciar(self, comando: str, estado: dict[str, Any]) -> None:
        amb = self._ambiente()
        if amb is None:
            raise AcaoInvalida("a Alice e o grafo precisam estar ligados")
        py, env = amb
        env = dict(env)
        # O limite por execução e o de chamadas são para o dia a dia; numa reconstrução valem os do dia e do mês.
        env["ALICE_GRAFO_LIMITE_USD"] = env.get("ALICE_GRAFO_LIMITE_MES_USD", "5.00")
        env["ALICE_GRAFO_MAX_CHAMADAS"] = "1000000"
        estado.update(
            limite_mes=_num(env.get("ALICE_GRAFO_LIMITE_MES_USD")),
            limite_dia=_num(env.get("ALICE_GRAFO_LIMITE_DIA_USD")),
        )
        self.progresso.unlink(missing_ok=True)
        argv = [py, "-m", "alice.grafo.cli", comando, "--sim-gastar", "--progresso", str(self.progresso)]
        if comando == "derivar":
            argv.insert(4, "--fechar-abertas")
        log_path = self._arquivo_log()
        log_path.parent.mkdir(parents=True, exist_ok=True)
        log = log_path.open("ab")
        log.write(f"\n--- {comando} do grafo pela tela, {time.strftime('%Y-%m-%d %H:%M:%S')} ---\n".encode())
        log.flush()
        try:
            proc = self._popen(  # noqa: S603 (o próprio núcleo, no python da Alice)
                argv,
                env={**os.environ, **env},
                stdin=subprocess.DEVNULL,
                stdout=log,
                stderr=subprocess.STDOUT,
                **processos.sem_janela(),
            )
        except OSError as e:
            log.close()
            raise AcaoInvalida(f"não consegui rodar o alice-grafo: {e}") from None
        self._proc = proc
        self._gravar({k: v for k, v in estado.items() if v is not None})
        self._registrar(
            "info", "grafo", f"{'reconstrução' if comando == 'reconstruir' else 'continuação'} do grafo começou"
        )
        threading.Thread(target=self._vigiar, args=(proc, log), name="grafo-reconstrucao", daemon=True).start()

    def _vigiar(self, proc: Any, log: Any) -> None:
        codigo = proc.wait()
        with contextlib.suppress(OSError):
            log.close()
        self.fechar_processo(proc, codigo)

    def fechar_processo(self, proc: Any, codigo: int) -> None:
        """O processo terminou: o andamento vira "pronta" ou "parou" com o motivo."""
        with self._trava:
            if self._proc is not proc:
                return
            self._proc = None
            d = self._ler()
            if d.get("fase") != "andando":  # parado pela tela: já gravado
                return
            p = self._progresso()
            d = self._somar(d)
            d["fim"] = agora_iso()
            if p.get("fim") and not p.get("parou_por") and codigo == 0:
                d.update(fase="pronta", motivo=None)
                self._registrar("info", "grafo", f"grafo reconstruído com {d.get('feitas', 0)} lembranças")
            else:
                d.update(fase="parou", motivo=motivo_de(p.get("parou_por")) if p.get("fim") else "erro")
                d["mes"] = datetime.now(UTC).astimezone().month
                nivel = "erro" if d["motivo"] == "erro" else "info"
                self._registrar(
                    nivel, "grafo", f"reconstrução do grafo parou: {p.get('parou_por') or f'saiu com {codigo}'}"
                )
            self._gravar({k: v for k, v in d.items() if v is not None})

    # ------------------------------------------------------------------ continuar sozinha
    def vigiar_continuacao(self) -> None:
        """Chamado de tempos em tempos (e quando a Alice liga): continua o que parou no limite ou ao fechar."""
        with self._trava:
            if self.rodando():
                return
            d = self._ler()
            amb = self._ambiente()
            if amb is None:
                return
            env = amb[1]
            continuar = False
            if d.get("fase") == "pedida":
                try:
                    self.comecar()
                except AcaoInvalida as e:
                    self._registrar("erro", "grafo", f"não deu para montar o grafo de novo: {e}")
                return
            if d.get("fase") == "andando":  # o app ou o PC fechou no meio
                continuar = True
            elif d.get("fase") == "parou" and d.get("motivo") == "limite_mes":
                subiu = (_num(env.get("ALICE_GRAFO_LIMITE_MES_USD")) or 0) > (d.get("limite_mes") or 0)
                continuar = subiu or datetime.now(UTC).astimezone().month != d.get("mes")
            elif d.get("fase") == "parou" and d.get("motivo") == "limite_dia":
                subiu = (_num(env.get("ALICE_GRAFO_LIMITE_DIA_USD")) or 0) > (d.get("limite_dia") or 0)
                agora = self._relogio()
                if subiu or agora - self._tentou_dia >= TENTAR_DIA_S:
                    self._tentou_dia = agora
                    continuar = True
            if continuar:
                try:
                    self.continuar()
                except AcaoInvalida as e:
                    self._registrar("erro", "grafo", f"não deu para continuar a reconstrução do grafo: {e}")

    def comecar_vigia(self, fim: threading.Event) -> None:
        def laco() -> None:
            while not fim.wait(VIGIA_S):
                with contextlib.suppress(Exception):
                    self.vigiar_continuacao()

        threading.Thread(target=laco, name="grafo-vigia", daemon=True).start()

    def encerrar(self) -> None:
        """O supervisor está saindo: para o processo sem mudar o estado (continua quando a Alice ligar)."""
        proc = self._proc
        if proc is not None and proc.poll() is None:
            with self._trava:
                self._proc = None
            proc.terminate()
            with contextlib.suppress(subprocess.TimeoutExpired):
                proc.wait(timeout=10)


def _num(v: str | None) -> float | None:
    try:
        return float(v) if v else None
    except ValueError:
        return None
