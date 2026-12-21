import { describe, expect, it } from "vitest";
import { PADRAO } from "../src/main/ajustes";
import { deAviso, filtrar, pecasQuePararam, semBotoes } from "../src/main/avisos";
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
