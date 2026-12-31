"""O jeito de um conector: como dizer, conferir e desfazer cada ação dele.

O portão não sabe nada de agenda nem de pasta. Ele pergunta ao jeito: o que esta chamada vai fazer (``preparar``), o que
contar depois (``feito``) e como voltar (``desfazer``). O padrão daqui sai só do manifesto, então um conector novo entra
sem uma linha de código no núcleo; um da casa pode trazer o seu (os ``extras`` do manifesto, ``extras.jeito()``).

No manifesto, dentro do bloco ``alice``::

    "acoes": {
      "adicionar_disco": {
        "titulo": "Adicionar um disco",            # o nome da ação
        "sobre": "Muda a sua lista",               # uma linha, na tela de ligar
        "pede": "Adicionar **{nome}** à coleção.", # o pedido em Aprovações
        "feito": "**{nome}** entrou na coleção.",  # depois do sim
        "historico": "Adicionou {nome} à coleção",
        "padrao": "pergunta",                      # pergunta, avisa ou livre
        "liberar": {"marcar": "adicionar discos", "texto": "Adicionar discos", "agora": "..."},
        "campos": [{"chave": "nome", "rotulo": "Nome"}],
        "desfaz": {"ferramenta": "apagar_disco", "argumentos": {"id": "{resultado.id}"}}
      }
    }
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

_LACUNA = re.compile(r"\{([a-z_][\w.]*)\}", re.I)


class PrecisaConectar(RuntimeError):
    """O conector está desligado ou desconectado: o pedido espera."""


@dataclass
class Preparo:
    """O que uma chamada vai fazer, antes de fazer. É isto que ele lê em Aprovações."""

    resumo: str  # com **negrito** e ~~riscado~~
    titulo: str = ""  # "Mudar um evento"
    curto: str = ""  # a frase do celular; vazia: a mesma do resumo
    escopo: str = ""  # a pasta, o programa ou o site
    # o que, se mudar entre o pedido e o sim, pede para ele olhar de novo
    marca: str = ""
    liberavel: bool = True  # False: este caso sempre pergunta, mesmo que a ferramenta possa ser liberada
    digital: bool = False  # no celular, o sim pede a digital
    campos: list[dict[str, Any]] = field(default_factory=list)  # o que ele pode editar: chave, rotulo, valor, tipo
    aviso: str = ""  # "Bate com Almoço com a Marina, às 11:45."
    desfeito_por: dict[str, Any] = field(default_factory=dict)  # guardado antes de mudar, para o desfazer
    tentou: str = ""  # "criar o evento Dentista", para o histórico quando não dá certo
    sim: str = ""  # o nome do botão quando não é "Aprovar" ("Apagar o evento")
    liberar: dict[str, str] = field(default_factory=dict)  # as frases deste caso: marcar, texto, agora
    tela: dict[str, Any] = field(default_factory=dict)  # o que o cartão mostra além da frase (o plano, o comando)


@dataclass
class Feito:
    texto: str  # "**Consulta do Thor** agora é às 11:00."
    historico: str  # "Mudou a Consulta do Thor para as 11:00"
    fez: str = ""  # a linha "O que ela fez" do histórico aberto; vazia: o texto
    onde: str = ""
    desfazer: dict[str, Any] | None = None
    faltou: int = 0  # quantos itens não deram certo (feito em parte)
    aviso: str = ""  # por que faltou
    abrir: dict[str, Any] | None = None


Andamento = Callable[[int, int], None]


class Jeito(Protocol):
    def preparar(self, ferramenta: str, args: dict[str, Any]) -> Preparo: ...

    def mudou(self, ferramenta: str, args: dict[str, Any], antes: dict[str, Any], agora: Preparo) -> str: ...

    def aplicar(self, ferramenta: str, args: dict[str, Any], campos: dict[str, str]) -> dict[str, Any]: ...

    def feito(self, ferramenta: str, args: dict[str, Any], preparo: Preparo, resultado: Any) -> Feito: ...

    def desfazer(self, dados: dict[str, Any], chamar: Callable[[str, dict[str, Any]], Any]) -> Feito: ...


def resultado_de(r: Any) -> Any:
    """O que o conector devolveu, como dado: o conteúdo estruturado, ou o JSON (ou texto) do primeiro bloco."""
    sc = getattr(r, "structured_content", None)
    if isinstance(sc, dict):
        return sc["result"] if set(sc) == {"result"} else sc
    for b in getattr(r, "content", None) or []:
        t = getattr(b, "text", None)
        if isinstance(t, str):
            try:
                return json.loads(t)
            except ValueError:
                return t
    return None


def _acha(caminho: str, args: dict[str, Any], resultado: Any) -> Any:
    partes = caminho.split(".")
    v: Any = args
    if partes[0] == "resultado":
        v, partes = resultado, partes[1:]
    for p in partes:
        v = v.get(p) if isinstance(v, dict) else None
    return v


def preencher(modelo: str, args: dict[str, Any], resultado: Any = None) -> str:
    """Troca {nome} pelo valor. O valor é dado: não vira negrito nem quebra a linha."""

    def troca(m: re.Match[str]) -> str:
        v = _acha(m.group(1), args, resultado)
        if isinstance(v, list):
            v = ", ".join(str(x) for x in v)
        return como_dado(v)

    return _LACUNA.sub(troca, modelo).strip()


def como_dado(v: Any, limite: int = 120) -> str:
    t = " ".join(str("" if v is None else v).replace("**", "").replace("~~", "").split())
    return t if len(t) <= limite else t[: limite - 1].rstrip() + "…"


def nome_legivel(ferramenta: str) -> str:
    return ferramenta.replace("_", " ").replace("-", " ").strip().capitalize()


class JeitoDoManifesto:
    def __init__(self, acoes: dict[str, Any], titulos: dict[str, str] | None = None):
        self.acoes, self.titulos = acoes, titulos or {}

    def _a(self, ferramenta: str) -> dict[str, Any]:
        a = self.acoes.get(ferramenta)
        return a if isinstance(a, dict) else {}

    def titulo(self, ferramenta: str) -> str:
        return str(self._a(ferramenta).get("titulo") or self.titulos.get(ferramenta) or nome_legivel(ferramenta))

    def preparar(self, ferramenta: str, args: dict[str, Any]) -> Preparo:
        a, titulo = self._a(ferramenta), self.titulo(ferramenta)
        if a.get("pede"):
            resumo = preencher(str(a["pede"]), args)
        else:  # sem frase, os valores vão inteiros: ele precisa ver o que está aprovando
            itens = [f"{nome_legivel(k)}: {como_dado(v)}" for k, v in args.items() if v not in (None, "", [], {})]
            resumo = f"**{titulo}**" + (f". {'; '.join(itens)}." if itens else ".")
        campos = [
            {"chave": c["chave"], "rotulo": c.get("rotulo") or nome_legivel(c["chave"]), "tipo": "texto",
             "valor": como_dado(args.get(c["chave"]), 2000)}
            for c in a.get("campos") or [] if isinstance(c, dict) and isinstance(c.get("chave"), str)
        ]  # fmt: skip
        return Preparo(resumo=resumo, titulo=titulo, campos=campos)

    def mudou(self, ferramenta: str, args: dict[str, Any], antes: dict[str, Any], agora: Preparo) -> str:
        return "Mudou depois deste pedido."

    def aplicar(self, ferramenta: str, args: dict[str, Any], campos: dict[str, str]) -> dict[str, Any]:
        """Só os campos que o manifesto deixa editar; número continua número."""
        novos = dict(args)
        for c in self._a(ferramenta).get("campos") or []:
            k = c.get("chave")
            if k not in campos:
                continue
            v: Any = campos[k].strip()
            if isinstance(args.get(k), bool):
                continue
            if isinstance(args.get(k), int | float):
                try:
                    v = type(args[k])(v.replace(",", "."))
                except ValueError:
                    raise ValueError(f"{c.get('rotulo') or k} precisa ser um número") from None
            novos[k] = v
        return novos

    def feito(self, ferramenta: str, args: dict[str, Any], preparo: Preparo, resultado: Any) -> Feito:
        a = self._a(ferramenta)
        historico = preencher(str(a.get("historico") or ""), args, resultado) or self.titulo(ferramenta)
        texto = preencher(str(a.get("feito") or ""), args, resultado) or preparo.resumo
        d, desfazer = a.get("desfaz"), None
        if isinstance(d, dict) and d.get("ferramenta"):
            com = {k: _valor(v, args, resultado) for k, v in (d.get("argumentos") or {}).items()}
            if all(v not in (None, "") for v in com.values()):
                desfazer = {"ferramenta": d["ferramenta"], "argumentos": com, "titulo": self.titulo(ferramenta)}
        return Feito(texto=texto, historico=historico, desfazer=desfazer)

    def desfazer(self, dados: dict[str, Any], chamar: Callable[[str, dict[str, Any]], Any]) -> Feito:
        chamar(dados["ferramenta"], dados["argumentos"])
        t = dados.get("titulo") or "a ação"
        return Feito(texto=f"Desfeito: {t[:1].lower()}{t[1:]}.", historico=f"Desfez: {t[:1].lower()}{t[1:]}")


def _valor(v: Any, args: dict[str, Any], resultado: Any) -> Any:
    """ "{id}" sozinho mantém o tipo do valor; no meio de um texto, vira texto."""
    if not isinstance(v, str):
        return v
    m = _LACUNA.fullmatch(v)
    return _acha(m.group(1), args, resultado) if m else preencher(v, args, resultado)
