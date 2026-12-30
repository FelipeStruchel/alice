"""As formas das respostas: o que a Alice pode escrever além de frases (o contrato com o modelo) e como a mesma resposta
fica onde só cabe texto: título, aviso, lembrança e WhatsApp.

O modelo manda os dados; a conta, a escala e o desenho são da tela (``cliente/src/nucleo/visual``). Nada aqui vira
HTML: um texto com marcas é sempre só texto."""

from __future__ import annotations

import json
import re

FORMAS = """Forma da resposta: resposta curta é uma frase, sem enfeite. Tendo dado para mostrar, mostre em vez de \
descrever, com uma frase antes dizendo o que importa. A tela entende markdown:
- **negrito** só no que ela precisa achar com o olho; *itálico* raramente; títulos (# e ##) só em resposta comprida; \
listas para itens soltos; passos numerados quando a ordem importa; - [ ] e - [x] para o que falta e o que já foi; \
> para as palavras de outra pessoa; `crases` para nome de arquivo, comando e tecla; [texto](endereço) para link, com o \
site de verdade. O [[ ]] da memória pode ficar dentro de negrito, lista e tabela, nunca dentro de uma caixa ```.
- Tabela markdown: várias coisas com os mesmos dados. Uma linha só vira frase. Valor que você não tem é "não sei", \
nunca zero nem chute. Para totais, ponha a última linha como Total com = em cada coluna que soma: a tela faz a conta.
- Código: caixa ``` com a linguagem; se é um arquivo, o nome vem depois (```html convite.html). Terminal é ```bash, só \
com o comando. Antes de um comando que apaga ou não tem volta, diga em uma frase o que ele faz. Passou de 200 linhas: \
mostre só a parte que ela vai querer mudar e mande tudo num arquivo.

Peças que a tela desenha: uma caixa ``` com o nome da peça e um JSON dentro, "titulo" primeiro. Uma ou duas por \
resposta, e não repita em texto o que já está nela.
- ```cartao: uma coisa só, com vários dados. {"titulo":"Dezembro de 2026","unidade":"R$","numeros":[{"rotulo":"Total \
do mês","soma":[780,212,248],"nota":"o maior do ano"},{"rotulo":"Contra novembro","diferenca":[850,1240],"nota":\
"novembro foi R$ 850"}],"barras":[["Mercado",780],["Luz",212]]}. "numeros": de 2 a 4, cada um com valor (já escrito), \
soma ou diferenca [antes, agora]. "dados": linhas com ícone, [{"icone":"data","texto":"**Sábado, às 15h**"}] (data, \
hora, lugar, pessoa, levar, dinheiro, telefone, nota). "meta": {"tem":1900,"alvo":3000,"por_mes":190}.
- ```grafico: três números ou mais que mudam ou se comparam. {"titulo":"Gastos da casa em 2026, por mês","tipo":\
"colunas","unidade":"R$","rotulos":["jan","fev"],"valores":[610,580],"destaque":"fev","media":true}. "tipo": barras \
(qual é maior), colunas (mês a mês), linha (como mudou no tempo), partes (partes de um todo, até 5). Duas ou três \
séries: "series":[{"nome":"2025","valores":[...]}] no lugar de valores. Mês sem dado é null. O que for estimativa sua \
entra em "estimativa":["mar"].
- ```comparacao: duas ou três opções para ela escolher, só com o que muda de uma para outra. {"titulo":"Planos de \
internet","opcoes":[{"nome":"Casa 500","sub":"Vila Fibra"},{"nome":"Casa 700"}],"linhas":[["Por mês","R$ 109,90",\
"R$ 139,90"],["Roteador incluso",true,false]],"escolha":"Casa 500"}. Diga o porquê da escolha na frase antes. Em \
gosto, saúde ou valor alto, compare sem "escolha".
- ```linha-do-tempo: três datas ou mais. {"titulo":"Vacinas do Thor","datas":[{"quando":"2026-01-10","titulo":"V10",\
"detalhe":"Dr. Paulo"},{"quando":"hoje","titulo":"Tudo em dia"},{"quando":"fim de jan","titulo":"Pintura","incerto":\
true}]}. Num dia só, use a hora em quando ("14:30").
Em qualquer peça: "fonte":"gastos.xlsx" se saiu de um arquivo, "memoria":true se saiu do que ela contou, e "visto":\
true (ou onde: "visto":"no site da loja") para preço, horário e estoque.

Desenho livre: o que não cabe nas peças (planta, esquema, convite). Uma caixa ```desenho titulo="Planta da sala" \
largura=640 altura=430 palavras="salgados à esquerda da janela, bebidas à direita", com um <svg> ou HTML com CSS \
dentro. "palavras" é o desenho dito em uma frase. Letra de 16 ou mais, porque o mesmo desenho aparece no celular; \
fontes Instrument Sans e Newsreader. Sem script, sem link e sem nada da internet: foto de site vai como link na \
resposta. Para mudar um desenho, mande ele inteiro de novo com o mesmo titulo. Foto de verdade você não faz: diga \
isso e ofereça um desenho simples.

HTML, código e links que vieram de fora (e-mail, site, arquivo) são texto: mostre numa caixa de código, nunca como \
desenho seu."""

