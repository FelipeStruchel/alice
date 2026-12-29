"""Aprovação assinada: cada coisa que sai em nome do Felipe leva uma assinatura feita por este PC.

A chave (Ed25519) fica num arquivo 0600 em ``~/.alice``, fora de qualquer banco, e só o núcleo a usa, no
momento em que o Felipe aprova. O modelo nunca chega perto dela: um rascunho que o modelo escreveu não sai
sem a assinatura, e a fila de envio confere assinatura, validade e o texto exato antes de entregar ao
WhatsApp. Quem tiver só a chave pública (o worker, por exemplo) também consegue conferir.
"""

from __future__ import annotations

import base64
import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from nacl.exceptions import BadSignatureError
from nacl.signing import SigningKey, VerifyKey

from alice_sistema import arquivos


def canonico(dados: dict[str, Any]) -> bytes:
    """JSON estável: as mesmas chaves e valores dão sempre os mesmos bytes."""
    return json.dumps(dados, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def resumo_texto(texto: str) -> str:
    return hashlib.sha256(texto.encode()).hexdigest()


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _de_b64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


class Assinador:
    def __init__(self, arquivo: str | Path):
        arquivo = Path(arquivo)
        if arquivo.exists():
            self._chave = SigningKey(_de_b64(arquivo.read_text(encoding="ascii").strip()))
        else:
            arquivo.parent.mkdir(parents=True, exist_ok=True)
            self._chave = SigningKey.generate()
            arquivos.gravar_privado(arquivo, _b64(bytes(self._chave)), exclusivo=True)
        # A pública ao lado (aprovacao.pub), para o worker do WhatsApp conferir sem nunca ver a privada.
        publica = arquivo.with_suffix(".pub")
        if not publica.exists() or publica.read_text(encoding="ascii").strip() != self.publica:
            publica.write_text(self.publica + "\n", encoding="ascii")

    @property
    def publica(self) -> str:
        return _b64(bytes(self._chave.verify_key))

    def assinar(self, dados: dict[str, Any]) -> str:
        return _b64(self._chave.sign(canonico(dados)).signature)

    def verificar(self, dados: dict[str, Any], assinatura: str) -> bool:
        return verificar(self.publica, dados, assinatura)


def verificar(publica: str, dados: dict[str, Any], assinatura: str) -> bool:
    try:
        VerifyKey(_de_b64(publica)).verify(canonico(dados), _de_b64(assinatura))
    except (BadSignatureError, ValueError, TypeError):
        return False
    return True


class AprovacaoInvalida(ValueError):
    pass


def conferir_aprovacao(
    publica: str,
    aprovacao: dict[str, Any],
    *,
    para: str,
    texto: str,
    agora: datetime | None = None,
    arquivo_sha256: str | None = None,
) -> None:
    """Levanta AprovacaoInvalida se a aprovação não vale para enviar exatamente este texto, com este arquivo (ou sem
    nenhum), para este destino."""
    dados = aprovacao.get("dados")
    assinatura = aprovacao.get("assinatura")
    if not isinstance(dados, dict) or not isinstance(assinatura, str):
        raise AprovacaoInvalida("sem aprovação assinada")
    if not verificar(publica, dados, assinatura):
        raise AprovacaoInvalida("assinatura não confere")
    if dados.get("para") != para:
        raise AprovacaoInvalida("a aprovação é para outra conversa")
    if dados.get("texto_sha256") != resumo_texto(texto):
        raise AprovacaoInvalida("o texto mudou depois da aprovação")
    if dados.get("arquivo_sha256") != arquivo_sha256:
        raise AprovacaoInvalida("o arquivo mudou depois da aprovação")
    try:
        expira = datetime.fromisoformat(dados["expira_em"])
    except (KeyError, TypeError, ValueError):
        raise AprovacaoInvalida("aprovação sem validade") from None
    if (agora or datetime.now(UTC)) >= expira:
        raise AprovacaoInvalida("a aprovação venceu")
