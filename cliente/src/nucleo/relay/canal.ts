/**
 * O aparelho falando com o nó pelo relay (porta de `alice_cliente/canal.py`): entrada assinada, envelopes
 * cifrados de ponta a ponta, presença do PC e reconexão. O relay só vê tamanhos e ids.
 */

import type { CartaoAlice } from "../lembretes";
import { erroDaResposta, eventoDeArquivo } from "../sse";
import type { EventoResposta, Lembranca } from "../tipos";
import {
  codigoDoErro,
  detalheDoErro,
  ERRO_ENVIO,
  ERRO_GENERICO,
  ErroDaApi,
  type Metodo,
  type Transporte,
} from "../transporte";
import { b64d } from "./base64url";
import { Abridor, EnvelopeInvalido, type Mensagem, selar } from "./envelope";
import { assinarEntrada, Identidade, normalizarRelay, urlWs } from "./identidade";
import { type Convite, type NoPareado, PareamentoAparelho, PareamentoInvalido } from "./pareamento";

export type Aparelho = { relay: string; ident: Identidade; dispositivoId: string; no: NoPareado };

export type AparelhoGuardado = {
  relay: string;
  dispositivo_id: string;
  chaves: { assinatura: string; troca: string };
  no: NoPareado;
};

export const guardarAparelho = (a: Aparelho): AparelhoGuardado => ({
  relay: a.relay,
  dispositivo_id: a.dispositivoId,
  chaves: a.ident.comoDict(),
  no: a.no,
});

export const lerAparelho = (g: AparelhoGuardado): Aparelho => ({
  relay: g.relay,
  dispositivoId: g.dispositivo_id,
  ident: Identidade.deDict(g.chaves),
  no: g.no,
});

type Quadro = Record<string, unknown> & { t?: string };

/** WebSocket com fila de quadros recebidos, para ler um por vez com `await`. */
class Soquete {
  private fila: Quadro[] = [];
  private esperando: ((q: Quadro | Error) => void)[] = [];
  private fechado: Error | null = null;
  aoQuadro: ((q: Quadro) => void) | null = null;

  private constructor(readonly ws: WebSocket) {
    ws.onmessage = (ev) => {
      let q: Quadro;
      try {
        q = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (this.aoQuadro) this.aoQuadro(q);
      else if (this.esperando.length) this.esperando.shift()?.(q);
      else this.fila.push(q);
    };
    ws.onclose = (ev) => {
      this.fechado = new Error(ev.code === 4401 ? "o relay recusou a entrada" : "a conexão com o relay caiu");
      for (const e of this.esperando.splice(0)) e(this.fechado);
      this.aoFechar?.(ev.code);
    };
  }

  aoFechar: ((codigo: number) => void) | null = null;

  static abrir(url: string, tempo = 15000): Promise<Soquete> {
    return new Promise((ok, falha) => {
      const ws = new WebSocket(url);
      const t = setTimeout(() => {
        ws.close();
        falha(new Error("o relay não respondeu"));
      }, tempo);
      ws.onopen = () => {
        clearTimeout(t);
        ok(new Soquete(ws));
      };
      ws.onerror = () => {
        clearTimeout(t);
        falha(new Error("não consegui falar com o relay"));
      };
    });
  }

  mandar(q: Quadro) {
    this.ws.send(JSON.stringify(q));
  }

  receber(tempo = 30000): Promise<Quadro> {
    const q = this.fila.shift();
    if (q) return Promise.resolve(q);
    if (this.fechado) return Promise.reject(this.fechado);
    return new Promise((ok, falha) => {
      const t = setTimeout(() => falha(new Error("o relay demorou demais")), tempo);
      this.esperando.push((r) => {
        clearTimeout(t);
        r instanceof Error ? falha(r) : ok(r);
      });
    });
  }

  fechar() {
    this.ws.close();
  }
}

/**
 * Pareia este aparelho pelo relay. `aoConferir` recebe os 6 dígitos para mostrar: no modo código o PC sempre
 * confere; no QR, as telas do PC conferem também (o `alice-no parear` no terminal não pede).
 */
export async function parear(
  convite: Convite,
  nome: string,
  opcoes: { aoConferir?: (sas: string) => void; ident?: Identidade } = {},
): Promise<Aparelho> {
  const ident = opcoes.ident ?? Identidade.nova();
  const pa = new PareamentoAparelho(convite, ident, nome);
  const s = await Soquete.abrir(urlWs(convite.relay, "/v1/pareamento"));
  try {
    s.mandar({ t: "oi", codigo: convite.codigo });
    const ok = await s.receber();
    if (ok.t !== "ok") throw new PareamentoInvalido(String(ok.motivo ?? "o relay recusou o código"));
    s.mandar({ t: "dados", dados: pa.inicio() });
    if (pa.modo === "qr") opcoes.aoConferir?.(pa.sas); // no QR, os números já saem do primeiro passo
    let no: NoPareado | null = null;
    for (;;) {
      const q = await s.receber(10 * 60 * 1000); // a pessoa pode demorar para confirmar no PC
      if (q.t === "dados") {
        const r = pa.receber(q.dados);
        if ("no_id" in r) {
          no = r as NoPareado;
          continue;
        }
        s.mandar({ t: "dados", dados: r });
        opcoes.aoConferir?.(pa.sas);
      } else if (q.t === "fim" && no && q.dispositivo_id === no.dispositivo_id) {
        return { relay: normalizarRelay(convite.relay), ident, dispositivoId: no.dispositivo_id, no };
      } else if (q.t === "erro" || q.t === "fim") {
        throw new PareamentoInvalido(String(q.motivo ?? "o pareamento foi recusado"));
      }
    }
  } finally {
    s.fechar();
  }
}

export type EstadoCanal =
  | { tipo: "conectando" }
  | { tipo: "pronto"; pcLigado: boolean }
  | { tipo: "reconectando"; proximaEm: number; motivo: string }
  | { tipo: "revogado" };

type Espera = (m: Mensagem | Quadro | Error) => void;

/**
 * Conexão do aparelho com o nó. Reconecta sozinha (1 s, 2 s, 4 s… até 30 s) e avisa o estado para a
 * tela mostrar "PC desligado" ou "Reconectando".
 */
export class Canal {
  private s: Soquete | null = null;
  private abridor: Abridor;
  private esperas = new Map<string, Espera>();
  private ouvintes = new Set<(e: EstadoCanal) => void>();
  private ouvintesDeAviso = new Set<(tipo: string, corpo: Record<string, unknown>) => void>();
  private tentativa = 0;
  private relogio: ReturnType<typeof setTimeout> | null = null;
  private parado = false;
  estado: EstadoCanal = { tipo: "conectando" };

