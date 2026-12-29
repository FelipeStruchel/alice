# Respostas visuais

Quando a resposta tem dado para mostrar, a Alice mostra: texto formatado, código, tabela, cartão, gráfico, linha do tempo,
comparação ou um desenho livre. Uma resposta curta continua sendo uma frase.

## Quem faz o quê

O modelo escreve markdown e, para as peças, uma caixa com o nome da peça e um JSON com os dados. A conta, a escala e o
desenho são da tela, então o número somado ou comparado não depende do modelo. O contrato está em `src/alice/formas.py`,
que também tira as marcas onde só cabe texto: título, aviso, lembrança e WhatsApp.

| Onde | O que |
| --- | --- |
| `cliente/src/nucleo/visual` | O leitor de markdown, a conferência dos dados das peças, as contas dos gráficos, a limpeza dos desenhos e o texto para copiar. Sem tela, usado pelo PC e pelo celular |
| `cliente/src/pc/visual` | As peças no PC, com o estilo em `cliente/public/visual.css` |
| `cliente/src/celular/visual` | As peças no celular |
| `desktop/src/paginas/formatada.ts` | A resposta em Perguntar à Alice |

O leitor nunca gera HTML a partir do que veio escrito, e aguenta o texto chegando aos poucos: um sinal de formatação pela
metade não aparece. Se os dados de uma peça vierem quebrados, a resposta mostra os números em tabela ou em texto.

## Desenho livre

É HTML com CSS ou SVG escrito pela Alice. Antes de aparecer, passa por uma limpeza (`desenho.ts`) que só deixa passar
elementos e estilos de desenho: sem script, sem formulário, sem link e sem nada da internet. Depois ele abre fechado: no PC,
como imagem; no celular, numa página com JavaScript desligado e uma política que recusa qualquer endereço. HTML que veio de
fora (e-mail, site, arquivo) aparece só como código.

## Salvar como foto

A foto sai em PNG, com fundo branco, no dobro do tamanho, sem botões e sem o amarelo da memória. No PC ela é salva ou copiada
pelo app; no celular vai para a galeria (com permissão só de adicionar, sem ver as suas fotos) ou para a lista de apps. O
núcleo não desenha: quando o celular não consegue, ou quando a Alice prepara uma foto para Aprovações, o pedido fica em
`/api/fotos` até uma tela fazer.

## Arquivos de texto

Texto, Markdown, CSV, HTML, JSON e código usam o mesmo cartão dos outros arquivos ([arquivos.md](arquivos.md)). O Markdown
abre formatado e o CSV abre como tabela, os dois com o texto original ao lado. Uma mudança pedida vira uma versão nova, com as
linhas que mudaram e a volta para a anterior. Arquivo que roda comandos (`.bat`, `.sh`, `.ps1` e parecidos) nunca é aberto
pela Alice: ela mostra o texto, e no PC mostra a pasta.

## O que fica para depois

Tabelas interativas (ordenar, filtrar e marcar) estão desenhadas como direção, sem data. Foto gerada por IA também.
