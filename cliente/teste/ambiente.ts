import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JSDOM } from "jsdom";
import { instalarDialogo } from "./dialogoJsdom";
import { AGORA, servidorFalso } from "./servidorFalso";

export const HTML_CORPO = '<div id="app"></div><noscript>A Alice precisa de JavaScript para funcionar.</noscript>';
const APP_ANTIGO = readFileSync(join(__dirname, "referencia", "app.js"), "utf8");

/** Roda o frontend antigo (o aprovado na etapa 2) num jsdom isolado, falando com o servidor falso. */
export function abrirAntigo(hash = "#/", buscar = servidorFalso()) {
  const dom = new JSDOM(`<!doctype html><html lang="pt-BR"><head></head><body>${HTML_CORPO}</body></html>`, {
    url: `http://127.0.0.1:8766/${hash}`,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const w = dom.window as unknown as Window & typeof globalThis & { eval: (c: string) => unknown };
  instalarDialogo(w);
  Object.assign(w, { fetch: buscar, TextDecoder, Response });
  // Relógio parado no mesmo instante do lado novo (só o Date; timers continuam reais).
  w.eval(`(() => { const R = Date; const T = R.parse(${JSON.stringify(AGORA)});
    class D extends R { constructor(...a) { if (a.length === 0) super(T); else super(...a); } static now() { return T; } }
    window.Date = D; })();`);
  w.eval(APP_ANTIGO);
  return { window: w, document: w.document, fechar: () => dom.window.close() };
}

/** Deixa promessas, streams e rAF assentarem. */
export async function assentar(vezes = 8) {
  for (let i = 0; i < vezes; i++) await new Promise((r) => setTimeout(r, 10));
}

/**
 * Serialização canônica do DOM: atributos em ordem alfabética e textos vizinhos juntos. Assim a
 * comparação pega diferença de estrutura, classe, atributo ou texto, e ignora só a ordem em que
 * cada frontend escreveu os atributos (que não muda nada na tela).
 */
export function canonico(no: Node): string {
  const partes: string[] = [];
  let texto = "";
  const soltarTexto = () => {
    if (texto) partes.push(JSON.stringify(texto));
    texto = "";
  };
  for (const filho of Array.from(no.childNodes)) {
    if (filho.nodeType === 3) {
      texto += filho.textContent ?? "";
      continue;
    }
    if (filho.nodeType !== 1) continue;
    soltarTexto();
    const el = filho as Element;
    const attrs = Array.from(el.attributes)
      .map((a) => `${a.name}=${JSON.stringify(a.value)}`)
      .sort()
      .join(" ");
    const extra =
      el.tagName === "TEXTAREA" || el.tagName === "INPUT"
        ? ` value=${JSON.stringify((el as HTMLInputElement).value)}`
        : "";
    partes.push(`<${el.tagName.toLowerCase()}${attrs ? ` ${attrs}` : ""}${extra}>${canonico(el)}</>`);
  }
  soltarTexto();
  return partes.join("");
}
