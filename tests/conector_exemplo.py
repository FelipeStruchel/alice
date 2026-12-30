"""O conector de discos dos testes: o manifesto, e uma ligação de mentira no lugar do programa."""

import json
from pathlib import Path

from mcp import types

from alice.conectores import META

DISCOS = Path(__file__).parent / "exemplos" / "discos-mcp"


def manifesto(**riscos):
    m = json.loads((DISCOS / "server.json").read_text(encoding="utf-8"))
    a = m["_meta"][META]["alice"]
    a["ferramentas"] = {"procurar_disco": "leitura", "adicionar_disco": "escrita_conta", "apagar_disco": "age_fora",
                        **riscos}  # fmt: skip
    a["execucao"] = {"modulo": "nenhum"}
    a["frases"] = {"procurar_disco": {"agora": "Olhando", "depois": "Olhou a coleção"}}
    return m


class LigacaoFalsa:
    """Um conector de mentira: guarda o que foi chamado e devolve o que mandarem."""

    def __init__(self, respostas=None):
        self.chamadas, self.respostas, self.viva = [], respostas or {}, True

    def ferramentas(self):
        nomes = ("procurar_disco", "adicionar_disco", "apagar_disco", "ferramenta_escondida")
        return [types.Tool(name=n, description="d", input_schema={"type": "object"}) for n in nomes]

    def chamar(self, nome, args):
        self.chamadas.append((nome, args))
        r = self.respostas.get(nome, {"id": 7, **args})
        if isinstance(r, Exception):
            raise r
        if callable(r):
            r = r(args)
        return types.CallToolResult(content=[types.TextContent(type="text", text=json.dumps(r))])

    def fechar(self):
        self.viva = False
