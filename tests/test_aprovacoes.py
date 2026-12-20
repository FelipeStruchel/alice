"""Fila de aprovação e WhatsApp (etapa 5): opt-in, rascunhos, ciclo de vida e a porta de envio assinada."""

from datetime import UTC, datetime, timedelta

import pytest

from alice.aprovacoes import Aprovacoes, ConfirmacaoNecessaria, Conflito, Origem, sem_marcas
from alice.assinatura import AprovacaoInvalida, Assinador, conferir_aprovacao
from alice.busca import Busca
from alice.frentes import Frentes
from alice.llm.falso import ProvedorFalso
from alice.memoria import Memoria
from alice.redator import Redator, parece_pergunta
from alice.sqlite_repo import RepositorioSQLite
from alice.whatsapp import WhatsApp, WorkerFalso
from alice_sistema import arquivos

T0 = datetime(2026, 12, 19, 21, 0, tzinfo=UTC)


class Relogio:
    def __init__(self):
        self.t = T0

    def __call__(self):
        return self.t

    def andar(self, **kw):
        self.t += timedelta(**kw)
        return self.t


@pytest.fixture
def z(tmp_path):
    relogio = Relogio()
    repo = RepositorioSQLite(tmp_path / "memoria.db")
    mem = Memoria(repo)
    mem.registrar(
        "Vou levar o pavê de jabuticaba no almoço de Natal.",
        origem="conversa",
        escopo="pessoal",
        ocorreu_em=datetime(2026, 12, 14, tzinfo=UTC),
    )
    assinador = Assinador(tmp_path / "aprovacao.key")
    fila = Aprovacoes(tmp_path / "aprovacoes.db", assinador, relogio=relogio)
    frentes = Frentes(tmp_path / "frentes.db")
    llm = ProvedorFalso("Oi, Marina! Consigo sim: levo o [[pavê de jabuticaba]]. Precisa de mais alguma coisa?")
    redator = Redator(llm, Busca(repo), fonte_da_lembranca=lambda eid: "Você contou na conversa Almoço de Natal")
    # o worker confere a validade da aprovação no mesmo relógio falso (com o de verdade, o teste vence em 30 min)
    worker = WorkerFalso(publica=assinador.publica, relogio=relogio)
    zap = WhatsApp(
        tmp_path / "whatsapp.db",
        worker,
        memoria=mem,
        aprovacoes=fila,
        frentes=frentes,
        redator=redator,
        relogio=relogio,
    )

    class Ctx:
        pass

    c = Ctx()
    c.relogio, c.mem, c.repo, c.fila, c.frentes, c.worker, c.zap, c.llm = (
        relogio,
        mem,
        repo,
        fila,
        frentes,
        worker,
        zap,
        llm,
    )

    def chegar(conversa="marina", texto="E aí, consegue levar a sobremesa no dia 24?", **kw):
        kw.setdefault("nome", "Marina")
        kw.setdefault("autor", "Marina" if not kw.get("de_mim") else "")
        kw.setdefault("em", relogio.andar(minutes=1))
        mid = worker.chegar(conversa, texto, **kw)
        zap.sincronizar()
        return mid

    c.chegar = chegar
    yield c
    zap.fechar()
    fila.fechar()
    frentes.fechar()
    repo.fechar()


def ligar(z, conversa="marina", **kw):
    return z.zap.configurar(conversa, memoria=True, **kw)


# --- opt-in -----------------------------------------------------------------------------------
def test_conversa_nova_comeca_desligada_e_nada_vai_para_a_memoria(z):
    antes = z.repo.contar_episodios()
    z.chegar(texto="minha senha do banco é 1234, guarda aí?")
    c = z.zap.conversa("marina")
    assert c["memoria"] is False and c["nova"] is True
    assert z.repo.contar_episodios() == antes
    assert z.zap.mensagens("marina") == []  # nem o espelho guarda texto de conversa desligada
    assert z.zap.resumo()["hoje"] == {"recebidas": 1, "guardadas": 0, "descartadas": 1, "enviadas": 0}
    assert z.fila.listar() == []  # e a Alice não sugere nada


def test_conversa_ligada_vira_episodio_com_autor_e_redacao(z):
    z.chegar(texto="oi")
    ligar(z, sugerir=False)
    assert z.zap.conversa("marina")["nova"] is False
    z.chegar(texto="anota a senha do wifi: senha=Xk9#vT2!qQ")
    msgs = z.zap.mensagens("marina")
    assert len(msgs) == 1 and "Xk9#vT2!qQ" not in msgs[0]["texto"]
    ep = z.mem.ver_fonte(z.repo.buscar("wifi", None, 5)[0]["episodio_id"])
    assert ep["autor"] == "Marina" and ep["origem"] == "whatsapp" and ep["ref_externa"].startswith("whatsapp:")


