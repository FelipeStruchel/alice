/** Números como as pessoas escrevem ("R$ 1.240,00", "63%"), lidos para o app fazer as contas. */
export type Numero = { v: number; antes: string; depois: string; casas: number };

const FORMA = /^([+\-−–]?)\s*(R\$|US\$|€|£|\$)?\s*([+\-−–]?)\s*(\d[\d.,\s]*)\s*(%|[a-zà-ú°²³/]{1,12})?$/i;

/** `unidade` (a do gráfico) vale quando o valor vem só como número. */
export function lerNumero(x: unknown): Numero | null {
  if (typeof x === "number") return Number.isFinite(x) ? { v: x, antes: "", depois: "", casas: casasDe(x) } : null;
  if (typeof x !== "string") return null;
  const m = FORMA.exec(x.replace(/\u00a0/g, " ").trim());
  if (!m) return null;
  const s = m[4].replace(/\s/g, "");
  let inteiro = s;
  let casas = 0;
  const virgula = s.lastIndexOf(",");
  const ponto = s.lastIndexOf(".");
  if (virgula > ponto) {
    casas = s.length - virgula - 1;
    inteiro = s.slice(0, virgula).replace(/[.,]/g, "") + (casas ? `.${s.slice(virgula + 1)}` : "");
  } else if (ponto >= 0) {
    // "1.240" é mil duzentos e quarenta; "1.5" é um e meio
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) inteiro = s.replace(/\./g, "");
    else {
      casas = s.length - ponto - 1;
      inteiro = s.replace(/,/g, "");
    }
  }
  const v = Number(inteiro);
  if (!Number.isFinite(v)) return null;
  const menos = /[-−–]/.test(m[1] + m[3]);
  return { v: menos ? -v : v, antes: m[2] ?? "", depois: m[5] ?? "", casas };
}

const casasDe = (v: number) => {
  const c = (String(v).split(".")[1] ?? "").length;
  return Math.min(c, 2);
};

export function br(v: number, casas = 0): string {
  const [i, d] = Math.abs(v).toFixed(casas).split(".");
  const s = i.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const zero = Number(Math.abs(v).toFixed(casas)) === 0;
  return `${v < 0 && !zero ? "-" : ""}${s}${d ? `,${d}` : ""}`;
}

/** "R$ 1.240", "63%", "500 mega". Dinheiro com centavos sempre mostra duas casas. */
export function escrever(v: number, unidade = "", casas = 0): string {
  const antes = /^(R\$|US\$|€|£|\$)$/.test(unidade);
  const n = br(v, antes && casas > 0 ? 2 : casas);
  if (!unidade) return n;
  if (antes) return v < 0 && n.startsWith("-") ? `-${unidade} ${n.slice(1)}` : `${unidade} ${n}`;
  return unidade === "%" ? `${n}%` : `${n} ${unidade}`;
}
/** Com o sinal na frente, para diferença: "+ R$ 390". */
export const comSinal = (v: number, unidade = "", casas = 0) =>
  `${v < 0 ? "-" : "+"} ${escrever(Math.abs(v), unidade, casas)}`;

export const maisCasas = (vs: (number | null)[]) => Math.max(0, ...vs.map((v) => (v === null ? 0 : casasDe(v))));
