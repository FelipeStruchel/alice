import { b64d, b64e } from "./base64url";
import { comZeros, nacl, utf8 } from "./cripto";

/**
 * Chaves do aparelho: Ed25519 (`assinatura`, para entrar no relay) e X25519 (`troca`, para cifrar).
 * Guardadas como a semente Ed25519 e a privada X25519, iguais ao `Identidade.como_dict` do Python.
 */
export class Identidade {
  private constructor(
    private readonly semente: Uint8Array,
    private readonly par: nacl.SignKeyPair,
    readonly troca: nacl.BoxKeyPair,
  ) {}

  static nova(): Identidade {
    return Identidade.deSemente(nacl.randomBytes(32), nacl.randomBytes(32));
  }

  static deSemente(semente: Uint8Array, trocaPrivada: Uint8Array): Identidade {
    return new Identidade(semente, nacl.sign.keyPair.fromSeed(semente), nacl.box.keyPair.fromSecretKey(trocaPrivada));
  }

  static deDict(d: { assinatura: string; troca: string }): Identidade {
    return Identidade.deSemente(b64d(d.assinatura, 32), b64d(d.troca, 32));
  }

  comoDict() {
    return { assinatura: b64e(this.semente), troca: b64e(this.troca.secretKey) };
  }

  get assinaturaPub(): string {
    return b64e(this.par.publicKey);
  }

  get trocaPub(): string {
    return b64e(this.troca.publicKey);
  }

  assinar(mensagem: Uint8Array): Uint8Array {
    return nacl.sign.detached(mensagem, this.par.secretKey);
  }
}

/** Forma canônica do endereço do relay, a mesma que o relay usa dentro do que se assina. */
export function normalizarRelay(url: string): string {
  let u = url.trim().replace(/\/+$/, "").toLowerCase();
  if (u.startsWith("wss://")) u = `https://${u.slice(6)}`;
  else if (u.startsWith("ws://")) u = `http://${u.slice(5)}`;
  return u;
}

export function assinarEntrada(ident: Identidade, relay: string, papel: string, id: string, nonce: Uint8Array): string {
  const msg = comZeros(utf8("alice-relay-entrar-v1"), utf8(normalizarRelay(relay)), utf8(papel), utf8(id), nonce);
  return b64e(ident.assinar(msg));
}

export function urlWs(relay: string, rota: string): string {
  const base = normalizarRelay(relay);
  if (base.startsWith("https://")) return `wss://${base.slice(8)}${rota}`;
  if (base.startsWith("http://")) return `ws://${base.slice(7)}${rota}`;
  throw new Error("o endereço do relay deve começar com https:// (ou http:// só para teste local)");
}
