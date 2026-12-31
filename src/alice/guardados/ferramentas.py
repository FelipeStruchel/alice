"""As ferramentas de dados, notas e cofre que a Alice usa numa conversa (o processo do ``mcp_server``).

Ela consulta o que é aberto, guarda o valor exato que ele acabou de contar e deixa cartões para o resto. Do cofre ela só
sabe os nomes: nenhuma ferramenta daqui abre um valor, e este processo nem carrega a chave.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
from pathlib import Path
from typing import Any

from ..aprovacoes import Aprovacoes
from ..arquivos.deposito import Arquivos, agora, novo_id
from ..cofre_itens import CHAVE, DADO, LOGIN, NOTA, JaExiste, normal
from ..redacao import redigir
from .dados import Dados, JaTem, uma_linha
from .pedidos import Segredos

LEITURA = ("consultar_dados", "ver_cofre")
MUDAM = (
    "pedir_login",
    "guardar_dado",
    "sugerir_nota",
    "completar_nota",
    "propor_dado_de_outra_pessoa",
    "oferecer_escrever_dado",
    "pedir_para_o_cofre",
    "mostrar_do_cofre",
    "guardar_o_escondido",
)


def cofre_sem_abrir(pasta: Path) -> list[dict[str, Any]]:
    """Nome, tipo e campos do que está no cofre, lidos sem a chave: quem lê assim não tem como ver um valor."""
    db = pasta / "cofre.db"
    if not db.exists():
        return []
    con = sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True, timeout=10)
    con.row_factory = sqlite3.Row
    try:
        itens = [
            dict(r) for r in con.execute("SELECT id, tipo, nome, norma, site, vence_em FROM item ORDER BY criado_em")
        ]
        for i in itens:
            i["campos"] = [r["nome"] for r in con.execute(
                "SELECT nome FROM campo WHERE item_id=? ORDER BY ordem", (i["id"],))]  # fmt: skip
        return itens
    except sqlite3.OperationalError:  # um cofre de antes desta versão, ainda sem as tabelas
        return []
    finally:
        con.close()


def _numeros(t: str) -> list[str]:
    return re.findall(r"\d+", t)


def foi_dito(valor: str, textos: list[str]) -> bool:
    """Se o valor saiu mesmo do que ele escreveu: todos os números, ou, sem números, as palavras."""
    junto = " ".join(textos)
    ns = _numeros(valor)
    if ns:
        tem = _numeros(junto)
        colado = re.sub(r"\D", "", junto)
        return all(n in tem for n in ns) or (len("".join(ns)) >= 5 and "".join(ns) in colado)
    palavras = [p for p in re.findall(r"\w+", normal(valor)) if len(p) > 2]
    return bool(palavras) and all(p in normal(junto) for p in palavras)


class DeGuardados:
    def __init__(self, pasta: Path, *, conversa: str | None = None, resposta: str | None = None):
        self.pasta, self.dados, self.arquivos = pasta, Dados(pasta), Arquivos(pasta)
        self.conversa = conversa if conversa is not None else os.environ.get("ALICE_CONVERSA", "")
        self.resposta = resposta if resposta is not None else os.environ.get("ALICE_RESPOSTA", "")

    # --- cartões embaixo da resposta ----------------------------------------------------------------
    def _cartao(self, tipo: str, **dados: Any) -> None:
        a = self.arquivos
        a.x("INSERT INTO pergunta(id,resposta,conversa_id,tipo,dados,em) VALUES (?,?,?,?,?,?)",
            (novo_id(), self.resposta, self.conversa, tipo, json.dumps(dados, ensure_ascii=False),
             agora()))  # fmt: skip

    def _tem_cartao(self, tipo: str) -> list[dict[str, Any]]:
        rows = self.arquivos.q("SELECT dados FROM pergunta WHERE resposta=? AND tipo=?", (self.resposta, tipo))
        return [json.loads(r["dados"]) for r in rows]

    def _trilha(self, depois: str, chave: str) -> None:
        self.arquivos.andar(self.resposta, "etapa", agora="Olhando seus dados e notas", depois=depois, chave=chave)

    def _dele(self, limite: int = 4) -> list[str]:
        """As últimas mensagens dele nesta conversa, como ficaram guardadas (já sem segredo)."""
        db = self.pasta / "conversas.db"
        if not self.conversa or not db.exists():
            return []
        con = sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True, timeout=10)
        try:
            return [r[0] for r in con.execute(
                "SELECT texto FROM mensagem WHERE conversa_id=? AND papel='felipe' ORDER BY id DESC LIMIT ?",
                (self.conversa, limite))]  # fmt: skip
        finally:
            con.close()

    def _onde_falou(self, episodio: str) -> dict[str, Any]:
        """A outra conversa em que ele falou disso, para o "Ver a conversa"."""
        db = self.pasta / "conversas.db"
        if not episodio.strip() or not db.exists():
            return {}
        con = sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True, timeout=10)
        try:
            r = con.execute(
                "SELECT m.id, c.id, c.titulo FROM mensagem m JOIN conversa c ON c.id=m.conversa_id"
                " WHERE m.episodio_id=? AND c.id<>? ORDER BY m.id DESC LIMIT 1",
                (episodio.strip(), self.conversa),
            ).fetchone()
        finally:
            con.close()
        return {"conversa": {"id": r[1], "mensagem": r[0], "titulo": r[2] or "Conversa"}} if r else {}

    def _de(self) -> dict[str, Any]:
        return {"tipo": "conversa", "conversa": self.conversa, "em": agora()} if self.conversa else {"tipo": "aqui"}

    @staticmethod
    def _parece_segredo(*textos: str) -> bool:
        return any("[REDIGIDO" in t or redigir(t).contagem for t in textos)

    # --- ler --------------------------------------------------------------------------------------------
    def consultar(self, busca: str) -> dict[str, Any]:
        r = self.dados.consultar(busca[:300])
        for d in r["dados"]:
            if not d["cofre_id"]:
                self._trilha(f"Consultou {d['sobre']}, em Dados e notas", f"dado:{normal(d['sobre'])}")
        for n in r["notas"]:
            self._trilha(f"Consultou a nota {n['nome']}", f"nota:{n['id']}")
            self.dados.usou_nota(n["id"], conversa=self.conversa)
        termos = [t for t in re.findall(r"\w+", normal(busca)) if len(t) > 2]
        no_cofre = [i for i in self.ver_cofre()["itens"]
                    if any(t in normal(i["nome"] + " " + " ".join(i["campos"])) for t in termos)]  # fmt: skip
        return {
            "dados": [{"sobre": d["sobre"], "nome": d["nome"], "valor": d["valor"], "desde": d["mudado_em"][:10]}
                      for d in r["dados"] if not d["cofre_id"]],
            "notas": [{"nome": n["nome"], "texto": n["texto"]} for n in r["notas"]],
            "no_cofre": no_cofre,
            "lembre": "Repita o valor exatamente como está. Se não achou, diga que não tem certeza, sem chutar.",
        }  # fmt: skip

    def ver_cofre(self) -> dict[str, Any]:
        itens = cofre_sem_abrir(self.pasta)
        return {"itens": [{"nome": i["nome"], "tipo": i["tipo"], "campos": i["campos"] if i["tipo"] == DADO else [],
                           "site": i["site"]} for i in itens]}  # fmt: skip

    # --- dados e notas ------------------------------------------------------------------------------------
    def guardar(self, sobre: str, nome: str, valor: str) -> dict[str, Any]:
        sobre, nome, valor = uma_linha(sobre, 80), uma_linha(nome, 80), uma_linha(valor, 500)
        if self._parece_segredo(valor, f"{nome}: {valor}"):
            return {"ok": False, "erro": "isto parece segredo; não vai para os dados abertos. Ofereça o cofre."}
        if not foi_dito(valor, self._dele()):
            return self.de_outra_pessoa(sobre, nome, valor, "")
        existe = self.dados.achar(sobre, nome)
        if existe is not None and existe["cofre_id"]:
            return {"ok": False, "erro": f"{existe['sobre']}, {existe['nome']} está protegido no cofre; não mexa"}
        try:
            d = self.dados.guardar(sobre, nome, valor, de=self._de())
        except JaTem as e:
            self._cartao("dado_trocar", dado=e.dado["id"], sobre=e.dado["sobre"], nome=e.dado["nome"], valor=valor,
                         antes=e.dado["valor"], desde=e.dado["mudado_em"])  # fmt: skip
            return {"ok": True, "situacao": "precisa_do_clique", "nos_dados": e.dado["valor"],
                    "desde": e.dado["mudado_em"][:10], "mensagem": "Diga o que está nos dados e pergunte se troca. Os "
                    "botões aparecem embaixo."}  # fmt: skip
        if existe is None:
            self._cartao("dado_guardado", dado=d["id"], sobre=d["sobre"], nome=d["nome"], valor=d["valor"])
        return {"ok": True, "situacao": "guardado", "mensagem": "O cartão já mostra o que foi guardado: responda numa "
                "frase curta, como \"Anotado.\", sem repetir o valor."}  # fmt: skip

    def de_outra_pessoa(self, sobre: str, nome: str, valor: str, quem: str) -> dict[str, Any]:
        sobre, nome, valor = uma_linha(sobre, 80), uma_linha(nome, 80), uma_linha(valor, 500)
        if not nome or not valor or self._parece_segredo(valor, f"{nome}: {valor}"):
            return {"ok": False, "erro": "isto não vai para os dados abertos"}
        de = {"tipo": "whatsapp" if quem else "conversa", "quem": uma_linha(quem, 80), "conversa": self.conversa,
              "em": agora()}  # fmt: skip
        self._cartao("dado_guardar", sobre=sobre, nome=nome, valor=valor, de=de)
        return {"ok": True, "situacao": "precisa_do_clique", "mensagem": "Nada foi guardado. Diga o valor, de onde "
                "veio e pergunte se guarda nos dados; os botões aparecem embaixo."}  # fmt: skip

    def escrever(self, sobre: str, nome: str, lembranca: str = "") -> dict[str, Any]:
        self._cartao(
            "dado_escrever", sobre=uma_linha(sobre, 80), nome=uma_linha(nome, 80), **self._onde_falou(lembranca)
        )
        return {"ok": True, "situacao": "aparece um botão para ela escrever o valor. Diga que você não tem certeza."}

    def sugerir_nota(
        self, nome: str, linhas: list[dict[str, Any]], texto: str, de_quem: str, no_cofre: list[str] | None = None
    ) -> dict[str, Any]:
        pares = [[uma_linha(x.get("nome", ""), 80), uma_linha(x.get("valor", ""), 500)] for x in linhas or []
                 if isinstance(x, dict) and x.get("valor")]  # fmt: skip
        if not pares and texto.strip():
            pares = [["", texto.strip()[:20_000]]]
        if not nome.strip() or not pares:
            return {"ok": False, "erro": "diga o nome da nota e o que vai nela"}
        sigilo = {normal(x) for x in no_cofre or []}
        protegidos = [n for n, _ in pares if n and normal(n) in sigilo]
        abertos = [p for p in pares if p[0] not in protegidos]
        if not abertos:
            return {"ok": False, "erro": "se tudo é sensível, não é uma nota aberta: use pedir_para_o_cofre"}
        if self._parece_segredo(*(f"{n}: {v}" if n else v for n, v in pares)):
            return {
                "ok": False,
                "erro": "parte disso parece segredo; tire essa parte da nota e ofereça o cofre para ela",
            }
        if (ja := self.dados.nota_chamada(nome)) is not None:
            return {"ok": False, "erro": f"já existe a nota {ja['nome']}; use completar_nota se falta algo nela"}
        ditas = self._dele(12)
        dela = not de_quem.strip() and all(foi_dito(v, ditas) for n, v in pares if n)
        de = self._de() if dela else {"tipo": "whatsapp", "quem": uma_linha(de_quem, 80), "conversa": self.conversa,
                                      "em": agora()}  # fmt: skip
        ja_foi = self.dados.ja_sugeriu(self.conversa)
        s = self.dados.sugerir("nota", nome, abertos, de=de, conversa=self.conversa)
        if s is None:
            return {"ok": False, "erro": "ela não quer esta sugestão; não fale dela"}
        if ja_foi:
            return {"ok": True, "situacao": "você já sugeriu nesta conversa: esta ficou só na tela Dados e notas. Não "
                    "fale dela."}  # fmt: skip
        self._cartao(
            "nota_sugerida",
            sugestao=s["id"],
            nome=s["nome"],
            linhas=pares,
            protegidos=protegidos,
            quem=de.get("quem", ""),
        )
        return {"ok": True, "situacao": "precisa_do_clique", "mensagem": "A nota aparece inteira embaixo da resposta, "
                "com os botões. Diga em uma ou duas frases por que vale guardar e pergunte se guarda."}  # fmt: skip

    def completar_nota(self, nota: str, texto: str) -> dict[str, Any]:
        n = self.dados.nota_chamada(nota)
        if n is None:
            return {"ok": False, "erro": "não existe nota com esse nome"}
        if not texto.strip() or self._parece_segredo(texto):
            return {"ok": False, "erro": "isto não vai para uma nota aberta"}
        self._cartao("nota_completar", nota=n["id"], nome=n["nome"], texto=texto.strip()[:2000])
        return {"ok": True, "situacao": "precisa_do_clique", "mensagem": f"Pergunte se coloca na nota {n['nome']}."}

    # --- cofre -----------------------------------------------------------------------------------------------
    def pedir_para_o_cofre(self, tipo: str, nome: str, campo: str, pasta: str, site: str) -> dict[str, Any]:
        if tipo not in (LOGIN, CHAVE, DADO, NOTA) or not nome.strip():
            return {"ok": False, "erro": "diga o tipo (login, chave, dado ou nota) e o nome"}
        self._cartao("cofre_pedir", item=tipo, nome=uma_linha(nome, 80), campo=uma_linha(campo, 80),
                     pasta=uma_linha(pasta, 80), site=uma_linha(site, 200))  # fmt: skip
        return {"ok": True, "situacao": "aparece um cartão para ela colar o valor direto no cofre. Diga que é para "
                "colar ali, assim não fica na conversa."}  # fmt: skip

    def pedir_login(self, nome: str, para: str) -> dict[str, Any]:
        i = next((i for i in cofre_sem_abrir(self.pasta) if i["norma"] == normal(nome)), None)
        if i is None or i["tipo"] != LOGIN or not i["site"]:
            return {"ok": False, "erro": "não há um login com esse nome no cofre; abra o site e use hand_off"}
        fila = Aprovacoes(self.pasta / "aprovacoes.db", None)
        try:
            p = Segredos(None, fila).pedir_login(i, uma_linha(para, 120), self.conversa)
        finally:
            fila.fechar()
        return {
            "ok": True,
            "situacao": "precisa_aprovacao",
            "pedido": p["id"],
            "mensagem": "Espera o sim dela em "
            "Aprovações. Depois do sim, abra o site e use hand_off com tipo login: o navegador entra sozinho.",
        }

    def mostrar(self, nome: str, campo: str) -> dict[str, Any]:
        itens = cofre_sem_abrir(self.pasta)
        i = next((i for i in itens if i["norma"] == normal(nome)), None)
        if i is None:
            return {"ok": False, "erro": "não há nada com esse nome no cofre"}
        if i["tipo"] in (LOGIN, CHAVE):
            return {
                "ok": False,
                "erro": "a senha e a chave não aparecem de novo, nem para ela; dá para trocar no cofre",
            }
        campos = [c for c in i["campos"] if not campo or normal(c) == normal(campo)] or i["campos"]
        for c in campos[:4]:
            self._cartao("cofre_mostrar", item=i["id"], nome=i["nome"], tipo_do_item=i["tipo"], campo=c)
        return {"ok": True, "situacao": "o valor aparece só para ela, num cartão embaixo da resposta, depois de ela "
                "confirmar que é ela. Diga que está no cofre e que você não lê."}  # fmt: skip

    def guardar_o_escondido(self, nome: str, campo: str, tipo: str, pasta: str) -> dict[str, Any]:
        """O valor que ela pediu para guardar já veio na mensagem e foi tirado dela: vira um pedido para a alice-api, a
        única que mexe no cofre."""
        tem = [c for c in self._tem_cartao("escondido") if c.get("pediu")]
        if not tem:
            return {"ok": False, "erro": "não há um valor escondido que ela tenha pedido para guardar; use "
                    "pedir_para_o_cofre"}  # fmt: skip
        if tipo not in (CHAVE, DADO) or not nome.strip() or tipo == DADO and not campo.strip():
            return {"ok": False, "erro": "diga o nome e, num dado, o campo"}
        self._cartao("cofre_guardar_ja", escondido=tem[0]["escondido"], item=tipo, nome=uma_linha(nome, 80),
                     campo=uma_linha(campo, 80), pasta=uma_linha(pasta, 80))  # fmt: skip
        return {"ok": True, "situacao": "vai para o cofre no fim da resposta e um cartão conta. Não repita o valor."}


def registrar(srv: Any, pasta: Path) -> DeGuardados:
    f = DeGuardados(pasta)

    @srv.tool()
    def consultar_dados(busca: str) -> dict[str, Any]:
        """Procura em Dados e notas, onde ficam os valores exatos dela (placa, medida, modelo, número, receita, passo a
        passo). Use SEMPRE que a resposta depender de um valor exato sobre a vida dela, antes de responder de memória:
        o que está aqui vale mais que uma lembrança. `busca`: as palavras do assunto ("pneu carro")."""
        return f.consultar(busca)

    @srv.tool()
    def ver_cofre() -> dict[str, Any]:
        """Os nomes do que ela guarda no cofre (nunca os valores): para saber que existe e em que site vale."""
        return f.ver_cofre()

    @srv.tool()
    def guardar_dado(sobre: str, nome: str, valor: str) -> dict[str, Any]:
        """Guarda um valor exato que ela ACABOU de contar sobre a vida dela: placa, medida, modelo, número, tamanho.
        Um valor por chamada. `sobre`: de quem ou do que é ("Carro", "Casa", "Thor"); use um grupo que já existe se
        servir. `nome`: o que é ("Placa"). `valor`: exatamente como ela disse. Não use para opinião, plano, data de
        compromisso, preço passageiro nem segredo."""
        return f.guardar(sobre, nome, valor)

    @srv.tool()
    def propor_dado_de_outra_pessoa(sobre: str, nome: str, valor: str, quem: str) -> dict[str, Any]:
        """Um valor exato que OUTRA pessoa disse (no WhatsApp, num arquivo): só entra nos dados com o clique dela.
        `quem`: o nome de quem disse."""
        return f.de_outra_pessoa(sobre, nome, valor, quem or "outra pessoa")

    @srv.tool()
    def oferecer_escrever_dado(sobre: str, nome: str, episodio_id: str = "") -> dict[str, Any]:
        """Quando ela pergunta um valor exato que não está em Dados e notas: oferece um botão para ela escrever.
        `episodio_id`: o da lembrança do recall em que ela falou disso, para aparecer também "Ver a conversa"."""
        return f.escrever(sobre, nome, episodio_id)

    @srv.tool()
    def sugerir_nota(
        nome: str,
        linhas: list[dict[str, Any]] | None = None,
        texto: str = "",
        de_quem: str = "",
        no_cofre: list[str] | None = None,
    ) -> dict[str, Any]:
        """Sugere guardar numa nota um conjunto de valores exatos ou um passo a passo que ela contou e que seria difícil
        repetir de memória (medidas de um cômodo, receita, treino). Só quando o assunto terminou, no máximo uma vez por
        conversa, e nunca para conversa comum. `linhas`: [{"nome": "Bancada", "valor": "2,40 m por 60 cm"}, ...] ou
        `texto`, para passo a passo. `de_quem`: o nome, se foi outra pessoa que disse. `no_cofre`: os nomes das linhas
        sensíveis (conta do banco, documento), que vão para o cofre em vez da nota. Um valor só é guardar_dado."""
        return f.sugerir_nota(nome, linhas or [], texto, de_quem, no_cofre)

    @srv.tool()
    def completar_nota(nota: str, texto: str) -> dict[str, Any]:
        """Propõe pôr mais uma linha numa nota que já existe ("Coifa: 65 cm do fogão"). Só vale com o clique dela."""
        return f.completar_nota(nota, texto)

    @srv.tool()
    def pedir_para_o_cofre(tipo: str, nome: str, campo: str = "", pasta: str = "", site: str = "") -> dict[str, Any]:
        """Quando ela quer guardar uma senha, uma chave ou um dado sensível: abre um cartão em que ela cola o valor
        direto no cofre. Nunca peça o valor na conversa. `tipo`: login (precisa do `site`), chave, dado (precisa do
        `campo`, como "CPF") ou nota."""
        return f.pedir_para_o_cofre(tipo, nome, campo, pasta, site)

    @srv.tool()
    def pedir_login(nome: str, para: str) -> dict[str, Any]:
        """Antes de abrir um site em que vai precisar entrar mais de uma vez (uma tarefa que se repete, uma
        frente): pede para usar um login do cofre por um tempo. `nome`: o do login, em ver_cofre. `para`: em poucas
        palavras ("para renovar 2 livros"). Para entrar uma vez só, não precisa: use hand_off na página de login."""
        return f.pedir_login(nome, para)

    @srv.tool()
    def mostrar_do_cofre(nome: str, campo: str = "") -> dict[str, Any]:
        """Quando ela pergunta um valor que está no cofre: mostra um cartão que só ela abre. Você não vê o valor."""
        return f.mostrar(nome, campo)

    @srv.tool()
    def guardar_o_escondido(nome: str, campo: str = "", tipo: str = "dado", pasta: str = "") -> dict[str, Any]:
        """Quando ela pediu para guardar protegido e o valor veio na própria mensagem (aparece como [REDIGIDO...]):
        guarda no cofre. `nome`: "Plano de saúde"; `campo`: "Carteirinha"; `tipo`: dado ou chave."""
        return f.guardar_o_escondido(nome, campo, tipo, pasta)

    return f


__all__ = ["DeGuardados", "JaExiste", "cofre_sem_abrir", "foi_dito", "registrar"]
