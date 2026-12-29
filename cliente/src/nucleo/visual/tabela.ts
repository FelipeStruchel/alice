/** Tabela da resposta: qual coluna é de número, e o total feito aqui, a partir das linhas, e não pelo modelo. */
import type { Fio } from "./leitor";
import { escrever, lerNumero } from "./numeros";

export type Tabela = {
  cab: Fio[][];
  linhas: Fio[][][];
  /** a última linha, quando é de total: já com as contas do app */
  total?: Fio[][];
  numeros: boolean[];
};

export const TEXTO_NAO_SEI = "não sei";
export const naoSei = (s: string) => /^(não sei|nao sei|sem dado|\?)$/i.test(s.trim());
const vazia = (s: string) => /^[-–—]?$/.test(s.trim());

const texto = (c: Fio[]): string =>
  c.map((f) => (f.t === "texto" || f.t === "cod" ? f.v : f.t === "quebra" ? " " : texto(f.c))).join("");

export function lerTabela(linhas: string[], fios: (s: string) => Fio[]): Tabela | null {
  const cab = celulas(linhas[0]);
  const corpo = linhas.slice(2).map(celulas);
  if (cab.length < 1) return null;
  const n = cab.length;
  const inteira = (l: string[]) => Array.from({ length: n }, (_, i) => l[i] ?? "");
  const t = corpo.map((l) => inteira(l).map((c) => fios(c)));
  return montarTabela(
    cab.map((c) => fios(c)),
    t,
  );
}

export function montarTabela(cab: Fio[][], linhas: Fio[][][]): Tabela {
  const ultima = linhas[linhas.length - 1];
  const ehTotal =
    linhas.length > 1 &&
    !!ultima &&
    (/^total\b/i.test(texto(ultima[0] ?? []).trim()) || ultima.some((c) => texto(c).trim() === "="));
  const resto = ehTotal ? linhas.slice(0, -1) : linhas;
  const numeros = cab.map((_, i) => ehNumero(resto.map((l) => texto(l[i] ?? []))));
  return {
    cab,
    linhas: resto,
    numeros,
    ...(ehTotal && ultima ? { total: ultima.map((c, i) => (numeros[i] ? somar(resto, i, c) : semIgual(c))) } : {}),
  };
}

const semIgual = (c: Fio[]) => (texto(c).trim() === "=" ? [] : c);

/** Só vira coluna de número (à direita) quando todos os valores se comparam de cima a baixo. Data não entra. */
function ehNumero(cs: string[]): boolean {
  const cheias = cs.filter((c) => !vazia(c) && !naoSei(c));
  return (
    cheias.length > 0 &&
    cheias.every((c) => {
      const n = lerNumero(c);
      return !!n && (n.depois === "" || n.depois === "%");
    })
  );
}

function somar(linhas: Fio[][][], i: number, escrito: Fio[]): Fio[] {
  if (vazia(texto(escrito)) && texto(escrito).trim() !== "=") return escrito; // ela deixou sem total de propósito
  const cs = linhas.map((l) => texto(l[i] ?? []));
  if (cs.some(naoSei)) return [{ t: "texto", v: TEXTO_NAO_SEI }];
  const ns = cs.flatMap((c) => lerNumero(c) ?? []);
  const casas = Math.max(0, ...ns.map((n) => n.casas));
  const un = ns.find((n) => n.antes)?.antes ?? ns.find((n) => n.depois)?.depois ?? "";
  return [
    {
      t: "texto",
      v: escrever(
        ns.reduce((a, n) => a + n.v, 0),
        un,
        casas,
      ),
    },
  ];
}

/** Separa as células: barra dentro de crase ou escapada não conta. */
function celulas(l: string): string[] {
  const s = l
    .trim()
    .replace(/^\|/, "")
    .replace(/(^|[^\\])\|$/, "$1");
  const r: string[] = [];
  let atual = "";
  let crase = false;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") {
      atual += "|";
      i++;
    } else if (s[i] === "`") {
      crase = !crase && s.includes("`", i + 1);
      atual += "`";
    } else if (s[i] === "|" && !crase) {
      r.push(atual.trim());
      atual = "";
    } else atual += s[i];
  }
  r.push(atual.trim());
  return r;
}

export const textoDaCelula = texto;
/** A tabela como linhas de texto, com o cabeçalho e o total: serve para copiar, salvar e ler em voz alta. */
export function emTextos(t: Tabela): string[][] {
  return [t.cab, ...t.linhas, ...(t.total ? [t.total] : [])].map((l) => l.map((c) => texto(c).trim()));
}
