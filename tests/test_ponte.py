"""Criptografia e pareamento, sem rede: envelopes e o que impede o relay de se pôr no meio."""

import time

import pytest

from alice_ponte.envelope import Abridor, EnvelopeInvalido, selar
from alice_ponte.identidade import Identidade, assinar_entrada, verificar_entrada
from alice_ponte.pareamento import (
    Convite,
    PareamentoAparelho,
    PareamentoInvalido,
    PareamentoNo,
    normalizar_codigo,
    novo_codigo,
)

RELAY = "https://relay.exemplo"


@pytest.fixture
def par():
    return Identidade.nova(), Identidade.nova()


def test_envelope_ida_e_volta(par):
    no, ap = par
    env = selar(ap, "ap_1aaaaaaa", "no_1aaaaaaa", no.troca_pub, "pedido", {"x": "olá"})
    assert "olá" not in str(env)
    m = Abridor(no, "no_1aaaaaaa").abrir(env, "ap_1aaaaaaa", ap.troca_pub)
    assert (m.tipo, m.corpo) == ("pedido", {"x": "olá"})


def test_envelope_repetido_e_recusado(par):
    no, ap = par
    env = selar(ap, "ap_1aaaaaaa", "no_1aaaaaaa", no.troca_pub, "pedido", {})
    ab = Abridor(no, "no_1aaaaaaa")
    ab.abrir(env, "ap_1aaaaaaa", ap.troca_pub)
    with pytest.raises(EnvelopeInvalido):
        ab.abrir(env, "ap_1aaaaaaa", ap.troca_pub)


def test_envelope_velho_e_recusado(par):
    no, ap = par
    env = selar(ap, "ap_1aaaaaaa", "no_1aaaaaaa", no.troca_pub, "pedido", {}, agora=time.time() - 3600)
    with pytest.raises(EnvelopeInvalido):
        Abridor(no, "no_1aaaaaaa").abrir(env, "ap_1aaaaaaa", ap.troca_pub)


def test_envelope_adulterado_ou_com_cabecalho_trocado(par):
    no, ap = par
    env = selar(ap, "ap_1aaaaaaa", "no_1aaaaaaa", no.troca_pub, "pedido", {})
    mexido = dict(env, c=env["c"][:-4] + ("AAAA" if not env["c"].endswith("AAAA") else "BBBB"))
    with pytest.raises(EnvelopeInvalido):
        Abridor(no, "no_1aaaaaaa").abrir(mexido, "ap_1aaaaaaa", ap.troca_pub)
    # o relay troca o "de" de fora para fingir que veio de outro aparelho com as mesmas chaves
    with pytest.raises(EnvelopeInvalido):
        Abridor(no, "no_1aaaaaaa").abrir(dict(env, de="ap_2bbbbbbb"), "ap_2bbbbbbb", ap.troca_pub)


def test_envelope_devolvido_a_quem_enviou_e_recusado(par):
    """crypto_box usa a mesma chave nos dois sentidos; o de/para de dentro impede o reflexo."""
    no, ap = par
    env = selar(no, "no_1aaaaaaa", "ap_1aaaaaaa", ap.troca_pub, "resposta", {})
    refletido = dict(env, de="ap_1aaaaaaa", para="no_1aaaaaaa")
    with pytest.raises(EnvelopeInvalido):
        Abridor(no, "no_1aaaaaaa").abrir(refletido, "ap_1aaaaaaa", ap.troca_pub)


def test_terceiro_nao_abre(par):
    no, ap = par
    intruso = Identidade.nova()
    env = selar(ap, "ap_1aaaaaaa", "no_1aaaaaaa", no.troca_pub, "pedido", {})
    with pytest.raises(EnvelopeInvalido):
        Abridor(intruso, "no_1aaaaaaa").abrir(env, "ap_1aaaaaaa", ap.troca_pub)


def test_assinatura_de_entrada_vale_so_para_aquele_relay():
    i = Identidade.nova()
    s = assinar_entrada(i.assinatura, RELAY, "no", "no_1aaaaaaa", b"n" * 32)
    assert verificar_entrada(i.assinatura_pub, RELAY + "/", "no", "no_1aaaaaaa", b"n" * 32, s)
    assert not verificar_entrada(i.assinatura_pub, "https://outro.relay", "no", "no_1aaaaaaa", b"n" * 32, s)
    assert not verificar_entrada(i.assinatura_pub, RELAY, "dispositivo", "no_1aaaaaaa", b"n" * 32, s)


