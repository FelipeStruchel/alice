/**
 * Lado do aparelho no pareamento com o nó (porta fiel de `alice_ponte/pareamento.py`).
 *
 * QR: o aparelho cifra os seus dados para a efêmera do nó que veio no QR e põe o segredo do QR dentro.
 * Código curto: compromisso primeiro (p1), efêmera do nó (p2), depois p3; os dois lados mostram 6 dígitos.
 */
import { b64d, b64e } from "./base64url";
import { abrirCaixa, aleatorio, comZeros, deUtf8, hash256, juntar, nacl, selarCaixa, utf8 } from "./cripto";
import type { Identidade } from "./identidade";

const ALFABETO = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32: sem I, L, O, U
const TAMANHO_CODIGO = 8;

export class PareamentoInvalido extends Error {}

export function normalizarCodigo(texto: string): string {
  const t = texto.trim().toUpperCase().replace(/[-\s]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (t.length !== TAMANHO_CODIGO || [...t].some((c) => !ALFABETO.includes(c)))
    throw new PareamentoInvalido("código inválido");
  return t;
}

export const mostrarCodigo = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;

export type Convite = { relay: string; codigo: string; efemeraNo?: string; segredo?: string };
export const modoDoConvite = (c: Convite) => (c.efemeraNo ? "qr" : "codigo");

export function conviteDoQr(texto: string): Convite {
  let u: URL;
  try {
    u = new URL(texto.trim());
  } catch {
    throw new PareamentoInvalido("isso não é um QR de pareamento da Alice");
  }
  // alice://parear?... : o host fica em `host` em alguns motores e no começo de `pathname` em outros
  const alvo = u.host || u.pathname.replace(/^\/+/, "");
  if (u.protocol !== "alice:" || alvo !== "parear")
    throw new PareamentoInvalido("isso não é um QR de pareamento da Alice");
  const q = u.searchParams;
  const [r, c, k, s] = ["r", "c", "k", "s"].map((x) => q.get(x));
  if (!r || !c || !k || !s) throw new PareamentoInvalido("QR de pareamento incompleto");
  try {
    b64d(k, 32);
    b64d(s, 32);
  } catch {
    throw new PareamentoInvalido("QR de pareamento incompleto");
  }
  return { relay: r, codigo: normalizarCodigo(c), efemeraNo: k, segredo: s };
}

export function sas(transcricao: Uint8Array): string {
  const h = hash256(juntar(utf8("sas"), new Uint8Array([0]), transcricao));
  const n = ((h[0] << 24) >>> 0) + (h[1] << 16) + (h[2] << 8) + h[3];
  return String(n % 1_000_000).padStart(6, "0");
}

export function transcricao(
  codigo: string,
  modo: string,
  compromisso: Uint8Array,
  efemeraNo: Uint8Array,
  efemeraAp: Uint8Array,
): Uint8Array {
  return hash256(comZeros(utf8("alice-pareamento-v1"), utf8(codigo), utf8(modo), compromisso, efemeraNo, efemeraAp));
}

export const compromisso = (efemera: Uint8Array, sal: Uint8Array) =>
  hash256(juntar(utf8("alice-compromisso-v1"), new Uint8Array([0]), efemera, sal));

export type NoPareado = { no_id: string; dispositivo_id: string; assinatura: string; troca: string };

const ID = /^[A-Za-z0-9_-]{8,64}$/;
function texto(campo: unknown, limite = 200): string {
  if (typeof campo !== "string" || campo.length === 0 || campo.length > limite)
    throw new PareamentoInvalido("pareamento inválido");
  return campo;
}

export class PareamentoAparelho {
  private readonly efemera = nacl.box.keyPair();
  private readonly sal = aleatorio(32);
  private efemeraNo: Uint8Array | null;
  private trans: Uint8Array | null = null;

  constructor(
    readonly convite: Convite,
    private readonly ident: Identidade,
    private readonly nome: string,
  ) {
    this.efemeraNo = convite.efemeraNo ? b64d(convite.efemeraNo, 32) : null;
  }

  get modo() {
    return modoDoConvite(this.convite);
  }

  inicio(): Record<string, string> {
    if (this.modo === "codigo") return { t: "p1", compromisso: b64e(compromisso(this.efemera.publicKey, this.sal)) };
    return this.p3();
  }

  /** Devolve a próxima mensagem a mandar (p3) ou, no fim (p5), o nó pareado. */
  receber(dados: unknown): Record<string, string> | NoPareado {
    const d = dados as Record<string, unknown> | null;
    if (!d || typeof d !== "object") throw new PareamentoInvalido("pareamento inválido");
    if (d.t === "p2" && this.modo === "codigo" && this.efemeraNo === null) {
      this.efemeraNo = b64d(texto(d.efemera, 64), 32);
      return this.p3();
    }
    if (d.t === "p5" && this.trans !== null) return this.p5(d);
    throw new PareamentoInvalido("mensagem de pareamento fora de ordem");
  }

  get sas(): string {
    if (!this.trans) throw new PareamentoInvalido("o nó ainda não respondeu");
    return sas(this.trans);
  }

  private p3(): Record<string, string> {
    if (!this.efemeraNo) throw new PareamentoInvalido("pareamento inválido");
    const info: Record<string, string> = {
      nome: this.nome,
      assinatura: this.ident.assinaturaPub,
      troca: this.ident.trocaPub,
    };
    if (this.convite.segredo) info.segredo = this.convite.segredo;
    const caixa = selarCaixa(utf8(JSON.stringify(info)), this.efemeraNo, this.efemera.secretKey);
    const comp = this.modo === "codigo" ? compromisso(this.efemera.publicKey, this.sal) : new Uint8Array();
    this.trans = transcricao(this.convite.codigo, this.modo, comp, this.efemeraNo, this.efemera.publicKey);
    const p3: Record<string, string> = { t: "p3", efemera: b64e(this.efemera.publicKey), caixa: b64e(caixa) };
    if (this.modo === "codigo") p3.sal = b64e(this.sal);
    return p3;
  }

  private p5(d: Record<string, unknown>): NoPareado {
    try {
      const info = JSON.parse(
        deUtf8(abrirCaixa(b64d(texto(d.caixa, 8192)), this.efemeraNo as Uint8Array, this.efemera.secretKey)),
      );
      const id = (v: unknown) => {
        if (typeof v !== "string" || !ID.test(v)) throw new PareamentoInvalido("id inválido");
        return v;
      };
      return {
        no_id: id(info.no_id),
        dispositivo_id: id(info.dispositivo_id),
        assinatura: b64e(b64d(texto(info.assinatura, 64), 32)),
        troca: b64e(b64d(texto(info.troca, 64), 32)),
      };
    } catch (e) {
      if (e instanceof PareamentoInvalido) throw e;
      throw new PareamentoInvalido("resposta do nó inválida");
    }
  }
}
