"""Agendador das tarefas agendadas das frentes: entende o "quando" e dispara na hora.

Como funciona (doc completo em ``docs/agendador.md``):

- O "quando" continua sendo o texto que ele escreveu ("23/12 às 20h", "todo dia às 19h, até 23/12"). Ao agendar,
  ``entender`` transforma esse texto numa ``Regra`` (uma vez, dias da semana ou dia do mês, com "até" opcional) e
  a frente guarda a regra e a próxima vez (``proxima_em``, em UTC) no próprio ``frentes.db``. Texto que não dá
  para entender é recusado na hora, com um exemplo, em vez de virar uma tarefa que nunca roda.
- Um fio só do relógio (``Agendador``) olha o banco a cada 30 s, no máximo, e dispara o que venceu. Disparar é
  deixar uma rodada na fila do ``Trabalhador``, que roda com um modelo SÓ DE LEITURA e entrega um relatório na
  frente; o aviso é um só, quando o relatório fica pronto. Nada fala, gasta ou age em nome dele: o que depender
  disso fica em "o que falta com você", como numa demanda.
- O mesmo relógio avisa os lembretes (``alice.lembretes``), que não rodam nada.
- Sem cron, systemd, launchd nem Agendador de Tarefas do Windows: é Python puro dentro do núcleo, igual nos três
  sistemas. O fuso é o do computador (``ALICE_FUSO`` troca, com um nome IANA).
- Reinício: tudo fica no SQLite. Rodada que estava na fila ou no meio quando o núcleo caiu roda de novo ao voltar
  (é só leitura, repetir não faz mal).

Tarefa perdida enquanto a Alice estava desligada (decisão registrada em ``docs/agendador.md``):

- Tarefa de uma vez: roda assim que a Alice volta, por mais atrasada que esteja, e o aviso diz o horário
  original. Nada some em silêncio.
- Tarefa que se repete: roda UMA vez para a ocorrência mais recente, se ela passou há até 12 horas; as outras
  perdidas não rodam, e a frente ganha um aviso em "Desde a sua última visita" dizendo quantas e desde quando.
- Frente pausada não roda tarefa. Ao reativar, a que se repete segue da próxima vez; a de uma vez cujo horário
  passou durante a pausa não roda e fica registrada na frente.
"""

from __future__ import annotations

import calendar
import contextlib
import logging
import os
import re
import threading
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta, tzinfo
from typing import Any

log = logging.getLogger(__name__)

# Recorrente perdida há mais do que isto não roda ao voltar (só fica registrada na frente).
TOLERANCIA_RECORRENTE = timedelta(hours=12)
# Mais atrasada do que isto, o aviso e o relatório dizem o horário original.
ATRASO_QUE_SE_DIZ = timedelta(minutes=5)
# Duas voltas do relógio mais longe do que isto: o computador dormiu ou a Alice estava parada.
BURACO = timedelta(minutes=5)
# Hora usada quando o texto não diz a hora ("23/12", "todo dia").
HORA_PADRAO = (9, 0)
EXEMPLO = 'Escreva, por exemplo, "23/12 às 20h", "amanhã às 9h" ou "todo dia às 19h".'

DIAS_SEMANA = ("segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo")
_NOME_DIA = ("segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo")


class QuandoInvalido(ValueError):
    """O texto do "quando" não dá para entender (ou já passou). Vira 422 na API, com a mensagem."""


class QuandoPassou(QuandoInvalido):
    """Deu para entender, mas a hora já passou ("hoje às 8", pedido às 10). ``era`` é o instante pedido."""

    def __init__(self, era: datetime):
        super().__init__("Esse horário já passou.")
        self.era = era


def fuso_padrao() -> tzinfo | None:
    """``ALICE_FUSO`` (nome IANA) ou None = o fuso do computador (o mesmo do "hoje" da conversa)."""
    nome = os.environ.get("ALICE_FUSO", "").strip()
    if not nome:
        return None
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    try:
        return ZoneInfo(nome)
    except (ZoneInfoNotFoundError, ValueError):
        log.warning("ALICE_FUSO=%r não existe; usando o fuso do computador", nome)
        return None


