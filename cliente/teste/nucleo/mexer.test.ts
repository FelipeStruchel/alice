/** Os textos do Mexer no PC, iguais no PC e no celular. */

import { camposDoSim } from "../../src/comum/useMexer";
import {
  ateInteiro,
  desdeInteiro,
  deUltimaVez,
  linhaDoInteiro,
  nomeDoGrupo,
  type PcInteiro,
  perdiOContato,
  perguntaDaDigital,
  quantosArquivos,
  resumoDoPlano,
  tituloDoGrupo,
} from "../../src/nucleo";
import { em } from "../ferramentasFalso";
import { planoDoDesign, TELAS } from "../mexerFalso";

const inteiro = (o: Partial<PcInteiro>): PcInteiro => ({
  ligado: true,
  prazo: "dia",
  desde: em("10:40"),
  ate: em("11:40"),
  desligou_sozinho: null,
  ...o,
});

describe("Mexer no PC", () => {
  it("o plano diz quantos vão e para onde, sem os que ele desmarcou", () => {
    const p = planoDoDesign();
    const fora = new Set(p.grupos.flatMap((g) => g.itens.filter((i) => !i.vai).map((i) => i.id)));
    expect(resumoDoPlano(p.grupos, fora)).toBe("Mover 24 e mandar 13 para a Lixeira.");
    expect(perguntaDaDigital(p, fora)).toEqual({
      titulo: "Arrumar 37 arquivos no PC de casa?",
      texto: "Mover 24 e mandar 13 para a Lixeira.",
    });
    expect(p.grupos.map(nomeDoGrupo)).toEqual(["Notas fiscais", "Fotos da festa, pasta nova", "Lixeira"]);
    expect(tituloDoGrupo(p.grupos[1])[1]).toBe("21 fotos");
    expect(camposDoSim({ fora, escrever: "uma" })).toEqual({ fora: [...fora].join(","), escrever: "uma" });
    expect(camposDoSim({ fora: [] })).toBeUndefined();
  });
  it("diz até quando o PC inteiro fica ligado, e desde quando", () => {
    expect(ateInteiro(inteiro({ prazo: "hora" }))).toBe("até 11:40");
    expect(linhaDoInteiro(inteiro({}))).toBe("PC inteiro ligado até meia-noite");
    expect(linhaDoInteiro(inteiro({ prazo: "sempre", ate: null }))).toBe("PC inteiro ligado");
    expect(desdeInteiro(inteiro({}), new Date(em("12:00")), false)).toBe("Ligado às 10:40, no computador.");
  });
  it("conta de um jeito que cabe, e diz onde perdeu o contato", () => {
    expect([1, 1840, 214_000].map((n) => quantosArquivos(n))).toEqual([
      "1 arquivo",
      "1.840 arquivos",
      "214 mil arquivos",
    ]);
    expect(perdiOContato({ feitos: 14, de: 37 })).toMatch(/^\*\*Perdi o contato com o PC no arquivo 14 de 37\.\*\*/);
    expect(perdiOContato(null)).toMatch(/no meio\./);
    expect(deUltimaVez(em("9:20"), new Date(em("12:00")))).toBe("às 9:20 de hoje");
    expect(perguntaDaDigital(TELAS.comando).titulo).toBe("Rodar 3 comandos no PC de casa?");
  });
});