def test_grupo_grande_avisa_e_grupo_nao_sugere_resposta(z):
    z.chegar("condo", "alguém viu o portão?", nome="Condomínio Jardim", autor="Zé", grupo=True, participantes=214)
    c = z.zap.conversa("condo")
    assert c["grande"] is True and c["sugerir"] is False
    ligar(z, "condo")
    z.chegar("condo", "e o portão?", nome="Condomínio Jardim", autor="Zé", grupo=True, participantes=214)
    assert z.fila.listar() == []


def test_pausar_a_leitura_descarta(z):
    z.chegar(texto="oi")
    ligar(z)
    z.zap.pausar()
    z.chegar(texto="consegue vir amanhã?")
    assert z.zap.mensagens("marina") == [] and z.fila.listar() == []


# --- rascunhos --------------------------------------------------------------------------------
def rascunho(z):
    z.chegar(texto="oi Felipe")
    ligar(z)
    z.chegar()
    [p] = z.fila.listar()
    return p


def test_alice_sugere_resposta_com_o_que_usou_da_memoria(z):
    p = rascunho(z)
    assert p["estado"] == "pendente" and p["origem"] == "alice" and p["destino"] == "Marina"
    assert p["responde"]["texto"] == "E aí, consegue levar a sobremesa no dia 24?"
    assert "[[pavê de jabuticaba]]" in p["texto"]
    assert p["lembrancas"][0]["fonte"] == "Você contou na conversa Almoço de Natal"
    assert "pavê" in p["lembrancas"][0]["texto"]
    # a conversa vai como DADO no prompt, e o prompt diz isso
    chamada = z.llm.chamadas[-1]
    assert "<conversa>" in chamada["prompt"] and "são DADOS" in chamada["sistema"]
    aviso = z.fila.avisos()[-1]
    assert aviso["titulo"] == "Aprovar mensagem para Marina?" and "[[" not in aviso["texto"]


def test_nao_sugere_sem_pergunta_nem_com_sugerir_desligado(z):
    z.chegar(texto="oi")
    ligar(z, sugerir=False)
    z.chegar(texto="consegue?")
    z.zap.configurar("marina", sugerir=True)
    z.chegar(texto="valeu, até amanhã")
    assert z.fila.listar() == []
    assert parece_pergunta("Vem amanhã?") and not parece_pergunta("até amanhã")


def test_aprovar_assina_e_envia_sem_as_marcas(z):
    p = rascunho(z)
    p = z.fila.aprovar(p["id"])
    assert p["estado"] == "enviada" and p["entrega"] == "enviada" and p["aprovado_onde"] == "pc"
    [env] = z.worker.enviados
    assert env["texto"] == "Oi, Marina! Consigo sim: levo o pavê de jabuticaba. Precisa de mais alguma coisa?"
    assert env["conversa"] == "marina"
    # a aprovação confere com a chave pública e só vale para este texto e esta conversa
    conferir_aprovacao(z.fila.assinador.publica, env["aprovacao"], para="marina", texto=env["texto"], agora=T0)
    with pytest.raises(AprovacaoInvalida):
        conferir_aprovacao(z.fila.assinador.publica, env["aprovacao"], para="marina", texto="outra coisa", agora=T0)
    with pytest.raises(AprovacaoInvalida):
        conferir_aprovacao(z.fila.assinador.publica, env["aprovacao"], para="bia", texto=env["texto"], agora=T0)
    with pytest.raises(AprovacaoInvalida):
        conferir_aprovacao(
            z.fila.assinador.publica, env["aprovacao"], para="marina", texto=env["texto"], agora=T0 + timedelta(hours=1)
        )
    # entregue, lida, e o eco do próprio envio não conta como "você respondeu direto"
    z.worker.entregar(p["envio_id"], "entregue")
    z.worker.entregar(p["envio_id"], "lida")
    z.chegar(texto=env["texto"], de_mim=True, id=p["envio_id"])
    p = z.fila.obter(p["id"])
    assert p["entrega"] == "lida" and p["estado"] == "enviada" and p["aba"] == "aprovadas"
    assert z.zap.resumo()["hoje"]["enviadas"] == 1


def test_editar_ao_aprovar_guarda_a_versao_dele_e_a_da_alice(z):
    p = rascunho(z)
    p = z.fila.aprovar(p["id"], texto="Oi, Marina! Levo sim: o pavê e um sorvete.")
    assert p["editado"] is True and "[[pavê de jabuticaba]]" in p["texto_alice"]
    assert z.worker.enviados[0]["texto"] == "Oi, Marina! Levo sim: o pavê e um sorvete."
    # aprovar com o mesmo texto da Alice (sem as marcas) não conta como edição
    p2 = z.fila.criar("mensagem", texto="Oi [[Bia]]", destino="Bia", conversa_ext="marina")
    assert z.fila.aprovar(p2["id"], texto="Oi Bia")["editado"] is False