def _local(d: date, h: int, m: int, fuso: tzinfo | None) -> datetime:
    """Dia e hora de parede no fuso dele -> instante com fuso. Sem fuso, o do sistema (com horário de verão)."""
    if fuso is None:
        return datetime(d.year, d.month, d.day, h, m).astimezone()
    return datetime(d.year, d.month, d.day, h, m, tzinfo=fuso)


def _na_parede(t: datetime, fuso: tzinfo | None) -> datetime:
    return t.astimezone(fuso) if fuso is not None else t.astimezone()


# ---------------------------------------------------------------------------------------------- regra


@dataclass(frozen=True)
class Regra:
    """``uma_vez``: ``data``. ``semana``: ``dias`` (0 = segunda). ``mes``: ``dia_mes`` (31 em mês curto = último
    dia). ``ate``: último dia em que ainda roda (inclusive)."""

    tipo: str
    hora: int
    minuto: int
    data: date | None = None
    dias: tuple[int, ...] = field(default_factory=tuple)
    dia_mes: int | None = None
    ate: date | None = None

    @property
    def repete(self) -> bool:
        return self.tipo != "uma_vez"

    def para_json(self) -> dict[str, Any]:
        d: dict[str, Any] = {"tipo": self.tipo, "hora": f"{self.hora:02d}:{self.minuto:02d}"}
        if self.data:
            d["data"] = self.data.isoformat()
        if self.dias:
            d["dias"] = list(self.dias)
        if self.dia_mes:
            d["dia_mes"] = self.dia_mes
        if self.ate:
            d["ate"] = self.ate.isoformat()
        return d

    @classmethod
    def de_json(cls, d: dict[str, Any]) -> Regra:
        h, m = (int(x) for x in str(d["hora"]).split(":"))
        return cls(
            tipo=str(d["tipo"]),
            hora=h,
            minuto=m,
            data=date.fromisoformat(d["data"]) if d.get("data") else None,
            dias=tuple(int(x) for x in d.get("dias") or ()),
            dia_mes=int(d["dia_mes"]) if d.get("dia_mes") else None,
            ate=date.fromisoformat(d["ate"]) if d.get("ate") else None,
        )

    # ------------------------------------------------------------------ ocorrências

    def _dias_candidatos(self, inicio: date):
        """Dias (de parede) em que a regra cai, a partir de ``inicio``, em ordem."""
        if self.tipo == "uma_vez":
            if self.data and self.data >= inicio:
                yield self.data
            return
        if self.tipo == "semana":
            d = inicio
            while True:
                if self.ate and d > self.ate:
                    return
                if d.weekday() in self.dias:
                    yield d
                d += timedelta(days=1)
        if self.tipo == "mes":
            ano, mes = inicio.year, inicio.month
            while True:
                ultimo = calendar.monthrange(ano, mes)[1]
                d = date(ano, mes, min(self.dia_mes or 1, ultimo))
                if self.ate and d > self.ate:
                    return
                if d >= inicio:
                    yield d
                ano, mes = (ano + 1, 1) if mes == 12 else (ano, mes + 1)

    def proxima(self, depois_de: datetime, fuso: tzinfo | None = None) -> datetime | None:
        """A primeira ocorrência estritamente depois de ``depois_de`` (com fuso), ou None se acabou."""
        inicio = _na_parede(depois_de, fuso).date()
        for n, d in enumerate(self._dias_candidatos(inicio)):
            t = _local(d, self.hora, self.minuto, fuso)
            if t > depois_de:
                return t
            if n > 800:  # segurança: nunca deve chegar aqui (no máximo 2 dias de folga)
                return None
        return None

    def descrever_hora(self) -> str:
        return f"{self.hora:02d}:{self.minuto:02d}"


