/**
 * O que o PC e o celular dividem das ferramentas: o pedido de uma ação de ferramenta, o que ela faz sem perguntar,
 * tudo o que ela fez e os conectores fora do catálogo. Quem confere permissão é sempre o núcleo (src/alice/portao);
 * aqui só tem forma e texto.
 */
import { hora } from "./aprovacoes";
import type { NomeDesenho } from "./desenhos";
import { grupo } from "./formatos";
import type { Pedido } from "./tipos";

/** `oculto`: a própria tela preenche (as marcas do plano, a escolha de escrever numa pasta). */
export type CampoDaAcao = { chave: string; rotulo: string; tipo: "texto" | "dia" | "hora" | "oculto"; valor: string };
/** Os que ele edita digitando. */
export const camposVisiveis = (c: CampoDaAcao[] | undefined) => (c ?? []).filter((x) => x.tipo !== "oculto");

/** Os dados de um pedido do tipo "ferramenta". O texto pode vir de fora (nome de evento): mostrar só como texto. */
export type DadosFerramenta = {
  conector?: string;
  /** o nome do conector ("Google Agenda") */
  ferramenta?: string;
  acao?: string;
  /** **negrito** e ~~riscado~~ */
  resumo?: string;
  curto?: string;
  icone?: string;
  marca?: string;
  campos?: CampoDaAcao[];
  aviso?: string;
  /** o rótulo do botão quando o "sim" comum não basta ("Apagar o evento") */
  sim?: string;
  /** "mudar eventos que são só meus": existe quando dá para marcar "Não perguntar mais" */
  liberar?: string | null;
  digital?: boolean;
  celular?: boolean;
  tarefa?: string;
  /** o que o pedido ia mexer mudou depois dele */
  mudou?: string;
  /** o que a Alice tinha proposto, quando ele aprovou editado */
  proposto?: string;
  feito?: string;
  acao_id?: string;
  regra?: { id: string; agora: string };
  /** o plano, a mudança ou o comando do Mexer no PC (ver nucleo/mexer) */
  tela?: unknown;
};

export type EstadoAcao = "feito" | "fazendo" | "em_parte" | "nao_deu" | "desfeito" | "barrado";

/** `desfeito`: o que voltou, depois de desfazer */
export type AndamentoAcao = {
  feitos?: number;
  de?: number;
  texto?: string;
  desfeito?: string;
  onde?: string;
  em?: string;
};

export type AcaoDoPedido = {
  id: string;
  estado: EstadoAcao;
  /** a linha do histórico ("Tentou criar o evento Dentista") */
  texto: string;
  progresso: AndamentoAcao | null;
  pode_desfazer: boolean;
  abrir: string | null;
  sub: string;
  desfeita_em: string | null;
};

export type SituacaoFerramenta = "conectado" | "reconectar" | "desconectado" | "desligado" | "sumiu" | "sem_cliente";

// --- o que ela faz sem perguntar -----------------------------------------------------------------------------------

export type ModoPadrao = "avisa" | "livre" | "pergunta";
export const MODOS_PADRAO: Record<ModoPadrao, string> = {
  avisa: "Avisa depois",
  livre: "Sem perguntar",
  pergunta: "Pergunta antes",
};
export type RegraDela = {
  id: string;
  conector: string;
  texto: string;
  titulo: string;
  icone: string;
  desde: string;
  ate: string | null;
  usos: number;
  escopo: string;
};
export type PadraoDela = {
  chave: string;
  titulo: string;
  sobre: string;
  icone: string;
  modo: ModoPadrao;
  opcoes: ModoPadrao[];
};
export type RegrasDela = { regras: RegraDela[]; padroes: PadraoDela[] };

/** O que nunca dá para liberar. */
export const SEMPRE_PERGUNTA = [
  "Falar com outra pessoa em seu nome",
  "Gastar dinheiro",
  "Mover, mudar ou apagar arquivos",
  "Rodar um comando no computador",
  "Usar um segredo que você não liberou",
  "Enviar, comprar, postar ou excluir num site",
];

// --- tudo o que ela fez --------------------------------------------------------------------------------------------

