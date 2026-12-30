import {
  agrupar,
  impedimento,
  lerDiaDoCampo,
  lerHoraDoCampo,
  metaDaFerramenta,
  mostrarDia,
  type Pedido,
  pedacosDoResumo,
  propostaDela,
  rotuloDoPedido,
} from "../../src/nucleo";
import { pedidoFerramenta, pedidosDeFerramenta, pedidosFeitos } from "../ferramentasFalso";

describe("ferramentas no núcleo do cliente", () => {
  it("separa forte e riscado, e o resto fica como texto", () => {
    expect(pedacosDoResumo("de ~~9:00~~ para **11:00**. <b>oi</b>")).toEqual([
      { texto: "de ", jeito: "" },
      { texto: "9:00", jeito: "riscado" },
      { texto: " para ", jeito: "" },
      { texto: "11:00", jeito: "forte" },
      { texto: ". <b>oi</b>", jeito: "" },
    ]);
  });

  it("lê o dia e a hora do jeito que ele escreve", () => {
    expect(mostrarDia("2027-01-05", true)).toBe("terça, 5/1");
    expect(mostrarDia("2027-01-04", false)).toBe("Segunda, 4 de janeiro");
    for (const t of ["5/1", "terça, 5/1", "5 de janeiro", "Terça, 5 de janeiro", "5/1/2027"])
      expect(lerDiaDoCampo(t, "2026-12-30")).toBe("2027-01-05");
    expect(lerDiaDoCampo("30/12", "2027-01-05")).toBe("2026-12-30");
    for (const t of ["31/2", "amanhã", "", "5/13"]) expect(lerDiaDoCampo(t, "2027-01-05")).toBeNull();
    expect(["9", "9h", "9:30", "9h30", "09:30", "0930"].map(lerHoraDoCampo)).toEqual([
      "09:00",
      "09:00",
      "09:30",
      "09:30",
      "09:30",
      "09:30",
    ]);
    for (const t of ["25:00", "9:75", "cedo", ""]) expect(lerHoraDoCampo(t)).toBeNull();
  });

  it("diz o que a Alice tinha proposto no campo que ele mudou", () => {
    const campos = pedidosDeFerramenta()[1].dados?.campos as Parameters<typeof propostaDela>[0];
    expect(propostaDela(campos, ["ate"])).toEqual({ texto: "das 10:00 às ", valor: "11:00" });
    expect(propostaDela(campos, ["das"])).toEqual({ texto: "das ", valor: "10:00 às 11:00" });
    expect(propostaDela(campos, [])).toBeNull();
  });

  it("a etiqueta leva o conector, e a linha diz como foi", () => {
    const [anda, thor, , dentista, recibos] = pedidosFeitos();
    expect(rotuloDoPedido(thor)).toBe("Google Agenda");
    expect(metaDaFerramenta(thor)).toBe("Mudar um evento · feito às 10:13");
    expect(metaDaFerramenta(dentista)).toBe("Criar um evento · não deu certo às 21:15");
    expect(metaDaFerramenta(recibos)).toBe("Renomear 6 recibos · desfeito às 18:40");
    // o que ainda anda vem no alto, em "Agora"
    expect(agrupar([thor, anda] as Pedido[], "data")[0]).toMatchObject({ titulo: "Agora", itens: [anda] });
  });

  it("não deixa aprovar com o conector fora, e diz por quê", () => {
    const p = (situacao: Pedido["situacao"]) =>
      pedidoFerramenta({
        id: "x",
        situacao,
        dados: { conector: "google-agenda", ferramenta: "Google Agenda", acao: "Mudar um evento" },
      });
    expect(impedimento(p("conectado"))).toBeNull();
    expect(impedimento(p("reconectar"))).toMatchObject({
      titulo: "A Google Agenda está desconectada.",
      href: "#/conectores/google-agenda",
    });
    expect(impedimento(p("desligado"))?.botao).toBe("Ligar de novo");
    expect(impedimento(p("sumiu"))?.botao).toBe("Abrir Conectores");
  });
});
