/** A geometria dos gráficos: a mesma lista de formas vira <path> no PC e <Path> no celular. */

import { br, escrever } from "./numeros";
import { type Grafico, valorDe } from "./pecas";

export type Forma =
  | { k: "caminho"; d: string; cor?: string; traco?: string; grossura?: number; tracejado?: string; opaco?: number }
  | { k: "bola"; x: number; y: number; r: number; cor: string }
  | {
      k: "texto";
      x: number;
      y: number;
      v: string;
      t: number;
      peso: 400 | 500 | 600;
      cor: string;
      lado: "start" | "middle" | "end";
    };

export type Desenhado = {
  w: number;
  h: number;
  formas: Forma[];
  /** o meio de cada posição, para o mouse, o dedo e as setas */
  xs: number[];
  /** altura do ponto mais alto de cada posição */
  ys: number[];
  passo: number;
};

/** Conferidas para daltonismo e contraste no branco. */
export const CORES_DAS_SERIES = ["#3438D1", "#D9772B", "#1E9E8A"];
export const COR_FRACA = "#A9ADE8";
/** Comparando anos em colunas, o mais novo (o último) fica com a cor forte. */
export const corDaSerie = (g: Pick<Grafico, "tipo" | "series">, j: number) =>
  CORES_DAS_SERIES[g.tipo === "colunas" ? g.series.length - 1 - j : j];
export const CORES_DAS_PARTES = [
  { fundo: "#3438D1", letra: "#fff" },
  { fundo: "#6A6EE3", letra: "#fff" },
  { fundo: "#A9ADE8", letra: "#1B1F3B" },
  { fundo: "#C3C6F0", letra: "#1B1F3B" },
  { fundo: "#DCDDEA", letra: "#1B1F3B" },
];
/** Com 4 partes ou menos, a escala aprovada. A última é sempre a cinza. */
export function corDaParte(i: number, n: number) {
  if (i === n - 1 && n > 2) return CORES_DAS_PARTES[4];
  return CORES_DAS_PARTES[n <= 4 && i === 2 ? 3 : i];
}

const APOIO = "#565B7D";
const TINTA = "#1B1F3B";
const f1 = (n: number) => n.toFixed(1);

/** Topo redondo e poucas linhas de régua. */
export function escala(vs: number[], linhas: number): { base: number; topo: number; passo: number } {
  const max = Math.max(0, ...vs);
  const min = Math.min(0, ...vs);
  const cru = (max - min || 1) / linhas;
  const pot = 10 ** Math.floor(Math.log10(cru));
  const passo = ([1, 2, 3, 4, 5, 6, 8, 10].find((m) => m * pot >= cru - 1e-9) ?? 10) * pot;
  return {
    base: -Math.ceil(-min / passo - 1e-9) * passo || 0,
    topo: Math.ceil(max / passo - 1e-9) * passo || passo,
    passo,
  };
}

const casasDoPasso = (p: number) => (p >= 1 ? 0 : p >= 0.1 ? 1 : 2);

type Opcoes = { w: number; h: number; cel?: boolean };

const texto = (
  x: number,
  y: number,
  v: string,
  t: number,
  peso: 400 | 500 | 600,
  cor: string,
  lado: "start" | "middle" | "end",
): Forma => ({ k: "texto", x, y, v, t, peso, cor, lado });

/** Rótulos do eixo: uma letra por mês no celular; se não couber, só alguns. */
export function rotulosDoEixo(rot: string[], banda: number, cel: boolean): string[] {
  const largo = (s: string) => s.length * 7;
  if (rot.every((r) => largo(r) <= banda - 2)) return rot;
  if (cel && rot.length === 12 && rot.every((r) => r.length === 3)) return rot.map((r) => r[0].toUpperCase());
  const cabe = Math.max(1, Math.ceil(Math.max(...rot.map(largo)) / Math.max(banda, 1)));
  const curto = rot.map((r) => (largo(r) > 90 ? `${r.slice(0, 11)}…` : r));
  return curto.map((r, i) => (i % cabe === 0 ? r : ""));
}

