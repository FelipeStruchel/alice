"""Protocolo compartilhado entre o app, o relay e o nó: identidades, envelopes cifrados e pareamento.

Tudo aqui usa construções prontas da libsodium (via PyNaCl): ``crypto_box`` para cifrar de ponta a ponta,
Ed25519 para assinar e X25519 efêmero no pareamento. Nada de primitiva caseira.
"""

VERSAO_PROTOCOLO = 1
