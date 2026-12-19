/** Base64 URL-safe sem "=", o formato de todo campo binário do protocolo do relay. */

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const INVERSO = new Map([...ALFABETO].map((c, i) => [c, i]));

export class Base64Invalido extends Error {}

export function b64e(dados: Uint8Array): string {
  let s = "";
  let i = 0;
  for (; i + 2 < dados.length; i += 3) {
    const n = (dados[i] << 16) | (dados[i + 1] << 8) | dados[i + 2];
    s += ALFABETO[(n >> 18) & 63] + ALFABETO[(n >> 12) & 63] + ALFABETO[(n >> 6) & 63] + ALFABETO[n & 63];
  }
  const resto = dados.length - i;
  if (resto === 1) {
    const n = dados[i] << 16;
    s += ALFABETO[(n >> 18) & 63] + ALFABETO[(n >> 12) & 63];
  } else if (resto === 2) {
    const n = (dados[i] << 16) | (dados[i + 1] << 8);
    s += ALFABETO[(n >> 18) & 63] + ALFABETO[(n >> 12) & 63] + ALFABETO[(n >> 6) & 63];
  }
  return s;
}

export function b64d(texto: unknown, tamanho?: number): Uint8Array {
  if (typeof texto !== "string" || texto.length > 1_000_000 || texto.length % 4 === 1)
    throw new Base64Invalido("campo binário inválido");
  const saida = new Uint8Array(Math.floor((texto.length * 3) / 4));
  let bits = 0;
  let acumulado = 0;
  let j = 0;
  for (const c of texto) {
    const v = INVERSO.get(c);
    if (v === undefined) throw new Base64Invalido("campo binário inválido");
    acumulado = (acumulado << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      saida[j++] = (acumulado >> bits) & 255;
    }
  }
  const dados = saida.slice(0, j);
  if (tamanho !== undefined && dados.length !== tamanho) throw new Base64Invalido("campo binário com tamanho errado");
  return dados;
}
