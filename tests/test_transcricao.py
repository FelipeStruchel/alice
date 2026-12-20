"""Avaliação da transcrição: nota, pasta de áudios, FLEURS, Opus do WhatsApp e o laço sem modelo de verdade."""

import io
import json
import math
import struct
import tarfile
import wave
from pathlib import Path

import pytest

from alice.transcricao import amostras, avaliacao, gpu
from alice.transcricao.amostras import Amostra, ler_tsv_fleurs, listar, sem_referencia
from alice.transcricao.avaliacao import Config, avaliar, resumir, sugerir, tabela
from alice.transcricao.wer import Erros, contar, distancia, normalizar
from alice.transcricao.whisper import Opcoes, Resultado
from conftest import abrir_para_todos, deixar_privado


def _wav(caminho: Path, segundos: float = 1.0, taxa: int = 16000) -> None:
    with wave.open(str(caminho), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(taxa)
        n = int(segundos * taxa)
        w.writeframes(b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * 440 * i / taxa))) for i in range(n)))


# --- nota ---


def test_normalizar_tira_pontuacao_e_maiusculas():
    assert normalizar("Olá, Mundo! Tudo bem?") == "olá mundo tudo bem"
    assert normalizar("guarda-chuva  e  50%") == "guarda chuva e 50 por cento"
    assert normalizar("Ação", acentos=False) == "acao"


def test_distancia_conta_troca_falta_e_sobra():
    assert distancia("a b c".split(), "a b c".split()) == 0
    assert distancia("a b c".split(), "a x c".split()) == 1
    assert distancia("a b c".split(), "a c".split()) == 1
    assert distancia("a b c".split(), "a b c d".split()) == 1
    assert distancia([], "a b".split()) == 2


def test_contar_separa_erro_de_acento():
    e = contar("Ele está em São Paulo.", "ele esta em são paulo")
    assert e.palavras == 5
    assert e.erros_palavra == 1  # "esta" no lugar de "está"
    assert e.erros_palavra_sem_acento == 0
    assert e.wer == pytest.approx(0.2)
    assert e.wer_sem_acento == 0


def test_erros_somam_pelo_total_de_palavras():
    total = contar("um dois três quatro", "um dois três quatro") + contar("cinco seis", "cinco")
    assert total.palavras == 6 and total.erros_palavra == 1
    assert total.wer == pytest.approx(1 / 6)
    assert Erros().wer == 0


# --- pasta de áudios ---


def test_listar_so_audios_com_referencia(tmp_path):
    (tmp_path / "a.ogg").write_bytes(b"x")
    (tmp_path / "a.txt").write_text("oi tudo bem\n", encoding="utf-8")
    (tmp_path / "a.wav").write_bytes(b"x")
    (tmp_path / "b.opus").write_bytes(b"x")  # sem referência
    (tmp_path / "c.ogg").write_bytes(b"x")
    (tmp_path / "c.txt").write_text("   ", encoding="utf-8")  # referência vazia não conta
    (tmp_path / "notas.md").write_text("x", encoding="utf-8")
    achadas = listar(tmp_path)
    assert [(a.id, a.formato) for a in achadas] == [("a", "opus"), ("a", "wav")]
    assert achadas[0].referencia == "oi tudo bem"
    assert [a.id for a in listar(tmp_path, {"wav"})] == ["a"]
    assert [p.name for p in sem_referencia(tmp_path)] == ["b.opus"]


def test_ler_tsv_fleurs():
    tsv = "1001\t10.wav\tO Brasil tem 26 estados.\to brasil tem 26 estados\tx\t160000\tFEMALE\n"
    tsv += "1001\t11.wav\tO Brasil tem 26 estados.\to brasil tem 26 estados\tx\t150000\tMALE\n"
    assert ler_tsv_fleurs(tsv) == {
        "10.wav": ("1001", "O Brasil tem 26 estados."),
        "11.wav": ("1001", "O Brasil tem 26 estados."),
    }


def test_para_opus_whatsapp(tmp_path):
    av = pytest.importorskip("av")
    _wav(tmp_path / "x.wav", segundos=2.0, taxa=44100)
    amostras.para_opus_whatsapp(tmp_path / "x.wav", tmp_path / "x.ogg")
    with av.open(str(tmp_path / "x.ogg")) as f:
        s = f.streams.audio[0]
        assert s.codec_context.name == "opus"
        assert s.codec_context.channels == 1
        duracao = float(f.duration / av.time_base)
    assert duracao == pytest.approx(2.0, abs=0.1)


