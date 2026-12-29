import {
  agruparSabe,
  comApagadas,
  daConversa,
  desdeQuando,
  escolhaDoFiltro,
  filtrosEmFrase,
  lerDia,
  nadaNoFiltro,
  naoAchei,
  type OpcoesSabe,
  ofertaDeTodas,
  origemSabe,
  type PedidoEsquecer,
  realcar,
  SEM_FILTROS,
  textoDeVarias,
  textoDeVariasNoCelular,
  textoSabe,
  tituloDeVarias,
} from "../../src/nucleo";
import { AGORA_DO_DESIGN as agora, dia, doDesign, lembranca } from "../sabeFalso";

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: agora }));
afterEach(() => void vi.useRealTimers());

const opcoes: OpcoesSabe = {
  de: { todos: 3, tipos: [{ id: "whatsapp", n: 3 }], whatsapp: [{ id: "bia", nome: "Grupo Festa da Bia", n: 3 }] },
  quem: [{ id: "Rafa", n: 1 }],
  frentes: [{ id: "f-casa", nome: "Casa", n: 1 }],
  sem_frente: 0,
};

describe("a lista", () => {
  it("agrupa por hoje, ontem, neste mês e mês a mês", () => {
    const ls = [0, 1, 5, 40, 400].map((n) => lembranca({ id: `${n}`, em: dia(n) }));
    expect(
      agruparSabe(
        ls.map((l) => ({ ...l, dia: l.em.slice(0, 10) })),
        agora,
      ).map((g) => g.nome),
    ).toEqual(["Hoje", "Ontem", "Neste mês", "Novembro", "Novembro de 2025"]);
  });

  it("diz de onde veio com link para a mensagem certa, e o que não existe mais", () => {
    const conversa = { id: "c 1", titulo: "Vazamento", mensagem_id: 7 };
    expect(origemSabe(lembranca({ conversa }))).toEqual({
      antes: "Você me contou em ",
      nome: "Vazamento",
      href: "#/c/c%201/m/7",
    });
    expect(origemSabe(lembranca()).antes).toBe("Você me contou numa conversa que não existe mais");
  });

  it("um segredo guardado nunca aparece, só o aviso", () => {
    expect(textoSabe("a senha do wifi é [REDIGIDO:senha]")).toBe("a senha do wifi é [removida]");
  });

  it("marca as palavras da busca, sem as de ligação e sem ligar para acento", () => {
    const marcadas = realcar("O cachorro não come maçã", "o que o cachorro pode comer maca").filter((p) => p.marcado);
    expect(marcadas.map((p) => p.texto)).toEqual(["cachorro", "maçã"]);
  });
});

describe("filtros", () => {
  it("viram frase, sem artigo que suponha o gênero de alguém", () => {
    const f = { ...SEM_FILTROS, quem: "Rafa", desde: desdeQuando("semana", agora) };
    expect(nadaNoFiltro(f, opcoes, agora)).toBe("Nada de Rafa nos últimos 7 dias");
    expect(naoAchei("seguro do carro", { ...SEM_FILTROS, frente: "f-casa" }, opcoes, agora)).toBe(
      'Não achei nada sobre "seguro do carro" na frente Casa',
    );
    expect(filtrosEmFrase({ ...SEM_FILTROS, desde: "2026-12-20", ate: "2026-12-22" }, opcoes, agora)).toBe(
      "de 20/12 a 22/12",
    );
  });

  it("o botão mostra a escolha, e a oferta de marcar todas diz de onde são", () => {
    const f = { ...SEM_FILTROS, de: "whatsapp:bia" };
    expect(escolhaDoFiltro("de", f, opcoes, agora)).toBe("Grupo Festa da Bia");
    expect(ofertaDeTodas(f, opcoes, 164, agora)).toBe("Selecionar as 164 do grupo Festa da Bia");
    expect(ofertaDeTodas({ ...f, quem: "Rafa" }, opcoes, 20, agora)).toBe("Selecionar as 20 deste filtro");
  });

  it("lê a data digitada no celular", () => {
    expect(lerDia("22/12", agora)).toBe("2026-12-22");
    expect(lerDia("30/12", agora)).toBe("2025-12-30"); // ainda não chegou este ano: é o do ano passado
    expect(lerDia("2/11/25", agora)).toBe("2025-11-02");
    expect(lerDia("", agora)).toBe("");
    expect(lerDia("31/2", agora)).toBeNull();
    expect(lerDia("semana passada", agora)).toBeNull();
  });
});

describe("esquecer várias", () => {
  const pedido = (m: Partial<PedidoEsquecer["previa"]>, da?: string): PedidoEsquecer => ({
    escolha: {},
    da,
    previa: { total: 0, resumo: [], conversas: [], whatsapp: 0, corrigidas: 0, de: null, ate: null, ...m },
  });
  // funções: as datas saem do relógio fixo, que só vale dentro de cada teste
  const bloco = () => ({
    tipo: "whatsapp" as const,
    chave: "b",
    conversa: { id: "bia", nome: "Grupo Festa da Bia" },
    dia: "2026-12-28",
    n: 14,
    inicio: dia(0, "8:02"),
    fim: dia(0, "9:30"),
    amostra: { quem: "Marina", texto: "oi" },
    frentes: [],
  });
  const encanador = () => ({ ...(doDesign().find((l) => l.id === "encanador") ?? lembranca()), chave: "e" });

  it("no celular a pergunta cabe numa frase", () => {
    const p = pedido({ total: 15, whatsapp: 14, resumo: [bloco(), { ...encanador(), em: dia(1, "20:15") }] });
    expect(tituloDeVarias(p)).toBe("Esquecer 15 de uma vez?");
    expect(textoDeVariasNoCelular(p, agora)).toBe(
      "14 mensagens do grupo Festa da Bia, de hoje, e 1 coisa que você me contou ontem. Não uso mais nenhuma delas. " +
        "No seu WhatsApp as mensagens continuam lá. Não dá para desfazer.",
    );
  });

  it("no celular, se a prévia não traz todas as linhas, a frase fica com as contas certas", () => {
    const p = pedido({ total: 30, whatsapp: 20, resumo: [bloco(), { ...encanador(), em: dia(1) }] });
    expect(textoDeVariasNoCelular(p, agora)).toMatch(/^20 mensagens do WhatsApp e 10 outras lembranças\. Não uso mais/);
  });

  it("muitas de um grupo: o título e o período", () => {
    const p = pedido(
      { total: 164, whatsapp: 164, de: "2026-12-05", ate: "2026-12-28" },
      daConversa("Grupo Festa da Bia"),
    );
    expect(tituloDeVarias(p)).toBe("Esquecer as 164 mensagens do grupo Festa da Bia?");
    expect(textoDeVarias(p, agora)).toBe(
      "São mensagens de 5/12 até hoje. Não uso mais nenhuma delas. No seu WhatsApp elas continuam lá. " +
        "Não dá para desfazer.",
    );
  });
});

it("a mensagem apagada na conversa aberta vira o aviso, mesmo a que acabou de ser enviada", () => {
  const blocos = [
    { tipo: "felipe", texto: "a" },
    { tipo: "alice", texto: "b" },
    { tipo: "felipe", texto: "c" },
  ];
  const ms = [{ papel: "felipe" }, { papel: "alice" }, { papel: "felipe", apagada: true }];
  expect(comApagadas(blocos, ms)).toEqual([blocos[0], blocos[1], { tipo: "felipe", texto: "", apagada: true }]);
});
