# Teste do pacote MSIX (Microsoft Store)

Experimento, não é para a main: empacota o app de PC no formato da Store, assina com um certificado descartável
criado no próprio job e confere num Windows do GitHub o que funciona dentro do pacote. Nada é publicado.

- `electron-builder.msix.yml`: o `electron-builder.yml` de sempre, só trocando o alvo do Windows.
- `extensoes.xml`: o que o manifesto precisa a mais (abrir com o Windows e um atalho de comando para o teste).
- `ajudante/`: o programa que liga e desliga "Abrir com o Windows" de dentro do pacote.
- `testar.ps1`: instala, abre pelo menu Iniciar, atualiza e desinstala.
- `guia.mjs`: passa pela instalação guiada de verdade e testa cada parte de dentro do pacote.

## Resultado (29/12/2026, Windows Server 2025, núcleo publicado 0.1.1)

**Visto funcionando:** montar com o electron-builder, assinar, instalar e abrir pelo menu Iniciar; a instalação
guiada (uv, Python, núcleo e Node em 40 s); instalar o Claude Code e rodar `--version`; ligar, conversar com o modelo
de mentira; cofre do Windows; abrir o Chrome; `alice://`; notificações guardadas pelo Windows; fechar o app com a
Alice ligada; atualizar sem perder a conversa. A conferência da Microsoft (App Certification Kit) deu PASS no geral;
só "Blocked executables", do modo S do Windows, não passa.

**Muda dentro do pacote:**

- **Abrir com o Windows:** o registro fica preso no pacote. Precisa da tarefa do manifesto e do ajudante (feito aqui,
  em `src/main/loja.ts`). Conferido até a tarefa ficar ligada; sair e entrar no Windows não foi testado.
- **Atualização:** o Windows recusa atualizar com o app aberto (0x80073D02). Fechado, atualiza e a Alice segue ligada.
  Falta pedir a atualização à Store de dentro do app e abrir de novo.
- **AppData e registro:** o que o app e os filhos gravam ali só existe dentro do pacote. `~/.alice` fica normal. O
  "Falta o Chrome" instala por usuário no AppData, então precisa abrir o instalador fora do pacote (abrir pelo WMI
  gravou no lugar certo).
- **Desinstalar:** a Alice continua ligada e `~/.alice` (1,4 GB) fica.

**Não testado:** baixar uma peça (o catálogo oficial ainda não está no ar), o login do Claude, entrar no Windows de
novo, a revisão da Microsoft e tudo o que só existe com o app na Store.