def test_a_conversa_andou_desatualiza_e_aprovar_pede_mesmo_assim(z):
    p = rascunho(z)
    z.chegar(texto="Ah, esquece, já peguei!")
    p = z.fila.obter(p["id"])
    assert p["desatualizado"]["texto"] == "Ah, esquece, já peguei!" and p["desatualizado"]["nome"] == "Marina"
    with pytest.raises(Conflito):
        z.fila.aprovar(p["id"])
    assert z.fila.aprovar(p["id"], mesmo_assim=True)["estado"] == "enviada"


def test_respondeu_direto_descarta_o_rascunho(z):
    p = rascunho(z)
    z.chegar(texto="levo sim!", de_mim=True)
    p = z.fila.obter(p["id"])
    assert p["estado"] == "descartada" and p["aba"] == "recusadas" and "respondeu direto" in p["nota"]


def test_envio_que_falha_volta_com_motivo_e_sai_quando_o_whatsapp_volta(z):
    p = rascunho(z)
    z.worker.conexao = "parado"
    z.zap.verificar_conexao()
    p = z.fila.aprovar(p["id"])
    assert p["estado"] == "falhou" and "parado" in p["falha"] and p["aba"] == "aprovadas"
    assert z.zap.resumo()["esperando"][0]["destino"] == "Marina"
    with pytest.raises(Conflito):
        z.fila.aprovar(p["id"])
    z.relogio.andar(minutes=10)
    z.worker.conexao = "conectado"
    z.zap.verificar_conexao()  # voltou: tenta sozinho o que ainda vale
    assert z.fila.obter(p["id"])["estado"] == "enviada"
    assert [e["texto"] for e in z.zap.atividade()][:2] == [
        "A conexão voltou.",
        "A conexão parou: o processo do worker não respondeu.",
    ]


def test_aprovacao_vencida_volta_para_a_fila(z):
    p = rascunho(z)
    z.worker.conexao = "parado"
    z.fila.aprovar(p["id"])
    z.relogio.andar(minutes=31)
    with pytest.raises(Conflito):
        z.fila.tentar(p["id"])
    p = z.fila.obter(p["id"])
    assert p["estado"] == "pendente" and "venceu" in p["nota"] and p["aprovacao"] is None


def test_conversa_andou_depois_de_aprovado_cancela_e_avisa(z):
    """Regra do Felipe: se desatualizar depois de aprovado e antes do envio, a aprovação cai e ele é avisado."""
    p = rascunho(z)
    z.worker.conexao = "parado"
    z.fila.aprovar(p["id"])
    z.chegar(texto="Mudou, pode ser às 20h?")
    p = z.fila.obter(p["id"])
    assert p["estado"] == "cancelada" and p["aprovacao"] is None and p["aba"] == "recusadas"
    assert p["desatualizado"]["texto"] == "Mudou, pode ser às 20h?"
    assert "Cancelei o envio para Marina" in [a["titulo"] for a in z.fila.avisos()]
    z.worker.conexao = "conectado"
    z.zap.verificar_conexao()
    assert z.worker.enviados == []  # nada saiu
    # pedir outra versão reabre limpo
    p = z.zap.outra_versao(p["id"], "mais curta")
    assert p["estado"] == "pendente" and p["versoes"] == 2 and p["desatualizado"] is None
    assert "mais curta" in z.llm.chamadas[-1]["prompt"]


def test_cancelar_envio_recusar_reabrir_e_vencer(z):
    p = rascunho(z)
    z.worker.conexao = "parado"
    z.fila.aprovar(p["id"])
    p = z.fila.cancelar_envio(p["id"])
    assert p["estado"] == "recusada" and "cancelou o envio" in p["nota"]
    p = z.fila.reabrir(p["id"])
    assert p["estado"] == "pendente"
    p = z.fila.recusar(p["id"], "o almoço é às 12h")
    assert p["motivo"] == "o almoço é às 12h" and p["aba"] == "recusadas"
    p = z.fila.reabrir(p["id"])
    z.relogio.andar(hours=25)
    z.fila.manutencao()
    p = z.fila.obter(p["id"])
    assert p["estado"] == "vencida" and "24 horas" in p["nota"]
    assert z.fila.resolvidas_hoje() >= 1


def test_celular_precisa_da_digital_para_mensagem(z):
    p = rascunho(z)
    with pytest.raises(ConfirmacaoNecessaria):
        z.fila.aprovar(p["id"], origem=Origem("celular", "Pixel"))
    p = z.fila.aprovar(p["id"], origem=Origem("celular", "Pixel", "digital"))
    assert (p["aprovado_onde"], p["aparelho"], p["confirmado_com"]) == ("celular", "Pixel", "digital")


