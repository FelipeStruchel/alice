"""Configuração única da Alice no PC: ``~/.alice/config.toml``.

Criada na primeira vez que ``alice iniciar`` roda, com comentários. O relay e as chaves do nó ficam no estado do
nó (``alice-no registrar``); aqui ficam os serviços locais e como subi-los.
"""

from __future__ import annotations

import shlex
import sys
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

from alice_sistema import arquivos, pastas


def pasta_base() -> Path:
    return pastas.base()


_MODELO = """# Configuração da Alice neste PC. Depois de mudar, rode: alice parar && alice iniciar

[embedding]
# Serviço de busca por sentido (embedding e rerank). Vazio: a busca funciona só por palavras. Na etapa 7b ele
# vira uma peça que a Alice instala e liga sozinha; até lá, quem tem um serviço próprio aponta para ele aqui.
pasta = ""
comando = ""                    # roda dentro da pasta
comando_parar = ""              # opcional, se o serviço se desliga por um comando próprio
url = "http://127.0.0.1:8765"
token_arquivo = ""
espera_segundos = 180           # carregar os modelos na placa de vídeo pode demorar

[api]
porta = 8766
espera_segundos = 60            # a primeira vez depois de instalar é mais lenta
# Variáveis extras para a alice-api, ex.: ALICE_LLM = "claude-cli"
[api.ambiente]

[no]
# O nó só sobe com este PC ligado a uma conta (Ajustes > Sua conta, no app de PC) ou registrado por convite.
ativo = true
relay = "https://alice.afrescodigital.com.br"   # o servidor das contas; um relay próprio entra aqui

[whatsapp]
# O worker do WhatsApp (pasta whatsapp/ do repositório; uma vez: alice runtimes instalar). Começa desligado.
ativo = false
porta = 8767
numero = ""                     # opcional, com DDI, só para vincular com o código de 8 letras
aparelho = "Alice · PC de casa" # nome do aparelho no seu WhatsApp
espera_segundos = 60

[navegador]
# O navegador da Alice (repositório alice-navegador; uma vez: alice runtimes instalar). Sobe antes da
# alice-api, que liga os pedidos dele à fila de aprovação. Começa desligado.
ativo = false
pasta = ""                      # a pasta do alice-navegador neste computador
controle = 7421                 # mesma porta de "controle" no config dele
espera_segundos = 30
"""


def dividir_comando(texto: str) -> list[str]:
    """Separa um comando do config.toml em argumentos. No Windows a barra invertida é separador de pasta, não
    escape: ``C:\\Alice\\servico.exe --porta 1`` fica como está, e as aspas só agrupam."""
    if sys.platform != "win32":
        return shlex.split(texto)
    return [p[1:-1] if len(p) > 1 and p[0] == p[-1] and p[0] in "\"'" else p for p in shlex.split(texto, posix=False)]


@dataclass
class ConfigEmbedding:
    pasta: str = ""
    comando: str = ""
    comando_parar: str = ""
    url: str = "http://127.0.0.1:8765"
    token_arquivo: str = ""
    espera_segundos: float = 180

    @property
    def gerenciado(self) -> bool:
        return bool(self.comando.strip())

    def argv(self, qual: str = "comando") -> list[str]:
        return dividir_comando(getattr(self, qual))

    def caminho_pasta(self) -> Path | None:
        return Path(self.pasta).expanduser() if self.pasta else None

    def caminho_token(self) -> Path | None:
        return Path(self.token_arquivo).expanduser() if self.token_arquivo else None


@dataclass
class ConfigApi:
    porta: int = 8766
    espera_segundos: float = 60
    ambiente: dict[str, str] = field(default_factory=dict)

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.porta}"


RELAY_PADRAO = "https://alice.afrescodigital.com.br"


@dataclass
class ConfigNo:
    ativo: bool = True
    relay: str = RELAY_PADRAO


@dataclass
class ConfigWhatsApp:
    ativo: bool = False
    porta: int = 8767
    numero: str = ""
    aparelho: str = "Alice · PC de casa"
    espera_segundos: float = 60

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.porta}"


@dataclass
class ConfigNavegador:
    ativo: bool = False
    pasta: str = ""
    controle: int = 7421
    espera_segundos: float = 30

    def caminho_pasta(self) -> Path | None:
        return Path(self.pasta).expanduser() if self.pasta else None

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.controle}"


@dataclass
class Config:
    base: Path
    embedding: ConfigEmbedding
    api: ConfigApi
    no: ConfigNo
    whatsapp: ConfigWhatsApp = field(default_factory=ConfigWhatsApp)
    navegador: ConfigNavegador = field(default_factory=ConfigNavegador)

    @property
    def arquivo(self) -> Path:
        return self.base / "config.toml"

    @property
    def pasta_logs(self) -> Path:
        return self.base / "logs"

    @property
    def pasta_run(self) -> Path:
        return self.base / "run"


def _secao(cls, dados: dict, nome: str):
    conhecidos = set(cls.__dataclass_fields__)
    sobra = set(dados) - conhecidos
    if sobra:
        raise ValueError(f"[{nome}] tem campos desconhecidos: {', '.join(sorted(sobra))}")
    return cls(**dados)


def carregar(base: Path | None = None, *, criar: bool = True) -> Config:
    base = base or pasta_base()
    arquivo = base / "config.toml"
    if not arquivo.exists() and criar:
        arquivos.criar_pasta_privada(base)
        arquivo.write_text(_MODELO, encoding="utf-8")
    dados = tomllib.loads(arquivo.read_text(encoding="utf-8")) if arquivo.exists() else {}
    sobra = set(dados) - {"embedding", "api", "no", "whatsapp", "navegador"}
    if sobra:
        raise ValueError(f"seções desconhecidas em {arquivo}: {', '.join(sorted(sobra))}")
    api = dict(dados.get("api", {}))
    api["ambiente"] = {str(k): str(v) for k, v in api.get("ambiente", {}).items()}
    return Config(
        base=base,
        embedding=_secao(ConfigEmbedding, dados.get("embedding", {}), "embedding"),
        api=_secao(ConfigApi, api, "api"),
        no=_secao(ConfigNo, dados.get("no", {}), "no"),
        whatsapp=_secao(ConfigWhatsApp, dados.get("whatsapp", {}), "whatsapp"),
        navegador=_secao(ConfigNavegador, dados.get("navegador", {}), "navegador"),
    )