  constructor(readonly ap: Aparelho) {
    this.abridor = new Abridor(ap.ident, ap.dispositivoId);
  }

  aoMudar(f: (e: EstadoCanal) => void): () => void {
    this.ouvintes.add(f);
    f(this.estado);
    return () => this.ouvintes.delete(f);
  }

  /** O que o PC manda sem ninguém pedir ("lembretes": algum mudou, buscar a lista de novo; "aviso": título, texto e
   * caminho). */
  aoAvisar(f: (tipo: string, corpo: Record<string, unknown>) => void): () => void {
    this.ouvintesDeAviso.add(f);
    return () => this.ouvintesDeAviso.delete(f);
  }

  private mudar(e: EstadoCanal) {
    this.estado = e;
    for (const f of this.ouvintes) f(e);
  }

  /** Conecta (e continua tentando se cair). Resolve quando a primeira tentativa termina. */
  async ligar(): Promise<void> {
    this.parado = false;
    if (this.relogio) clearTimeout(this.relogio);
    this.mudar({ tipo: "conectando" });
    try {
      const s = await Soquete.abrir(urlWs(this.ap.relay, "/v1/conexao"));
      const desafio = await s.receber();
      if (desafio.t !== "desafio") throw new Error("o relay não mandou o desafio");
      const nonce = b64d(desafio.nonce, 32);
      s.mandar({
        t: "entrar",
        papel: "dispositivo",
        id: this.ap.dispositivoId,
        assinatura: assinarEntrada(this.ap.ident, this.ap.relay, "dispositivo", this.ap.dispositivoId, nonce),
        servico: false,
      });
      const pronto = await s.receber();
      if (pronto.t !== "pronto") throw new Error(String(pronto.motivo ?? "o relay recusou a entrada"));
      this.s = s;
      this.tentativa = 0;
      s.aoQuadro = (q) => this.quadro(q);
      s.aoFechar = (codigo) => this.caiu(codigo === 4401 ? "o relay recusou a entrada" : "a conexão caiu");
      this.mudar({ tipo: "pronto", pcLigado: !!pronto.no_online });
    } catch (e) {
      this.caiu((e as Error).message);
    }
  }

  /** Tenta de novo agora, sem esperar o relógio. */
  tentarAgora() {
    if (this.estado.tipo === "reconectando") this.ligar();
  }

  desligar() {
    this.parado = true;
    if (this.relogio) clearTimeout(this.relogio);
    this.s?.fechar();
    this.s = null;
  }

  private caiu(motivo: string) {
    this.s = null;
    for (const [id, f] of this.esperas) {
      f(new Error("a conexão com o relay caiu"));
      this.esperas.delete(id);
    }
    if (this.parado || this.estado.tipo === "revogado") return;
    const espera = Math.min(30, 2 ** this.tentativa);
    this.tentativa += 1;
    this.mudar({ tipo: "reconectando", proximaEm: Date.now() + espera * 1000, motivo });
    this.relogio = setTimeout(() => this.ligar(), espera * 1000);
  }