export function desenharColunas(g: Grafico, { w, h, cel = false }: Opcoes, ativo: number | null = null): Desenhado {
  const vs = g.series.flatMap((s) => s.valores.filter((v) => v !== null));
  const { base, topo, passo } = escala(vs, h < 150 ? 2 : 3);
  const eixo = (v: number) => br(v, casasDoPasso(passo));
  const L = Math.max(cel ? 40 : 52, 14 + 7 * Math.max(eixo(topo).length, eixo(base).length));
  const [B, T] = [26, 22];
  const [pw, ph] = [w - L, h - B - T];
  const n = g.rotulos.length;
  const banda = pw / n;
  const k = g.series.length;
  const bw = Math.max(2, Math.min(24, (banda - (cel ? 6 : 12)) / k - (k > 1 ? 2 : 0)));
  const y = (v: number) => T + ph * (1 - (v - base) / (topo - base));
  const formas: Forma[] = [];
  for (let t = base; t <= topo + passo / 1e6; t += passo) {
    formas.push({
      k: "caminho",
      d: `M${L} ${f1(y(t))}H${w}`,
      traco: Math.abs(t) < passo / 1e6 ? "#A5A9C6" : "#E6E7F1",
      grossura: 1,
    });
    formas.push(texto(L - 8, y(t) + 4, eixo(t), 12, 400, APOIO, "end"));
  }
  const rot = rotulosDoEixo(g.rotulos, banda, cel);
  const destaque = ativo ?? (k === 1 ? g.destaque : null);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    const cx = L + banda * (i + 0.5);
    xs.push(cx);
    const total = k * bw + (k - 1) * 2;
    let alto = y(0);
    let algum = false;
    g.series.forEach((s, j) => {
      const v = s.valores[i];
      if (v === null) return;
      algum = true;
      const x = cx - total / 2 + j * (bw + 2);
      const [de, ate] = [y(0), y(v)];
      alto = Math.min(alto, ate);
      const alt = Math.abs(de - ate);
      const r = Math.min(4, alt, bw / 2);
      const s1 = v < 0 ? -1 : 1;
      const cor =
        g.estimativa.includes(i) ||
        (destaque !== null && i !== destaque && (k === 1 || ativo !== null) && !g.estimativa.length)
          ? k > 1 && ativo !== null
            ? corDaSerie(g, j)
            : COR_FRACA
          : corDaSerie(g, j);
      formas.push({
        k: "caminho",
        d: `M${f1(x)} ${f1(de)}V${f1(ate + s1 * r)}q0 ${f1(-s1 * r)} ${f1(r)} ${f1(-s1 * r)}H${f1(x + bw - r)}q${f1(r)} 0 ${f1(r)} ${f1(s1 * r)}V${f1(de)}z`,
        cor,
        opaco: k > 1 && ativo !== null && i !== ativo ? 0.45 : undefined,
      });
    });
    ys.push(alto);
    if (!algum) formas.push(texto(cx, y(0) - 8, banda > 50 ? "sem dado" : "?", 12, 400, APOIO, "middle"));
    if (rot[i]) {
      const forte = i === destaque;
      formas.push(texto(cx, h - 7, rot[i], cel ? 12 : 13, forte ? 600 : 400, forte ? TINTA : APOIO, "middle"));
    }
  }
  if (g.media !== null) {
    formas.push({ k: "caminho", d: `M${L} ${f1(y(g.media))}H${w}`, traco: APOIO, grossura: 1.5, tracejado: "6 4" });
    if (!cel)
      formas.push(
        texto(L + 4, y(g.media) - 7, `média ${escrever(Math.round(g.media), g.unidade)}`, 12, 500, "#3A3F63", "start"),
      );
  }
  if (k === 1 && g.destaque !== null && ativo === null && g.series[0].valores[g.destaque] !== null) {
    const v = valorDe(g, g.series[0].valores[g.destaque]);
    const x = xs[g.destaque];
    const meia = v.length * 3.7;
    const lado = x + meia > w ? "end" : "middle";
    formas.push(texto(lado === "end" ? w : x, ys[g.destaque] - 8, v, 13, 600, TINTA, lado));
  }
  return { w, h, formas, xs, ys, passo: banda };
}

