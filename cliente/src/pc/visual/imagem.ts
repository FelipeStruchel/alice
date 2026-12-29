/**
 * Um desenho ou um cartão como imagem. O navegador mostra o código da Alice dentro de um <img>, onde nada roda, nada
 * busca a internet e nada enxerga a conversa. A mesma imagem, no dobro do tamanho, é a foto que a pessoa salva.
 */
import { type DesenhoLimpo, ESTILO_DO_DESENHO } from "../../nucleo";

export type Imagem = { src: string; svg: string; largura: number; altura: number; fundo: string; lados: string };

const FONTES = [
  ["Instrument Sans", "instrument-sans-latin-wght-normal", "normal", "400 700"],
  ["Newsreader", "newsreader-latin-wght-normal", "normal", "200 800"],
  ["Newsreader", "newsreader-latin-wght-italic", "italic", "200 800"],
] as const;

let fontes: Promise<string> | null = null;
/** As letras da Alice vão dentro da imagem, que não busca nada de fora. */
export function letras(): Promise<string> {
  fontes ??= Promise.all(
    FONTES.map(async ([familia, arquivo, estilo, pesos]) => {
      const r = await fetch(`fontes/${arquivo}.woff2`);
      if (!r.ok) return "";
      const u = new Uint8Array(await r.arrayBuffer());
      let s = "";
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
      return `@font-face{font-family:"${familia}";src:url(data:font/woff2;base64,${btoa(s)}) format("woff2");font-weight:${pesos};font-style:${estilo}}`;
    }),
  ).then(
    (l) => l.join(""),
    () => {
      fontes = null;
      return "";
    },
  );
  return fontes;
}

const XHTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const dados = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const xml = (n: Node) => new XMLSerializer().serializeToString(n);

/** O corpo já em XML, dentro de um SVG do tamanho pedido. */
const envolver = (corpo: string, estilo: string, l: number, a: number) =>
  `<svg xmlns="${SVG}" width="${l}" height="${a}" viewBox="0 0 ${l} ${a}"><foreignObject width="${l}" height="${a}"><html xmlns="${XHTML}"><head><style>${escXml(estilo)}</style></head>${corpo}</html></foreignObject></svg>`;
const escXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export async function carregar(src: string): Promise<HTMLImageElement> {
  const i = new Image();
  i.src = src;
  await i.decode();
  return i;
}

const prontas = new Map<string, Promise<Imagem>>();
/** Levanta quando o desenho veio com erro. */
export function imagemDoDesenho(d: DesenhoLimpo, largura: number, altura: number): Promise<Imagem> {
  const k = `${largura}x${altura}:${d.codigo}`;
  let p = prontas.get(k);
  if (!p) {
    p = d.formato === "svg" ? deSvg(d.codigo) : deHtml(d.codigo, largura, altura);
    prontas.set(k, p);
    if (prontas.size > 60) prontas.delete(prontas.keys().next().value ?? "");
    p.catch(() => prontas.delete(k));
  }
  return p;
}

