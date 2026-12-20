"""Peças instaláveis da Alice (etapa 7b).

Cada parte que roda ao lado do núcleo (busca por sentido, grafo, WhatsApp, navegador e, depois, a transcrição) é
uma **peça**: a Alice acha no catálogo assinado, baixa, confere o hash, instala em ``~/.alice/pecas/<id>/<versão>``
e liga pelo manifesto, sem nada editado à mão.

- :mod:`.manifesto`: o ``peca.json`` (e a entrada de conector) e os marcadores como ``{porta}`` e ``{python}``.
- :mod:`.catalogo`: o catálogo único (peças e conectores), assinado com Ed25519.
- :mod:`.estado`: ``~/.alice/pecas.json``, escrito só pela Alice.
- :mod:`.instalador`: baixar, conferir, abrir, preparar o runtime, os modelos, voltar à versão anterior.
- :mod:`.supervisor`: o que o lançador sobe para cada peça ligada (portas livres, token, ordem, ambiente).
- :mod:`.medicao`: o que o computador aguenta, para recomendar onde a busca roda.
"""
