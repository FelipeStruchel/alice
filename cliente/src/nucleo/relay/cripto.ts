/**
 * As mesmas construções da libsodium que o nó usa (PyNaCl): crypto_box, Ed25519 e SHA-256.
 * tweetnacl é compatível byte a byte com a libsodium nessas construções.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import nacl from "tweetnacl";

export { nacl };

const enc = new TextEncoder();
const dec = new TextDecoder();

export const utf8 = (s: string) => enc.encode(s);
export const deUtf8 = (b: Uint8Array) => dec.decode(b);
export const aleatorio = (n: number) => nacl.randomBytes(n);
export const hash256 = (b: Uint8Array) => sha256(b);

export function juntar(...partes: Uint8Array[]): Uint8Array {
  const total = partes.reduce((n, p) => n + p.length, 0);
  const saida = new Uint8Array(total);
  let i = 0;
  for (const p of partes) {
    saida.set(p, i);
    i += p.length;
  }
  return saida;
}

/** Partes separadas por um byte zero, como `b"\0".join(...)` no Python. */
export function comZeros(...partes: Uint8Array[]): Uint8Array {
  const comSeparador: Uint8Array[] = [];
  partes.forEach((p, i) => {
    if (i) comSeparador.push(new Uint8Array([0]));
    comSeparador.push(p);
  });
  return juntar(...comSeparador);
}

/** crypto_box com nonce aleatório na frente, como o Box.encrypt do PyNaCl. */
export function selarCaixa(mensagem: Uint8Array, publicaDestino: Uint8Array, privadaMinha: Uint8Array): Uint8Array {
  const nonce = aleatorio(nacl.box.nonceLength);
  return juntar(nonce, nacl.box(mensagem, nonce, publicaDestino, privadaMinha));
}

export class CaixaInvalida extends Error {}

export function abrirCaixa(caixa: Uint8Array, publicaRemetente: Uint8Array, privadaMinha: Uint8Array): Uint8Array {
  if (caixa.length < nacl.box.nonceLength + nacl.box.overheadLength) throw new CaixaInvalida("caixa inválida");
  const aberta = nacl.box.open(
    caixa.subarray(nacl.box.nonceLength),
    caixa.subarray(0, nacl.box.nonceLength),
    publicaRemetente,
    privadaMinha,
  );
  if (!aberta) throw new CaixaInvalida("caixa inválida");
  return aberta;
}

export function iguaisEmTempoConstante(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
