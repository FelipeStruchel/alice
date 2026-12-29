/** A lista de conversas: grupos por data, nomes e as frases que o PC e o celular dizem do mesmo jeito. */
import { simples } from "./achar";
import { capitalizar } from "./formatos";
import type { Conversa, ConversaAchada } from "./tipos";

export const LETRAS_DO_NOME = 80;
/** Quantas vêm de cada vez, além das fixadas. */
export const CONVERSAS_POR_VEZ = 60;
/** Quantas fixadas aparecem antes de "Mostrar as outras". */
export const FIXADAS_A_MOSTRA = 5;

const MES = new Intl.DateTimeFormat("pt-BR", { month: "long" });
const SEMANA = new Intl.DateTimeFormat("pt-BR", { weekday: "long" });
const DIA = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });

function diasAtras(iso: string, agora: Date): number {
  const [a, b] = [new Date(agora), new Date(iso)].map((d) => {
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  });
  return Math.round((a - b) / 86400000);
}

/** "Hoje", "Ontem", "Esta semana", "Dezembro" ou, de outro ano, "Dezembro de 2025". */
export function grupoDaConversa(iso: string, agora = new Date()): string {
  const n = diasAtras(iso, agora);
  if (n <= 0) return "Hoje";
  if (n === 1) return "Ontem";
  if (n < 7) return "Esta semana";
  if (Number.isNaN(n)) return "Mais antigas"; // uma data que não dá para ler não derruba a lista
  const d = new Date(iso);
  const mes = capitalizar(MES.format(d));
  return d.getFullYear() === agora.getFullYear() ? mes : `${mes} de ${d.getFullYear()}`;
}

export type GrupoDeConversas = { nome: string; itens: Conversa[] };

/** As fixadas, na ordem dele, e as outras em grupos, da mais recente para a mais antiga. */
export function agruparConversas(cs: Conversa[], agora = new Date()) {
  const grupos: GrupoDeConversas[] = [];
  for (const c of cs) {
    if (c.fixada) continue;
    const nome = grupoDaConversa(c.atualizada_em, agora);
    const g = grupos[grupos.length - 1];
    if (g?.nome === nome) g.itens.push(c);
    else grupos.push({ nome, itens: [c] });
  }
  return { fixadas: cs.filter((c) => c.fixada), grupos };
}

/** As cinco primeiras e, se a aberta é outra, ela também. */
export function fixadasAMostra(fixadas: Conversa[], aberta: string | null, todas: boolean): Conversa[] {
  if (todas || fixadas.length <= FIXADAS_A_MOSTRA) return fixadas;
  return fixadas.filter((c, i) => i < FIXADAS_A_MOSTRA || c.id === aberta);
}

/** "hoje", "ontem", "quinta", "20 de dezembro" ou "12 de dezembro de 2025". */
export function dataDaConversa(iso: string, agora = new Date()): string {
  const n = diasAtras(iso, agora);
  if (n <= 0) return "hoje";
  if (n === 1) return "ontem";
  if (Number.isNaN(n)) return "";
  const d = new Date(iso);
  if (n < 7) return SEMANA.format(d).replace("-feira", "");
  return d.getFullYear() === agora.getFullYear() ? DIA.format(d) : `${DIA.format(d)} de ${d.getFullYear()}`;
}

const CURTO = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "numeric" });
const DIA_CURTO = new Intl.DateTimeFormat("pt-BR", { weekday: "short" });
/** No celular, onde cabe pouco: "hoje", "ontem", "qua", "20/12" ou "12/12/2025". */
export function dataCurta(iso: string, agora = new Date()): string {
  const n = diasAtras(iso, agora);
  if (Number.isNaN(n)) return "";
  if (n < 2) return n <= 0 ? "hoje" : "ontem";
  const d = new Date(iso);
  if (n < 7) return DIA_CURTO.format(d).replace(".", "");
  return d.getFullYear() === agora.getFullYear() ? CURTO.format(d) : `${CURTO.format(d)}/${d.getFullYear()}`;
}

export const nomeDaConversa = (c: Pick<Conversa, "titulo">) => c.titulo || "Conversa";

/** Este núcleo sabe procurar, renomear e fixar? Os de antes não dizem de quem é o nome. */
export const sabeDeNomes = (cs: Conversa[] | null) => !!cs?.some((c) => c.nome_de !== undefined);

/** Como a lista fica depois de fixar, mover ou tirar das fixadas, antes de o PC responder. */
export function comFixada(cs: Conversa[], id: string, fixada: boolean, posicao?: number): Conversa[] {
  const c = cs.find((x) => x.id === id);
  if (!c) return cs;
  const fixadas = cs.filter((x) => x.fixada && x.id !== id);
  const outras = cs.filter((x) => !x.fixada && x.id !== id);
  if (!fixada) return [...fixadas, ...noDiaDela(outras, { ...c, fixada: false })];
  fixadas.splice(posicao ?? fixadas.length, 0, { ...c, fixada: true });
  return [...fixadas, ...outras];
}

/** Põe uma conversa no lugar dela, da mais recente para a mais antiga. */
export function noDiaDela(cs: Conversa[], c: Conversa): Conversa[] {
  const i = cs.findIndex((x) => !x.fixada && x.atualizada_em < c.atualizada_em);
  return i < 0 ? [...cs, c] : [...cs.slice(0, i), c, ...cs.slice(i)];
}

const ULTIMAS = 5;
/** As últimas em que ele esteve: vale o que foi mais tarde, abrir neste aparelho (`abertas`) ou conversar. */
export function ultimasAbertas(cs: Conversa[], abertas: Record<string, string>): Conversa[] {
  const quando = (c: Conversa) => Math.max(Date.parse(c.atualizada_em), Date.parse(abertas[c.id] ?? "") || 0);
  return [...cs].sort((x, y) => quando(y) - quando(x)).slice(0, ULTIMAS);
}

/** "4 conversas" */
export const quantasConversas = (n: number) => (n === 1 ? "1 conversa" : `${n} conversas`);
export const vezesQueAparece = (c: ConversaAchada) => (c.vezes > 1 ? `Aparece ${c.vezes} vezes` : null);

/** Sem o PC, só os nomes: cada palavra vale pelo começo, em qualquer ordem. */
export function procurarPeloNome(cs: Conversa[], q: string): Conversa[] {
  const ps = simples(q).match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!ps.length) return [];
  return cs.filter((c) => {
    const nome = simples(c.titulo).match(/[\p{L}\p{N}]+/gu) ?? [];
    return ps.every((p) => nome.some((x) => x.startsWith(p)));
  });
}

export const FRASES_CONVERSAS = {
  nenhuma: "Nenhuma conversa ainda. As conversas aparecem aqui.",
  naoAbriu: "Não consegui abrir a lista. Suas conversas continuam guardadas.",
  trazendo: "Trazendo mais antigas",
  naoAbriuNoPc: "Suas conversas continuam guardadas no PC.",
  naoProcurou: "Não consegui procurar agora.",
  guardadas: "Suas conversas continuam guardadas neste computador.",
  semNome: "Escreva um nome para salvar.",
  comprido: "Chegou a 80 letras, que é o máximo.",
  naoSalvou: "Não consegui salvar o nome. O seu texto continua aqui.",
  semIdeia: "Não consegui pensar em um nome agora. Escreva o seu, ou peça de novo mais tarde.",
  pensando: "Pensando em um nome",
} as const;

export const fraseVoltou = (c: Conversa, agora = new Date()) =>
  `${nomeDaConversa(c)} voltou para ${grupoDaConversa(c.atualizada_em, agora)}.`;
