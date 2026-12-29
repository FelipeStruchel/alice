/** O pé de uma peça e as versões de um desenho: o que muda com o dia em que ela respondeu. */
import { chaveDoDesenho } from "./desenho";
import { type Bloco, ler } from "./leitor";
import { NOME, type Peca } from "./pecas";
import { textoDaCelula } from "./tabela";

const fmtDia = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });
const fmtHora = new Intl.DateTimeFormat("pt-BR", { hour: "numeric", minute: "2-digit" });

const mesmoDia = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** "hoje às 10:40", "em 12 de dezembro às 10:40" */
export function quandoFoi(em: string | undefined, agora = new Date()): string {
  const d = em ? new Date(em) : agora;
  return `${mesmoDia(d, agora) ? "hoje" : `em ${fmtDia.format(d)}`} às ${fmtHora.format(d)}`;
}

export type LinhaDoRodape = { tipo: "fonte" | "memoria" | "visto" | "antigo"; texto: string };

export function rodapeDaPeca(p: Peca, em: string | undefined, agora = new Date()): LinhaDoRodape[] {
  const r: LinhaDoRodape[] = [];
  if (p.fonte) r.push({ tipo: "fonte", texto: `De ${p.fonte}` });
  if (p.memoria) r.push({ tipo: "memoria", texto: "Do que você me contou" });
  if (p.visto) {
    const precos =
      p.tipo === "lado" &&
      p.linhas.some((l) => l.valores.some((v) => typeof v !== "boolean" && /R\$/.test(JSON.stringify(v))));
    r.push({
      tipo: "visto",
      texto: `${precos ? "Preços vistos" : "Visto"} ${quandoFoi(em, agora)}${typeof p.visto === "string" ? `, ${p.visto}` : ""}`,
    });
  } else if (em && !mesmoDia(new Date(em), agora) && temNumeros(p))
    r.push({ tipo: "antigo", texto: `Números de ${fmtDia.format(new Date(em))}` });
  return r;
}
const temNumeros = (p: Peca) => p.tipo === "cartao" && (p.numeros.length > 0 || p.barras.length > 0 || !!p.meta);

type Desenho = Extract<Bloco, { t: "desenho" }>;
/** O desenho mais antigo primeiro, até este: mesmo título na mesma conversa é uma versão nova. */
export function versoesDoDesenho(respostas: string[], b: Desenho): Desenho[] {
  const chave = chaveDoDesenho(b.titulo);
  if (!chave) return [b];
  const todos = respostas
    .filter((t) => t.includes("desenho"))
    .flatMap((t) =>
      ler(t).filter((x): x is Desenho => x.t === "desenho" && x.fechado && chaveDoDesenho(x.titulo) === chave),
    );
  const i = todos.findIndex((x) => x.codigo === b.codigo);
  return i < 0 ? [...todos, b] : todos.slice(0, i + 1);
}

/** "Planta da sala, versão 2" */
export const nomeDaVersao = (titulo: string, n: number) =>
  n > 1 ? `${titulo.replace(/,?\s*vers[aã]o \d+$/i, "")}, versão ${n}` : titulo;

/** O que ficou pela metade quando ele parou: "o gráfico ficar pronto". */
export function oQueFaltou(bs: Bloco[] | null): string | null {
  const u = bs?.[bs.length - 1];
  if (!u || (u.t !== "peca" && u.t !== "desenho") || u.fechado) return null;
  if (u.t === "desenho") return "o desenho ficar pronto";
  return `${NOME[u.tipo]} ficar pront${u.tipo === "lado" || u.tipo === "tempo" ? "a" : "o"}`;
}

/** O nome de uma tabela é o título ou a frase curta que vem logo antes dela: "Os planos:" vira "Os planos". */
export function nomeDaTabela(bs: Bloco[], i: number): string | undefined {
  const antes = bs[i - 1];
  if (antes?.t !== "titulo" && antes?.t !== "p") return undefined;
  const t = textoDaCelula(antes.c).trim();
  return t.length <= 48 && (antes.t === "titulo" || /:$/.test(t)) ? t.replace(/:$/, "") || undefined : undefined;
}