export type FiltroHistorico = "tudo" | "mudou" | "leu" | "segredo" | "nao_deu";
export const FILTROS_HISTORICO: { chave: FiltroHistorico; pc: string; cel: string | null }[] = [
  { chave: "tudo", pc: "Tudo", cel: "Tudo" },
  { chave: "mudou", pc: "Mudou alguma coisa", cel: "Mudou algo" },
  { chave: "leu", pc: "Só leu", cel: null },
  { chave: "segredo", pc: "Usou um segredo", cel: "Usou segredo" },
  { chave: "nao_deu", pc: "Não deu certo", cel: "Não deu certo" },
];
export type AcaoDela = {
  id: string;
  em: string;
  conector: string;
  titulo: string;
  icone: string;
  mudou: boolean;
  estado: EstadoAcao;
  texto: string;
  sub: string;
  fez: string;
  onde: string;
  deixou: "pedido" | "sim" | "regra" | "padrao" | "tarefa" | "desfez";
  regra: { texto: string; desde: string } | null;
  pedido: string | null;
  conversa: string | null;
  conversa_titulo: string | null;
  tarefa: string;
  segredo: string;
  pode_desfazer: boolean;
  progresso: AndamentoAcao | null;
  abrir: string | null;
  aprovado_onde: "pc" | "celular" | null;
  desfeita_em: string | null;
};
export type Historico = {
  itens: AcaoDela[];
  por_dia: Record<string, number>;
  mais: string | null;
  conectores: { id: string; titulo: string }[];
  /** nada foi feito nunca (e não "o filtro não achou") */
  vazio: boolean;
};
export type BuscaHistorico = { q?: string; conector?: string; dias?: number; filtro?: FiltroHistorico; antes?: string };

// --- conectores -----------------------------------------------------------------------------------------------------

export type QuedaConector = {
  desligado: boolean;
  vezes: number;
  de: number;
  desde: string | null;
  ultima: string | null;
  motivo: string;
};
export type ConectorFora = {
  id: string;
  titulo: string;
  descricao: string;
  ferramentas: { nome: string; titulo: string; sobre: string }[];
  veio_de: string;
  segredos: string[];
  conferido_em: string;
  mudou: boolean;
  queda: QuedaConector | null;
};
export type VistoDeFora = Omit<ConectorFora, "conferido_em" | "mudou" | "queda"> & { marca: string };
export type LigandoFora = {
  fase: "nada" | "ligando" | "testando" | "ligado" | "erro";
  id?: string;
  titulo?: string;
  erro?: string;
  detalhe?: string;
};
export type ErroDeFora = { codigo: "sem_manifesto" | "erro"; erro: string; detalhe: string; pasta: string };

// --- textos -----------------------------------------------------------------------------------------------------------

/** Pedaços de um resumo: **forte** e ~~riscado~~. */
export type PedacoResumo = { texto: string; jeito: "" | "forte" | "riscado" };
export function pedacosDoResumo(t: string): PedacoResumo[] {
  const out: PedacoResumo[] = [];
  let fim = 0;
  for (const m of t.matchAll(/\*\*([\s\S]+?)\*\*|~~([\s\S]+?)~~/g)) {
    if (m.index > fim) out.push({ texto: t.slice(fim, m.index), jeito: "" });
    out.push(m[1] !== undefined ? { texto: m[1], jeito: "forte" } : { texto: m[2], jeito: "riscado" });
    fim = m.index + m[0].length;
  }
  if (fim < t.length) out.push({ texto: t.slice(fim), jeito: "" });
  return out;
}
export const semMarcasDoResumo = (t: string) =>
  pedacosDoResumo(t)
    .map((p) => p.texto)
    .join("");

export const dadosFerramenta = (p: Pedido): DadosFerramenta | null =>
  p.tipo === "ferramenta" ? ((p.dados ?? {}) as DadosFerramenta) : null;

const ICONES: Record<string, NomeDesenho> = {
  agenda: "cal",
  whatsapp: "chat",
  navegador: "globe",
  plug: "plug",
  nota: "nota",
  desfez: "undo",
  barrado: "lock",
  pasta: "pasta",
  pc: "pc",
};
export const iconeDaFerramenta = (i: string | undefined): NomeDesenho => ICONES[i ?? ""] ?? "plug";
/** O ícone da linha do histórico: o do conector, a volta quando desfez. */
export const iconeDaAcao = (a: AcaoDela): NomeDesenho =>
  a.estado === "barrado" ? "nunca" : a.deixou === "desfez" ? "undo" : iconeDaFerramenta(a.icone);

