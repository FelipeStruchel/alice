// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { formatada } from "../src/paginas/formatada";

const cerca = "```";
const na = (texto: string, chegando = false) => {
  document.body.innerHTML = formatada(texto, chegando);
  return document.body;
};
const LUZ = `${cerca}grafico\n${JSON.stringify({
  tipo: "linha",
  titulo: "Luz em 2026",
  unidade: "R$",
  rotulos: ["out", "nov", "dez"],
  valores: [160, 168, 212],
})}\n${cerca}`;

describe("resposta formatada em Perguntar à Alice (quadro 20 de 28/12)", () => {
  it("negrito, lista, código e tabela, sem os sinais", () => {
    const b = na(
      `**R$ 212,10**, [[R$ 43,70 a mais]].\n\n- um\n- [x] dois\n\n${cerca}bash\nls -la\n${cerca}\n\n| A | B |\n|---|---|\n| luz | R$ 2 |`,
    );
    expect(b.querySelector("p.texto strong")?.textContent).toBe("R$ 212,10");
    expect(b.querySelector("p.texto")?.textContent).toBe("R$ 212,10, R$ 43,70 a mais.");
    expect(b.querySelectorAll("li")).toHaveLength(2);
    expect(b.querySelector("li.feito")?.textContent).toBe("Feito: dois");
    expect(b.querySelector("pre")?.textContent).toBe("ls -la");
    expect(b.querySelector("td.n")?.textContent).toBe("R$ 2");
  });

  it("o que ela ou uma página escreveu nunca vira HTML, nem estilo, que a página não aceita", () => {
    const mau = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
    const b = na(
      `${mau} **${mau}** [oi](javascript:alert(1)) \`${mau}\`\n\n# ${mau}\n\n${cerca}html\n${mau}\n${cerca}\n\n${cerca}cartao\n${JSON.stringify(
        { titulo: mau, numeros: [{ rotulo: mau, valor: mau }], dados: [{ icone: "data", texto: mau }] },
      )}\n${cerca}\n\n${cerca}grafico\n${JSON.stringify({ tipo: "barras", titulo: mau, rotulos: [mau, "b"], valores: [1, 2] })}\n${cerca}`,
    );
    expect(b.querySelector("img, script, [onerror], [style], a[href^=javascript]")).toBeNull();
    expect(b.textContent).toContain("alert(1)");
  });

  it("gráfico menor, com a frase para quem ouve, e o desenho fica para a janela", () => {
    const b = na(`Subiu.\n\n${LUZ}\n\n${cerca}desenho titulo="A sala"\n<b>oi</b>\n${cerca}`);
    const g = b.querySelector("svg.graf");
    expect(g?.getAttribute("viewBox")).toBe("0 0 556 140");
    expect(g?.getAttribute("aria-label")).toMatch(/dez/i);
    expect(b.textContent).toMatch(/desenho.*abre na janela/i);
    expect(b.querySelector("b")).toBeNull();
  });

  it("chegando, o que está pela metade espera", () => {
    expect(na(LUZ.slice(0, 60), true).textContent).toBe("Montando o gráfico");
    expect(na("Foi **R$ 2", true).textContent).not.toContain("**");
  });
});
