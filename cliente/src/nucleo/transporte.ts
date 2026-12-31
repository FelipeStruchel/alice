import { LeitorSse } from "./sse";
import type { EventoResposta } from "./tipos";

/**
 * Como o app chega ao núcleo da Alice. As telas só conhecem esta interface.
 *
 * - `transporteLocal`: HTTP direto na alice-api (desenvolvimento, ou o app servido pela própria API).
 * - relay: o app pareado fala com o nó do PC pelo relay, cifrado de ponta a ponta. Entra quando o
 *   relay e o nó existirem; cumpre a mesma interface, então nenhuma tela muda.
 */
export interface Transporte {
  /** Pedido comum. Devolve o JSON da resposta, ou null quando não há corpo (204). */
  pedir<T>(metodo: Metodo, caminho: string, corpo?: unknown): Promise<T>;
  /** Pedido cuja resposta chega aos poucos (a resposta da Alice). */
  fluxo(caminho: string, corpo: unknown): AsyncIterable<EventoResposta>;
}

export type Metodo = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** O PC respondeu e recusou: não adianta mandar de novo igual. Sem resposta (PC desligado, conexão caiu), é Error. */
export class ErroDaApi extends Error {
  constructor(
    mensagem: string,
    readonly status: number,
    /** qual foi, quando o núcleo diz ("tipo", "tamanho", "senha") */
    readonly codigo?: string,
    /** o resto do que o núcleo contou do erro, quando ele manda mais do que uma frase */
    readonly dados?: unknown,
  ) {
    super(mensagem);
  }
}

export const ERRO_GENERICO = "Algo deu errado. Tente de novo.";
export const ERRO_ENVIO = "Não consegui enviar.";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export function transporteLocal(base = "", buscar: Fetch = (u, i) => fetch(u, i)): Transporte {
  return {
    async pedir<T>(metodo: Metodo, caminho: string, corpo?: unknown): Promise<T> {
      const init: RequestInit = { method: metodo, headers: {} };
      if (corpo !== undefined) {
        init.body = JSON.stringify(corpo);
        (init.headers as Record<string, string>)["Content-Type"] = "application/json";
      }
      const r = await buscar(base + caminho, init);
      if (r.status === 204) return null as T;
      let dados: unknown = null;
      try {
        dados = await r.json();
      } catch {
        /* sem corpo */
      }
      if (!r.ok)
        throw new ErroDaApi(detalheDoErro(dados) ?? ERRO_GENERICO, r.status, codigoDoErro(dados), maisDoErro(dados));
      return dados as T;
    },

    async *fluxo(caminho: string, corpo: unknown): AsyncIterable<EventoResposta> {
      const r = await buscar(base + caminho, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
      if (!r.ok) {
        const dados = await r.json().catch(() => ({}));
        throw new Error((dados as { detail?: string }).detail || detalheDoErro(dados) || ERRO_ENVIO);
      }
      if (!r.body) throw new Error(ERRO_ENVIO);
      const leitor = r.body.getReader();
      const dec = new TextDecoder();
      const sse = new LeitorSse();
      for (;;) {
        const { value, done } = await leitor.read();
        if (done) break;
        yield* sse.alimentar(dec.decode(value, { stream: true }));
      }
    },
  };
}

/** Mesma regra do frontend antigo: detail, depois detalhes, depois erro; só vale se for texto. */
export function detalheDoErro(dados: unknown): string | null {
  if (!dados || typeof dados !== "object") return null;
  const d = dados as { detail?: unknown; detalhes?: unknown; erro?: unknown };
  const mais = maisDoErro(dados) as { erro?: unknown } | undefined;
  if (typeof mais?.erro === "string") return mais.erro;
  const det = d.detail || (Array.isArray(d.detalhes) ? d.detalhes.join("; ") : d.detalhes) || d.erro;
  return typeof det === "string" ? det : null;
}

export function codigoDoErro(dados: unknown): string | undefined {
  const c = ((maisDoErro(dados) ?? dados) as { codigo?: unknown } | null)?.codigo;
  return typeof c === "string" ? c : undefined;
}

/** O corpo do erro quando ele traz um código: no `detail` ({codigo, erro, …}) ou solto. Nunca a lista do FastAPI. */
function maisDoErro(dados: unknown): unknown {
  if (typeof (dados as { codigo?: unknown } | null)?.codigo === "string") return dados;
  const d = (dados as { detail?: unknown } | null)?.detail;
  return d && typeof d === "object" && !Array.isArray(d) ? d : undefined;
}