# ---------------------------------------------------------------------------------------------- entender


def _sem_acento(t: str) -> str:
    t = unicodedata.normalize("NFD", t.lower())
    return "".join(c for c in t if unicodedata.category(c) != "Mn")


_RE_ATE = re.compile(r"\b(?:so\s+)?ate\s+(?:o\s+)?(?:dia\s+)?(\d{1,2})(?:/(\d{1,2})(?:/(\d{2,4}))?)?")
_RE_DATA = re.compile(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?\b")
_RE_DIA = re.compile(r"\bdia\s+(\d{1,2})\b")
_RE_HORA = (
    re.compile(r"\b(\d{1,2})\s*(?:h|hs|horas?)\s*(\d{2})?\b(?:\s*min(?:utos)?)?"),
    re.compile(r"\b(\d{1,2}):(\d{2})\b"),
    re.compile(r"\b(?:as|a|pelas|por volta das)\s+(\d{1,2})\b(?![/:])"),
    re.compile(r"\b(\d{1,2})\s+(?=(?:da|de|a|pela)\s+(?:manha|tarde|noite|madrugada))"),
)
_RE_PERIODO = re.compile(r"\b(?:da|de|a|pela)\s+(manha|tarde|noite|madrugada)\b")
_RE_DAQUI = re.compile(
    r"\b(?:daqui\s+a|daqui|em|dentro de)\s+(\d{1,3}|uma?|duas|dois|meia)\s+(minutos?|min|horas?|h|dias?)\b"
)
_RE_SEMANA_QUE_VEM = re.compile(r"\b(?:semana\s+que\s+vem|proxima\s+semana)\b")
_RE_MES_QUE_VEM = re.compile(r"\b(?:mes\s+que\s+vem|proximo\s+mes)\b")
_NUMEROS = {"um": 1, "uma": 1, "dois": 2, "duas": 2, "meia": 0}
_DIA_RE = {i: re.compile(rf"\b{n}s?(?:-feiras?|\s+feiras?)?\b") for i, n in enumerate(DIAS_SEMANA)}


def _ano_de(txt: str | None) -> int | None:
    if not txt:
        return None
    a = int(txt)
    return a + 2000 if a < 100 else a


def _hora_de(t: str) -> tuple[int, int] | None:
    if re.search(r"\bmeio[\s-]?dia\b", t):
        return 12, 0
    if re.search(r"\bmeia[\s-]?noite\b", t):
        return 0, 0
    for rx in _RE_HORA:
        m = rx.search(t)
        if m:
            h = int(m.group(1))
            mi = int(m.group(2)) if m.lastindex and m.lastindex >= 2 and m.group(2) else 0
            p = _RE_PERIODO.search(t)
            if p and p.group(1) in ("tarde", "noite") and h < 12:
                h += 12
            if h > 23 or mi > 59:
                raise QuandoInvalido(f"Essa hora não existe. {EXEMPLO}")
            return h, mi
    return None


def _sem_hora(t: str) -> str:
    """Tira hora, "até" e números de hora do texto, para os números que sobram serem só de data."""
    t = _RE_ATE.sub(" ", t)
    for rx in _RE_HORA:
        t = rx.sub(" ", t)
    return t


def _dias_semana_em(t: str) -> tuple[int, ...]:
    if re.search(r"\bdias?\s+uteis\b|\bdia\s+util\b|\bde\s+segunda\s+a\s+sexta\b", t):
        return (0, 1, 2, 3, 4)
    if re.search(r"\b(?:fim|fins)\s+de\s+semana\b", t):
        return (5, 6)
    return tuple(i for i, rx in _DIA_RE.items() if rx.search(t))


def _data_valida(a: int, m: int, d: int) -> date:
    try:
        return date(a, m, d)
    except ValueError:
        raise QuandoInvalido(f"Essa data não existe. {EXEMPLO}") from None


def entender(quando: str, agora: datetime, fuso: tzinfo | None = None) -> Regra:
    """O texto do "quando" -> ``Regra``. ``agora`` com fuso. Recusa (``QuandoInvalido``) o que não entende e o
    que já passou, com uma frase que diz como escrever."""
    t = re.sub(r"\s+", " ", _sem_acento(quando)).strip(" .,;")
    if not t:
        raise QuandoInvalido(f"Diga quando. {EXEMPLO}")
    hoje = _na_parede(agora, fuso).date()
    md = _RE_DAQUI.search(t)
    hm = _hora_de(t[: md.start()] + " " + t[md.end() :] if md else t)
    if hm is None and (p := _RE_PERIODO.search(t)):
        hm = {"manha": (9, 0), "tarde": (15, 0), "noite": (20, 0), "madrugada": (6, 0)}[p.group(1)]
    h, mi = hm or HORA_PADRAO

    ate = None
    if ma := _RE_ATE.search(t):
        dia = int(ma.group(1))
        mes = int(ma.group(2)) if ma.group(2) else hoje.month
        ano = _ano_de(ma.group(3)) or hoje.year
        ate = _data_valida(ano, mes, dia)
        if not ma.group(3) and ate < hoje:
            ate = _data_valida(ano + 1, mes, dia)

    resto = _sem_hora(t)
    semana_que_vem = bool(_RE_SEMANA_QUE_VEM.search(resto))
    repete = re.search(
        r"\b(tod[oa]s?|cada|diariamente|semanalmente|mensalmente|aos|nas)\b|\bdias?\s+uteis\b"
        r"|\bde\s+segunda\s+a\s+sexta\b",
        t,
    )
    if repete:
        mensal = re.search(r"\b(?:todo|cada)\s+(?:o\s+)?dia\s+(\d{1,2})\b", resto) or re.search(
            r"\bdia\s+(\d{1,2})\s+de\s+(?:todo|cada)\s+mes\b", resto
        )
        if mensal is None and re.search(r"\b(todo|cada)\s+mes\b|\btodos\s+os\s+meses\b|\bmensalmente\b", resto):
            mensal = _RE_DIA.search(resto)
            if mensal is None:
                raise QuandoInvalido('Diga o dia do mês, por exemplo "todo dia 5 às 9h".')
        if mensal:
            dia = int(mensal.group(1))
            if not 1 <= dia <= 31:
                raise QuandoInvalido(f"Esse dia do mês não existe. {EXEMPLO}")
            regra = Regra("mes", h, mi, dia_mes=dia, ate=ate)
        else:
            dias = _dias_semana_em(resto)
            if not dias and re.search(r"\b(todo|cada)\s+(santo\s+)?dia\b|\btodos\s+os\s+dias\b|\bdiariamente\b", resto):
                dias = tuple(range(7))
            if not dias:
                if re.search(r"\bsemana\b|\bsemanalmente\b", resto):
                    raise QuandoInvalido('Diga o dia da semana, por exemplo "toda segunda às 9h".')
                raise QuandoInvalido(f"Não entendi quando. {EXEMPLO}")
            regra = Regra("semana", h, mi, dias=dias, ate=ate)
        if ate and ate < hoje:
            raise QuandoInvalido("O “até” já passou.")
        if regra.proxima(agora, fuso) is None:
            raise QuandoInvalido("Com esse “até”, a tarefa não roda nenhuma vez.")
        return regra

    # Uma vez só.
    if md:
        n = _NUMEROS.get(md.group(1))
        n = int(md.group(1)) if n is None else n
        un = md.group(2)
        if md.group(1) == "meia" and un.startswith("h"):
            delta = timedelta(minutes=30)
        elif un.startswith("min"):
            delta = timedelta(minutes=n)
        elif un.startswith("h"):
            delta = timedelta(hours=n)
        else:
            delta = timedelta(days=n)
        if delta <= timedelta(0):
            raise QuandoInvalido(f"Não entendi quando. {EXEMPLO}")
        alvo = _na_parede(agora + delta, fuso)
        if un.startswith("dia") and hm is not None:
            alvo = alvo.replace(hour=h, minute=mi)
        alvo = alvo.replace(second=0, microsecond=0)
        if alvo <= agora:
            alvo += timedelta(minutes=1)
        return Regra("uma_vez", alvo.hour, alvo.minute, data=alvo.date())

    data = None
    if m := _RE_DATA.search(resto):
        dia, mes = int(m.group(1)), int(m.group(2))
        ano = _ano_de(m.group(3))
        data = _data_valida(ano or hoje.year, mes, dia)
        if ano is None and data < hoje:
            data = _data_valida(hoje.year + 1, mes, dia)
    elif re.search(r"\bdepois\s+de\s+amanha\b", t):
        data = hoje + timedelta(days=2)
    elif re.search(r"\bamanha\b", t):
        data = hoje + timedelta(days=1)
    elif re.search(r"\bhoje\b|\bhj\b", t):
        data = hoje
    elif m := _RE_DIA.search(resto):
        dia = int(m.group(1))
        ano, mes = hoje.year, hoje.month
        if dia < hoje.day or _RE_MES_QUE_VEM.search(resto):
            ano, mes = (ano + 1, 1) if mes == 12 else (ano, mes + 1)
        data = _data_valida(ano, mes, dia)
    elif dias := _dias_semana_em(resto):
        alvo = dias[0]
        adiante = (alvo - hoje.weekday()) % 7
        if semana_que_vem:  # a semana começa na segunda: "sexta da semana que vem" não é a desta semana
            adiante = 7 - hoje.weekday() + alvo
        data = hoje + timedelta(days=adiante)
        if adiante == 0 and _local(data, h, mi, fuso) <= agora:
            data += timedelta(days=7)
    elif semana_que_vem:
        raise QuandoInvalido('Diga o dia, por exemplo "segunda às 9h".')
    elif _RE_MES_QUE_VEM.search(resto):
        raise QuandoInvalido('Diga o dia, por exemplo "dia 5 do mês que vem às 9h".')
    elif hm is not None:
        data = hoje if _local(hoje, h, mi, fuso) > agora else hoje + timedelta(days=1)
    if data is None:
        raise QuandoInvalido(f"Não entendi quando. {EXEMPLO}")
    if _local(data, h, mi, fuso) <= agora:
        raise QuandoPassou(_local(data, h, mi, fuso))
    return Regra("uma_vez", h, mi, data=data)


# ---------------------------------------------------------------------------------------------- disparo


def ocorrencias_vencidas(regra: Regra, desde: datetime, agora: datetime, fuso: tzinfo | None) -> list[datetime]:
    """Ocorrências em [desde, agora], em ordem (``desde`` é a ``proxima_em`` guardada). Para no máximo 1000."""
    out: list[datetime] = []
    t: datetime | None = desde
    while t is not None and t <= agora and len(out) < 1000:
        out.append(t)
        if not regra.repete:
            break
        t = regra.proxima(t, fuso)
    return out


def quando_curto(t: datetime, agora: datetime, fuso: tzinfo | None) -> str:
    """ "hoje às 19:00", "ontem às 19:00" ou "23/12 às 20:00", na hora de parede dele."""
    p, a = _na_parede(t, fuso), _na_parede(agora, fuso)
    hora = p.strftime("%H:%M")
    if p.date() == a.date():
        return f"hoje às {hora}"
    if p.date() == a.date() - timedelta(days=1):
        return f"ontem às {hora}"
    return f"{p.strftime('%d/%m')} às {hora}"


def iso(t: datetime) -> str:
    return t.astimezone(UTC).isoformat(timespec="seconds")


class Agendador:
    """O relógio: um fio que avisa os lembretes, dispara as tarefas que venceram e acorda o ``Trabalhador``.

    ``tick`` faz uma volta (os testes chamam direto, com o relógio que quiserem). O lembrete não espera o modelo:
    uma demanda longa rodando não atrasa o aviso; a rodada da tarefa (com o modelo) entra na fila dele.
    """

    def __init__(
        self,
        frentes: Any,  # alice.frentes.Frentes (sem import, para não criar ciclo)
        *,
        lembretes: Any = None,  # alice.lembretes.Lembretes
        avisar: Callable[..., None] | None = None,
        acordar: Callable[[], None] | None = None,
        agora: Callable[[], datetime] = lambda: datetime.now(UTC),
        intervalo: float = 30.0,
        espera_inicial: float = 60.0,
    ):
        self.frentes, self.lembretes = frentes, lembretes
        self.avisar, self.acordar_trabalho = avisar, acordar
        self.agora, self.intervalo, self.espera_inicial = agora, intervalo, espera_inicial
        self.a_cada_volta: list[Callable[[], None]] = []  # avisos que não são lembrete (o cofre)
        self._parar = threading.Event()
        self._acordar = threading.Event()
        self._thread: threading.Thread | None = None
        # Desde quando o relógio anda sem parar: o que venceu antes disso perdeu a hora porque o PC estava desligado
        # (ou dormindo, que dá um buraco entre duas voltas).
        self._ligado_desde: datetime | None = None
        self._ultima_volta: datetime | None = None
        frentes.ao_agendar(self._acordar.set)
        if lembretes is not None:
            lembretes.ao_mudar(lambda _lid: self._acordar.set())

    def tick(self) -> int:
        """Uma volta: avisa os lembretes da hora, dispara as tarefas vencidas e acorda o trabalho. Devolve quantas
        rodadas novas entraram na fila."""
        agora = self.agora()
        if self._ultima_volta is None or agora - self._ultima_volta > BURACO:
            self._ligado_desde = agora
        self._ultima_volta = agora
        if self.lembretes is not None and self.avisar is not None:
            try:
                for a in self.lembretes.vencidos(agora, self._ligado_desde):
                    self.avisar(a["titulo"], a["texto"], a["caminho"], a["tipo"], a["ref"])
            except Exception:  # noqa: BLE001 (um lembrete com defeito não segura as tarefas)
                log.exception("aviso de lembrete")
        for f in self.a_cada_volta:
            try:
                f()
            except Exception:  # noqa: BLE001 (idem)
                log.exception("aviso")
        novas = self.frentes.disparar_vencidas(agora)
        if (novas or self.frentes.ha_rodada_na_fila()) and self.acordar_trabalho is not None:
            self.acordar_trabalho()
        return len(novas)

    def segundos_ate_a_proxima(self) -> float:
        horas = [self.frentes.proximo_vencimento(), self.lembretes.proximo() if self.lembretes is not None else None]
        proxima = min((h for h in horas if h is not None), default=None)
        if proxima is None:
            return self.intervalo
        return min(self.intervalo, max(0.5, (proxima - self.agora()).total_seconds() + 0.5))

    # ------------------------------------------------------------------ fio
    def iniciar(self) -> None:
        if self._thread is None:
            self._thread = threading.Thread(target=self._laco, name="alice-agendador", daemon=True)
            self._thread.start()

    def parar(self) -> None:
        self._parar.set()
        self._acordar.set()

    def acordar(self) -> None:
        """Mudou alguma tarefa ou lembrete: recalcula a espera já."""
        self._acordar.set()

    def _laco(self) -> None:
        # Espera um pouco antes da primeira volta: o nó (que leva o aviso ao celular) começa a ler os avisos do
        # mais novo, e um aviso de tarefa perdida gerado antes dele ligar não chegaria.
        if self._parar.wait(self.espera_inicial):
            return
        while not self._parar.is_set():
            with contextlib.suppress(Exception):  # o fio não pode morrer; o erro fica no log
                self.tick()
            espera = 5.0
            with contextlib.suppress(Exception):
                espera = self.segundos_ate_a_proxima()
            self._acordar.wait(timeout=espera)
            self._acordar.clear()
