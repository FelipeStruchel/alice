# Transcrição de áudio: qual Whisper usar

Hoje os áudios do WhatsApp chegam na Alice como `[áudio]`. Antes de ligar a transcrição, este teste mede quanto
cada modelo do Whisper acerta em português e quanto tempo leva, na GPU e na CPU do PC.

Tudo roda no PC e não custa nada: nenhuma API paga, os modelos são abertos e vêm do Hugging Face.

## O que o teste mede

- **WER**: a fração das palavras da referência que saíram trocadas, faltando ou sobrando. 5% quer dizer uma palavra
  errada a cada 20. A coluna **s/acento** é o mesmo sem contar erro só de acento ("esta" por "está"), e o **CER**
  conta por caractere.
- **s/min**: segundos para transcrever um minuto de áudio. Um áudio de 30 s com 4 s/min leva 2 s.
- **carga s**: tempo para carregar o modelo (uma vez, quando a Alice sobe).
- **VRAM MB**: memória de vídeo que o modelo ocupou (aproximada: é a diferença na GPU antes e depois de carregar).

Os áudios do FLEURS vêm em dois formatos, e a tabela mostra os dois:

- `wav`: a gravação original;
- `opus`: a mesma gravação regravada como o WhatsApp manda voz (Opus em OGG, 16 kHz, mono, 16 kbit/s).

A diferença entre as duas linhas de um modelo é o quanto a compressão do WhatsApp atrapalha.

No fim, a tabela sugere, para a GPU e para a CPU, o modelo mais rápido entre os que ficam a até 1 ponto de WER do
melhor no formato Opus. Com 40 frases, diferenças menores que isso são ruído.

## Resultado e recomendação

Rodada de 19/12/2026 no PC (RTX 5080 de 16 GB, Python 3.15, então sem VAD), com 40 frases do FLEURS pt_br:

| modelo | onde | WER (Opus) | s por minuto de áudio | VRAM |
| --- | --- | --- | --- | --- |
| large-v3 | GPU float16 | 3,4% | 2,2 | 3,1 GB |
| **large-v3-turbo** | **GPU float16** | **3,7%** | **0,7** | **1,7 GB** |
| medium | GPU float16 | 5,1% | 1,7 | 1,6 GB |
| small | GPU float16 | 7,3% | 1,0 | 0,8 GB |
| **large-v3-turbo** | **CPU int8** | **3,7%** | **26,2** | |
| small | CPU int8 | 7,6% | 47,6 | |
| base | CPU int8 | 13,4% | 24,6 | |

**Modelo da Alice: `large-v3-turbo`**, em float16 na GPU e int8 na CPU.

- Na GPU, erra quase o mesmo que o large-v3 (0,3 ponto, dentro do ruído de 40 frases) e é 3 vezes mais rápido, com
  metade da memória de vídeo: um áudio de 1 minuto sai em menos de 1 s, e cabe ao lado do servidor de embedding.
- Na CPU, é o melhor e também o mais rápido (o small sai mais lento porque o decodificador do turbo tem 4 camadas,
  o do small 12). 26 s por minuto de áudio serve para o WhatsApp, que é assíncrono: a mensagem chega, a transcrição
  vem depois, sem ninguém esperando na tela.
- A compressão do WhatsApp não atrapalha: Opus e WAV deram o mesmo erro em todos os modelos.

Os tempos de carga dessa rodada incluíram o download de cada modelo; desde então o teste baixa antes de medir.

**Gemini, na mesma noite e nos mesmos áudios:** o `gemini-3.5-flash-lite` errou 3,9% em Opus e 3,1% em WAV, a
5,3 s por minuto de áudio (Opus, com a ida e a volta pela internet) e US$ 0,058 por hora de áudio. A rodada toda
(80 áudios, 18 minutos) custou US$ 0,018.

- Em Opus, que é o que o WhatsApp manda, o Gemini empata com o `large-v3-turbo` (3,9% contra 3,7%, dentro do ruído).
- Ao contrário do Whisper, o Gemini piorou com a compressão do WhatsApp: 0,8 ponto a mais em Opus que em WAV. Com 40
  frases isso ainda pode ser ruído, mas o sentido foi o mesmo no WER e no CER (1,6% contra 0,9%).
- O custo é pequeno: 30 minutos de áudio por dia dão uns US$ 0,90 por mês.

