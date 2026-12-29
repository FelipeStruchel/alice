import { describe, expect, it } from "vitest";
import {
  type Bloco,
  blocosEmTexto,
  br,
  colorir,
  desenharColunas,
  desenharLinha,
  emTextos,
  escala,
  type Grafico,
  ler,
  lerNumero,
  lerPeca,
  limparDesenho,
  linksQueEnganam,
  nomeDaLinguagem,
  paginaDoDesenho,
  partesDe,
  pecaEmTabela,
  porLinha,
  respostaParaCopiar,
  soTexto,
} from "../../src/nucleo";

const t = (v: string) => ({ t: "texto", v });
const caixa = (tipo: string, d: unknown) => `\`\`\`${tipo}\n${typeof d === "string" ? d : JSON.stringify(d)}\n\`\`\``;
function peca(tipo: string, d: unknown, hoje?: Date) {
  const b = ler(caixa(tipo, d))[0] as Extract<Bloco, { t: "peca" }>;
  return lerPeca(b, hoje);
}
const boa = (tipo: string, d: unknown, hoje?: Date) => {
  const p = peca(tipo, d, hoje);
  if (!p.ok) throw new Error(p.porque);
  return p.peca;
};

describe("ler", () => {
  it("resposta antiga, sem formatação, continua igual, com as quebras de linha", () => {
    expect(ler("Oi, tudo bem?\nAmanhã às 9h.\n\nAté.")).toEqual([
      { t: "p", c: [t("Oi, tudo bem?"), { t: "quebra" }, t("Amanhã às 9h.")] },
      { t: "p", c: [t("Até.")] },
    ]);
  });

  it("negrito, itálico, código e memória, um dentro do outro", () => {
    expect(ler("O [[almoço é **quinta**]], *mesmo* em `a*b*c`.")).toEqual([
      {
        t: "p",
        c: [
          t("O "),
          { t: "mem", c: [t("almoço é "), { t: "forte", c: [t("quinta")] }] },
          t(", "),
          { t: "italico", c: [t("mesmo")] },
          t(" em "),
          { t: "cod", v: "a*b*c" },
          t("."),
        ],
      },
    ]);
    expect(ler("**a [[b]] c**")[0]).toEqual({
      t: "p",
      c: [{ t: "forte", c: [t("a "), { t: "mem", c: [t("b")] }, t(" c")] }],
    });
  });

  it("conta, nome_de_arquivo e asterisco solto não viram formatação", () => {
    expect(ler("2 * 3 * 4 e meu_arquivo_novo e 5*")).toEqual([{ t: "p", c: [t("2 * 3 * 4 e meu_arquivo_novo e 5*")] }]);
  });

  it("marca de memória que atravessa itens vale em cada um", () => {
    const [l] = ler("- [[bolo\n- balões]]\n- vela");
    expect(l.t === "lista" && l.itens.map((i) => i.c)).toEqual([
      [{ t: "mem", c: [t("bolo")] }],
      [{ t: "mem", c: [t("balões")] }],
      [t("vela")],
    ]);
  });

  it("listas dentro de listas, numeradas e do que falta", () => {
    const [a, b, c] = ler(
      "- Salgados\n  - 100 coxinhas\n  - 100 bolinhas\n- Balões\n\n3. Ligue\n4. Espere\n\n- [x] Bolo\n- [ ] Vela",
    );
    expect(a).toMatchObject({ t: "lista", ordenada: false, itens: [{ blocos: [{ t: "lista" }] }, { blocos: [] }] });
    expect(b).toMatchObject({ t: "lista", ordenada: true, inicio: 3 });
    expect(c.t === "lista" && c.itens.map((i) => i.feito)).toEqual([true, false]);
  });

  it("título, citação e traço", () => {
    expect(ler("# Viagem\n## O que levar\n---\n> palavra\n> dela")).toEqual([
      { t: "titulo", n: 1, c: [t("Viagem")] },
      { t: "titulo", n: 2, c: [t("O que levar")] },
      { t: "citacao", blocos: [{ t: "p", c: [t("palavra"), { t: "quebra" }, t("dela")] }] },
    ]);
  });

  it("caixa de código com linguagem, com nome de arquivo e sem fechar", () => {
    expect(ler("```python\nx = [[1]]\n```")).toEqual([
      { t: "codigo", lang: "python", nome: "", codigo: "x = [[1]]", fechado: true },
    ]);
    expect(ler("```html convite.html\n<p>\n```")[0]).toMatchObject({ lang: "html", nome: "convite.html" });
    expect(ler("```convite.css\n.a{}")[0]).toMatchObject({ lang: "css", nome: "convite.css", fechado: false });
  });

  it("link mostra o site, e o que diz um site e abre outro fica marcado", () => {
    const ps = ler(
      "Veja o [calendário](https://www.gov.br/vacinas). Entre em [meubanco.com.br](https://ganhe-ja.example/x).",
    );
    const c = (ps[0] as Extract<Bloco, { t: "p" }>).c;
    expect(c[1]).toMatchObject({ t: "link", site: "gov.br", href: "https://www.gov.br/vacinas" });
    expect(linksQueEnganam(c)).toEqual([{ diz: "meubanco.com.br", site: "ganhe-ja.example" }]);
    const outro = ler("[banco.com.br](https://banco.com.br@mau.example/a) [banco.com.br](https://app.banco.com.br)");
    expect(linksQueEnganam((outro[0] as Extract<Bloco, { t: "p" }>).c)).toEqual([
      { diz: "banco.com.br", site: "mau.example" },
    ]);
  });

  it("endereço que não é de site nunca vira link, e foto de site vira link", () => {
    expect(ler("[oi](javascript:alert(1)) [b](file:///etc)")).toEqual([{ t: "p", c: [t("oi b")] }]);
    expect(ler("![coleira](https://loja.example/a.png)")[0]).toMatchObject({
      c: [{ t: "link", site: "loja.example" }],
    });
  });

  it("tabela com o total feito pelo app, e não pelo modelo", () => {
    const [b] = ler(
      "| Gasto | Nov | Dez |\n|---|---:|---:|\n| Luz | R$ 168,40 | R$ 212,10 |\n| Água | R$ 41,70 | R$ 42,00 |\n| Total | R$ 1 | = |",
    );
    if (b.t !== "tabela") throw new Error(b.t);
    expect(b.tabela.numeros).toEqual([false, true, true]);
    expect(emTextos(b.tabela).at(-1)).toEqual(["Total", "R$ 210,10", "R$ 254,10"]);
  });

  it("falta um valor: o total diz não sei; data não é número", () => {
    const [b] = ler("| A | V | Dia |\n|-|-|-|\n| x | 10 | 10/01/2026 |\n| y | não sei | 11/01/2026 |\n| Total | = | |");
    if (b.t !== "tabela") throw new Error(b.t);
    expect(b.tabela.numeros).toEqual([false, true, false]);
    expect(emTextos(b.tabela).at(-1)).toEqual(["Total", "não sei", ""]);
  });
});

