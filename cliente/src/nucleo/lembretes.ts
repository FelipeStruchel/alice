/**
 * Lembretes (rota /api/lembretes): formatos, grupos da visão Avisos e as frases com data, iguais no PC e no celular.
 * O núcleo entende o "quando" e escreve o cartão da conversa; aqui ficam só as listas e as barras de Desfazer, que o
 * celular também mostra com o PC desligado.
 */
import type { NomeDesenho } from "./desenhos";
import { capitalizar } from "./formatos";
import type { FrenteCurta, StatusFrente } from "./tipos";
import { ErroDaApi } from "./transporte";

export type FrenteDoLembrete = FrenteCurta & { status: StatusFrente };

export type Lembrete = {
  id: string;
  titulo: string;
  /** quando avisa; muda ao adiar */
  em: string;
  /** a hora marcada desta vez: identifica a vez, mesmo adiada */
  ocorrencia: string;
  repete: boolean;
  /** "Toda segunda", "Todo dia 5"; vazio quando é uma vez só */
  repete_texto: string;
  /** o "quando" como ele escreveria, para o campo de editar */
  quando: string;
  frente: FrenteDoLembrete | null;
  /** a frente está pausada: não avisa */
  parado: boolean;
  conversa: { id: string; titulo: string } | null;
  evento_em: string | null;
  status: "ativo" | "feito" | "apagado";
  /** as próximas vezes, para o celular avisar sozinho */
  proximas: string[];
};

export type LembreteFeito = {
  /** o que desfazer */
  acao: string;
  id: string;
  titulo: string;
  ocorrencia: string;
  feito_em: string;
  repete_texto: string;
  frente: FrenteDoLembrete | null;
  /** marcado no celular com o PC desligado: ainda não chegou lá */
  pendente?: boolean;
};

export type ListaLembretes = { agora: string; lembretes: Lembrete[]; feitos: LembreteFeito[]; atrasados: number };

/** O que volta de feito, adiar, apagar e editar. `acao` null: a vez já tinha sido resolvida em outro aparelho. */
export type AcaoLembrete = { lembrete: Lembrete; acao: string | null; proximo: string | null; ja?: boolean };

export type OpcaoAdiar = "10min" | "1h" | "amanha";

export type ItemCartao = {
  titulo: string;
  em: string | null;
  frente: FrenteDoLembrete | null;
  repete: boolean;
  negrito: string;
  resto: string;
  quando: string;
  /** na lista de vários: "Quinta, 31/12, às 14:00" */
  linha?: string;
  /** compromisso: "Quarta, 6/1, às 14:00." */
  evento?: string;
  /** mudar a hora de um que já existe */
  dia?: string;
  antes?: string;
  depois?: string;
  botao_sim?: string;
  botao_nao?: string;
};

export type SituacaoCartao =
  | "pronto"
  | "sem_hora"
  | "passou"
  | "igual"
  | "antigo"
  | "criado"
  | "agendado"
  | "mudado"
  | "apagado"
  | "feito"
  | "recusado"
  | "resolvido";

/** O que a Alice deixou pronto numa resposta e espera um clique dele. */
export type CartaoAlice = {
  id: string;
  tipo: "lembrete" | "tarefa" | "mudar" | "apagar" | "pedido";
  situacao: SituacaoCartao;
  itens: ItemCartao[];
  /** "pagar a internet, amanhã às 10:00." */
  parecido: string | null;
  /** dá para marcar também na Google Agenda */
  agenda: boolean;
  agenda_ficou?: "ok" | "falhou";
  /** a linha que fica no lugar do cartão: texto, negrito, texto */
  partes?: [string, string, string];
  frase?: string;
  /** apagado por este cartão: dá para trazer de volta */
  desfazer?: boolean;
  /** o lembrete criado, para abrir em Avisos */
  lembrete?: string;
  pedido?: {
    id: string;
    titulo: string;
    texto: string;
    estado: string;
    /** uma mensagem com arquivo: o nome dele, para quem, quando se resolveu e por que não foi */
    arquivo?: string;
    para?: string;
    em?: string | null;
    falha?: string | null;
  };
};

/** Selo do cartão: ícone e nome. */
export const SELO_DO_CARTAO: Record<CartaoAlice["tipo"], { icone: NomeDesenho; nome: string }> = {
  lembrete: { icone: "bell", nome: "Lembrete" },
  mudar: { icone: "bell", nome: "Lembrete" },
  apagar: { icone: "bell", nome: "Lembrete" },
  tarefa: { icone: "clock", nome: "Tarefa agendada" },
  pedido: { icone: "check", nome: "Pedido de aprovação" },
};

export const CARTAO_NAO_DEU: Record<CartaoAlice["tipo"], string> = {
  lembrete: "Não consegui criar o lembrete agora. Tente de novo.",
  tarefa: "Não consegui agendar a tarefa agora. Tente de novo.",
  mudar: "Não consegui mudar o lembrete agora. Tente de novo.",
  apagar: "Não consegui apagar o lembrete agora. Tente de novo.",
  pedido: "",
};

