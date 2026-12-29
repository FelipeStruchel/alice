"""O conferidor do workflow "núcleo oficial": diz se o cliente confere sem nunca mostrar o ID nem o segredo."""

import importlib.util
import json
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("conferir", RAIZ / "scripts" / "conferir_cliente_oficial.py")
conferir = importlib.util.module_from_spec(spec)
spec.loader.exec_module(conferir)

ID = "123-abc.apps.googleusercontent.com"
SEGREDO = "valor-de-mentira-do-teste"


def test_confere_sem_mostrar(tmp_path, capsys):
    arq = tmp_path / "c.json"
    arq.write_text(
        json.dumps({"google": {"client_id": ID, "client_secret": SEGREDO, "verificado": False}}), encoding="utf-8"
    )
    assert conferir.main([str(arq)]) == 0
    saida = capsys.readouterr()
    assert ID not in saida.out + saida.err and SEGREDO not in saida.out + saida.err


def test_recusa_sem_mostrar(tmp_path, capsys):
    arq = tmp_path / "c.json"
    for ruim in ('{"google": {"client_id": "' + SEGREDO + '"}}', "não é json " + SEGREDO, '{"outro": 1}'):
        arq.write_text(ruim, encoding="utf-8")
        assert conferir.main([str(arq)]) == 1
        saida = capsys.readouterr()
        assert SEGREDO not in saida.out + saida.err
    arq.write_bytes("não é texto ".encode("latin-1") + SEGREDO.encode())  # bytes que não são UTF-8
    assert conferir.main([str(arq)]) == 1
    saida = capsys.readouterr()
    assert SEGREDO not in saida.out + saida.err


def test_o_workflow_nunca_mostra_o_segredo():
    wf = (RAIZ / ".github" / "workflows" / "nucleo.yml").read_text(encoding="utf-8")
    assert "pull_request" not in wf  # só a tag empurrada por quem tem escrita
    assert "printf '%s' \"$CLIENTE\" >" in wf and 'echo "$CLIENTE"' not in wf and "cat src/alice/conexoes" not in wf
