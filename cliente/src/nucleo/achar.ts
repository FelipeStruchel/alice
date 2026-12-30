/**
 * Achar palavras no que foi escrito, com a mesma regra do núcleo (`src/alice/achar.py`): vale o começo da palavra, sem
 * ligar para acento nem maiúscula; juntas e na ordem, ou nas mensagens que têm todas, ou qualquer uma delas.
 */
import { type Bloco, type Fio, ler, type ParteDele, partesDaMensagem, plano } from "./visual/leitor";

const MIUDAS = new Set("a o as os e de da do das dos em na no nas nos um uma que com por para pra ao aos".split(" "));
const PALAVRA = /[\p{L}\p{N}]+/gu;
const PALAVRAS = 8;

export const simples = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

export type Procura = { todas: string[]; fortes: string[] };

export function procuraDe(q: string): Procura {
  const todas = (q.normalize("NFC").match(PALAVRA) ?? []).map(simples).slice(0, PALAVRAS);
  const fortes = [...new Set(todas.filter((p) => !MIUDAS.has(p)))];
  return { todas, fortes: fortes.length ? fortes : [...new Set(todas)] };
}

type Palavra = { s: string; ini: number; fim: number };
const palavras = (t: string): Palavra[] =>
  [...t.matchAll(PALAVRA)].map((m) => ({ s: simples(m[0]), ini: m.index, fim: m.index + m[0].length }));

function ateOnde(t: string, p: Palavra, comeco: string): number {
  let feito = "";
  for (let i = p.ini; i < p.fim; i++) {
    feito += simples(t[i]);
    if (feito.length >= comeco.length) return i + 1;
  }
  return p.fim;
}

type Lugar = [ini: number, fim: number];

function frases(t: string, b: Procura): Lugar[] {
  const ps = palavras(t);
  const n = b.todas.length;
  const r: Lugar[] = [];
  for (let i = 0; n && i + n <= ps.length; ) {
    if (b.todas.every((x, k) => ps[i + k].s.startsWith(x))) {
      r.push([ps[i].ini, ateOnde(t, ps[i + n - 1], b.todas[n - 1])]);
      i += n;
    } else i++;
  }
  return r;
}

function soltas(t: string, b: Procura): Lugar[] {
  return palavras(t).flatMap((p): Lugar[] => {
    const casam = b.fortes.filter((x) => p.s.startsWith(x)).sort((x, y) => y.length - x.length);
    return casam.length ? [[p.ini, ateOnde(t, p, casam[0])]] : [];
  });
}

export function temTodas(t: string, b: Procura): boolean {
  const ps = palavras(t);
  return b.fortes.length > 0 && b.fortes.every((x) => ps.some((p) => p.s.startsWith(x)));
}

export type PedacoAchado = { v: string; acha: boolean };
const cortar = (t: string, onde: Lugar[]): PedacoAchado[] => {
  const r: PedacoAchado[] = [];
  let de = 0;
  for (const [ini, fim] of onde) {
    if (ini > de) r.push({ v: t.slice(de, ini), acha: false });
    r.push({ v: t.slice(ini, fim), acha: true });
    de = fim;
  }
  if (de < t.length) r.push({ v: t.slice(de), acha: false });
  return r;
};

/** Um texto curto (nome, trecho da busca, nome de frente) com o que casou separado. */
export function pedacosAchados(t: string, q: string): PedacoAchado[] {
  const b = procuraDe(q);
  const juntas = b.todas.length > 1 ? frases(t, b) : [];
  return cortar(t, juntas.length ? juntas : soltas(t, b));
}

// ------------------------------------------------------------------ marcar uma conversa inteira

export type Jeito = "juntas" | "soltas";
/** O que marcar numa mensagem: os trechos dela são numerados a partir de `inicio`, na ordem da tela. */
export type Marcacao = { b: Procura; jeito: Jeito; inicio: number };

const lugares = (t: string, m: Marcacao) => (m.jeito === "juntas" ? frases(t, m.b) : soltas(t, m.b));