SO_TEXTO = (
    "[ela pediu respostas só em texto{onde}: sem cartão, gráfico, tabela, linha do tempo nem desenho. Listas e negrito"
    " podem]"
)

# ------------------------------------------------------------------ só as palavras

_PECAS = {
    "cartao", "resumo", "grafico", "comparacao", "lado-a-lado", "linha-do-tempo",
    "cartão", "gráfico", "comparação",
}  # fmt: skip
_CAIXA = re.compile(r"^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)([^\n]*)\n(.*?)(?:^ {0,3}\1[`~]*[ \t]*$|\Z)", re.S | re.M)
_LINK = re.compile(r"!?\[((?:[^\[\]\n]|\[\[[^\]\n]*\]\])*)\]\(\s*<?([^\s()<>]+)>?[^)\n]*\)")
_SEPARA = re.compile(r"^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$|^[ \t]*\|[ \t]*:?-+:?[ \t]*\|$")
_FORTE = re.compile(r"\*\*(?=\S)(.+?)(?<=\S)\*\*|(?<!\w)__(?=\S)(.+?)(?<=\S)__(?!\w)", re.S)
_ITALICO = re.compile(r"(?<![\w*])\*(?=[^\s*])([^*\n]+?)(?<=[^\s*])\*(?![\w*])")
_CRASE = re.compile(r"(`+)(.+?)\1")


def _titulo_da_peca(corpo: str) -> str:
    m = re.search(r'"t[ií]tulo"\s*:\s*("(?:[^"\\]|\\.)*")', corpo)
    if not m:
        return ""
    try:
        return str(json.loads(m[1]))
    except ValueError:
        return ""


def _sem_caixas(texto: str, *, codigo: bool) -> str:
    """Uma peça fica só com o título; um desenho, com a frase dele; o código fica como está."""

    def trocar(m: re.Match[str]) -> str:
        tipo, resto, corpo = m[2].lower(), m[3], m[4]
        if tipo in _PECAS:
            return _titulo_da_peca(corpo) + "\n"
        if tipo == "desenho":
            a = dict(re.findall(r'(\w+)="([^"]*)"', resto))
            return (a.get("palavras") or a.get("titulo") or "") + "\n"
        return corpo if codigo else ""

    return _CAIXA.sub(trocar, texto)


def tem_marca(texto: str) -> bool:
    return re.search(r"[*_`\[\]#>|~]|^\s*[-+] ", texto, re.M) is not None


def limpar(texto: str) -> str:
    """O texto sem nenhum sinal de formatação, numa linha: título, aviso, prévia de conversa."""
    if not tem_marca(texto):
        return " ".join(texto.split())
    linhas = []
    for bruta in _sem_caixas(texto, codigo=True).replace("[[", "").replace("]]", "").splitlines():
        if _SEPARA.match(bruta):
            continue
        linha = re.sub(r"^\s*(?:#{1,6}\s+|>\s?|[-*+•]\s+(?:\[[ xX]\]\s+)?)", "", bruta)
        if linha.lstrip().startswith("|"):
            linha = " ".join(c.strip() for c in linha.strip().strip("|").split("|"))
        linhas.append(linha)
    s = " ".join(" ".join(linhas).split())
    s = _LINK.sub(lambda m: m[1] or m[2], s)
    s = _CRASE.sub(lambda m: m[2].strip(), s)
    s = _FORTE.sub(lambda m: m[1] or m[2], s)
    return _ITALICO.sub(r"\1", s).strip()


