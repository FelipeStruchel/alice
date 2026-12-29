"""O workflow que publica o app de PC: a chave das telas e o release só com a tag, nunca num PR."""

from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]


def test_segredo_e_release_so_com_a_tag():
    wf = (RAIZ / ".github" / "workflows" / "app-pc-versao.yml").read_text(encoding="utf-8")
    assert 'tags: ["pc-v*"]' in wf
    assert "github.event_name == 'push' && secrets.ALICE_TELAS_CHAVE_PRIVADA" in wf
    assert wf.count("secrets.") == 1
    publicar = wf[wf.index("\n  publicar:") :]
    assert "if: github.event_name == 'push'" in publicar and "contents: write" in publicar
    assert "contents: write" not in wf[: wf.index("\n  publicar:")]
    assert "os: [windows-latest, macos-latest, ubuntu-latest]" in wf


def test_nomes_dos_instaladores_sem_espaco_e_zip_no_mac():
    eb = (RAIZ / "desktop" / "electron-builder.yml").read_text(encoding="utf-8")
    assert 'artifactName: "${productName}-Setup-${version}.${ext}"' in eb
    assert "- target: dmg" in eb and "- target: zip" in eb
