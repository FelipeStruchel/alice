"""Nó da Alice: roda no PC, abre a conexão de saída com o relay e atende os aparelhos pareados.

Nenhuma porta fica aberta em casa. Tudo que chega pelo relay vem cifrado de ponta a ponta; o nó abre, confere
de qual aparelho pareado veio e repassa à alice-api local (127.0.0.1).
"""
