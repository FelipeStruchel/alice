/** A Alice envolve com [[ e ]] o que veio da memória. Aqui o texto vira pedaços marcados ou não. */
export type Pedaco = { texto: string; marcado: boolean };

export function pedacos(texto: string): Pedaco[] {
  const saida: Pedaco[] = [];
  let marcado = false;
  for (const p of texto.split(/(\[\[|\]\])/)) {
    if (p === "[[") {
      marcado = true;
      continue;
    }
    if (p === "]]") {
      marcado = false;
      continue;
    }
    if (p) saida.push({ texto: p, marcado });
  }
  return saida;
}

export const temMarca = (t: string) => t.includes("[[");

const DO_WHATSAPP = /(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])|(?<![\w_])_(?=\S)([^_\n]+?)(?<=\S)_(?![\w_])/g;
export type PedacoDoWhatsapp = Pedaco & { forte?: boolean; italico?: boolean };
/** *negrito* e _itálico_ do WhatsApp, como a pessoa vai ver. O que ela mandar continua com os sinais. */
export function pedacosDoWhatsapp(texto: string): PedacoDoWhatsapp[] {
  return pedacos(texto).flatMap(({ texto: t, marcado }) => {
    const r: PedacoDoWhatsapp[] = [];
    let fim = 0;
    for (const m of t.matchAll(DO_WHATSAPP)) {
      if (m.index > fim) r.push({ texto: t.slice(fim, m.index), marcado });
      r.push({ texto: m[1] ?? m[2], marcado, ...(m[1] ? { forte: true } : { italico: true }) });
      fim = m.index + m[0].length;
    }
    if (fim < t.length) r.push({ texto: t.slice(fim), marcado });
    return r;
  });
}
