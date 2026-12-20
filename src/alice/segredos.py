"""Chaves de API lidas do ambiente ou de ~/.alice/segredos.env, sem nunca ir para log nem mensagem de erro.

O arquivo de segredos tem linhas NOME=valor (# comenta, "export " opcional) e só pode ser lido pelo seu usuário;
ALICE_SEGREDOS muda o caminho e ALICE_HOME muda a pasta padrão (~/.alice).
"""

from __future__ import annotations

import os
from collections.abc import Mapping

from alice_sistema import arquivos


def ler_arquivo_privado(caminho: str, nome: str, erro: type[Exception] = RuntimeError) -> str:
    """Conteúdo do arquivo, recusado se outras contas do computador puderem ler (Linux, Mac e Windows).
    A mensagem cita `nome` e o caminho, nunca o conteúdo."""
    try:
        return arquivos.ler_privado(caminho, nome=nome)
    except arquivos.ArquivoAberto as e:
        raise erro(str(e)) from None
    except OSError:
        raise erro(f"{nome} não encontrado") from None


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
