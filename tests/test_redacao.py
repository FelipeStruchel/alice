import pytest

from alice.redacao import redigir

# Segredos plantados: nenhum pode sobreviver à redação.
SEGREDOS = {
    "aws": "AKIAIOSFODNN7EXAMPLE",
    "github": "ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8",
    "github_pat": "github_pat_" + "11ABCDEFG0abcdefghijkl_" + "mnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    "anthropic": "sk-ant-api03-" + "Zx9Qw8Er7Ty6Ui5Op4As3Df2Gh1Jk0Lm",
    "openai": "sk-" + "proj1234567890abcdefghijklmnopqrstuvwx",
    "slack": "xoxb-" + "123456789012-1234567890123-abcdefghijklmnopqrstuvwx",
    "jwt": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk",
    "cartao": "4539 1488 0343 6467",
    "cpf": "529.982.247-25",
    "entropia": "q8Zk3Vn7Xb2Lm9Ws4Hd6Tr1Yp5Cf0GjA",
}


@pytest.mark.parametrize("nome,segredo", SEGREDOS.items())
def test_segredo_plantado_some(nome, segredo):
    texto = f"anota aí, o valor é {segredo} ok?"
    saida = redigir(texto)
    assert segredo not in saida.texto, nome
    assert saida.contagem >= 1


def test_pem_some():
    pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAxyz123\nabc\n-----END RSA PRIVATE KEY-----"
    saida = redigir(f"chave:\n{pem}\nfim")
    assert "MIIEowIBAAKCAQEAxyz123" not in saida.texto
    assert "fim" in saida.texto


@pytest.mark.parametrize(
    "frase,segredo",
    [
        ("a senha do wifi é Tr0ub4dor&3", "Tr0ub4dor&3"),
        ("senha: hunter2abc", "hunter2abc"),
        ("password=correct-horse-battery", "correct-horse-battery"),
        ("meu código de verificação é 482913", "482913"),
        ("your verification code is 771203", "771203"),
        ("postgres://alice:s3cretpw@localhost:5432/db", "s3cretpw"),
        ("Authorization: Bearer abcdef1234567890token", "abcdef1234567890token"),
    ],
)
def test_contexto(frase, segredo):
    assert segredo not in redigir(frase).texto


@pytest.mark.parametrize(
    "texto",
    [
        "Marcar dentista dia 12/03 às 14h30 com a Dra. Paula",
        "O pedido 2024 chegou, são 3 itens por R$ 49,90",
        "Veja https://example.com/artigos/memoria-e-grafos-temporais",
        "caminho /home/usuario/projetos/alice/src/alice/redacao.py",
        "Telefone da Ana: 11 98765-4321",
        "Cartão inválido 1234 5678 9012 3456 não é cartão",
    ],
)
def test_texto_comum_preservado(texto):
    saida = redigir(texto)
    assert saida.texto == texto
    assert saida.contagem == 0


def test_idempotente_e_deterministico():
    t = "token ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"
    a = redigir(t)
    assert redigir(a.texto).texto == a.texto
    assert redigir(t).texto == a.texto