class Marcador {
  n: number;
  /** quantas letras já passaram, e em qual delas começa cada trecho */
  letras = 0;
  onde: number[] = [];
  constructor(private readonly m: Marcacao) {
    this.n = m.inicio;
  }
  private pedacos(v: string): (PedacoAchado & { n?: number })[] {
    return cortar(v, lugares(v, this.m)).map((p) => {
      if (p.acha) this.onde.push(this.letras);
      this.letras += p.v.length;
      return p.acha ? { ...p, n: this.n++ } : p;
    });
  }
  texto(v: string): Fio[] {
    return this.pedacos(v).map((p) => (p.n === undefined ? { t: "texto", v: p.v } : { t: "acha", v: p.v, n: p.n }));
  }
  fios(c: Fio[]): Fio[] {
    return c.flatMap((f): Fio[] => {
      if (f.t === "texto") return this.texto(f.v);
      if (f.t === "cod") {
        const p = this.texto(f.v);
        return p.some((x) => x.t === "acha") ? [{ ...f, c: p }] : [f];
      }
      if (f.t === "quebra" || f.t === "acha") return [f];
      return [{ ...f, c: this.fios(f.c) }];
    });
  }
  /** Uma caixa (código, cartão, desenho) conta uma vez só e é contornada inteira. */
  caixa(t: string): { acha?: number } {
    const tem = lugares(t, this.m).length > 0;
    if (tem) this.onde.push(this.letras);
    this.letras += t.length;
    return tem ? { acha: this.n++ } : {};
  }
  blocos(bs: Bloco[]): Bloco[] {
    return bs.map((b): Bloco => {
      if (b.t === "p" || b.t === "titulo") return { ...b, c: this.fios(b.c) };
      if (b.t === "citacao") return { ...b, blocos: this.blocos(b.blocos) };
      if (b.t === "lista")
        return { ...b, itens: b.itens.map((x) => ({ ...x, c: this.fios(x.c), blocos: this.blocos(x.blocos) })) };
      if (b.t === "tabela") {
        const linha = (l: Fio[][]) => l.map((c) => this.fios(c));
        const { cab, linhas, total } = b.tabela;
        return {
          ...b,
          tabela: { ...b.tabela, cab: linha(cab), linhas: linhas.map(linha), ...(total && { total: linha(total) }) },
        };
      }
      return { ...b, ...this.caixa(textoDaCaixa(b)) };
    });
  }
  dele(ps: ParteDele[]): ParteDele[] {
    return ps.map((p) =>
      p.t === "codigo"
        ? { ...p, ...this.caixa(textoDaCaixa(p)) }
        : {
            ...p,
            c: p.c.flatMap((x) =>
              this.pedacos(x.v).map(({ v, n }) => ({ cod: x.cod, v, ...(n === undefined ? {} : { acha: n }) })),
            ),
          },
    );
  }
}

function textoDaCaixa(b: Extract<Bloco, { t: "codigo" | "peca" | "desenho" }>): string {
  if (b.t === "codigo") return `${b.nome} ${b.codigo}`;
  if (b.t === "desenho") return `${b.titulo} ${b.palavras}`;
  try {
    const andar = (v: unknown): string[] =>
      typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(andar) : [];
    return andar(JSON.parse(b.bruto)).join(" ");
  } catch {
    return b.bruto;
  }
}

export const marcarBlocos = (bs: Bloco[], m: Marcacao) => new Marcador(m).blocos(bs);
export const marcarDele = (ps: ParteDele[], m: Marcacao) => new Marcador(m).dele(ps);

/** As palavras de uma mensagem como aparecem na tela, uma parte por linha. */
function partes(papel: "felipe" | "alice", texto: string): string[] {
  if (papel === "felipe")
    return partesDaMensagem(texto).map((p) => (p.t === "codigo" ? textoDaCaixa(p) : p.c.map((x) => x.v).join("")));
  const deBloco = (b: Bloco): string[] => {
    if (b.t === "p" || b.t === "titulo") return [plano(b.c)];
    if (b.t === "citacao") return b.blocos.flatMap(deBloco);
    if (b.t === "lista") return b.itens.flatMap((x) => [plano(x.c), ...x.blocos.flatMap(deBloco)]);
    if (b.t === "tabela")
      return [b.tabela.cab, ...b.tabela.linhas, ...(b.tabela.total ? [b.tabela.total] : [])].flatMap((l) =>
        l.map(plano),
      );
    return [textoDaCaixa(b)];
  };
  return ler(texto).flatMap(deBloco);
}

export type Achados = {
  total: number;
  /**
   * o que marcar em cada mensagem, pela chave dela; as que não têm nada ficam fora. `altura`: a parte da mensagem que
   * vem antes de cada trecho, de 0 a 1 (o celular rola por ela)
   */
  em: Map<number, Marcacao & { quantos: number; altura: number[] }>;
};
export const NADA_ACHADO: Achados = { total: 0, em: new Map() };

/**
 * Procura numa conversa. `qualquer`: na falta de uma mensagem com todas as palavras, vale qualquer uma delas (quem veio
 * da busca, em que cada palavra pode estar numa mensagem).
 */
export function acharNaConversa(
  msgs: { chave: number; papel: "felipe" | "alice"; texto: string }[],
  q: string,
  qualquer = false,
): Achados {
  const b = procuraDe(q);
  if (!b.todas.length) return NADA_ACHADO;
  const lidas = msgs.map((m) => ({ ...m, partes: partes(m.papel, m.texto) }));
  const juntas = b.todas.length > 1 && lidas.some((m) => m.partes.some((p) => frases(p, b).length));
  const jeito: Jeito = juntas ? "juntas" : "soltas";
  const todas = juntas ? lidas : lidas.filter((m) => temTodas(m.partes.join(" "), b));
  const onde = todas.length ? todas : qualquer ? lidas : [];
  const em: Achados["em"] = new Map();
  let total = 0;
  for (const m of onde) {
    const marcador = new Marcador({ b, jeito, inicio: total });
    if (m.papel === "felipe") marcador.dele(partesDaMensagem(m.texto));
    else marcador.blocos(ler(m.texto));
    if (marcador.n > total) {
      const altura = marcador.onde.map((x) => x / marcador.letras);
      em.set(m.chave, { b, jeito, inicio: total, quantos: marcador.n - total, altura });
    }
    total = marcador.n;
  }
  return { total, em };
}