/** O cartão já virou uma linha: o que ficou, e o que ainda dá para fazer. */
export const cartaoResolvido = (c: CartaoAlice) => !!c.partes || ["recusado", "apagado"].includes(c.situacao);
export const cartaoDeuCerto = (c: CartaoAlice) =>
  ["criado", "agendado", "mudado", "feito"].includes(c.situacao) ||
  ["enviada", "feita", "aprovada"].includes(c.pedido?.estado ?? "");
export const cartaoDesfaz = (c: CartaoAlice) => ["criado", "agendado", "mudado"].includes(c.situacao) || !!c.desfazer;

export type MudancaCartao = {
  titulo?: string;
  quando?: string;
  frente_id?: string | null;
  quais?: number[];
  na_agenda?: boolean;
  so_lembrar?: boolean;
};

// ------------------------------------------------------------------------------------- frases com data

const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** Dias de calendário entre hoje e a data (negativo: já foi). */
export function diasAte(iso: string, agora: Date): number {
  const a = new Date(agora);
  a.setHours(0, 0, 0, 0);
  const b = new Date(iso);
  b.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** "9:00", "14:30" */
export function horaCurta(iso: string): string {
  const d = new Date(iso);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** "às 9:00", "à 1:00" */
export const asHora = (iso: string) => `${new Date(iso).getHours() === 1 ? "à" : "às"} ${horaCurta(iso)}`;

function ddmm(iso: string, agora: Date): string {
  const d = new Date(iso);
  const longe = Math.abs(diasAte(iso, agora)) >= 360;
  return `${d.getDate()}/${d.getMonth() + 1}${longe ? `/${d.getFullYear()}` : ""}`;
}

const relativo = (iso: string, agora: Date): string =>
  ({ 0: "hoje", 1: "amanhã", [-1]: "ontem" })[diasAte(iso, agora)] ?? "";

/** "hoje", "amanhã", "na segunda, 11/1", "no sábado, 2/1" */
export function noDia(iso: string, agora: Date): string {
  const d = new Date(iso).getDay();
  return relativo(iso, agora) || `${d === 0 || d === 6 ? "no" : "na"} ${DIAS[d]}, ${ddmm(iso, agora)}`;
}

/** "amanhã, às 14:00", "quinta, 31/12, às 14:00" */
export const quandoNaFrase = (iso: string, agora: Date) =>
  `${relativo(iso, agora) || `${DIAS[new Date(iso).getDay()]}, ${ddmm(iso, agora)}`}, ${asHora(iso)}`;

/** "hoje, às 14:00", "29/12, às 9:00" */
export const eraPara = (iso: string, agora: Date) => `${relativo(iso, agora) || ddmm(iso, agora)}, ${asHora(iso)}`;

/** O dia em cima da hora, na lista do PC: "ontem", "qui, 31/12". */
export const diaDaLinha = (iso: string, agora: Date) =>
  relativo(iso, agora) || `${DIAS[new Date(iso).getDay()].slice(0, 3)}, ${ddmm(iso, agora)}`;

/** No menu Adiar: "hoje, 14:10", "ter, 14:00". */
export function quandoCurto(iso: string, agora: Date): string {
  const n = diasAte(iso, agora);
  const dia = n === 0 ? "hoje" : DIAS[new Date(iso).getDay()].slice(0, 3);
  return `${dia}, ${horaCurta(iso)}`;
}

// ------------------------------------------------------------------------------------- grupos

export type GrupoAvisos = {
  nome: "Atrasados" | "Hoje" | "Amanhã" | "Próximos 7 dias" | "Depois";
  itens: Lembrete[];
};

export function agruparLembretes(lembretes: Lembrete[], agora: Date): GrupoAvisos[] {
  const nomeDe = (l: Lembrete): GrupoAvisos["nome"] => {
    if (new Date(l.em) <= agora) return "Atrasados";
    const n = diasAte(l.em, agora);
    return n <= 0 ? "Hoje" : n === 1 ? "Amanhã" : n <= 7 ? "Próximos 7 dias" : "Depois";
  };
  const ordem: GrupoAvisos["nome"][] = ["Atrasados", "Hoje", "Amanhã", "Próximos 7 dias", "Depois"];
  const emOrdem = [...lembretes].sort((a, b) => a.em.localeCompare(b.em));
  return ordem
    .map((nome) => ({ nome, itens: emOrdem.filter((l) => nomeDe(l) === nome) }))
    .filter((g) => g.itens.length > 0);
}

export const contarAtrasados = (lembretes: Lembrete[], agora: Date) =>
  lembretes.filter((l) => new Date(l.em) <= agora).length;

/** "Hoje está em dia": nada atrasado nem para hoje, e algum aviso mais para a frente. */
export function emDia(lembretes: Lembrete[], agora: Date): Lembrete | null {
  const [primeiro] = [...lembretes].sort((a, b) => a.em.localeCompare(b.em));
  return primeiro && diasAte(primeiro.em, agora) >= 1 ? primeiro : null;
}

// ------------------------------------------------------------------------------------- adiar

/** A mesma conta do núcleo: 10 minutos e 1 hora contam da hora marcada (num atrasado, de agora); amanhã é na mesma
 * hora. Num que já é para amanhã ou depois, "Amanhã" não adia nada e não aparece. */
export function opcoesDeAdiar(l: Lembrete, agora: Date): { opcao: OpcaoAdiar; rotulo: string; em: string }[] {
  const em = new Date(l.em);
  const base = new Date(agora);
  base.setSeconds(0, 0);
  const partida = em > agora ? em : base;
  const mais = (min: number) => new Date(partida.getTime() + min * 60000).toISOString();
  const saida: { opcao: OpcaoAdiar; rotulo: string; em: string }[] = [
    { opcao: "10min", rotulo: "10 minutos", em: mais(10) },
    { opcao: "1h", rotulo: "1 hora", em: mais(60) },
  ];
  if (diasAte(l.em, agora) <= 0) {
    const hora = new Date(l.ocorrencia);
    const amanha = new Date(agora);
    amanha.setDate(amanha.getDate() + 1);
    amanha.setHours(hora.getHours(), hora.getMinutes(), 0, 0);
    saida.push({ opcao: "amanha", rotulo: "Amanhã", em: amanha.toISOString() });
  }
  return saida;
}

/** As escolhas prontas do "Quando". */
export function fichasDeQuando(agora: Date): string[] {
  const saida = agora.getHours() < 18 ? ["Hoje às 18h"] : [];
  saida.push("Amanhã às 9h");
  if (agora.getDay() !== 0) saida.push("Segunda às 9h"); // no domingo, segunda é amanhã
  return saida;
}

// ------------------------------------------------------------------------------------- barra de Desfazer

const COMUM =
  /^(\p{L}+[aeiôo]r|[oa]s?|quem|que|como|onde|quando|qua(l|is)|quant[oa]s?|uma?|lista|resumo|pre[çc]os?)$/iu;

/** O título no meio da frase: "Pagar o boleto" vira "pagar o boleto"; nome próprio fica como está. */
export const noMeio = (t: string) => (COMUM.test(t.split(/\s+/)[0] ?? "") ? t.charAt(0).toLowerCase() + t.slice(1) : t);

/** "Toda segunda" no meio da frase. */
export const minuscula = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

export const fraseDeFeito = (titulo: string, proximo: string | null, agora: Date) =>
  proximo ? `Feito. O próximo é ${noDia(proximo, agora)}.` : `Feito: ${noMeio(titulo)}.`;

export const fraseDeAdiado = (em: string, agora: Date) => `Adiado para ${quandoNaFrase(em, agora)}.`;

export const fraseDeApagado = (l: Pick<Lembrete, "titulo" | "repete">) =>
  `Lembrete apagado${l.repete ? ", com todas as próximas vezes" : ""}: ${noMeio(l.titulo)}.`;

/** O Desfazer que não deu certo, na própria barra. 409: o lembrete mudou de novo depois, e tentar outra vez não adianta. */
export function falhaAoDesfazer(e: unknown, acao: string): { texto: string; acao: string | null } {
  return e instanceof ErroDaApi && e.status === 409
    ? { texto: "Esse lembrete já mudou de novo depois disso.", acao: null }
    : { texto: "Não consegui desfazer agora. Tente de novo.", acao };
}

/** Quanto tempo a barra de Desfazer e a linha riscada ficam na tela. */
export const DESFAZER_MS = 10_000;

export const adiado = (l: Lembrete) => l.em !== l.ocorrencia && !l.evento_em;

/** "Ontem, 20:00", "9:00" (hoje), "Qui, 14:00": a hora na lista do celular. */
export function horaNoCelular(iso: string, agora: Date): string {
  const n = diasAte(iso, agora);
  if (n === 0 || n === 1) return horaCurta(iso);
  if (n === -1) return `Ontem, ${horaCurta(iso)}`;
  const dia = capitalizar(DIAS[new Date(iso).getDay()].slice(0, 3));
  return `${dia}, ${n > 1 && n <= 7 ? "" : `${ddmm(iso, agora)}, `}${horaCurta(iso)}`;
}

/** "sábado, 10h", "8/1 às 18h", "toda segunda às 7h": a linha dentro de uma frente, no celular. */
export function quandoNaFrente(l: Lembrete, agora: Date): string {
  const d = new Date(l.em);
  const hora = `${d.getHours()}h${d.getMinutes() ? String(d.getMinutes()).padStart(2, "0") : ""}`;
  if (l.repete_texto) return `${minuscula(l.repete_texto)} às ${hora}`;
  const n = diasAte(l.em, agora);
  if (n >= -1 && n <= 1) return `${relativo(l.em, agora)}, ${hora}`;
  return n > 0 && n < 7 ? `${DIAS[d.getDay()]}, ${hora}` : `${ddmm(l.em, agora)} às ${hora}`;
}