**Decisão:** o `large-v3-turbo` local é o padrão, porque empata no erro, não custa nada, é mais rápido na GPU e o
áudio não sai do PC. O Gemini Flash-Lite fica como opção na nuvem, para quem a escolher, ou para máquina sem GPU
quando os 26 s por minuto da CPU forem lentos demais. Nesse caso, o áudio vai para o Google, e isso precisa estar
claro na hora de ligar.

Cuidado: o FLEURS é fala lida e limpa. Áudio de WhatsApp tem barulho, gíria e nomes, e deve errar mais. A rodada com
áudios seus (seção "Os seus próprios áudios") confirma a escolha, mas não precisa vir antes de ligar a transcrição.

### O que fica para depois

Para ligar a transcrição aos áudios do WhatsApp (pendência da etapa 5):

- transcrever quando o áudio chega, fora da conversa, e gravar o texto no log marcado como transcrição, com o áudio
  de origem guardado para conferir; até lá, a mensagem segue como `[áudio]`;
- idioma `pt` fixo por padrão, com detecção para quem manda áudio em outra língua;
- áudio longo: com `condition_on_previous_text` desligado (já é o padrão aqui) e, quando houver onnxruntime para o
  Python 3.15, o VAD ligado, para silêncio longo não virar texto inventado;
- GPU dividida: carregar só se houver memória livre com folga, senão usar a CPU.

Para a peça instalável de transcrição (Linux, Windows e Mac sem WSL):

- escolher GPU ou CPU sozinha, sem configuração à mão;
- no Windows, o cuBLAS do pip é `cublas64_12.dll`: `carregar_cublas` hoje só procura os `.so` do Linux;
- no Mac não há CUDA: o CTranslate2 roda na CPU (int8), e o tempo lá precisa ser medido;
- baixar o modelo (~1,6 GB) na instalação, mostrando o progresso, e não na primeira mensagem.

## A GPU é dividida com o servidor de embedding

O servidor de embedding e rerank (porta 8765) usa a mesma GPU. Para não apertar a memória dele:

- antes de carregar cada modelo na GPU, o teste confere a memória livre e pula o modelo que não cabe com 1 GB de
  folga (`--ignorar-vram` tenta assim mesmo);
- os modelos rodam um de cada vez, e cada um é descarregado antes do próximo.

Evite usar a Alice enquanto o teste roda: as duas coisas dividem a GPU e o tempo medido sai pior que o real.

## Rodar no PC

No WSL, no clone do repositório (por exemplo `~/projetos/alice`), com a `main` atualizada e no branch do PR:

```bash
cd ~/projetos/alice
git switch main && git pull
git fetch origin claude/project-thread-u7x4lt
git switch claude/project-thread-u7x4lt
git pull --ff-only    # se o branch já existia no PC, traz a versão nova
.venv/bin/pip install --no-deps faster-whisper==1.2.1
.venv/bin/pip install -e '.[transcricao-gpu]'
```

O faster-whisper entra à parte, com `--no-deps`, porque ele exige o onnxruntime, que ainda não tem versão para o
Python 3.15. O resto do que ele usa vem no extra. O onnxruntime só serve para o VAD, que corta os silêncios antes de
transcrever: no Python 3.15 o teste roda sem VAD e avisa. O pip pode reclamar que o faster-whisper pede o
onnxruntime; nesse caso é só aviso.

O extra `transcricao-gpu` traz o cuBLAS 12 pelo pip; o driver da NVIDIA do Windows já serve ao WSL, não precisa
instalar CUDA. Sem GPU, use `'.[transcricao]'`.

```bash
# 1. 40 frases do FLEURS pt_br em ~/.alice/transcricao/audios (algumas dezenas de MB; o download para sozinho)
.venv/bin/alice-avaliar-transcricao baixar

# 2. compara os modelos (GPU: small, medium, large-v3-turbo, large-v3; CPU: base, small, large-v3-turbo)
.venv/bin/alice-avaliar-transcricao rodar --saida ~/.alice/transcricao/resultado.json
```

Na primeira vez, cada modelo é baixado para `~/.cache/huggingface` (base ~150 MB, small ~500 MB, medium ~1,5 GB,
large-v3-turbo ~1,6 GB, large-v3 ~3 GB). A parte da CPU é a mais demorada.

Variações úteis:

```bash
.venv/bin/alice-avaliar-transcricao rodar --dispositivo cuda          # só a GPU
.venv/bin/alice-avaliar-transcricao rodar --dispositivo cpu --modelos small,large-v3-turbo
.venv/bin/alice-avaliar-transcricao rodar --precisao-gpu int8_float16 # menos memória de vídeo
.venv/bin/alice-avaliar-transcricao rodar --limite 10                 # rodada rápida, 10 áudios por formato
.venv/bin/alice-avaliar-transcricao tabela ~/.alice/transcricao/resultado.json   # mostra de novo
```

O JSON guarda cada transcrição ao lado da referência, e o resumo guarda os 3 piores áudios de cada modelo, para ler
onde ele errou.

## Comparar com o Gemini

O mesmo teste roda pela API do Gemini, nos mesmos áudios, com a mesma nota. Este é o único modo que gasta dinheiro:
ele cobra por token, do seu crédito do Gemini. Os 40 áudios em dois formatos (~16 minutos) saem por alguns
centavos de dólar.

A chave é a mesma do grafo: `GEMINI_API_KEY` em `~/.alice/segredos.env` (modo 600) ou no ambiente. Ela vai só no
cabeçalho do pedido, nunca no log nem no JSON.

```bash
# mostra a estimativa de custo e para
.venv/bin/alice-avaliar-transcricao rodar --dispositivo api
# roda de verdade (para sozinho se o gasto passar de US$ 1; --limite-usd muda isso)
.venv/bin/alice-avaliar-transcricao rodar --dispositivo api --sim-gastar --saida ~/.alice/transcricao/gemini.json
# Whisper e Gemini na mesma tabela
.venv/bin/alice-avaliar-transcricao tabela ~/.alice/transcricao/resultado.json ~/.alice/transcricao/gemini.json
```

- O modelo padrão é o `gemini-3.5-flash-lite`; outro entra com `--gemini gemini-3.1-flash-lite`.
- O pedido diz para transcrever palavra por palavra, só o texto, sem comentários. A nota é a mesma do Whisper.
- A coluna **US$/h** é o custo por hora de áudio, pelos tokens que a própria resposta informa.
- Limite de uso (429) e servidor ocupado (5xx) esperam e tentam de novo, até 6 vezes. Um áudio que ainda assim
  falha fica fora da nota, e a tabela avisa.
- O "pensamento" é cobrado como saída e fica em `low`. Se o modelo recusar esse nível, use
  `--gemini-pensar minimal` ou `--gemini-pensar nenhum`.
- O tempo (s/min) inclui a ida e a volta pela internet.

## Os seus próprios áudios

O FLEURS é fala lida, limpa. Áudio de WhatsApp é fala solta, com barulho, gíria e nomes próprios, e costuma errar
mais. O teste que decide de verdade é com áudios seus.

1. Junte uns 10 a 20 áudios de voz **seus** (não de outras pessoas) numa pasta, por exemplo
   `~/.alice/transcricao/meus`. No WhatsApp Web ou no app do computador, o menu do áudio tem "Baixar"; no celular,
   "Exportar conversa" com mídia traz os `.opus`. Pode deixar `.ogg` ou `.opus` como vierem.
2. Gere um rascunho da transcrição com o maior modelo:

   ```bash
   .venv/bin/alice-avaliar-transcricao rascunho --pasta ~/.alice/transcricao/meus
   ```

   Ele grava `nome.rascunho.txt` ao lado de cada áudio.
3. Ouça cada áudio, corrija o rascunho para o que foi dito de verdade e renomeie para `nome.txt`. Corrija com cuidado:
   um erro do rascunho que passar vira "acerto" do modelo que fez o rascunho.
4. Rode a comparação nessa pasta:

   ```bash
   .venv/bin/alice-avaliar-transcricao rodar --pasta ~/.alice/transcricao/meus --saida ~/.alice/transcricao/meus.json
   ```

Os áudios e as transcrições ficam só no PC, fora do repositório.

## Se der erro

- `No matching distribution found for onnxruntime`: o faster-whisper foi instalado sem o `--no-deps`. Rode os
  dois comandos de instalação acima.
- `Library libcublas.so.12 is not found`: o extra `transcricao-gpu` não foi instalado no venv que está rodando.
- "sem GPU com CUDA visível": confira `nvidia-smi` no WSL. Se ele não mostra a placa, o teste roda só na CPU.
- `metadata_errors` ao abrir áudio: o PyAV foi atualizado para o 19, que o faster-whisper 1.2.1 não aceita. O extra
  fixa o 18.1.1; reinstale com `pip install -e '.[transcricao-gpu]'`.
