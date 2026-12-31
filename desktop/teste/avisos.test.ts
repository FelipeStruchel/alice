import { describe, expect, it } from "vitest";
import { PADRAO } from "../src/main/ajustes";
import {
  ACESSO_APROVADO,
  ACESSO_RECUSADO,
  aindaEsperam,
  alvoDaUrl,
  alvoNaUrl,
  deAviso,
  emOrdem,
  filtrar,
  naoDeu,
  pecasQuePararam,
  pedidosNovos,
  semBotoes,
} from "../src/main/avisos";
import { estado, parte } from "./estado";

describe("notificações do sistema", () => {
  it("rascunho de WhatsApp vira 'Responder a …?' com o porquê", () => {
    const n = deAviso(
      { seq: 7, titulo: "Aprovar mensagem para Sarah?", texto: "Chego sim!", caminho: "aprovacoes/p1" },
      { id: "p1", tipo: "mensagem", destino: "Sarah", por_que: "Ela perguntou se você chega para o almoço de domingo" },
    );
    expect(n).toMatchObject({
      titulo: "Responder a Sarah?",
      texto: "Ela perguntou se você chega para o almoço de domingo. A Alice deixou um rascunho em Aprovações.",
      abrir: "#/aprovacoes/p1",
      botoes: [{ acao: "abrir", rotulo: "Abrir" }],
    });
  });

  it("o que vence no cofre leva à troca, e Amanhã adia", () => {
    const a = { seq: 9, tipo: "cofre", ref: "i1", titulo: "A senha da clínica venceu", caminho: "cofre/i1" };
    expect(deAviso({ ...a, texto: "Troque para a Alice voltar a usar." }, null)).toMatchObject({
      abrir: "#/cofre/i1/trocar",
      botoes: [
        { acao: "abrir", rotulo: "Trocar agora" },
        { acao: "cofre-amanha:i1", rotulo: "Amanhã" },
      ],
    });
    expect(deAviso({ ...a, texto: "Vence em 7 dias." }, null)).toMatchObject({ abrir: "#/cofre/i1" });
  });

  it("relatório de frente", () => {
    const n = deAviso(
      {
        seq: 8,
        titulo: "Natal: relatório pronto",
        texto: "Comparei 3 receitas de sobremesa sem lactose",
        caminho: "frentes/f1",
      },
      null,
    );
    expect(n).toMatchObject({
      titulo: "Frente Natal: relatório pronto",
      texto: "Comparei 3 receitas de sobremesa sem lactose.",
      botoes: [{ rotulo: "Ver relatório" }],
    });
  });

  it("o WhatsApp parado vem do supervisor, só depois de 3 tentativas", () => {
    expect(deAviso({ seq: 9, titulo: "O WhatsApp parou", texto: "x", caminho: "whatsapp" }, null)).toBeNull();
    const antes = estado("ligada", [parte("whatsapp", "tentando", { tentativa: 3 })]);
    const agora = estado("ligada", [parte("whatsapp", "parado", { motivo: "não voltou depois de 3 tentativas" })]);
    const [n] = pecasQuePararam(antes, agora);
    expect(n).toMatchObject({
      titulo: "O WhatsApp parou",
      texto: "Tentei religar 3 vezes. Mensagens novas não chegam até ele voltar.",
      botoes: [{ rotulo: "Ver o que aconteceu" }, { acao: "tentar:whatsapp", rotulo: "Tentar de novo" }],
    });
    expect(pecasQuePararam(agora, agora)).toEqual([]);
    const naoSubiu = estado("ligada", [parte("busca", "parado", { motivo: "não subiu" })]);
    expect(pecasQuePararam(antes, naoSubiu)).toEqual([]);
  });

  it("sem conteúdo nas notificações e tipos desligados", () => {
    const n = deAviso({ seq: 1, titulo: "Aprovar mensagem para Sarah?", texto: "x", caminho: "aprovacoes/p1" }, null);
    expect(n).not.toBeNull();
    if (!n) return;
    expect(filtrar(n, { ...PADRAO, mostrarConteudo: false })).toMatchObject({
      titulo: "Uma aprovação nova",
      texto: "Abra a Alice para ver.",
    });
    expect(filtrar(n, { ...PADRAO, notificarAprovacoes: false })).toBeNull();
  });
});

