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