async function deSvg(codigo: string): Promise<Imagem> {
  const raiz = new DOMParser().parseFromString(codigo, "text/html").querySelector("svg");
  if (!raiz?.childElementCount) throw new Error("sem desenho");
  const [, , vw, vh] = (raiz.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const largura = vw > 0 ? vw : Number.parseFloat(raiz.getAttribute("width") ?? "") || 640;
  const altura = vh > 0 ? vh : Number.parseFloat(raiz.getAttribute("height") ?? "") || 480;
  if (!raiz.hasAttribute("viewBox")) raiz.setAttribute("viewBox", `0 0 ${largura} ${altura}`);
  raiz.setAttribute("width", String(largura));
  raiz.setAttribute("height", String(altura));
  const estilo = document.createElementNS(SVG, "style");
  estilo.textContent = `${await letras()}svg{font-family:"Instrument Sans",system-ui,sans-serif}`;
  raiz.prepend(estilo);
  const svg = xml(raiz);
  return fechar(svg, await carregar(dados(svg)), largura, altura);
}

const ALTURA_MAXIMA = 6000;
const SOBRA = 40;
const MARGEM = 20;
async function deHtml(codigo: string, largura: number, altura: number): Promise<Imagem> {
  const doc = new DOMParser().parseFromString(codigo, "text/html");
  if (!doc.body.childNodes.length) throw new Error("sem desenho");
  const estilos = [...doc.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n");
  for (const s of doc.querySelectorAll("style")) s.remove();
  const estilo = `${await letras()}${ESTILO_DO_DESENHO}\n${estilos}`;
  const corpo = xml(doc.body);
  // Desenho com altura presa à janela fica na que ela disse; os outros, na altura do que tem dentro.
  const presa = /\d(vh|dvh)\b|(?<![-\w])height\s*:\s*100%/i.test(codigo);
  const m = presa ? { largura, altura } : await medir(corpo, estilo, largura, altura);
  const svg = envolver(corpo, estilo, m.largura, m.altura);
  return fechar(svg, await carregar(dados(svg)), m.largura, m.altura);
}

/**
 * Desenha pequeno num papel bem comprido e acha onde o desenho acaba: o tamanho que ela disse pode cortar o fim ou deixar
 * um vazio. Uma sobra pequena é margem, e fica. Uma caixa pintada mais estreita que o papel vira o desenho inteiro.
 */
async function medir(corpo: string, estilo: string, largura: number, altura: number) {
  const e = 0.25;
  const c = pincel(largura * e, ALTURA_MAXIMA * e);
  if (!c) return { largura, altura };
  c.drawImage(
    await carregar(dados(envolver(corpo, estilo, largura, ALTURA_MAXIMA))),
    0,
    0,
    c.canvas.width,
    c.canvas.height,
  );
  const { width: w, height: h } = c.canvas;
  const px = new Uint32Array(c.getImageData(0, 0, w, h).data.buffer);
  const fim = px.slice((h - 1) * w);
  /** de onde até onde esta linha está pintada, e quanto */
  const linha = (y: number) => {
    let [de, ate, n] = [w, -1, 0];
    for (let x = 0; x < w; x++)
      if (px[y * w + x] !== fim[x]) {
        de = Math.min(de, x);
        ate = x;
        n++;
      }
    return { de, ate, n };
  };
  let y = h - 2;
  while (y >= 0 && !linha(y).n) y--;
  if (y < 0) return { largura, altura };
  const ate = Math.ceil((y + 1) / e);
  const { de, ate: dir, n } = linha(Math.floor(y / 2));
  const caixa = n > 20 && n === dir - de + 1; // pintada de ponta a ponta
  return {
    largura: caixa && n < w - 2 ? Math.round(n / e) : largura,
    altura: ate <= altura && altura - ate <= SOBRA ? altura : ate + (caixa ? 0 : MARGEM),
  };
}

function pincel(l: number, a: number): CanvasRenderingContext2D | null {
  const c = document.createElement("canvas");
  c.width = Math.round(l);
  c.height = Math.round(a);
  return c.getContext("2d");
}

function fechar(svg: string, img: HTMLImageElement, largura: number, altura: number): Imagem {
  const cor = (y: number) => {
    const c = pincel(1, 1);
    if (!c) return "#fff";
    c.fillStyle = "#fff";
    c.fillRect(0, 0, 1, 1);
    c.drawImage(img, 1, Math.min(y, altura - 1), 1, 1, 0, 0, 1, 1);
    const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
    return `rgb(${r},${g},${b})`;
  };
  // onde o desenho comprido é cortado, para o fim sumir na cor certa; e ao lado do estreito, que não fica solto no branco
  return { src: dados(svg), svg, largura, altura, fundo: cor(ALTURA_A_MOSTRA), lados: cor(altura / 2) };
}
export const ALTURA_A_MOSTRA = 480;

// ------------------------------------------------------------------ a foto

const DOBRO = 2;
/** PNG com o dobro do tamanho, sobre o branco. */
export async function emPng(src: string, largura: number, altura: number): Promise<Blob> {
  const c = pincel(largura * DOBRO, altura * DOBRO);
  if (!c) throw new Error("sem canvas");
  c.fillStyle = "#fff";
  c.fillRect(0, 0, c.canvas.width, c.canvas.height);
  c.drawImage(await carregar(src), 0, 0, c.canvas.width, c.canvas.height);
  const png = await new Promise<Blob | null>((ok) => c.canvas.toBlob(ok, "image/png"));
  if (!png) throw new Error("png");
  return png;
}

/** Um pedaço da tela (já sem botões) como foto, com o visual.css e as letras dentro. */
export async function fotoDoElemento(el: HTMLElement): Promise<Blob> {
  const { width, height } = el.getBoundingClientRect();
  const [l, a] = [Math.ceil(width), Math.ceil(height)];
  const estilo = `${await letras()}${regras()}body{margin:0;background:#fff;font-family:var(--sans);color:var(--tinta)}`;
  const corpo = document.createElementNS(XHTML, "body");
  corpo.append(el.cloneNode(true));
  return emPng(dados(envolver(xml(corpo), estilo, l, a)), l, a);
}

function regras(): string {
  const vars = getComputedStyle(document.documentElement);
  const nomes = [
    "tinta",
    "papel",
    "branco",
    "linha",
    "linha-forte",
    "ultramar",
    "marca",
    "apagar",
    "nevoa",
    "apoio",
    "sans",
    "serif",
  ];
  const raiz = `:root{${nomes.map((n) => `--${n}:${vars.getPropertyValue(`--${n}`)}`).join(";")}}*{box-sizing:border-box}`;
  const folha = [...document.styleSheets].find(
    (s) => (s.ownerNode as HTMLElement | null)?.dataset?.estilo === "visual",
  );
  return raiz + [...(folha?.cssRules ?? [])].map((r) => r.cssText).join("\n");
}