describe("texto chegando", () => {
  const RESPOSTA = `Dezembro fechou em **R$ 1.240**, o *mês* mais [[caro do **ano**]].

## O que pesou

1. **Mercado:** passou para \`780\`.
2. Luz
   - veja o [site](https://gov.br/x)

- [ ] pagar
- [x] ler

| Gasto | Dez |
|---|---:|
| Luz | R$ 212 |
| Total | = |

\`\`\`python
print("oi")
\`\`\`

> fim

${caixa("grafico", { titulo: "Gastos", tipo: "colunas", rotulos: ["a", "b"], valores: [1, 2] })}

Pronto.`;

  it("em nenhum corte aparece asterisco, crase, barra ou colchete solto", () => {
    for (let n = 1; n <= RESPOSTA.length; n++) {
      const visto = JSON.stringify(ler(RESPOSTA.slice(0, n), true), (k, v) =>
        k === "bruto" || k === "href" ? undefined : v,
      );
      const texto = visto.replace(/"[a-z]+":|[{}[\],"]/gi, " ");
      expect(texto, `corte em ${n}: ${RESPOSTA.slice(Math.max(0, n - 20), n)}`).not.toMatch(/[*`|#>]|\[\[|\]\]|\]\(/);
    }
    expect(ler(RESPOSTA, true)).toEqual(ler(RESPOSTA));
  });

  it("a palavra já nasce em negrito, e as linhas da tabela entram inteiras", () => {
    expect(ler("Fechou em **R$ 1.2", true)[0]).toMatchObject({ c: [{}, { t: "forte", c: [t("R$ 1.2")] }] });
    const [b] = ler("| A | B |\n|---|---|\n| x | 1 |\n| y |", true);
    expect(b.t === "tabela" && b.tabela.linhas.length).toBe(1);
    expect(b.t === "tabela" && b.fechado).toBe(false);
  });

  it("o cartão a caminho já mostra o título", () => {
    expect(ler('```grafico\n{"titulo":"Gastos da casa","tipo":"col', true)[0]).toMatchObject({
      t: "peca",
      titulo: "Gastos da casa",
      fechado: false,
    });
  });
});

describe("números", () => {
  it.each([
    ["R$ 1.240,50", 1240.5],
    ["1.240", 1240],
    ["1.5", 1.5],
    ["- R$ 390", -390],
    ["63%", 63],
    [212.1, 212.1],
  ])("%s", (x, v) => expect(lerNumero(x)?.v).toBe(v));
  it.each(["10/01/2026", "grátis", "", "3 a 5"])("%s não é número", (x) => expect(lerNumero(x)).toBeNull());
  it("escreve como no Brasil", () =>
    expect([br(1240), br(-0.4), br(1234567.891, 2)]).toEqual(["1.240", "0", "1.234.567,89"]));
});

describe("peças", () => {
  it("cartão: soma, diferença e meta são contas do app", () => {
    const p = boa("cartao", {
      titulo: "Dezembro",
      unidade: "R$",
      numeros: [
        { rotulo: "Total", soma: [780, 212, 248] },
        { rotulo: "Contra novembro", diferenca: [850, 1240], nota: "novembro foi R$ 850" },
      ],
      meta: { tem: 1900, alvo: 3000, por_mes: 190 },
      barras: [
        ["Luz", 212],
        ["Mercado", 780],
      ],
    });
    if (p.tipo !== "cartao") throw new Error(p.tipo);
    expect(p.numeros.map((n) => n.valor)).toEqual(["R$ 1.240", "+ R$ 390"]);
    expect(p.meta).toMatchObject({ tem: "R$ 1.900", alvo: "de R$ 3.000" });
    expect(blocosEmTexto([{ t: "p", c: p.meta?.frase ?? [] }])).toBe(
      "Faltam R$ 1.100. Guardando R$ 190 por mês, dá em 6 meses.",
    );
    expect(p.barras.map((b) => b.texto)).toEqual(["R$ 780", "R$ 212"]);
  });

  it("gráfico: média, frase para leitor de tela e tabela com o mês inteiro", () => {
    const p = boa("grafico", {
      tipo: "colunas",
      titulo: "Gastos",
      unidade: "R$",
      rotulos: ["out", "nov", "dez"],
      valores: [690, null, 1240],
      destaque: "dez",
      media: true,
    }) as Grafico;
    expect(p.media).toBe(965);
    expect(p.frase).toBe("Gastos. Dezembro foi o maior, R$ 1.240. Sem dado: Novembro. A média foi R$ 965.");
    expect(emTextos(pecaEmTabela(p))).toEqual([
      ["Mês", "Valor"],
      ["Outubro", "R$ 690"],
      ["Novembro", "não sei"],
      ["Dezembro", "R$ 1.240"],
    ]);
  });

  it("dados quebrados viram tabela, com o aviso", () => {
    const torto = peca("grafico", { tipo: "colunas", rotulos: ["nov", "dez"], valores: ["R$ 168,40", "muito"] });
    expect(torto).toMatchObject({ ok: false, porque: "Não consegui montar o gráfico, então mandei os números." });
    expect(!torto.ok && torto.tabela && emTextos(torto.tabela)).toEqual([
      ["Mês", "Valor"],
      ["Novembro", "R$ 168,40"],
      ["Dezembro", "muito"],
    ]);
    const cortado = peca("grafico", '{"titulo":"x","rotulos":["nov","dez"],"valores":[168.4,212');
    expect(!cortado.ok && cortado.tabela && emTextos(cortado.tabela)).toEqual([
      ["Mês", "Valor"],
      ["Novembro", "168,4"],
      ["Dezembro", "212"],
    ]);
  });

  it("vírgula sobrando no JSON não derruba o gráfico", () => {
    expect(peca("grafico", '{"tipo":"barras","rotulos":["a","b"],"valores":[1,2,],}').ok).toBe(true);
  });

  it("lado a lado: escolha, sim e não; quatro opções viram tabela sem aviso", () => {
    const p = boa("comparacao", {
      opcoes: [{ nome: "A" }, { nome: "B", sub: "x" }],
      linhas: [["Roteador", true, "não"]],
      escolha: "b",
    });
    expect(p).toMatchObject({ tipo: "lado", escolha: 1, linhas: [{ valores: [true, false] }] });
    const quatro = peca("comparacao", { opcoes: ["A", "B", "C", "D"], linhas: [["Preço", 1, 2, 3, 4]] });
    expect(!quatro.ok && [quatro.porque, quatro.tabela?.linhas.length]).toEqual(["", 4]);
  });

  it("linha do tempo: o app sabe o que já passou", () => {
    const p = boa(
      "linha-do-tempo",
      {
        datas: [
          { quando: "2026-01-10", titulo: "V10" },
          { quando: "hoje", titulo: "Tudo em dia" },
          { quando: "2027-01-10", titulo: "Vence" },
          { quando: "fim de jan", titulo: "Pintura", incerto: true },
        ],
      },
      new Date(2026, 11, 28),
    );
    expect(p.tipo === "tempo" && p.datas.map((d) => [d.quando, d.estado])).toEqual([
      ["10 jan 2026", "feito"],
      ["hoje", "hoje"],
      ["10 jan 2027", "futuro"],
      ["fim de jan", "incerto"],
    ]);
  });
});

describe("gráficos", () => {
  it("régua redonda, sempre com o zero", () => {
    expect(escala([610, 1240], 3)).toEqual({ base: 0, topo: 1500, passo: 500 });
    expect(escala([139, 212], 4)).toEqual({ base: 0, topo: 240, passo: 60 });
    expect(escala([-5, 12], 3)).toMatchObject({ base: -6, topo: 12, passo: 6 });
  });
  it("mês sem dado fica vazio, e não em zero", () => {
    const g = boa("grafico", { tipo: "colunas", rotulos: ["set", "out"], valores: [42, null] }) as Grafico;
    const d = desenharColunas(g, { w: 598, h: 200 });
    expect(d.formas.filter((f) => f.k === "caminho" && f.cor)).toHaveLength(1);
    expect(d.formas).toContainEqual(expect.objectContaining({ k: "texto", v: "sem dado" }));
  });
  it("linha: o último valor vem escrito; duas linhas levam o nome na ponta", () => {
    const dois = boa("grafico", {
      tipo: "linha",
      rotulos: ["a", "b"],
      series: [
        { nome: "Luz", valores: [1, 2] },
        { nome: "Água", valores: [1, 1] },
      ],
    }) as Grafico;
    const nomes = desenharLinha(dois, { w: 598, h: 200 }).formas.flatMap((f) => (f.k === "texto" ? [f.v] : []));
    expect(nomes).toEqual(expect.arrayContaining(["Luz", "Água"]));
  });
  it("partes: porcentagem feita aqui, o resto por último", () => {
    const g = boa("grafico", {
      tipo: "partes",
      rotulos: ["O resto", "Luz", "Mercado"],
      valores: [128, 212, 780],
    }) as Grafico;
    expect(partesDe(g).map((p) => [p.nome, Math.round(p.parte * 100)])).toEqual([
      ["Mercado", 70],
      ["Luz", 19],
      ["O resto", 11],
    ]);
  });
});

describe("código", () => {
  it("colorir não muda uma letra, e separa por linha", () => {
    const c = 'for i in range(3):\n    print("Oi,", i)  # fim';
    for (const l of ["python", "js", "sh", "json", "html", "css", "md", "sql", "yaml", ""])
      expect(
        colorir(c, l)
          .map((p) => p.v)
          .join(""),
      ).toBe(c);
    expect(porLinha(colorir(c, "python")).map((l) => l.map((p) => p.v).join(""))).toEqual(c.split("\n"));
    expect(colorir(c, "python")[0]).toEqual({ t: "k", v: "for" });
  });
  it("nomes que a pessoa lê", () =>
    expect([nomeDaLinguagem("bash"), nomeDaLinguagem("text"), nomeDaLinguagem("py")]).toEqual([
      "Terminal",
      "",
      "Python",
    ]));
});

describe("copiar", () => {
  it("leva a formatação e a tabela, sem o amarelo", () => {
    const { html, texto } = respostaParaCopiar("Vence [[**amanhã**]], <já>.\n\n| A | B |\n|-|-|\n| x | 1 |");
    expect(html).toBe(
      '<p>Vence <strong>amanhã</strong>, &lt;já&gt;.</p><table><thead><tr><th>A</th><th style="text-align:right">B</th></tr></thead><tbody><tr><td>x</td><td style="text-align:right">1</td></tr></tbody></table>',
    );
    expect(texto).toBe("Vence amanhã, <já>.\n\nA\tB\nx\t1");
  });
  it("título e prévia ficam sem sinal nenhum", () => {
    expect(soTexto("o `config.json` é o **arquivo** certo?")).toBe("o config.json é o arquivo certo?");
    expect(soTexto(`- [[bolo]]\n- vela\n${caixa("grafico", { titulo: "Gastos" })}`)).toBe("bolo, vela Gastos");
  });
});

describe("desenho livre", () => {
  it("tira programa, internet e quem tenta sair", () => {
    const d = limparDesenho(
      `<div onclick="x()" style="background:url(https://a.example/x.png)"><script>roubar()</script><style>@import url(https://b.example);.a{color:red}</style><a href="https://c.example">oi</a><img src="https://d.example/f.png" width="50" height="40"><iframe src="//e.example"></iframe><img src="data:image/png;base64,AAAA"></div>`,
    );
    expect(d?.fotosFora).toBe(1);
    expect(d?.codigo).not.toMatch(/https?:|script|onclick|iframe|@import/i);
    expect(d?.codigo).toContain("data:image/png");
    expect(d?.codigo).toContain("dashed");
  });
  it("svg sem fim ou texto solto não é desenho", () => {
    expect(limparDesenho("<svg><rect")).toBeNull();
    expect(limparDesenho("olá")).toBeNull();
  });
  it("a página do celular não deixa carregar nada", () => {
    const d = limparDesenho('<svg viewBox="0 0 1 1"></svg>');
    expect(d && paginaDoDesenho(d, 640)).toContain("default-src 'none'");
  });
});
