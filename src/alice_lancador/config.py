"""Configuração única da Alice no PC: ``~/.alice/config.toml``.

Criada na primeira vez que ``alice iniciar`` roda, com comentários. O relay e as chaves do nó ficam no estado do
nó (``alice-no registrar``); aqui ficam os serviços locais e como subi-los.
"""

from __future__ import annotations

import os
import shlex
import tomllib
from dataclasses import dataclass, field
from pathlib import Path


def pasta_base() -> Path:
    return Path(os.environ.get("ALICE_HOME", "~/.alice")).expanduser()


_MODELO = """# Configuração da Alice neste PC. Depois de mudar, rode: alice parar && alice iniciar

[embedding]
# Serviço de embedding e rerank (fica fora deste repositório). Sem "comando", a Alice só usa o serviço se ele
# já estiver de pé; sem nenhum, a busca funciona só por palavras.
pasta = "{pasta}"
comando = "{comando}"           # roda dentro da pasta, ex.: "./servico.sh"
comando_parar = ""              # opcional, se o serviço se desliga por um comando próprio
url = "http://127.0.0.1:8765"
token_arquivo = "{token}"
espera_segundos = 180           # carregar os modelos na GPU pode demorar

[api]
porta = 8766
espera_segundos = 30
# Variáveis extras para a alice-api, ex.: ALICE_LLM = "claude-cli"
[api.ambiente]

[no]
# O nó só sobe se este PC já foi registrado num relay (alice-no registrar --relay URL --convite TOKEN).
ativo = true

[whatsapp]
# O worker do WhatsApp (pasta whatsapp/ do repositório; uma vez: cd whatsapp && npm ci). Começa desligado.
ativo = false
porta = 8767
numero = ""                     # opcional, com DDI, só para vincular com o código de 8 letras
aparelho = "Alice · PC de casa" # nome do aparelho no seu WhatsApp
espera_segundos = 60

[navegador]
# O navegador da Alice (repositório alice-navegador; uma vez: npm ci na pasta dele). Sobe antes da alice-api,
# que liga os pedidos dele à fila de aprovação. Começa desligado.
ativo = false
pasta = ""                      # onde está o alice-navegador, ex.: "~/projetos/alice-navegador"
controle = 7421                 # mesma porta de "controle" no config dele
espera_segundos = 30
"""


def _palpite_embedding() -> dict[str, str]:
    pasta = Path("~/projetos/exportia").expanduser()
    if (pasta / "servico.sh").exists():
        token = pasta / "token"
        return {"pasta": str(pasta), "comando": "./servico.sh", "token": str(token) if token.exists() else ""}
    return {"pasta": "", "comando": "", "token": ""}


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
        return shlex.split(getattr(self, qual))

    def caminho_pasta(self) -> Path | None:
        return Path(self.pasta).expanduser() if self.pasta else None

    def caminho_token(self) -> Path | None:
        return Path(self.token_arquivo).expanduser() if self.token_arquivo else None


@dataclass
class ConfigApi:
    porta: int = 8766
    espera_segundos: float = 30
    ambiente: dict[str, str] = field(default_factory=dict)

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.porta}"


@dataclass
class ConfigNo:
    ativo: bool = True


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
        base.mkdir(parents=True, exist_ok=True)
        arquivo.write_text(_MODELO.format(**_palpite_embedding()), encoding="utf-8")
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