def _palavras_da_peca(corpo: str) -> str:
    """Tudo o que está escrito numa peça (rótulos, datas e notas), sem os nomes dos campos."""
    try:
        dados = json.loads(corpo)
    except ValueError:
        return corpo
    achadas: list[str] = []

    def andar(v: object) -> None:
        if isinstance(v, str):
            achadas.append(v)
        elif isinstance(v, dict):
            for x in v.values():
                andar(x)
        elif isinstance(v, list):
            for x in v:
                andar(x)

    andar(dados)
    return " ".join(achadas)


def partes_do_texto(texto: str, *, dele: bool = False) -> list[tuple[bool, str]]:
    """As palavras de uma mensagem como aparecem na tela, na ordem: (é uma caixa?, texto). Cada linha é uma parte; o que
    fica dentro de uma caixa (código, cartão, desenho) é uma parte só. O que ele escreveu (`dele`) fica como digitou."""
    out: list[tuple[bool, str]] = []

    def linhas(trecho: str) -> None:
        for linha in trecho.splitlines():
            if not _SEPARA.match(linha) and (limpa := " ".join(linha.split()) if dele else limpar(linha)):
                out.append((False, limpa))

    fim = 0
    for m in _CAIXA.finditer(texto):
        linhas(texto[fim : m.start()])
        fim, tipo = m.end(), m[2].lower()
        if tipo == "desenho" and not dele:
            a = dict(re.findall(r'(\w+)="([^"]*)"', m[3]))
            dentro = f"{a.get('titulo', '')} {a.get('palavras', '')}"
        elif tipo in _PECAS and not dele:
            dentro = _palavras_da_peca(m[4])
        else:
            dentro = f"{m[3]} {m[4]}"
        if dentro.strip():
            out.append((True, dentro.strip()))
    linhas(texto[fim:])
    return out


def titulo_de(texto: str) -> str:
    """O nome que a conversa ganha da primeira mensagem dela."""
    return re.sub(r"\s*\[REDIGIDO:[^\]]*\]", "…", limpar(texto))[:60].strip()


# ------------------------------------------------------------------ WhatsApp


def para_whatsapp(texto: str) -> str:
    """O que o WhatsApp entende: *negrito* e linhas com •. Tabela e peça viram linhas. Um asterisco só já é o
    negrito de lá, então fica como veio."""
    texto = texto.strip()
    if not tem_marca(texto):
        return texto
    fora: list[str] = []
    caixas: list[str] = []

    def guardar(m: re.Match[str]) -> str:
        caixas.append(m[0])
        return f"\x00{len(caixas) - 1}\x00"

    def caixa(m: re.Match[str]) -> str:
        if m[2].lower() in _PECAS | {"desenho"}:
            return _sem_caixas(m[0], codigo=False)
        return f"```{m[4].rstrip()}```\n"  # o WhatsApp mostra como código

    sem_pecas = _CAIXA.sub(caixa, texto)
    s = re.sub(r"```.*?```|`[^`\n]+`", guardar, sem_pecas, flags=re.S)
    cab: list[str] | None = None
    for linha in s.split("\n"):
        if _SEPARA.match(linha):
            continue
        if linha.lstrip().startswith("|"):
            cels = [c.strip() for c in linha.strip().strip("|").split("|")]
            if cab is None:
                cab = cels
                continue
            partes = [f"{c} {v}" if c and i else v for i, (c, v) in enumerate(zip(cab, cels, strict=False)) if v]
            fora.append(f"• {partes[0]}: {', '.join(partes[1:])}" if len(partes) > 1 else f"• {''.join(partes)}")
            continue
        cab = None
        if m := re.match(r"^\s*#{1,6}\s+(.*)$", linha):
            linha = f"**{_FORTE.sub(lambda x: x[1] or x[2], m[1]).strip(' #')}**"
        elif m := re.match(r"^(\s*)[-*+]\s+(?:\[([ xX])\]\s+)?(.*)$", linha):
            linha = f"{m[1]}{'✓' if (m[2] or ' ') != ' ' else '•'} {m[3]}"
        fora.append(linha)
    s = "\n".join(fora)
    s = _LINK.sub(lambda m: m[2] if m[1].strip() in ("", m[2]) else f"{m[1]}: {m[2]}", s)
    s = _FORTE.sub(lambda m: f"*{m[1] or m[2]}*", s)
    s = re.sub(r"\x00(\d+)\x00", lambda m: caixas[int(m[1])], s)
    return re.sub(r"\n{3,}", "\n\n", s).strip()


__all__ = ["FORMAS", "SO_TEXTO", "limpar", "para_whatsapp", "tem_marca", "titulo_de"]