def test_codigo_curto_normaliza_digitacao():
    c = novo_codigo()
    assert normalizar_codigo(f"{c[:4].lower()}-{c[4:]}") == c
    assert normalizar_codigo("abcd-efgo") == "ABCDEFG0"
    with pytest.raises(PareamentoInvalido):
        normalizar_codigo("curto")


def _parear(modo):
    codigo = novo_codigo()
    pn = PareamentoNo(codigo, modo)
    ap_ident, no_ident = Identidade.nova(), Identidade.nova()
    pa = PareamentoAparelho(pn.convite(RELAY), ap_ident, "celular")
    msg = pa.inicio()
    resposta = pn.receber(msg)
    if resposta is not None:  # modo código: p1 → p2 → p3
        assert pn.receber(pa.receber(resposta)) is None
    assert pn.aparelho.troca == ap_ident.troca_pub
    no = pa.receber(pn.aceitar(no_ident, "no_1aaaaaaa", "ap_1aaaaaaa"))
    assert (no.no_id, no.troca) == ("no_1aaaaaaa", no_ident.troca_pub)
    return pn, pa


def test_pareamento_por_qr():
    pn, _ = _parear("qr")
    assert not pn.precisa_confirmar


def test_pareamento_por_codigo_mostra_o_mesmo_numero_nos_dois_lados():
    pn, pa = _parear("codigo")
    assert pn.precisa_confirmar and pn.sas == pa.sas and len(pn.sas) == 6


def test_qr_lido_e_relido_por_texto():
    pn = PareamentoNo(novo_codigo(), "qr")
    c = pn.convite(RELAY)
    assert Convite.de_qr(c.texto_qr()) == c


def test_qr_sem_o_segredo_nao_pareia():
    """O relay sabe o código, mas não o segredo do QR: não consegue se parear no lugar do celular."""
    pn = PareamentoNo(novo_codigo(), "qr")
    c = pn.convite(RELAY)
    falso = Convite(RELAY, c.codigo, c.efemera_no, "A" * 43)
    with pytest.raises(PareamentoInvalido):
        pn.receber(PareamentoAparelho(falso, Identidade.nova(), "intruso").inicio())


def test_relay_no_meio_do_qr_nao_abre_nada():
    """O relay não tem a efêmera do nó (ela vem no QR): se trocar pela dele, o nó não abre o p3."""
    pn = PareamentoNo(novo_codigo(), "qr")
    c = pn.convite(RELAY)
    outro = PareamentoNo(c.codigo, "qr").convite(RELAY)  # efêmera do relay
    p3 = PareamentoAparelho(Convite(RELAY, c.codigo, outro.efemera_no, c.segredo), Identidade.nova(), "x").inicio()
    with pytest.raises(PareamentoInvalido):
        pn.receber(p3)


def test_relay_no_meio_do_codigo_aparece_nos_numeros():
    """Intermediário no modo código: cada lado fala com o relay e os 6 dígitos não batem."""
    codigo = novo_codigo()
    no_real = PareamentoNo(codigo, "codigo")
    relay_fingindo_no = PareamentoNo(codigo, "codigo")
    ap_real = PareamentoAparelho(Convite(RELAY, codigo), Identidade.nova(), "celular")
    relay_fingindo_ap = PareamentoAparelho(Convite(RELAY, codigo), Identidade.nova(), "celular")
    # lado do celular ↔ relay
    p2 = relay_fingindo_no.receber(ap_real.inicio())
    relay_fingindo_no.receber(ap_real.receber(p2))
    # lado do relay ↔ nó
    p2b = no_real.receber(relay_fingindo_ap.inicio())
    no_real.receber(relay_fingindo_ap.receber(p2b))
    assert ap_real.sas != no_real.sas


def test_codigo_sem_cumprir_o_compromisso_e_recusado():
    codigo = novo_codigo()
    pn = PareamentoNo(codigo, "codigo")
    pa = PareamentoAparelho(Convite(RELAY, codigo), Identidade.nova(), "celular")
    p2 = pn.receber(pa.inicio())
    outro = PareamentoAparelho(Convite(RELAY, codigo), Identidade.nova(), "troca")
    p3_trocado = outro.receber(p2)  # p3 com outra efêmera, que não é a do compromisso
    with pytest.raises(PareamentoInvalido):
        pn.receber(p3_trocado)