export function desenharLinha(g: Grafico, { w, h, cel = false }: Opcoes, ativo: number | null = null): Desenhado {
  const vs = g.series.flatMap((s) => s.valores.filter((v) => v !== null));
  const { base, topo, passo } = escala(vs, h < 150 ? 2 : cel ? 3 : 4);
  const eixo = (v: number) => br(v, casasDoPasso(passo));
  const n = g.rotulos.length;
  const umaSo = g.series.length === 1;
  const ponta = g.series.map((s) => (umaSo ? valorDe(g, ultimo(s.valores)?.v ?? null) : s.nome));
  const L = Math.max(cel ? 34 : 44, 14 + 7 * Math.max(eixo(topo).length, eixo(base).length));
  const R = Math.max(cel ? 52 : 64, 16 + 7.4 * Math.max(...ponta.map((p) => p.length)));
  const [B, T] = [26, 16];
  const [pw, ph] = [w - L - R, h - B - T];
  const xDe = (i: number) => L + (pw * i) / (n - 1);
  const y = (v: number) => T + ph * (1 - (v - base) / (topo - base));
  const formas: Forma[] = [];
  for (let t = base; t <= topo + passo / 1e6; t += passo) {
    formas.push({
      k: "caminho",
      d: `M${L} ${f1(y(t))}H${f1(L + pw)}`,
      traco: Math.abs(t) < passo / 1e6 ? "#A5A9C6" : "#E6E7F1",
      grossura: 1,
    });
    formas.push(texto(L - 8, y(t) + 4, eixo(t), 12, 400, APOIO, "end"));
  }
  const banda = pw / (n - 1);
  const rot = eixoDaLinha(g.rotulos, banda);
  rot.forEach((r, i) => {
    if (r) formas.push(texto(xDe(i), h - 7, r, cel ? 12 : 13, 400, APOIO, "middle"));
  });
  if (ativo !== null)
    formas.push({ k: "caminho", d: `M${f1(xDe(ativo))} ${T}V${h - B}`, traco: "#8E92B8", grossura: 1 });
  const fins: number[] = [];
  g.series.forEach((s, j) => {
    const cor = corDaSerie(g, j);
    const trechos: [number, number][][] = [[]];
    s.valores.forEach((v, i) => {
      if (v === null) trechos.push([]);
      else trechos[trechos.length - 1].push([xDe(i), y(v)]);
    });
    for (const t of trechos.filter((x) => x.length)) {
      const d = `M${t.map(([a, b]) => `${f1(a)} ${f1(b)}`).join(" L")}`;
      if (umaSo && t.length > 1)
        formas.push({
          k: "caminho",
          d: `${d} L${f1(t[t.length - 1][0])} ${f1(y(base))} L${f1(t[0][0])} ${f1(y(base))}z`,
          cor,
          opaco: 0.1,
        });
      if (t.length > 1) formas.push({ k: "caminho", d, traco: cor, grossura: 2 });
      else formas.push({ k: "bola", x: t[0][0], y: t[0][1], r: 4, cor });
    }
    const u = ultimo(s.valores);
    if (!u) return;
    formas.push({ k: "bola", x: xDe(u.i), y: y(u.v), r: 5, cor });
    if (ativo !== null && s.valores[ativo] !== null)
      formas.push({ k: "bola", x: xDe(ativo), y: y(s.valores[ativo] ?? 0), r: 5, cor });
    let ty = y(u.v) + 5;
    for (const o of fins) if (Math.abs(o - ty) < 16) ty = o + (ty >= o ? 16 : -16); // dois nomes não se cobrem
    fins.push(ty);
    formas.push(texto(xDe(u.i) + 10, ty, ponta[j], 13, 600, TINTA, "start"));
  });
  return {
    w,
    h,
    formas,
    xs: g.rotulos.map((_, i) => xDe(i)),
    ys: g.rotulos.map((_, i) =>
      Math.min(...g.series.map((s) => (s.valores[i] === null ? y(base) : y(s.valores[i] ?? 0)))),
    ),
    passo: banda,
  };
}

/** Numa linha com muitos pontos, um rótulo sim, um não. */
function eixoDaLinha(rot: string[], banda: number): string[] {
  const largo = Math.max(...rot.map((r) => r.length * 7 + 8));
  const cada = Math.max(1, Math.ceil(largo / banda));
  if (cada === 1 && rot.length <= 8) return rot;
  const passo = Math.max(2, cada);
  if (passo > 4 && rot.length > 6) return rot.map((r, i) => (i === 0 || i === rot.length - 1 ? r : ""));
  return rot.map((r, i) => (i % passo === 0 ? r : ""));
}

function ultimo(vs: (number | null)[]): { v: number; i: number } | null {
  for (let i = vs.length - 1; i >= 0; i--) {
    const v = vs[i];
    if (v !== null) return { v, i };
  }
  return null;
}

export const partesDe = (g: Grafico) => {
  const vs = g.series[0].valores.map((v) => v ?? 0);
  const soma = vs.reduce((a, b) => a + b, 0);
  return g.rotulos.map((r, i) => ({
    nome: r,
    v: vs[i],
    parte: vs[i] / soma,
    texto: valorDe(g, vs[i]),
    ...corDaParte(i, vs.length),
  }));
};