def test_baixar_fleurs_varia_as_frases_e_para_cedo(tmp_path, monkeypatch):
    pytest.importorskip("av")
    tsv = "".join(f"{i // 2}\t{i}.wav\tFrase número {i // 2}.\tfrase\tx\t1\tF\n" for i in range(8))
    pacote = io.BytesIO()
    with tarfile.open(fileobj=pacote, mode="w:gz") as tar:
        for i in range(8):
            _wav(tmp_path / f"{i}.wav", segundos=0.3)
            tar.add(tmp_path / f"{i}.wav", arcname=f"test/{i}.wav")
            (tmp_path / f"{i}.wav").unlink()

    def abrir(url):
        return io.BytesIO(tsv.encode() if url.endswith(".tsv") else pacote.getvalue())

    monkeypatch.setattr(amostras, "_abrir", abrir)
    pasta = tmp_path / "audios"
    n = amostras.baixar_fleurs(pasta, quantidade=3, progresso=lambda _: None)
    assert n == 3
    achadas = listar(pasta)
    assert {a.formato for a in achadas} == {"opus", "wav"}
    assert sorted({a.referencia for a in achadas}) == ["Frase número 0.", "Frase número 1.", "Frase número 2."]


# --- laço de avaliação, com modelo de mentira ---


class _Falso:
    def __init__(self, modelo, dispositivo, precisao, respostas):
        self.segundos_carga = 0.5
        self.respostas = respostas
        self.chamadas = 0

    def transcrever(self, audio, opcoes=None):
        self.chamadas += 1
        return Resultado(self.respostas(Path(audio).stem), duracao=10.0, segundos=1.0, idioma="pt", prob_idioma=0.99)


def test_avaliar_resume_por_modelo_e_formato(tmp_path, monkeypatch):
    monkeypatch.setattr(gpu, "memoria_mb", lambda: (8000, 1000))
    lista = [
        Amostra("a", tmp_path / "a.ogg", "o gato subiu no telhado"),
        Amostra("b", tmp_path / "b.ogg", "amanhã eu passo aí"),
        Amostra("a", tmp_path / "a.wav", "o gato subiu no telhado"),
    ]
    hip = {"a": "o gato subiu no telhado", "b": "amanhã eu passo"}
    criados = []

    def fabrica(m, d, p):
        f = _Falso(m, d, p, lambda i: hip[i] if m == "grande" else "nada")
        criados.append(f)
        return f

    cfgs = [Config("grande", "cuda", "float16"), Config("pequeno", "cpu", "int8")]
    r = avaliar(lista, cfgs, fabrica, Opcoes(), progresso=lambda _: None)
    assert criados[0].chamadas == 4  # 1 de aquecimento + 3 áudios
    por = {(x["modelo"], x["formato"]): x for x in r["resumo"]}
    assert por[("grande", "opus")]["wer"] == pytest.approx(1 / 9, abs=1e-4)
    assert por[("grande", "wav")]["wer"] == 0
    assert por[("grande", "opus")]["s_por_min"] == pytest.approx(6.0)
    assert por[("pequeno", "opus")]["wer"] > 0.9
    assert sugerir(r["resumo"])["cuda"].startswith("grande")
    texto = tabela(json.loads(json.dumps(r)))
    assert "grande" in texto and "GPU:" in texto and "CPU:" in texto


def test_avaliar_pula_modelo_que_nao_cabe_na_gpu(monkeypatch):
    monkeypatch.setattr(gpu, "memoria_mb", lambda: (2000, 6000))

    def fabrica(m, d, p):
        raise AssertionError("não devia carregar")

    r = avaliar(
        [Amostra("a", Path("a.ogg"), "oi")],
        [Config("large-v3", "cuda", "float16")],
        fabrica,
        Opcoes(),
        progresso=lambda _: None,
    )
    assert r["linhas"] == [] and "memória" in r["modelos"][0]["erro"]


def test_avaliar_segue_quando_um_modelo_falha(monkeypatch):
    def fabrica(m, d, p):
        if m == "quebrado":
            raise RuntimeError("Library libcublas.so.12 is not found")
        return _Falso(m, d, p, lambda _: "oi")

    r = avaliar(
        [Amostra("a", Path("a.ogg"), "oi")],
        [Config("quebrado", "cpu", "int8"), Config("bom", "cpu", "int8")],
        fabrica,
        Opcoes(),
        progresso=lambda _: None,
    )
    assert [m.get("erro") is None for m in r["modelos"]] == [False, True]
    assert "não rodou" in tabela(r)


def test_sugerir_prefere_o_rapido_quando_empata():
    base = {"dispositivo": "cuda", "formato": "opus"}
    resumo = [
        {**base, "modelo": "large-v3", "precisao": "float16", "wer": 0.080, "s_por_min": 6.0},
        {**base, "modelo": "large-v3-turbo", "precisao": "float16", "wer": 0.087, "s_por_min": 1.5},
        {**base, "modelo": "small", "precisao": "float16", "wer": 0.150, "s_por_min": 0.8},
    ]
    assert sugerir(resumo)["cuda"].startswith("large-v3-turbo")
    assert resumir([], []) == []


