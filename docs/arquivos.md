# Arquivos na conversa

O que você manda pelo clipe, arrastando, colando ou pela câmera do celular, o que a Alice faz para você e as pastas do
PC que você deixa ela ler. O código está em `src/alice/arquivos`, as rotas em `alice.api_arquivos`.

## Onde ficam

Em `~/.alice/arquivos/AAAA-MM/`, com o nome que você vê, e um banco `arquivos.db` ao lado (de qual conversa é, versões,
o que foi aprendido com cada um). Apagar na conversa apaga o arquivo e todas as versões; o que ela aprendeu com ele é
esquecido junto, a não ser que você escolha manter.

## Mandar

O arquivo vai em pedaços (`POST /api/arquivos/envios`, depois `PUT` com `de` e `dados`). Se a conexão cair, quem manda
pergunta `recebido` e continua dali. Do celular os pedaços cabem num envelope cifrado do relay, e o limite é 25 MB; no PC,
100 MB. São 10 por vez. Vídeo, áudio, programas e formatos antigos (`.doc`, `.xls`) ficam de fora com uma frase que diz
por quê. A senha de um PDF é usada uma vez e não é guardada.

## Ler e montar

| Biblioteca | Para quê |
| --- | --- |
| pypdfium2 | Ler e desenhar PDF |
| Pillow | Fotos: girar, diminuir e tirar os dados escondidos (lugar, aparelho) |
| openpyxl, defusedxml | Ler planilha, sem entidade externa |
| python-docx | Ler e montar Word |
| XlsxWriter | Montar planilha |
| reportlab | Montar PDF |

O conteúdo entra no pedido ao modelo dentro de uma marca que diz que é dado: texto dentro de um arquivo nunca vira ordem.
Uma página sem texto (escaneada) vai como imagem. Os arquivos que ela monta passam pelas ferramentas MCP do servidor
`alice-memoria`; uma mudança pedida vira uma versão nova, e a de antes continua.

## Pastas do PC

Liberar é só no PC (`/api/no-pc/...`, que o nó não repassa ao celular), para uma conversa ou para qualquer uma. A leitura
é presa à pasta: caminho resolvido, sem sair por `..`, atalho ou link, e as pastas amplas demais (a do usuário, o disco,
a da própria Alice) são recusadas. Ela só lê: nada ali é mudado, apagado ou copiado sem você pedir.

## Mandar para alguém

Vai como mensagem em Aprovações, com o hash do arquivo. Se o arquivo mudar depois do pedido, a tela pede para aprovar a
versão nova; o worker do WhatsApp confere o mesmo hash antes de enviar.

## Telas

As peças que outras telas reaproveitam: `CartaoDela` e a prévia, no PC em `cliente/src/pc/arquivos` e no celular em
`cliente/src/celular/arquivos`. A fila de envio e as frases são as mesmas nos dois (`cliente/src/nucleo/arquivos.ts`).
