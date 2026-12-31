"""As ferramentas da própria Alice (``alice.mcp_server``) e o que cada uma pode, na mesma régua dos conectores.

Uma ferramenta que não está aqui não chega ao modelo (``liberadas``), então ninguém cria uma nova sem dizer o que ela
faz. ``PROPOE`` não muda nada: deixa um rascunho em Aprovações ou um cartão na conversa, e só vale com o clique dele.
"""

from __future__ import annotations

from ..arquivos import ferramentas as dos_arquivos
from ..guardados import ferramentas as de_guardados

SERVIDOR = "alice-memoria"
LEITURA, PROPOE, ANOTA, SO_NUCLEO = "leitura", "propoe", "anota", "so_nucleo"

FERRAMENTAS: dict[str, str] = {
    "recall": LEITURA,
    "ver_fonte": LEITURA,
    "ver_lembretes": LEITURA,
    "propor_mensagem_whatsapp": PROPOE,
    "propor_lembrete": PROPOE,
    "propor_mudar_lembrete": PROPOE,
    "propor_tarefa_agendada": PROPOE,
    **dict.fromkeys(dos_arquivos.LEITURA, LEITURA),
    # guardar uma lembrança do arquivo que ele mandou, montar um arquivo na conversa
    **dict.fromkeys(dos_arquivos.MUDAM, ANOTA),
    **{f: PROPOE for f in dos_arquivos.MUDAM if f.startswith(("propor_", "pedir_", "oferecer_"))},
    # guardar um valor que ele acabou de contar avisa e desfaz; o resto só deixa um cartão
    **dict.fromkeys(de_guardados.LEITURA, LEITURA),
    **{f: ANOTA if f == "guardar_dado" else PROPOE for f in de_guardados.MUDAM},
    # gravar é do núcleo e esquecer é decisão dele, na tela
    "registrar": SO_NUCLEO,
    "esquecer": SO_NUCLEO,
}
# Sem ninguém olhando (tarefa agendada): só a memória e os nomes nas pastas liberadas, para ela poder deixar pronto um
# plano do Mexer no PC. Nem rascunho na fila, nem o que está dentro de um arquivo.
SEM_NINGUEM = ("recall", "ver_fonte", "listar_pasta")

# "Já vem assim", em Conectores › O que a Alice faz sem perguntar
RASCUNHO = "alice:rascunho"


def liberadas(*, sem_ninguem: bool = False) -> list[str]:
    nomes = SEM_NINGUEM if sem_ninguem else [n for n, r in FERRAMENTAS.items() if r != SO_NUCLEO]
    return [f"mcp__{SERVIDOR}__{n}" for n in nomes]


def negadas(*, sem_ninguem: bool = False) -> list[str]:
    pode = set(liberadas(sem_ninguem=sem_ninguem))
    return [n for f in FERRAMENTAS if (n := f"mcp__{SERVIDOR}__{f}") not in pode]
