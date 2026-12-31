"""Repasse dos pedidos de um aparelho pareado para a alice-api local.

Um aparelho pareado tem os mesmos poderes do frontend do PC, nem mais nem menos: só as rotas ``/api`` da
alice-api passam, e o nó fala com ela em 127.0.0.1 (a API confere o ``Host`` e recusa qualquer outro).
"""

from __future__ import annotations

import json
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote, urlsplit

import httpx

_METODOS = {"GET", "POST", "PUT", "PATCH", "DELETE"}
_SEG = r"[^/?#\\]+"
_ACOES_PEDIDO = r"aprovar|recusar|reabrir|tentar|cancelar|previa|outra-versao|frentes|liberar|como-vai-chegar"
# /api/celulares (parear e revogar) e /api/avisos ficam de fora: só o próprio PC usa.
_ROTAS = re.compile(
    rf"^/api/(saude|conversas(/{_SEG}(/mensagens|/parar|/nome)?)?|memoria(/perguntar|/{_SEG})?"
    rf"|aprovacoes(/resumo|/{_SEG}(/({_ACOES_PEDIDO}|navegador/(imagem|preencher|janela)))?)?"
    # navegador: o celular vê, para, retoma e entra num site; mudar modo e níveis por site fica no PC. Da peça,
    # o celular liga, tenta, atualiza ou fica na versão e escolhe o Edge; desligar, desinstalar e voltar de
    # versão ficam no PC (canvas "Alice: navegador no app", celular)
    rf"|navegador(/(parar|retomar|entrar|peca(/(ligar|cancelar|tentar|atualizar|ficar|usar_edge|visto|instalar_chrome|cancelar_chrome))?))?"
    rf"|whatsapp(/(pausar|desvincular|religar|vincular|conversas(/{_SEG}(/mensagens|/memoria|/frentes/{_SEG}(/trechos/{_SEG})?)?)?))?"
    rf"|frentes(/{_SEG}){{0,3}}|primeiros-passos"
    # o que eu entendi: o celular confere e guarda; trazer o arquivo de outro assistente fica no PC
    rf"|entendi(/{_SEG}/(guardar|adiar|reabrir|tentar))?"
    # lembretes: a visão Avisos e os cartões da conversa, com as mesmas ações do PC
    rf"|lembretes(/entender|/{_SEG}(/(feito|adiar))?|/acoes/{_SEG}/desfazer|/cartoes/{_SEG}/(aceitar|recusar|desfazer))?"
    # o que a Alice sabe: a mesma lista do PC, com procurar, corrigir e esquecer
    rf"|sabe(/(filtros|procurar|vazias|dia|previa|esquecer(/{_SEG})?|lembrancas/{_SEG}(/(parecidas|corrigir|voltar))?))?"
    # arquivos da conversa: mandar, ver, trazer e apagar; das pastas do PC, só ver. Mexer no computador é /api/no-pc
    rf"|arquivos(/envios(/{_SEG})?|/{_SEG}(/(previa|pedaco|senha|tentar|apagar|mudou|voltar))?)?"
    # foto de um cartão ou desenho: pedir para o PC fazer, ou fazer aqui a que vai para Aprovações
    rf"|planilha|fotos(/{_SEG}/(pegar|pronta|falhou))?"
    rf"|pastas(/{_SEG}/(arquivo|previa|trazer))?|perguntas/{_SEG}"
    # cofre, dados e notas: o mesmo do PC. Um valor só sai depois da digital do celular, e vai cifrado
    rf"|cofre(/(avisos|mover|itens/{_SEG}(/(valor|adiar|mostrar|deixar-ler))?|liberacoes/{_SEG}|pastas(/{_SEG})?))?"
    rf"|dados(/(grupo|{_SEG}(/proteger)?))?|notas(/{_SEG}(/(proteger|versoes/{_SEG}))?)?"
    rf"|sugestoes(/{_SEG}/(guardar|dispensar|desfazer))?|guardados/{_SEG}/{_SEG}"
    # o que ela faz sem perguntar e tudo o que ela fez: o celular vê, tira a permissão e desfaz
    rf"|portao/(regras(/{_SEG}(/voltar)?)?|padrao|historico|acoes/{_SEG}/(desfazer|parar))"
    # mexer no PC: o celular vê, desfaz, passa uma pasta para só ler, tira o acesso e desliga o PC inteiro
    rf"|mexer(/(acoes/{_SEG}(/(refazer|continuar))?|pastas/{_SEG}/(modo|tirar)|inteiro/desligar))?"
    # conectores: o celular vê, muda o aviso e desconecta; conectar, aprovar convite e ligar um de fora do catálogo
    # ficam no PC
    rf"|conectores-fora|conectores(/{_SEG}(/(preferencias|ligar-de-novo))?)?)$"
)
CABECALHO_APARELHO = "X-Alice-Aparelho"
_CONVERSA_SSE = re.compile(rf"^/api/conversas/{_SEG}/mensagens$")
LIMITE_CORPO = 64 * 1024
# Um pedaço de arquivo: 192 KB em base64, que ainda cabem no envelope cifrado do relay (512 KB).
_PEDACO = re.compile(rf"^/api/arquivos/envios/{_SEG}$")
LIMITE_PEDACO = 272 * 1024


