const fmtDia = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });
const fmtDiaSemana = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" });
const fmtHora = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** "19 de dezembro" */
export const dia = (iso: string) => fmtDia.format(new Date(iso));
/** "Sábado, 19 de dezembro" */
export const diaDaSemana = (d: Date) => capitalizar(fmtDiaSemana.format(d));
/** "19 de dez., 04:20" */
export const diaEHora = (iso: string) => fmtHora.format(new Date(iso));

export const capitalizar = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function saudacao(hora: number): string {
  return hora < 5 ? "Boa noite" : hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
}

export type Grupo = "Hoje" | "Ontem" | "Esta semana" | "Mais antigas";

/** Em que grupo da lista uma conversa cai, pela data da última atividade. */
export function grupo(iso: string, agora: Date = new Date()): Grupo {
  const hoje = new Date(agora);
  hoje.setHours(0, 0, 0, 0);
  const d = new Date(iso);
  d.setHours(0, 0, 0, 0);
  const n = Math.round((hoje.getTime() - d.getTime()) / 86400000);
  return n <= 0 ? "Hoje" : n === 1 ? "Ontem" : n < 7 ? "Esta semana" : "Mais antigas";
}

/** Uma linha só, cortada em `n` caracteres com reticências. */
export function resumir(t: string, n = 140): string {
  const s = t.replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
