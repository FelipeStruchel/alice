/**
 * O desenho livre que a Alice escreve em SVG ou HTML. Ele nunca roda programa nem usa a internet: aqui sai tudo que
 * tentaria, e quem mostra (uma imagem no PC, uma página sem JavaScript no celular) fecha a porta de novo.
 */
export type DesenhoLimpo = {
  formato: "svg" | "html";
  codigo: string;
  /** fotos da internet que ficaram em branco */
  fotosFora: number;
};

const FOTO_EM_BRANCO =
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#565B7D" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M5 17.5l4.5-4 3 2.5 3-3.5 4 4.5"/></svg>';
const PROIBIDAS =
  /<(script|iframe|object|embed|frameset|frame|applet|noscript|audio|video|template)\b[\s\S]*?<\/\1\s*>/gi;
const SOLTAS =
  /<\/?(script|iframe|object|embed|frameset|frame|applet|noscript|link|meta|base|audio|video|source|template)\b[^>]*>/gi;
const FORA = /^\s*(?:https?:)?\/\//i;

/** null quando não há nada que dê para desenhar. */
export function limparDesenho(cru: string): DesenhoLimpo | null {
  let s = cru
    .trim()
    .replace(/^<\?xml[\s\S]*?\?>/, "")
    .replace(/<!DOCTYPE[^>]*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  if (!/<[a-z][\s\S]*>/i.test(s)) return null;
  const svg = /^\s*<svg\b/i.test(s);
  if (svg && !/<\/svg\s*>\s*$/i.test(s)) return null;
  let fotosFora = 0;
  s = s.replace(PROIBIDAS, "").replace(SOLTAS, "");
  if (svg) s = s.replace(/<\/?foreignObject\b[^>]*>/gi, "");
  s = s.replace(/<(img|image)\b([^>]*?)\/?>(?:\s*<\/image>)?/gi, (tudo, tag: string, a: string) => {
    const src = atributo(a, "src") || atributo(a, "xlink:href") || atributo(a, "href");
    if (/^data:image\/(png|jpe?g|gif|webp);/i.test(src)) return tudo;
    fotosFora++;
    const w = atributo(a, "width") || "120";
    const h = atributo(a, "height") || "80";
    if (tag.toLowerCase() === "image")
      return `<rect x="${n(atributo(a, "x"))}" y="${n(atributo(a, "y"))}" width="${n(w)}" height="${n(h)}" rx="10" fill="none" stroke="#8E92B8" stroke-width="1.5" stroke-dasharray="5 4"/>`;
    return `<span style="display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:${n(w)}px;height:${n(h)}px;border:1.5px dashed #8E92B8;border-radius:10px">${FOTO_EM_BRANCO}</span>`;
  });
  s = s
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      /\s(?:xlink:)?(href|src|srcset|action|formaction|poster|background|ping)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      (tudo, _n, _v, a, b, c) => (/^\s*(#|data:image\/(png|jpe?g|gif|webp);)/i.test(a ?? b ?? c ?? "") ? tudo : ""),
    )
    .replace(/@import[^;]+;?/gi, "")
    .replace(/url\(\s*(["']?)([^)"']*)\1\s*\)/gi, (tudo, _q, u: string) =>
      /^\s*(#|data:image\/(png|jpe?g|gif|webp);)/i.test(u) ? tudo : "none",
    )
    .replace(/(?:javascript|vbscript)\s*:/gi, "");
  return { formato: svg ? "svg" : "html", codigo: s, fotosFora };
}

const atributo = (a: string, nome: string) => {
  const m = new RegExp(`(?:^|\\s)${nome}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(a);
  return m?.[1] ?? m?.[2] ?? m?.[3] ?? "";
};
const n = (s: string) => {
  const v = Number.parseFloat(s);
  return Number.isFinite(v) ? Math.min(Math.max(v, 0), 4000) : 0;
};
export const ehDeFora = (u: string) => FORA.test(u);

export const ESTILO_DO_DESENHO =
  "html,body{margin:0;padding:0}body{font-family:'Instrument Sans',system-ui,sans-serif;color:#1B1F3B;line-height:1.45;font-size:16px}body>*{margin-left:auto;margin-right:auto}";

/** O desenho como página fechada, para onde só existe uma janela sem JavaScript (celular). */
export function paginaDoDesenho(d: DesenhoLimpo, largura: number, fontes = ""): string {
  const corpo =
    d.formato === "svg" ? d.codigo.replace(/^<svg\b/i, '<svg style="display:block;width:100%;height:auto"') : d.codigo;
  return (
    '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">` +
    `<meta name="viewport" content="width=${largura}, user-scalable=yes, maximum-scale=6">` +
    `<style>${fontes}${ESTILO_DO_DESENHO}</style></head><body>${corpo}</body></html>`
  );
}

/** "Planta da sala para a festa" e "planta da sala para a festa " são o mesmo desenho, em versões. */
export const chaveDoDesenho = (titulo: string) =>
  titulo
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/,?\s*vers[ao]+ \d+$/, "")
    .trim();

/** "convite-da-bia" para o nome da foto e do .svg. */
export const nomeDeArquivo = (titulo: string, padrao = "alice") =>
  titulo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || padrao;