  private quadro(q: Quadro) {
    if (q.t === "env") {
      let m: Mensagem;
      try {
        m = this.abridor.abrir(q.env, this.ap.no.no_id, this.ap.no.troca);
      } catch (e) {
        if (e instanceof EnvelopeInvalido) return;
        throw e;
      }
      const ref = m.corpo.ref;
      if (typeof ref === "string") this.esperas.get(ref)?.(m);
      else for (const f of this.ouvintesDeAviso) f(m.tipo, m.corpo);
    } else if (q.t === "no") {
      this.mudar({ tipo: "pronto", pcLigado: !!q.online });
    } else if (q.t === "guardado" || q.t === "erro") {
      const id = q.id;
      if (typeof id === "string") this.esperas.get(id)?.(q);
    } else if (q.t === "revogado") {
      this.mudar({ tipo: "revogado" });
      this.desligar();
    }
  }

  /** Manda um pedido à alice-api do PC e entrega, na ordem, os eventos e por último a resposta. */
  async *pedir(metodo: Metodo, caminho: string, corpo?: unknown, tempo = 300_000): AsyncIterable<Mensagem> {
    const s = this.s;
    if (!s) throw new Error("Sem conexão com o PC agora.");
    const env = selar(this.ap.ident, this.ap.dispositivoId, this.ap.no.no_id, this.ap.no.troca, "pedido", {
      metodo,
      caminho,
      ...(corpo !== undefined ? { corpo } : {}),
    });
    const fila: (Mensagem | Quadro | Error)[] = [];
    let acordar: (() => void) | null = null;
    this.esperas.set(env.id, (m) => {
      fila.push(m);
      acordar?.();
    });
    try {
      s.mandar({ t: "enviar", env });
      for (;;) {
        if (!fila.length) {
          let t: ReturnType<typeof setTimeout> | undefined;
          await new Promise<void>((ok) => {
            acordar = ok;
            t = setTimeout(() => {
              fila.push(new Error("O PC demorou demais para responder."));
              ok();
            }, tempo);
          });
          clearTimeout(t);
          acordar = null;
        }
        const item = fila.shift();
        if (!item) continue;
        if (item instanceof Error) throw item;
        if ("t" in item && !("tipo" in item)) {
          if (item.t === "guardado") throw new Error("O PC está desligado. Tente quando ele voltar.");
          throw new Error(String(item.motivo ?? "o relay recusou o pedido"));
        }
        const m = item as Mensagem;
        yield m;
        if (m.tipo === "resposta") return;
      }
    } finally {
      this.esperas.delete(env.id);
    }
  }
}

/** As telas falam com o PC pelo relay com a mesma interface do HTTP local. */
export function transporteRelay(canal: Canal): Transporte {
  return {
    async pedir<T>(metodo: Metodo, caminho: string, corpo?: unknown): Promise<T> {
      for await (const m of canal.pedir(metodo, caminho, corpo, 60_000)) {
        if (m.tipo !== "resposta") continue;
        const status = Number(m.corpo.status);
        if (status === 204) return null as T;
        if (status >= 400)
          throw new ErroDaApi(detalheDoErro(m.corpo.corpo) ?? ERRO_GENERICO, status, codigoDoErro(m.corpo.corpo));
        return m.corpo.corpo as T;
      }
      throw new Error(ERRO_GENERICO);
    },

    async *fluxo(caminho: string, corpo: unknown): AsyncIterable<EventoResposta> {
      for await (const m of canal.pedir("POST", caminho, corpo)) {
        if (m.tipo === "evento") {
          const ev = m.corpo.evento;
          const d = (m.corpo.dados ?? {}) as Record<string, unknown>;
          if (ev === "etapa")
            yield { tipo: "etapa", rotulo: String(d.rotulo ?? ""), depois: d.depois ? String(d.depois) : null };
          else if (ev === "parada") yield { tipo: "parada" };
          else if (ev === "lembrancas") yield { tipo: "lembrancas", itens: (d.itens ?? []) as Lembranca[] };
          else if (ev === "texto") yield { tipo: "texto", texto: String(d.texto ?? "") };
          else if (ev === "cartoes") yield { tipo: "cartoes", itens: (d.itens ?? []) as CartaoAlice[] };
          else if (ev === "montando" || ev === "arquivos") yield eventoDeArquivo(ev, d);
          else if (ev === "erro") yield erroDaResposta(d);
          else if (ev === "fim") yield { tipo: "fim" };
        } else if (m.tipo === "resposta") {
          const status = Number(m.corpo.status);
          if (status >= 400) throw new Error(detalheDoErro(m.corpo.corpo) ?? ERRO_ENVIO);
          return;
        }
      }
    },
  };
}