class PedidoInvalido(ValueError):
    pass


@dataclass(frozen=True)
class Pedido:
    metodo: str
    caminho: str
    consulta: str
    corpo: Any

    @property
    def em_fluxo(self) -> bool:
        return self.metodo == "POST" and bool(_CONVERSA_SSE.match(self.caminho))


def validar(corpo: dict) -> Pedido:
    metodo, alvo, dados = corpo.get("metodo"), corpo.get("caminho"), corpo.get("corpo")
    if metodo not in _METODOS or not isinstance(alvo, str) or len(alvo) > 2048:
        raise PedidoInvalido("pedido inválido")
    u = urlsplit(alvo)
    if u.scheme or u.netloc or u.fragment:
        raise PedidoInvalido("pedido inválido")
    segs = u.path.split("/")
    baixo = u.path.lower()
    if any(s in (".", "..") for s in segs) or "%2f" in baixo or "%5c" in baixo or "%2e" in baixo:
        raise PedidoInvalido("caminho não permitido")
    if not _ROTAS.match(u.path):
        raise PedidoInvalido("caminho não permitido")
    limite = LIMITE_PEDACO if metodo == "PUT" and _PEDACO.match(u.path) else LIMITE_CORPO
    if dados is not None and (not isinstance(dados, dict) or len(json.dumps(dados, ensure_ascii=False)) > limite):
        raise PedidoInvalido("corpo inválido")
    return Pedido(metodo, u.path, u.query, dados)


def _json_ou_nada(r: httpx.Response) -> Any:
    if not r.content:
        return None
    try:
        return r.json()
    except ValueError:
        return None


async def executar(api: httpx.AsyncClient, p: Pedido, aparelho: str | None = None) -> AsyncIterator[tuple[str, dict]]:
    """Gera ("evento", {"evento", "dados"}) para cada evento SSE e por último ("resposta", {"status", "corpo"}).

    `aparelho`: nome do celular que pediu. Vai num header que só o nó escreve, para a alice-api registrar de onde
    veio uma aprovação (e exigir a digital nas mensagens em nome do Felipe)."""
    alvo = p.caminho + (f"?{p.consulta}" if p.consulta else "")
    kw: dict[str, Any] = {"json": p.corpo} if p.corpo is not None else {}
    if aparelho:
        kw["headers"] = {CABECALHO_APARELHO: quote(aparelho, safe=" ")}
    try:
        if not p.em_fluxo:
            r = await api.request(p.metodo, alvo, **kw)
            yield "resposta", {"status": r.status_code, "corpo": _json_ou_nada(r)}
            return
        async with api.stream(p.metodo, alvo, **kw) as r:
            if r.status_code != 200:
                await r.aread()
                yield "resposta", {"status": r.status_code, "corpo": _json_ou_nada(r)}
                return
            evento, dados = None, []
            async for linha in r.aiter_lines():
                if linha.startswith("event: "):
                    evento = linha[7:]
                elif linha.startswith("data: "):
                    dados.append(linha[6:])
                elif linha == "" and evento:
                    try:
                        valor = json.loads("\n".join(dados)) if dados else {}
                    except ValueError:
                        valor = {}
                    yield "evento", {"evento": evento, "dados": valor}
                    evento, dados = None, []
            yield "resposta", {"status": 200, "corpo": None, "fim": True}
    except httpx.HTTPError:
        yield "resposta", {"status": 503, "corpo": {"erro": "a Alice não está rodando neste PC (alice-api)"}}