def test_vram():
    assert gpu.ler_memoria("7000, 1192\n") == (7000, 1192)
    assert gpu.ler_memoria("100, 1\n5000, 2\n", "1") == (5000, 2)
    assert gpu.ler_memoria("") is None
    assert gpu.vram_estimada("large-v3", "int8_float16") < gpu.vram_estimada("large-v3", "float16")


def test_cli_rodar_sem_pasta(tmp_path, capsys):
    assert avaliacao.main(["rodar", "--pasta", str(tmp_path / "nada")]) == 2
    assert "baixar" in capsys.readouterr().err


def test_faster_whisper_le_o_opus(tmp_path):
    """O PyAV 19 quebrou a leitura de áudio do faster-whisper 1.2.1: este teste pega a próxima quebra assim."""
    pytest.importorskip("av")
    audio = pytest.importorskip("faster_whisper.audio")
    _wav(tmp_path / "x.wav", segundos=1.5, taxa=48000)
    amostras.para_opus_whatsapp(tmp_path / "x.wav", tmp_path / "x.ogg")
    assert len(audio.decode_audio(str(tmp_path / "x.ogg"))) / 16000 == pytest.approx(1.5, abs=0.1)


def test_sem_onnxruntime_roda_sem_vad(monkeypatch):
    from alice.transcricao import whisper

    monkeypatch.setattr(whisper.importlib.util, "find_spec", lambda nome: None)
    assert whisper.tem_vad() is False
    chamadas = {}

    class _Modelo:
        def transcribe(self, audio, **kw):
            chamadas.update(kw)
            info = type("I", (), {"duration": 1.0, "language": "pt", "language_probability": 1.0})
            return iter([type("S", (), {"text": " oi "})]), info

    t = whisper.Transcritor.__new__(whisper.Transcritor)
    t.modelo = _Modelo()
    assert t.transcrever("x.ogg", Opcoes(vad=True)).texto == "oi"
    assert chamadas["vad_filter"] is False


# --- Gemini, sem rede ---


def _resposta_gemini(texto="O gato subiu no telhado.", pensar=True):
    partes = [{"text": "vou transcrever", "thought": True}] if pensar else []
    partes.append({"text": texto + "\n"})
    return {
        "candidates": [{"content": {"parts": partes}}],
        "usageMetadata": {
            "promptTokenCount": 400,
            "promptTokensDetails": [{"modality": "TEXT", "tokenCount": 80}, {"modality": "AUDIO", "tokenCount": 320}],
            "candidatesTokenCount": 10,
            "thoughtsTokenCount": 50,
        },
    }


def _cliente(respostas, pedidos):
    import httpx

    fila = list(respostas)

    def responder(req):
        pedidos.append(req)
        codigo, corpo = fila.pop(0)
        return httpx.Response(codigo, json=corpo)

    return httpx.Client(transport=httpx.MockTransport(responder))


def test_gemini_transcreve_conta_tokens_e_nao_vaza_a_chave(tmp_path):
    from alice.transcricao import gemini

    (tmp_path / "a.ogg").write_bytes(b"OggS-de-mentira")
    pedidos = []
    t = gemini.TranscritorGemini(
        chave="CHAVE-SECRETA",
        cliente=_cliente([(200, _resposta_gemini())], pedidos),
        duracao=lambda _: 10.0,
    )
    r = t.transcrever(tmp_path / "a.ogg")
    assert r.texto == "O gato subiu no telhado."  # sem a parte de pensamento
    assert r.tokens == {"audio": 320, "texto": 80, "saida": 60}
    assert r.usd == pytest.approx((320 * 0.30 + 80 * 0.30 + 60 * 2.50) / 1e6)
    req = pedidos[0]
    assert req.headers["x-goog-api-key"] == "CHAVE-SECRETA"
    assert "CHAVE" not in str(req.url)
    corpo = json.loads(req.content)
    parte = corpo["contents"][0]["parts"][1]["inline_data"]
    assert parte["mime_type"] == "audio/ogg" and parte["data"]
    assert corpo["generationConfig"]["thinkingConfig"]["thinkingLevel"] == "low"
    assert "CHAVE" not in repr(t)