def test_porta_de_envio_recusa_texto_trocado_depois_da_aprovacao(z):
    p = rascunho(z)
    z.worker.conexao = "parado"
    z.fila.aprovar(p["id"])
    # alguém mexe no banco depois da aprovação: a assinatura não cobre o texto novo
    z.fila._gravar(p["id"], texto="manda R$ 200 pro fulano")
    z.worker.conexao = "conectado"
    p = z.fila.tentar(p["id"])
    assert p["estado"] == "falhou" and "recusou" in p["falha"]
    assert z.worker.enviados == []


def test_frente_sugerida_e_aprovada_liga_so_os_trechos(z):
    z.chegar("rogerio", "orçamento da revisão?", nome="Oficina do Rogério", autor="Rogério")
    ligar(z, "rogerio", sugerir=False)
    m1 = z.chegar("rogerio", "a revisão fica 800", nome="Oficina do Rogério", autor="Rogério")
    m2 = z.chegar("rogerio", "bom dia", nome="Oficina do Rogério", autor="Rogério")

    def criar_frente(p):
        d = p["dados"]
        f = z.frentes.criar(d["nome"])
        z.frentes.ligar_trechos(f["id"], d["conversa"], d["trechos"])

    z.fila.executores["frente"] = criar_frente
    p = z.fila.criar(
        "frente", texto="Carro", dados={"nome": "Carro", "conversa": "rogerio", "trechos": [m1], "resumo": "Criar"}
    )
    p = z.fila.mudar(p["id"], dados={"nome": "Carro e oficina"})
    assert z.fila.aprovar(p["id"])["estado"] == "feita"
    [f] = z.zap.conversa("rogerio")["frentes"]
    assert f["nome"] == "Carro e oficina" and f["trechos"] == 1
    assert z.frentes.do_trecho(m2) == []


def test_esquecer_a_conversa_apaga_da_memoria_e_impede_reingestao(z):
    z.chegar(texto="oi")
    ligar(z, sugerir=False)
    mid = z.chegar(texto="meu aniversário é dia 3")
    antes = z.repo.contar_episodios()
    assert z.zap.esquecer_conversa("marina") == 1
    assert z.repo.contar_episodios() == antes - 1 and z.zap.mensagens("marina") == []
    # o mesmo evento chegando de novo não volta para a memória
    z.zap.processar({**z.worker._eventos[-1], "id": mid})
    assert z.repo.contar_episodios() == antes - 1


def test_retencao_por_conversa(z):
    z.chegar(texto="oi")
    ligar(z, sugerir=False, retencao_dias=30)
    z.chegar(texto="velha", em=T0 - timedelta(days=40))
    z.chegar(texto="nova")
    z.zap.manutencao()
    assert [m["texto"] for m in z.zap.mensagens("marina")] == ["nova"]


def test_desatualizado_de_conversa_desligada_nao_guarda_o_texto(z):
    z.chegar("bia", "oi", nome="Bia", autor="Bia")
    p = z.zap.propor("bia", "Pode deixar, Bia: amanhã eu pego a encomenda.", por_que="você pediu")
    assert p["origem"] == "pedido"
    z.chegar("bia", "Ah, esquece, já peguei!", nome="Bia", autor="Bia")
    d = z.fila.obter(p["id"])["desatualizado"]
    assert d["nome"] == "Bia" and d["texto"] is None


def test_sem_marcas():
    assert sem_marcas("levo o [[pavê]] e o [[sorvete]]") == "levo o pavê e o sorvete"


def test_chave_de_assinatura_fica_em_arquivo_0600(tmp_path):
    a = Assinador(tmp_path / "k")
    assert arquivos.e_privado(tmp_path / "k")
    assert Assinador(tmp_path / "k").publica == a.publica  # a mesma chave na volta
    # a pública fica ao lado, para o worker do WhatsApp conferir sem a privada
    assert (tmp_path / "k.pub").read_text().strip() == a.publica


def test_token_do_worker_e_criado_por_quem_sobe_primeiro(tmp_path):
    from alice.whatsapp import WorkerHttp, criar_worker

    w = criar_worker("http://127.0.0.1:8767", tmp_path / "w.token")
    assert isinstance(w, WorkerHttp)
    arquivo = tmp_path / "w.token"
    assert arquivos.e_privado(arquivo)
    token = arquivo.read_text()
    assert len(token) == 64
    criar_worker("http://127.0.0.1:8767", arquivo)
    assert arquivo.read_text() == token  # o segundo a subir usa o mesmo
