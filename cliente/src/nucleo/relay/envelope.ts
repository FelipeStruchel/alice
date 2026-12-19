import { b64d, b64e } from "./base64url";
import { abrirCaixa, aleatorio, deUtf8, selarCaixa, utf8 } from "./cripto";
import type { Identidade } from "./identidade";

export const VERSAO_PROTOCOLO = 1;
const JANELA_SEGUNDOS = 900;
const TOLERANCIA_RELOGIO = 120;
const TAMANHO_MAXIMO = 512 * 1024;

export type EnvelopeFora = { v: number; id: string; de: string; para: string; c: string };
export type Mensagem = {
  id: string;
  de: string;
  para: string;
  ts: number;
  tipo: string;
  corpo: Record<string, unknown>;
};

/** Envelope que não abre, foi adulterado, é repetido ou velho demais. A mensagem nunca diz qual. */
export class EnvelopeInvalido extends Error {}

const agoraSeg = () => Math.floor(Date.now() / 1000);

export function selar(
  ident: Identidade,
  de: string,
  para: string,
  trocaPubDestino: string,
  tipo: string,
  corpo: Record<string, unknown>,
  agora = agoraSeg(),
): EnvelopeFora {
  const id = b64e(aleatorio(16));
  const conteudo = { v: VERSAO_PROTOCOLO, id, de, para, ts: agora, tipo, corpo };
  const c = selarCaixa(utf8(JSON.stringify(conteudo)), b64d(trocaPubDestino, 32), ident.troca.secretKey);
  return { v: VERSAO_PROTOCOLO, id, de, para, c: b64e(c) };
}

function cabecalho(env: unknown): [string, string, string, string] {
  const e = env as Partial<EnvelopeFora> | null;
  if (!e || typeof e !== "object" || e.v !== VERSAO_PROTOCOLO) throw new EnvelopeInvalido("envelope inválido");
  const campos = [e.id, e.de, e.para, e.c];
  if (!campos.every((c) => typeof c === "string" && c.length > 0)) throw new EnvelopeInvalido("envelope inválido");
  const [id, de, para, c] = campos as string[];
  if ([id, de, para].some((x) => x.length > 64) || c.length > TAMANHO_MAXIMO)
    throw new EnvelopeInvalido("envelope inválido");
  return [id, de, para, c];
}

/** Abre envelopes para esta identidade e lembra os ids vistos na janela (contra repetição). */
export class Abridor {
  private vistos = new Map<string, number>();

  constructor(
    private readonly ident: Identidade,
    private readonly eu: string,
  ) {}

  abrir(env: unknown, deEsperado: string, trocaPubRemetente: string, agora = agoraSeg()): Mensagem {
    const [id, de, para, c] = cabecalho(env);
    if (de !== deEsperado || para !== this.eu) throw new EnvelopeInvalido("envelope inválido");
    let dentro: Record<string, unknown>;
    try {
      dentro = JSON.parse(deUtf8(abrirCaixa(b64d(c), b64d(trocaPubRemetente, 32), this.ident.troca.secretKey)));
    } catch {
      throw new EnvelopeInvalido("envelope inválido");
    }
    if (!dentro || typeof dentro !== "object" || dentro.id !== id || dentro.de !== de || dentro.para !== para)
      throw new EnvelopeInvalido("envelope inválido");
    const { ts, tipo, corpo } = dentro as { ts: unknown; tipo: unknown; corpo: unknown };
    if (
      !Number.isInteger(ts) ||
      typeof tipo !== "string" ||
      !corpo ||
      typeof corpo !== "object" ||
      Array.isArray(corpo)
    )
      throw new EnvelopeInvalido("envelope inválido");
    const t = ts as number;
    if (t < agora - JANELA_SEGUNDOS || t > agora + TOLERANCIA_RELOGIO)
      throw new EnvelopeInvalido("envelope fora da janela de tempo");
    const limite = agora - JANELA_SEGUNDOS - TOLERANCIA_RELOGIO;
    for (const [k, v] of this.vistos) if (v < limite) this.vistos.delete(k);
    if (this.vistos.has(id)) throw new EnvelopeInvalido("envelope repetido");
    this.vistos.set(id, t);
    return { id, de, para, ts: t, tipo, corpo: corpo as Record<string, unknown> };
  }
}
