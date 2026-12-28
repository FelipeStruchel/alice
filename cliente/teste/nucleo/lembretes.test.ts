/** As contas dos lembretes que o celular faz sozinho, com o PC desligado. As mesmas regras do núcleo. */
import {
  type AcaoNaFila,
  avisosParaMarcar,
  comAFila,
  fichasDeQuando,
  horaNoCelular,
  type ListaLembretes,
  MAXIMO_DE_AVISOS,
  opcoesDeAdiar,
  quandoNaFrente,
  resultadoNaFila,
} from "../../src/nucleo";
import { lembrete } from "../lembretesFalso";

const agora = new Date("2026-12-28T10:12:00-03:00"); // segunda
const em = (t: string) => new Date(`2026-12-${t}:00-03:00`).toISOString();
const lista = (...lembretes: ListaLembretes["lembretes"]): ListaLembretes => ({
  agora: agora.toISOString(),
  lembretes,
  feitos: [],
  atrasados: 0,
});
const acao = (m: Partial<AcaoNaFila> = {}): AcaoNaFila => ({
  id: "aqui-1",
  tipo: "feito",
  lembrete: "l1",
  ocorrencia: em("28T09:00"),
  em: agora.toISOString(),
  ...m,
});
const boleto = lembrete({ em: em("28T09:00") });
const diario = lembrete({
  em: em("28T09:00"),
  repete: true,
  repete_texto: "Todo dia",
  proximas: [em("28T09:00"), em("29T09:00"), em("30T09:00")],
});

describe("a fila do celular", () => {
  it("feito sai da lista e aparece em Feitos hoje, esperando o PC", () => {
    const r = comAFila(lista(boleto), [acao()], agora);
    expect(r.lembretes).toEqual([]);
    expect(r.feitos).toMatchObject([{ acao: "aqui-1", titulo: boleto.titulo, pendente: true }]);
  });

  it("feito num que se repete passa para a próxima vez, e a barra diz qual", () => {
    expect(comAFila(lista(diario), [acao()], agora).lembretes[0]).toMatchObject({
      em: em("29T09:00"),
      ocorrencia: em("29T09:00"),
    });
    expect(resultadoNaFila(diario, acao()).proximo).toBe(em("29T09:00"));
  });

  it("adiar muda só esta vez; a ocorrência continua a mesma", () => {
    const r = comAFila(lista(diario), [acao({ tipo: "adiar", opcao: "1h" })], agora).lembretes[0];
    expect(r).toMatchObject({ em: em("28T11:12"), ocorrencia: em("28T09:00") });
    expect(r.proximas).toEqual([em("28T11:12"), em("29T09:00"), em("30T09:00")]);
  });

  it("uma ação de outra vez não mexe na de agora", () => {
    expect(comAFila(lista(boleto), [acao({ ocorrencia: em("27T09:00") })], agora).lembretes).toHaveLength(1);
  });

  it("dias sem o PC: o que se repete já mostra a vez mais nova", () => {
    const depois = new Date("2026-12-30T12:00:00-03:00");
    expect(comAFila(lista(diario), [], depois).lembretes[0].ocorrencia).toBe(em("30T09:00"));
  });
});

describe("os avisos marcados no celular", () => {
  it("um por vez que ainda vem, com o texto da hora, da repetição e da frente", () => {
    const casa = { id: "f", nome: "Casa", inicial: "C", cor: "verde" as const, status: "ativa" as const };
    const a = avisosParaMarcar([{ ...diario, frente: casa }], agora);
    expect(a.map((x) => x.em)).toEqual([em("29T09:00"), em("30T09:00")]);
    expect(a[0]).toMatchObject({ ocorrencia: em("29T09:00"), texto: "Lembrete das 9:00, todo dia. Frente Casa." });
  });

  it("frente pausada não toca, e o sistema só recebe os mais próximos", () => {
    const amanha = lembrete({ em: em("29T01:00") });
    expect(avisosParaMarcar([{ ...amanha, parado: true }], agora)).toEqual([]);
    expect(avisosParaMarcar([amanha], agora)[0].texto).toBe("Lembrete da 1:00.");
    const muitos = Array.from({ length: 80 }, (_, i) => lembrete({ id: `x${i}`, em: em("29T10:00") }));
    expect(avisosParaMarcar(muitos, agora)).toHaveLength(MAXIMO_DE_AVISOS);
  });
});

describe("as frases com data", () => {
  it("adiar conta da hora marcada, ou de agora num atrasado", () => {
    expect(opcoesDeAdiar(boleto, agora).map((o) => o.em)).toEqual([em("28T10:22"), em("28T11:12"), em("29T09:00")]);
    const maisTarde = lembrete({ em: em("28T14:00") });
    expect(opcoesDeAdiar(maisTarde, agora)[1].em).toBe(em("28T15:00"));
    expect(opcoesDeAdiar(lembrete({ em: em("29T14:00") }), agora)).toHaveLength(2);
  });

  it("a hora na lista e dentro da frente", () => {
    expect(horaNoCelular(em("27T20:00"), agora)).toBe("Ontem, 20:00");
    expect(horaNoCelular(em("31T14:00"), agora)).toBe("Qui, 14:00");
    const frente = (t: string) => quandoNaFrente(lembrete({ em: t }), agora);
    expect(frente("2027-01-02T10:00:00-03:00")).toBe("sábado, 10h");
    expect(frente("2027-01-08T18:30:00-03:00")).toBe("8/1 às 18h30");
    expect(quandoNaFrente(diario, agora)).toBe("todo dia às 9h");
  });

  it("no fim do dia, hoje às 18h some das escolhas", () => {
    expect(fichasDeQuando(agora)).toEqual(["Hoje às 18h", "Amanhã às 9h", "Segunda às 9h"]);
    expect(fichasDeQuando(new Date("2026-12-27T19:00:00-03:00"))).toEqual(["Amanhã às 9h"]);
  });
});