/** "9:00", sem o zero na frente, como nos quadros desta etapa. */
export const horaSemZero = (iso: string) => hora(iso).replace(/^0/, "");
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
/** "28 de dezembro" */
export const diaDoMes = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} de ${MESES[d.getMonth()]}`;
};
/** "hoje", "ontem" ou "28 de dezembro" */
export function diaRelativo(iso: string, agora: Date = new Date()): string {
  const g = grupo(iso, agora);
  return g === "Hoje" ? "hoje" : g === "Ontem" ? "ontem" : diaDoMes(iso);
}
/** "agora", "hoje às 10:12", "ontem às 21:40" ou "28 de dezembro às 9:00" */
export function quandoPediu(iso: string, agora: Date = new Date()): string {
  const m = agora.getTime() - new Date(iso).getTime();
  if (m >= 0 && m < 90_000) return "agora";
  return `${diaRelativo(iso, agora)} às ${horaSemZero(iso)}`;
}
/** No celular: "agora", "há 3 min", "há 2 h", "ontem". */
export function haQuanto(iso: string, agora: Date = new Date()): string {
  const m = Math.floor((agora.getTime() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return "agora";
  if (m < 60) return `há ${m} min`;
  const d = diaRelativo(iso, agora);
  return d === "hoje" ? `há ${Math.floor(m / 60)} h` : d;
}

const dataDoCampo = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(a, m - 1, d);
};
/** O dia de um campo: "terça, 5/1" (curto) ou "Segunda, 4 de janeiro". */
export function mostrarDia(iso: string, curto: boolean): string {
  const d = dataDoCampo(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const nome = DIAS[d.getDay()];
  if (curto) return `${nome}, ${d.getDate()}/${d.getMonth() + 1}`;
  return `${nome[0].toUpperCase()}${nome.slice(1)}, ${d.getDate()} de ${MESES[d.getMonth()]}`;
}
const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
/** Lê o que ele digitou no dia ("5/1", "terça, 5 de janeiro", "5/1/2027"). Sem ano, o mais perto do dia de antes. */
export function lerDiaDoCampo(texto: string, antes: string): string | null {
  const t = semAcento(texto.trim());
  let d: number;
  let m: number;
  let a: number | null = null;
  const barra = /(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}))?/.exec(t);
  const nome = /(\d{1,2})\s*(?:de\s+)?([a-z]{3,})(?:\s*(?:de\s+)?(\d{4}))?/.exec(t);
  if (barra) {
    [d, m] = [Number(barra[1]), Number(barra[2])];
    a = barra[3] ? Number(barra[3]) : null;
  } else if (nome) {
    m = MESES.findIndex((x) => semAcento(x).startsWith(nome[2])) + 1;
    d = Number(nome[1]);
    a = nome[3] ? Number(nome[3]) : null;
  } else return null;
  const base = dataDoCampo(antes);
  if (a === null) {
    const perto = [-1, 0, 1].map((x) => base.getFullYear() + x);
    perto.sort(
      (x, y) =>
        Math.abs(new Date(x, m - 1, d).getTime() - base.getTime()) -
        Math.abs(new Date(y, m - 1, d).getTime() - base.getTime()),
    );
    a = perto[0];
  }
  const r = new Date(a, m - 1, d);
  if (m < 1 || r.getMonth() !== m - 1 || r.getDate() !== d) return null;
  return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
/** "9", "9h", "9:30", "0930" viram "09:30". */
export function lerHoraDoCampo(texto: string): string | null {
  const m = /^\s*(\d{1,2})\s*(?:[:h.]\s*(\d{2})?|(\d{2}))?\s*(?:h|min)?\s*$/i.exec(texto);
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2] ?? m[3] ?? 0)];
  return h < 24 && min < 60 ? `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}` : null;
}
export const mostrarCampo = (c: CampoDaAcao, curto: boolean) =>
  c.tipo === "dia" ? mostrarDia(c.valor, curto) : c.tipo === "hora" ? c.valor.replace(/^0(?=\d:)/, "") : c.valor;
/** O valor para mandar ao núcleo, ou null quando não dá para entender. */
export const lerCampo = (c: CampoDaAcao, digitado: string) =>
  c.tipo === "dia" ? lerDiaDoCampo(digitado, c.valor) : c.tipo === "hora" ? lerHoraDoCampo(digitado) : digitado;

/** "das 10:00 às 11:00", "de 4 de janeiro": o que a Alice tinha posto nos campos que ele mudou. */
export function propostaDela(campos: CampoDaAcao[], mudados: string[]): { texto: string; valor: string } | null {
  const c = campos.find((x) => mudados.includes(x.chave));
  if (!c) return null;
  const v = mostrarCampo(c, false);
  if (c.tipo === "hora") {
    const horas = campos.filter((x) => x.tipo === "hora");
    if (horas.length === 2) {
      const [a, b] = horas.map((x) => mostrarCampo(x, false));
      return mudados.includes(horas[0].chave) && !mudados.includes(horas[1].chave)
        ? { texto: "das ", valor: `${a} às ${b}` }
        : { texto: `das ${a} às `, valor: b };
    }
    return { texto: "", valor: v };
  }
  return { texto: "", valor: c.tipo === "dia" ? `${v[0].toLowerCase()}${v.slice(1)}` : v || "nada" };
}

/** A linha ao lado do nome do conector: "Mudar um evento · hoje às 10:12", "… · feito às 10:13", "… · desfeito às 18:40". */
export function metaDaFerramenta(p: Pedido, agora: Date = new Date(), curta = false): string {
  const d = dadosFerramenta(p) ?? {};
  const a = p.acao;
  const oQue = d.acao ?? "";
  const as = (iso: string | null | undefined) => {
    if (!iso) return "";
    const g = grupo(iso, agora);
    return g === "Hoje" || g === "Ontem" ? `às ${horaSemZero(iso)}` : `em ${diaDoMes(iso)}`;
  };
  let e = "";
  if (p.estado === "pendente") e = curta ? haQuanto(p.criado_em, agora) : quandoPediu(p.criado_em, agora);
  else if (p.estado === "feita" && p.aba === "pendentes")
    e = "agora"; // acabou de aprovar, ainda na mesma tela
  else if (p.estado === "aprovada") e = `aprovado ${as(p.aprovado_em)}`;
  else if (p.estado === "feita")
    e =
      a?.estado === "desfeito"
        ? `desfeito ${as(a.desfeita_em)}`
        : `${a?.estado === "em_parte" ? "feito em parte" : "feito"} ${as(p.resolvido_em)}`;
  else if (p.estado === "falhou") e = `não deu certo ${as(p.atualizado_em)}`;
  else if (p.estado === "recusada") e = `recusado ${as(p.resolvido_em)}`;
  else if (p.estado === "vencida") e = `venceu ${as(p.resolvido_em)}`;
  else e = `cancelado ${as(p.resolvido_em)}`;
  return [oQue, e.trim()].filter(Boolean).join(" · ");
}

/** O título com o artigo, quando se sabe qual é ("A Google Agenda"); sem saber, "O conector X". */
export const comOArtigo = (d: DadosFerramenta) =>
  d.conector === "google-agenda" ? `A ${d.ferramenta}` : `O conector ${d.ferramenta ?? ""}`.trim();

/** Por que ainda não dá para aprovar: o conector caiu, saiu ou precisa do login de novo. */
export function impedimento(p: Pedido): { titulo: string; texto: string; botao: string; href?: string } | null {
  const d = dadosFerramenta(p);
  if (!d?.conector || p.estado !== "pendente") return null;
  const quem = comOArtigo(d);
  const o = quem.startsWith("A ") ? "a" : "o";
  switch (p.situacao) {
    case "reconectar":
    case "desconectado":
      return {
        titulo: `${quem} está desconectad${o}.`,
        texto: "Conecte de novo e o pedido continua aqui.",
        botao: "Reconectar",
        href: p.situacao === "reconectar" ? `#/conectores/${d.conector}` : "#/conectores",
      };
    case "desligado":
      return {
        titulo: `${quem} caiu e parou.`,
        texto: "Ligue de novo e o pedido continua aqui.",
        botao: "Ligar de novo",
      };
    case "sumiu":
    case "sem_cliente":
      return {
        titulo: `${quem} não está mais ligad${o}.`,
        texto: "Ligue de novo e o pedido continua aqui.",
        botao: "Abrir Conectores",
        href: "#/conectores",
      };
    default:
      return null;
  }
}