describe("Linux: avisos sem botões (quadro de 20/12)", () => {
  it("troca o botão por uma frase que diz o que o clique faz", () => {
    const peca = semBotoes({
      id: "p",
      tipo: "peca",
      titulo: "O WhatsApp parou",
      texto: "Tentei religar 3 vezes.",
      abrir: "#/computador",
      botoes: [{ acao: "abrir", rotulo: "Ver o que aconteceu" }],
    });
    expect(peca.texto).toBe("Tentei religar 3 vezes. Clique para ver o que aconteceu.");
    expect(peca.botoes).toEqual([]);
    const pedido = semBotoes({
      id: "a",
      tipo: "aprovacao",
      titulo: "Responder a Marina?",
      texto: "Ela perguntou se você vai no sábado. A Alice deixou um rascunho em Aprovações.",
      abrir: "#/aprovacoes",
      botoes: [{ acao: "abrir", rotulo: "Abrir" }],
    });
    expect(pedido.texto).toBe("Ela perguntou se você vai no sábado. Abra a Alice para ver o rascunho e aprovar.");
  });
});

describe("avisos da conta", () => {
  it("um pedido novo diz quem e de qual PC; vários viram um aviso só", () => {
    const um = pedidosNovos([{ nome: "Maria Souza", email: "maria@exemplo.com", maquina: "notebook-maria" }]);
    expect(um?.titulo).toBe("Pedido de acesso: Maria Souza");
    expect(um?.texto).toBe("maria@exemplo.com quer usar a Alice no PC notebook-maria.");
    const tres = pedidosNovos([
      { nome: "Maria Souza", email: "m@e.com", maquina: null },
      { nome: "João Lima", email: "j@e.com", maquina: null },
      { nome: "Pedro", email: "p@e.com", maquina: null },
    ]);
    expect(tres?.titulo).toBe("3 pedidos de acesso esperando você");
    expect(tres?.texto).toBe("Maria Souza, João Lima e mais 1 pessoa.");
    expect(tres?.botoes).toEqual([{ acao: "abrir", rotulo: "Ver pedidos" }]);
    expect(pedidosNovos([])).toBeNull();
  });

  it("no Linux, sem botões, a última linha manda abrir a Alice", () => {
    expect(semBotoes(ACESSO_APROVADO).texto).toBe(
      "Já dá para parear o celular e falar com ela fora de casa. Abra a Alice para ver.",
    );
    expect(semBotoes(ACESSO_RECUSADO).botoes).toEqual([]);
  });
});

