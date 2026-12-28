import { describe, expect, it } from "vitest";
import { PADRAO, teclasDoAtalho, validar } from "../src/main/ajustes";
import { frase } from "../src/paginas/frases";

describe("ajustes do app", () => {
  it("só entra o que é conhecido, com o tipo certo", () => {
    const a = validar({
      ...PADRAO,
      mostrarConteudo: false,
      atalho: "Control+Alt+K",
      lixo: 1,
      fecharDeixaLigada: "sim",
    });
    expect(a.mostrarConteudo).toBe(false);
    expect(a.notificarLembretes).toBe(true);
    expect(validar({ ultimoAviso: 12 }).ultimoAviso).toBe(12);
    expect(validar({ ultimoAviso: "12" }).ultimoAviso).toBe(0);
    expect(a.atalho).toBe("Control+Alt+K");
    expect(a.fecharDeixaLigada).toBe(true);
    expect("lixo" in a).toBe(false);
    expect(validar({ atalho: "rm -rf /" }).atalho).toBe(PADRAO.atalho);
  });

  it("o atalho como as teclas desenhadas", () => {
    expect(teclasDoAtalho("Control+Alt+Space", "win32")).toEqual(["Ctrl", "Alt", "Espaço"]);
  });
});

describe("Alice desligada", () => {
  it("diz desde quando e por onde", () => {
    const agora = new Date("2026-12-20T09:00:00-03:00");
    expect(frase("2026-12-19T22:40:00-03:00", "bandeja", agora)).toBe("Desligada desde 22:40 de ontem, pela bandeja.");
    expect(frase("2026-12-20T08:10:00-03:00", "terminal", agora)).toBe("Desligada desde 08:10, pelo terminal.");
  });
});
