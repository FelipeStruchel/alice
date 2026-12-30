/** Achar e agrupar conversas: a mesma regra do núcleo (tests/test_conversas.py). */
import {
  acharNaConversa,
  agruparConversas,
  type Conversa,
  comFixada,
  dataCurta,
  dataDaConversa,
  ler,
  marcarBlocos,
  pedacosAchados,
  procurarPeloNome,
  ultimasAbertas,
} from "../../src/nucleo";

const AGORA = new Date("2026-12-28T10:00:00-03:00");
const c = (id: string, em: string, fixada = false): Conversa => ({
  id,
  titulo: id,
  criada_em: em,
  atualizada_em: em,
  fixada,
});
const marcado = (t: string, q: string) =>
  pedacosAchados(t, q)
    .map((p) => (p.acha ? `<${p.v}>` : p.v))
    .join("");
const conversa = (...textos: string[]) =>
  textos.map((texto, i) => ({ chave: i, papel: i % 2 ? ("alice" as const) : ("felipe" as const), texto }));

describe("achar", () => {
  it.each([
    ["A ração do Thor", "racao", "A <ração> do Thor"],
    ["RAÇÕES", "raç", "<RAÇ>ÕES"],
    ["Pintura da sala", "ntura", "Pintura da sala"],
    ["o saco de 10 kg", "de 10", "o saco <de 10> kg"],
    ["é a Marina de sempre", "a marina", "é <a Marina> de sempre"],
    ["ração e banho", "banho ração", "<ração> e <banho>"],
    ["sem nada", "", "sem nada"],
  ])("%s com %s", (t, q, esperado) => expect(marcado(t, q)).toBe(esperado));

  it("juntas valem mais; senão, as mensagens que têm todas; e qualquer uma só para quem veio da busca", () => {
    const juntas = acharNaConversa(conversa("a ração do gato", "ração seca", "seca e fria"), "ração seca");
    expect([...juntas.em.keys()]).toEqual([1]);
    const todas = acharNaConversa(conversa("seca, essa ração", "ração", "seca"), "ração seca");
    expect([todas.total, [...todas.em.keys()]]).toEqual([2, [0]]);
    const espalhadas = conversa("ração", "seca");
    expect(acharNaConversa(espalhadas, "ração seca").total).toBe(0);
    expect(acharNaConversa(espalhadas, "ração seca", true).total).toBe(2);
  });

  it("numera na ordem da tela, com a caixa de código valendo uma, e diz onde está cada um", () => {
    const texto = "**casa** e casa\n\n```\ncasa casa\n```\n\n| casa |\n|---|\n| 1 |";
    const a = acharNaConversa([{ chave: 7, papel: "alice", texto }], "casa");
    expect(a.total).toBe(4);
    const m = a.em.get(7);
    expect(m?.altura[0]).toBe(0);
    expect(m?.altura).toEqual([...(m?.altura ?? [])].sort((x, y) => x - y));
    expect(m?.altura.at(-1)).toBeLessThan(1);
    const achas = JSON.stringify(marcarBlocos(ler(texto), m as NonNullable<typeof m>)).match(/"(?:n|acha)":\d/g);
    expect(achas).toEqual(['"n":0', '"n":1', '"acha":2', '"n":3']);
  });
});

describe("a lista", () => {
  it("grupos por dia e por mês, com o ano quando não é este; data ilegível não derruba", () => {
    const cs = [
      c("fixa", "2026-01-01T10:00:00-03:00", true),
      ...[
        "2026-12-28T09:00:00-03:00",
        "2026-12-27T23:59:00-03:00",
        "2026-12-22T09:00:00-03:00",
        "2026-12-21T09:00:00-03:00",
        "2025-12-31T09:00:00-03:00",
        "ontem",
      ].map((em, i) => c(String(i), em)),
    ];
    const { fixadas, grupos } = agruparConversas(cs, AGORA);
    expect(fixadas.map((x) => x.id)).toEqual(["fixa"]);
    expect(grupos.map((g) => g.nome)).toEqual([
      "Hoje",
      "Ontem",
      "Esta semana",
      "Dezembro",
      "Dezembro de 2025",
      "Mais antigas",
    ]);
  });

  it.each([
    ["2026-12-28T00:10:00-03:00", "hoje", "hoje"],
    ["2026-12-27T00:10:00-03:00", "ontem", "ontem"],
    ["2026-12-23T09:00:00-03:00", "quarta", "qua"],
    ["2026-11-02T09:00:00-03:00", "2 de novembro", "2/11"],
    ["2025-12-12T09:00:00-03:00", "12 de dezembro de 2025", "12/12/2025"],
    ["", "", ""],
  ])("%s", (em, longa, curta) => {
    expect(dataDaConversa(em, AGORA)).toBe(longa);
    expect(dataCurta(em, AGORA)).toBe(curta);
  });

  it("fixar vai para o fim ou para o lugar pedido, e tirar devolve ao dia dela", () => {
    const cs = [c("a", "2026-01-01", true), c("b", "2026-01-02", true), c("d", "2026-12-20"), c("e", "2026-01-01")];
    const ids = (x: Conversa[]) => x.map((y) => y.id).join("");
    expect(ids(comFixada(cs, "e", true))).toBe("abed");
    expect(ids(comFixada(cs, "e", true, 0))).toBe("eabd");
    expect(ids(comFixada(cs, "b", false))).toBe("adbe");
    expect(comFixada(cs, "outra", true)).toBe(cs);
  });

  it("sem o PC, procura só no nome; e as últimas contam também as que ele só abriu", () => {
    const cs = [
      { ...c("1", "2026-12-20"), titulo: "Pintura da sala" },
      { ...c("2", "2026-12-01"), titulo: "Sala nova" },
    ];
    expect(procurarPeloNome(cs, "sala pint").map((x) => x.id)).toEqual(["1"]);
    expect(procurarPeloNome(cs, " ")).toEqual([]);
    expect(ultimasAbertas(cs, { 2: "2026-12-25" }).map((x) => x.id)).toEqual(["2", "1"]);
  });
});
