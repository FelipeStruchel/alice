# Teste do pacote MSIX (Microsoft Store)

Experimento, não é para a main: empacota o app de PC no formato da Store, assina com um certificado descartável
criado no próprio job e confere num Windows do GitHub o que funciona dentro do pacote. Nada é publicado.

- `electron-builder.msix.yml`: o `electron-builder.yml` de sempre, só trocando o alvo do Windows.
- `extensoes.xml`: o que o manifesto precisa a mais (abrir com o Windows e um atalho de comando para o teste).
- `testar.ps1`: instala, abre pelo menu Iniciar, atualiza e desinstala.
- `guia.mjs`: passa pela instalação guiada de verdade e testa cada parte de dentro do pacote.
