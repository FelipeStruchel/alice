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