describe("lembretes (quadros 10 e 11 de 28/12)", () => {
  const OCORRENCIA = "2026-12-29T12:00:00+00:00";
  const aviso = (seq: number, id = "abc", ocorrencia = OCORRENCIA) => ({
    seq,
    titulo: "Pagar o boleto da internet",
    texto: "Lembrete das 9:00.",
    caminho: `avisos/${id}`,
    tipo: "lembrete",
    ref: JSON.stringify({ id, ocorrencia }),
  });
  const n = deAviso(aviso(1), null);
  if (!n) throw new Error("sem aviso");

  it("o título é o lembrete, com Feito, Daqui a 1 hora e Amanhã, e fica na tela", () => {
    expect(n).toMatchObject({
      titulo: "Pagar o boleto da internet",
      texto: "Lembrete das 9:00.",
      abrir: "#/avisos/abc",
      fixa: true,
      lembrete: { id: "abc", ocorrencia: OCORRENCIA },
    });
    expect(n.botoes.map((b) => b.rotulo)).toEqual(["Feito", "Daqui a 1 hora", "Amanhã"]);
  });

  it("vários atrasados viram um aviso só, que abre Avisos", () => {
    const v = deAviso(
      {
        seq: 2,
        titulo: "4 lembretes passaram da hora",
        texto: "A, b e mais 2.",
        caminho: "avisos",
        tipo: "lembretes",
        ref: "",
      },
      null,
    );
    expect(v?.botoes).toEqual([{ acao: "abrir", rotulo: "Ver em Avisos" }]);
    if (v) expect(semBotoes(v)).toMatchObject({ texto: "Clique para ver em Avisos.", botoes: [] });
  });

  it("no Linux a frase troca os botões", () => {
    expect(semBotoes(n).texto).toBe("Lembrete das 9:00. Clique para marcar como feito ou adiar.");
  });

  it("sem o conteúdo só abre; desligado em Ajustes não sai", () => {
    expect(filtrar(n, { ...PADRAO, mostrarConteudo: false })).toMatchObject({
      titulo: "Um lembrete para você",
      texto: "Abra a Alice para ver.",
      botoes: [{ acao: "abrir", rotulo: "Abrir" }],
    });
    expect(filtrar(n, { ...PADRAO, notificarLembretes: false })).toBeNull();
  });

  it("tarefa agendada que terminou leva ao relatório", () => {
    expect(
      deAviso(
        {
          seq: 3,
          titulo: "Relatório pronto: quem confirmou no grupo",
          texto: "Tarefa agendada das 19:00. Frente Festa da Bia.",
          caminho: "frentes/f1/relatorios/r9",
          tipo: "relatorio",
          ref: "",
        },
        null,
      ),
    ).toMatchObject({ abrir: "#/frentes/relatorios/r9", botoes: [{ acao: "abrir", rotulo: "Ver relatório" }] });
  });

  it("o botão que não funcionou diz por quê", () => {
    const l = { id: "abc", ocorrencia: OCORRENCIA, titulo: "Pagar o boleto da internet" };
    expect(naoDeu("lembrete-1h", l, false)).toMatchObject({
      titulo: "Não consegui adiar o lembrete",
      texto: "A Alice está desligada. Ligue para adiar “Pagar o boleto da internet”.",
      botoes: [{ acao: "ligar", rotulo: "Ligar a Alice" }],
    });
    expect(naoDeu("lembrete-feito", l, true).botoes[0].rotulo).toBe("Ver em Avisos");
  });

  it("o endereço do botão do Windows leva o lembrete e a vez certos, e recusa o que não é um", () => {
    const u = new URL(`alice://acao/lembrete-feito?abrir=x${alvoNaUrl(n).replaceAll("&amp;", "&")}`);
    expect(alvoDaUrl(u)).toEqual(n.lembrete);
    expect(alvoDaUrl(new URL("alice://acao/lembrete-feito?id=../x&vez=2026-12-29T12:00:00Z"))).toBeUndefined();
    expect(alvoDaUrl(new URL("alice://acao/lembrete-feito?id=abc&vez=nada"))).toBeUndefined();
  });

  it("avisos e mudanças entram na ordem, e com a leva cheia o resto espera", () => {
    const m = [{ seq: 2, lembrete: "abc" }];
    expect(emOrdem([aviso(1), aviso(3)], m).map((x) => x.seq)).toEqual([1, 2, 3]);
    const cheia = Array.from({ length: 50 }, (_, i) => aviso(i + 1));
    expect(emOrdem(cheia, [{ seq: 60, lembrete: "abc" }])).toHaveLength(50);
  });

  it("ao abrir o app, só o que venceu e ainda espera na mesma vez", () => {
    const agora = new Date("2026-12-29T15:00:00Z");
    const espera = aindaEsperam(
      [aviso(1), aviso(2, "feito"), aviso(3, "outra", "2026-12-28T12:00:00+00:00"), aviso(4, "adiado")],
      [
        { id: "abc", em: OCORRENCIA, ocorrencia: OCORRENCIA },
        { id: "outra", em: OCORRENCIA, ocorrencia: OCORRENCIA },
        { id: "adiado", em: "2026-12-30T12:00:00+00:00", ocorrencia: OCORRENCIA },
      ],
      agora,
    );
    expect(espera.map((x) => x.lembrete?.id)).toEqual(["abc"]);
  });

  it("o Mexer no PC resolve sem abrir a Alice (quadro da bandeja, 30/12)", () => {
    const ver = (o: object) => {
      const n = deAviso({ seq: 1, titulo: "t", texto: "x", caminho: "c/c1", ...o }, null);
      return [n?.titulo, n?.texto, n?.botoes.map((b) => `${b.rotulo}=${b.acao}`)];
    };
    const pedido = { titulo: "Arrumar 38 arquivos em Downloads", caminho: "aprovacoes/p1", tipo: "mexer_pedido" };
    expect(ver({ ...pedido, ref: "plano" })[2]).toEqual(["Ver o plano=abrir", "Depois=depois"]);
    expect(ver({ tipo: "mexer_feito", ref: "a1" })[2]).toEqual(["Abrir=mexer-abrir:a1", "Desfazer=mexer-desfazer:a1"]);
    // o id vai num endereço: o que não parece um id não vira botão
    expect(ver({ tipo: "mexer_feito", ref: "../x" })[2]).toEqual(["Ver=abrir"]);
    expect(ver({ tipo: "mexer", texto: "Até meia-noite. Se não foi você, toque para desligar." })).toEqual([
      "O PC inteiro está ligado até meia-noite",
      "Se não foi você, desligue agora.",
      ["Desligar=mexer-desligar"],
    ]);
    expect(ver({ tipo: "mexer_comando", ref: "a1" })[2]).toEqual(["Abrir a pasta=mexer-pasta:a1"]);
    expect(ver({ tipo: "mexer_erro" })[2]).toEqual(["Ver o que houve=abrir"]);
    const noPc = deAviso({ seq: 2, titulo: "Ligar o PC inteiro?", texto: "x", caminho: "c/c1", tipo: "no_pc" }, null);
    expect([noPc?.abrir, noPc?.fixa]).toEqual(["#/c/c1", true]);
  });
});