/** "Aprovada por você no PC" ou "Aprovada no celular, com a digital". */
export const quemAprovou = (p: Pedido) =>
  p.aprovado_onde === "celular"
    ? `Aprovada no celular${p.confirmado_com ? (p.confirmado_com === "pin" ? ", com o PIN" : ", com a digital") : ""}`
    : "Aprovada por você no PC";

const vezes = (n: number) => (n === 0 ? "ainda não usou" : n === 1 ? "usou 1 vez" : `usou ${n} vezes`);
/** "Google Agenda · desde ontem · ainda não usou" */
export const sobreARegra = (r: RegraDela, agora: Date = new Date()) =>
  [r.titulo, r.ate ? `até ${diaDoMes(r.ate)}` : `desde ${diaRelativo(r.desde, agora)}`, vezes(r.usos)].join(" · ");
/** "Ela volta a perguntar para criar arquivos em RPG." */
export const voltaAPerguntar = (r: RegraDela) =>
  `Ela volta a perguntar para ${r.texto.charAt(0).toLowerCase()}${r.texto.slice(1)}.`;

export const resumoDasRegras = (n: number) =>
  n === 0
    ? "Nada por enquanto. Tudo o que muda alguma coisa espera o seu sim."
    : `${n === 1 ? "1 coisa" : `${n} coisas`} que você liberou. O resto espera o seu sim.`;