def test_gemini_tenta_de_novo_quando_ocupado_e_para_no_erro_de_pedido(tmp_path):
    from alice.transcricao import gemini

    (tmp_path / "a.wav").write_bytes(b"RIFF")
    esperas, pedidos = [], []
    erro = {"error": {"message": "The model is overloaded"}}
    t = gemini.TranscritorGemini(
        chave="CHAVE-SECRETA",
        cliente=_cliente([(503, erro), (429, erro), (200, _resposta_gemini(pensar=False))], pedidos),
        esperar=esperas.append,
        duracao=lambda _: 1.0,
    )
    assert t.transcrever(tmp_path / "a.wav").texto == "O gato subiu no telhado."
    assert esperas == [2.0, 4.0] and t.novas_tentativas == 2
    assert json.loads(pedidos[0].content)["contents"][0]["parts"][1]["inline_data"]["mime_type"] == "audio/wav"

    ruim = gemini.TranscritorGemini(
        chave="CHAVE-SECRETA",
        cliente=_cliente([(400, {"error": {"message": "thinking level not supported"}})], []),
        esperar=esperas.append,
        duracao=lambda _: 1.0,
    )
    with pytest.raises(gemini.ErroGemini) as e:
        ruim.transcrever(tmp_path / "a.wav")
    assert "400" in str(e.value) and "CHAVE" not in str(e.value)


def test_gemini_chave_do_segredos_env(tmp_path):
    from alice.transcricao import gemini

    seg = tmp_path / "segredos.env"
    seg.write_text("# comentário\nexport GEMINI_API_KEY='abc123'\n", encoding="utf-8")
    deixar_privado(seg)
    assert gemini.ler_chave({"ALICE_HOME": str(tmp_path)}) == "abc123"
    assert gemini.ler_chave({"ALICE_HOME": str(tmp_path), "GOOGLE_API_KEY": "do-ambiente"}) == "do-ambiente"
    abrir_para_todos(seg)
    with pytest.raises(gemini.ErroGemini, match="outras contas"):
        gemini.ler_chave({"ALICE_HOME": str(tmp_path)})
    with pytest.raises(gemini.ErroGemini, match="sem chave"):
        gemini.ler_chave({"ALICE_HOME": str(tmp_path / "nada")})


def test_gemini_estimativa_e_pior_caso():
    from alice.transcricao import gemini

    normal, pior = gemini.estimar(16 * 60, 80, "gemini-3.5-flash-lite")
    assert 0 < normal < pior < 0.5
    with pytest.raises(gemini.ErroGemini):
        gemini.estimar(60, 1, "modelo-sem-preco")


def test_falha_de_um_audio_fica_fora_da_nota_e_custo_soma():
    class _Pago:
        aquecer = False
        segundos_carga = 0.0
        novas_tentativas = 1

        def transcrever(self, audio, opcoes=None):
            if Path(audio).stem == "b":
                raise RuntimeError("desisti depois de 6 tentativas")
            return Resultado("oi", duracao=60.0, segundos=2.0, idioma="pt", prob_idioma=1.0, usd=0.001)

    lista = [Amostra("a", Path("a.ogg"), "oi"), Amostra("b", Path("b.ogg"), "tchau")]
    r = avaliar(lista, [Config("gemini-x", "api", "-")], lambda *a: _Pago(), Opcoes(), progresso=lambda _: None)
    m = r["modelos"][0]
    assert m["usd"] == pytest.approx(0.001) and [f["id"] for f in m["falhas"]] == ["b"]
    assert r["resumo"][0]["audios"] == 1 and r["resumo"][0]["usd_por_hora"] == pytest.approx(0.06)
    texto = tabela(avaliacao.juntar([r, r]))
    assert "falharam" in texto and "US$ 0.0010" in texto and "API:" in texto


def test_avaliar_para_no_limite_de_gasto():
    class _Caro:
        aquecer = False
        segundos_carga = 0.0

        def transcrever(self, audio, opcoes=None):
            return Resultado("oi", duracao=1.0, segundos=1.0, idioma="pt", prob_idioma=1.0, usd=0.6)

    lista = [Amostra(str(i), Path(f"{i}.ogg"), "oi") for i in range(5)]
    r = avaliar(
        lista, [Config("g", "api", "-")], lambda *a: _Caro(), Opcoes(), progresso=lambda _: None, limite_usd=1.0
    )
    assert len(r["linhas"]) == 2 and "limite" in r["modelos"][0]["erro"]


def test_cli_gemini_sem_sim_gastar_so_estima(tmp_path, capsys, monkeypatch):
    pytest.importorskip("av")
    _wav(tmp_path / "a.wav", segundos=2.0)
    (tmp_path / "a.txt").write_text("oi", encoding="utf-8")

    def nao_chamar(*a, **kw):
        raise AssertionError("não devia criar o transcritor")

    monkeypatch.setattr(avaliacao, "fabrica_geral", nao_chamar)
    assert avaliacao.main(["rodar", "--pasta", str(tmp_path), "--dispositivo", "api"]) == 3
    saida = capsys.readouterr()
    assert "gemini-3.5-flash-lite" in saida.out and "Estimativa US$" in saida.out and "--sim-gastar" in saida.err
