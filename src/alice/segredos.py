"""Chaves de API lidas do ambiente ou de ~/.alice/segredos.env, sem nunca ir para log nem mensagem de erro.

O arquivo de segredos tem linhas NOME=valor (# comenta, "export " opcional) e precisa ter modo 600;
ALICE_SEGREDOS muda o caminho e ALICE_HOME muda a pasta padrão (~/.alice).
"""

from __future__ import annotations

import os
from collections.abc import Mapping


def ler_arquivo_privado(caminho: str, nome: str, erro: type[Exception] = RuntimeError) -> str:
    """Conteúdo do arquivo, recusado se outros usuários puderem ler. A mensagem cita `nome`, nunca o conteúdo."""
    try:
        modo = os.stat(caminho).st_mode
    except OSError:
        raise erro(f"{nome} não encontrado") from None
    if os.name == "posix" and modo & 0o077:
        raise erro(f"{nome} deve ter modo 600 (chmod 600)")
    with open(caminho, encoding="utf-8") as f:
        return f.read()


def ler_segredos(env: Mapping[str, str], erro: type[Exception] = RuntimeError) -> dict[str, str]:
    """As variáveis do arquivo de segredos. Arquivo ausente vale como vazio."""
    base = env.get("ALICE_HOME") or "~/.alice"
    caminho = os.path.expanduser(env.get("ALICE_SEGREDOS") or os.path.join(base, "segredos.env"))
    if not os.path.exists(caminho):
        return {}
    out: dict[str, str] = {}
    for linha in ler_arquivo_privado(caminho, "o arquivo de segredos (segredos.env)", erro).splitlines():
        linha = linha.strip()
        if not linha or linha.startswith("#") or "=" not in linha:
            continue
        nome, _, valor = linha.removeprefix("export ").partition("=")
        out[nome.strip()] = valor.strip().strip("'\"")
    return out


def ler_chave(
    variaveis: tuple[str, ...],
    env: Mapping[str, str],
    *,
    arquivo_var: str,
    erro: type[Exception] = RuntimeError,
) -> str | None:
    """A chave, nesta ordem: o arquivo apontado por `arquivo_var` (só a chave, modo 600); uma das `variaveis`
    no ambiente; a mesma variável no arquivo de segredos. None quando não há chave em lugar nenhum."""
    arquivo = (env.get(arquivo_var) or "").strip()
    if arquivo:
        chave = ler_arquivo_privado(os.path.expanduser(arquivo), f"o arquivo de chave ({arquivo_var})", erro).strip()
        if chave:
            return chave

    def primeira(valores: Mapping[str, str]) -> str:
        return next((valores[v].strip() for v in variaveis if (valores.get(v) or "").strip()), "")

    return primeira(env) or primeira(ler_segredos(env, erro)) or None