/** O que vai embaixo de cada linha do histórico: quem deixou, ou o motivo de não ter dado. */
export function porBaixoDaAcao(a: AcaoDela): string {
  if (a.sub) return a.sub;
  if (a.estado === "fazendo") return "fazendo agora";
  switch (a.deixou) {
    case "sim":
      return a.aprovado_onde === "celular" ? "aprovado por você no celular" : "aprovado por você";
    case "regra":
      return "você deixou sem perguntar";
    case "padrao":
      return "já vem assim";
    case "tarefa":
      return `tarefa agendada${a.tarefa ? ` ${a.tarefa}` : ""}`;
    case "desfez":
      return "você pediu para desfazer";
    default:
      return "você pediu na conversa";
  }
}
export const SELOS_ACAO: Record<EstadoAcao, { texto: string; tom?: "ok" | "warn" | "bad" | "blue" }> = {
  feito: { texto: "Feito", tom: "ok" },
  fazendo: { texto: "Fazendo", tom: "blue" },
  em_parte: { texto: "Feito em parte", tom: "warn" },
  nao_deu: { texto: "Não deu", tom: "bad" },
  desfeito: { texto: "Desfeito" },
  barrado: { texto: "Barrado", tom: "warn" },
};

/** As ações por dia ("Hoje", "Ontem", "28 de dezembro"), na ordem em que vieram. */
export function porDia(itens: AcaoDela[], total: Record<string, number>, agora: Date = new Date()) {
  const dias: { chave: string; titulo: string; n: number; itens: AcaoDela[] }[] = [];
  for (const a of itens) {
    const d = new Date(a.em);
    const chave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    let g = dias.find((x) => x.chave === chave);
    if (!g) {
      const t = diaRelativo(a.em, agora);
      g = { chave, titulo: `${t[0].toUpperCase()}${t.slice(1)}`, n: 0, itens: [] };
      dias.push(g);
    }
    g.itens.push(a);
    g.n = Math.max(total[chave] ?? 0, g.itens.length);
  }
  return dias;
}

/** "Caiu 3 vezes seguidas hoje, então parei de insistir." */
export function frasesDaQueda(q: QuedaConector, agora: Date = new Date()) {
  const dia = q.ultima ? diaRelativo(q.ultima, agora) : "";
  const quando = dia && dia !== "hoje" && dia !== "ontem" ? `, em ${dia}` : dia ? ` ${dia}` : "";
  return {
    linha: q.desligado
      ? `Caiu ${q.vezes} vezes seguidas${quando}, então parei de insistir. O resto da Alice segue normal.`
      : `Parou${q.desde ? ` às ${horaSemZero(q.desde)}` : ""}. A Alice religa sozinha.`,
    estado: q.desligado ? "Desligado por falha" : `Religando, ${Math.min(q.vezes, q.de)} de ${q.de}`,
    painel: `Caiu ${q.vezes} vezes seguidas${q.ultima ? `, a última às ${horaSemZero(q.ultima)}` : ""}. Desliguei para não ficar tentando sem parar. Os pedidos dele esperam.`,
  };
}
