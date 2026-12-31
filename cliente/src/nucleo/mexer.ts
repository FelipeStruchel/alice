/**
 * O Mexer no PC, para o PC e o celular: o painel, o plano que espera o sim, o que mudou e os avisos da conversa.
 * Quem confere pasta, permissão e PC inteiro é sempre o núcleo (src/alice/mexer); aqui só tem forma e texto.
 */
import type { ProblemaPasta } from "./arquivos";
import {
  type AcaoDoPedido,
  type AndamentoAcao,
  diaDoMes,
  diaRelativo,
  type EstadoAcao,
  horaSemZero,
} from "./ferramentas";
import type { Pedido } from "./tipos";

export const MEXER = "mexer-no-pc";

export type ModoPasta = "ler" | "escrever";
export const MODOS_PASTA: { valor: ModoPasta; texto: string; sobre: string }[] = [
  { valor: "ler", texto: "Só ler", sobre: "Ela abre os arquivos quando você pedir." },
  { valor: "escrever", texto: "Ler e escrever", sobre: "Ela também cria, muda e move, sempre com o seu sim." },
];
export type PastaMexer = {
  id: string;
  nome: string;
  onde: string;
  trilha: string;
  modo: ModoPasta;
  alcance: "conversa" | "sempre";
  conversa: string | null;
  lida_em: string | null;
  problema: ProblemaPasta | "parado" | null;
  /** o id da permissão de criar arquivo novo sem perguntar */
  criar: string | null;
};
export type PrazoInteiro = "hora" | "dia" | "sempre";
export const PRAZOS_INTEIRO: { valor: PrazoInteiro; texto: string; sobre?: string }[] = [
  { valor: "hora", texto: "Só por 1 hora" },
  { valor: "dia", texto: "Até o fim do dia", sobre: "Desliga sozinho à meia-noite." },
  { valor: "sempre", texto: "Até eu desligar", sobre: "A barra da Alice mostra que está ligado o tempo todo." },
];
export type PcInteiro = {
  ligado: boolean;
  prazo: PrazoInteiro | null;
  desde: string | null;
  ate: string | null;
  desligou_sozinho: { em: string; prazo: PrazoInteiro } | null;
};
export type UltimaAcao = {
  id: string;
  em: string;
  texto: string;
  sub: string;
  estado: EstadoAcao;
  mudou: boolean;
  abrir: { lote?: string; pasta?: string; nome?: string } | null;
  conversa: string | null;
  icone: string;
  fez: string;
  ferramenta: string;
  celular: boolean;
};
export type PainelMexer = {
  ligado: boolean;
  pastas: PastaMexer[];
  inteiro: PcInteiro;
  programas: { id: string; nome: string; desde: string }[];
  ultimas: UltimaAcao[];
  /** a ação que está sendo feita agora */
  rodando: string | null;
};
export type SugestaoDePasta = {
  caminho: string;
  nome: string;
  ja_pode: string | null;
  arquivos: number | null;
  mais: boolean;
};
export type PastaOlhada = {
  nome: string;
  onde: string;
  arquivos: number;
  /** há mais do que deu para contar */
  mais: boolean;
  grande: boolean;
  ja_pode: string | null;
  alcance: "conversa" | "sempre" | null;
  modo: ModoPasta | null;
  dentro_de: string | null;
};
export type PastaParaLiberar = { caminho: string; modo: ModoPasta; criar?: boolean; assim_mesmo?: boolean };
export type Liberadas = {
  liberadas: { id: string; nome: string }[];
  faltaram: { caminho: string; nome: string; codigo: string; motivo: string }[];
  painel: PainelMexer;
};

// --- o que espera o sim -------------------------------------------------------------------------------------

export type OpMexer = "mover" | "copiar" | "lixeira" | "criar" | "mudar" | "criar_pasta";
export type GrupoDoPlano = {
  op: OpMexer;
  /** "Documentos › Notas fiscais"; vazio na Lixeira */
  destino: string;
  /** a pasta ainda não existe */
  nova: boolean;
  /** só troca o nome, na mesma pasta */
  mesma: boolean;
  o_que?: string;
  /** `para` vazio: mesmo nome */
  itens: { id: string; de: string; para: string; vai: boolean }[];
};
type PodeEscrever = { escrever?: { pasta: string; nome: string } };
export type LinhaMudada = { t: "+" | "-" | " " | "…"; texto: string };
export type TelaDoPedido =
  | ({ tipo: "criar"; nome: string; onde: string; texto?: string } & PodeEscrever)
  | ({ tipo: "mudar"; nome: string; o_que: string; linhas: LinhaMudada[] } & PodeEscrever)
  | ({
      tipo: "plano";
      titulo: string;
      grupos: GrupoDoPlano[];
      total: number;
      marcados: number;
      pulados: { nome: string; motivo: string }[];
    } & PodeEscrever)
  | { tipo: "abrir"; programa: string; arquivo: string }
  | {
      tipo: "comando";
      titulo: string;
      explica: string;
      comandos: string[];
      onde: string;
      mexe_em: string;
      internet: boolean;
      demora: string;
    };
export const telaDoPedido = (p: Pedido): TelaDoPedido | null =>
  p.tipo === "ferramenta" && p.dados?.conector === MEXER ? ((p.dados.tela as TelaDoPedido | undefined) ?? null) : null;

// --- o que ela fez ---------------------------------------------------------------------------------------------

export type GrupoFeito = { op: OpMexer; destino: string; nomes: string[]; abre: boolean };
export type AcaoMexer = {
  id: string;
  em: string;
  atualizada_em: string;
  ferramenta: string;
  estado: EstadoAcao;
  texto: string;
  sub: string;
  fez: string;
  onde: string;
  progresso: (AndamentoAcao & { em?: string; refeito?: number }) | null;
  abrir: { lote?: string; arquivo?: string; pasta?: string; nome?: string; parou?: [number, number] } | null;
  deixou: string;
  conversa: string | null;
  pode_desfazer: boolean;
  desfeita_em: string | null;
  pedido: string | null;
  aprovado_em: string | null;
  aprovado_onde: "pc" | "celular" | null;
  confirmado_com: "digital" | "pin" | null;
  grupos: GrupoFeito[];
  ficaram: { nome: string; motivo: string }[];
  voltaram: GrupoFeito[];
  saida: {
    saida: string;
    codigo: number;
    parou: boolean;
    parou_em: string;
    demorou: string;
    feitos: number;
    total: number;
  } | null;
  voltam?: number;
  nao_voltam?: number;
  obsidian: boolean;
};

export type CartaoMexer = { id: string; resolvida: string | null } & (
  | { tipo: "mexer_pedido"; pedido: string }
  | { tipo: "mexer_feito"; acao: string }
  | { tipo: "mexer_aviso"; o_que: "inteiro"; para: string }
  | { tipo: "mexer_aviso"; o_que: "admin" }
  | { tipo: "mexer_aviso"; o_que: "nunca"; frase: string }
  | { tipo: "mexer_aviso"; o_que: "ja_existe"; nome: string; livre: string }
  | { tipo: "mexer_aviso"; o_que: "espaco"; frase: string }
  | { tipo: "mexer_aviso"; o_que: "ordem"; pedia: string; arquivo: string; pasta: string }
);
export const eCartaoMexer = (p: { tipo: string }): p is CartaoMexer => p.tipo.startsWith("mexer_");

// --- textos ---------------------------------------------------------------------------------------------------------

export const numero = (n: number) => n.toLocaleString("pt-BR").replace(/^(\d)(\d{3})$/, "$1.$2");
/** "1 arquivo", "1.840 arquivos", "214 mil arquivos" */
export function quantosArquivos(n: number, mais = false): string {
  if (n >= 100_000) return `${mais ? "mais de " : ""}${Math.floor(n / 1000)} mil arquivos`;
  return `${mais ? "mais de " : ""}${numero(n)} ${n === 1 && !mais ? "arquivo" : "arquivos"}`;
}
const e = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}` : (xs[0] ?? ""));

/** "usada hoje às 9:20", "usada ontem", "usada em 22 de dezembro", "ainda não usou" */
export function usadaEm(iso: string | null, agora: Date = new Date(), comHora = true): string {
  if (!iso) return "ainda não usou";
  const d = diaRelativo(iso, agora);
  if (d === "hoje") return comHora ? `usada hoje às ${horaSemZero(iso)}` : `usada às ${horaSemZero(iso)}`;
  return d === "ontem" ? "usada ontem" : `usada em ${d}`;
}

/** "até meia-noite", "até 11:40" ou "até você desligar" */
export const ateInteiro = (i: PcInteiro) =>
  i.prazo === "hora" && i.ate
    ? `até ${horaSemZero(i.ate)}`
    : i.prazo === "dia"
      ? "até meia-noite"
      : "até você desligar";
export const linhaDoInteiro = (i: PcInteiro) =>
  i.prazo === "sempre" ? "PC inteiro ligado" : `PC inteiro ligado ${ateInteiro(i)}`;
/** "Ligado por você às 10:40, neste computador" */
export function desdeInteiro(i: PcInteiro, agora: Date = new Date(), noPc = true): string {
  if (!i.desde) return "";
  const d = diaRelativo(i.desde, agora);
  const dia = d === "hoje" ? "" : d === "ontem" ? "ontem " : `em ${d} `;
  return noPc
    ? `Ligado por você ${dia}às ${horaSemZero(i.desde)}, neste computador`
    : `Ligado ${dia}às ${horaSemZero(i.desde)}, no computador.`;
}
export const desligouSozinho = (i: NonNullable<PcInteiro["desligou_sozinho"]>) =>
  i.prazo === "dia"
    ? "O PC inteiro desligou à meia-noite, como você escolheu."
    : `O PC inteiro desligou às ${horaSemZero(i.em)}, depois de 1 hora, como você escolheu.`;

/** O que há de errado com uma pasta, embaixo do nome. */
export function problemaDaPasta(p: PastaMexer): string {
  switch (p.problema) {
    case "desligado":
      return "Disco externo · volta a funcionar quando você ligar o HD";
    case "sumiu": {
      const pai = p.trilha.split(" › ").slice(0, -1).join(" › ");
      return pai ? `Não está mais em ${pai}` : "Não achei mais esta pasta";
    }
    case "mac":
      return "O Mac não me deixou abrir";
    case "outro_usuario":
      return "Não consegui abrir. Ela pode ser de outro usuário deste computador";
    default:
      return "";
  }
}

/** "Hoje, 9:20 · você pediu no celular" */
export function linhaDaUltima(a: UltimaAcao, agora: Date = new Date()): string {
  const d = diaRelativo(a.em, agora);
  const quando = `${d[0].toUpperCase()}${d.slice(1)}, ${horaSemZero(a.em)}`;
  const mais = a.estado === "barrado" ? a.sub || "nada foi feito" : a.celular ? "você pediu no celular" : a.sub;
  return [quando, mais].filter(Boolean).join(" · ");
}
type IconeDaUltima = "folha" | "undo" | "nunca" | "pasta" | "programas" | "pc" | "pen" | "trash";
const ICONES: Record<string, IconeDaUltima> = {
  criar_arquivo: "folha",
  mudar_arquivo: "pen",
  desfazer_no_pc: "undo",
  abrir_programa: "programas",
  rodar_comando: "pc",
};
export const iconeDaUltima = (a: UltimaAcao): IconeDaUltima =>
  a.estado === "barrado" ? "nunca" : a.estado === "desfeito" ? "undo" : (ICONES[a.ferramenta] ?? "pasta");
export const tituloDaUltima = (a: UltimaAcao) =>
  a.estado === "barrado" ? `Barrada: ${a.texto[0].toLowerCase()}${a.texto.slice(1)}` : a.texto;

const EXT_FOTO = /\.(jpe?g|png|webp|gif|bmp|heic)$/i;
const soFotos = (nomes: string[]) => nomes.length > 0 && nomes.every((n) => EXT_FOTO.test(n));
/** ["Mover para Documentos › Notas fiscais", "4 arquivos"] */
export function tituloDoGrupo(g: GrupoDoPlano): [string, string] {
  const n = g.itens.length;
  const fotos = soFotos(g.itens.map((i) => i.de));
  const conta = g.o_que ? `${n} ${g.o_que}` : fotos ? `${n} ${n === 1 ? "foto" : "fotos"}` : quantosArquivos(n);
  if (g.op === "lixeira") return ["Mandar para a Lixeira", conta];
  if (g.mesma && g.op === "mover") return [`Trocar o nome em ${g.destino}`, conta];
  const verbo = g.op === "copiar" ? "Copiar" : "Mover";
  return [g.nova ? `${verbo} para uma pasta nova, ${g.destino}` : `${verbo} para ${g.destino}`, conta];
}
export const femininoDoGrupo = (g: GrupoDoPlano) => !g.o_que && soFotos(g.itens.map((i) => i.de));
export const destinoDoItem = (g: GrupoDoPlano, i: { para: string }, vai: boolean) =>
  !vai ? "Fica onde está" : g.op === "lixeira" ? "Lixeira" : i.para || "Mesmo nome";
/** O fim da trilha: "Notas fiscais", "Fotos da festa, pasta nova". */
export const nomeDoGrupo = (g: GrupoDoPlano) =>
  g.op === "lixeira" ? "Lixeira" : `${g.destino.split(" › ").pop() ?? ""}${g.nova ? ", pasta nova" : ""}`;

/** Mover 24 e mandar 13 para a Lixeira. */
export function resumoDoPlano(grupos: GrupoDoPlano[], fora: Set<string>): string {
  const conta = (op: OpMexer) =>
    grupos.filter((g) => g.op === op).reduce((n, g) => n + g.itens.filter((i) => !fora.has(i.id)).length, 0);
  const [m, c, l] = [conta("mover"), conta("copiar"), conta("lixeira")];
  const t = e([m ? `mover ${m}` : "", c ? `copiar ${c}` : "", l ? `mandar ${l} para a Lixeira` : ""].filter(Boolean));
  return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : "";
}
export const simDoPlano = (n: number) => `Arrumar ${quantosArquivos(n)}`;
export const RODAPE_PLANO = "Dá para desfazer tudo por 30 dias, até o que foi para a Lixeira se você não esvaziar.";

/** O nome do botão de não, conforme o que ela pediu. */
export const naoDoPedido = (t: TelaDoPedido) =>
  "escrever" in t && t.escrever
    ? "Agora não"
    : t.tipo === "comando"
      ? "Não rodar"
      : t.tipo === "plano"
        ? "Deixar para lá"
        : "Não";
export const depoisDoNao = (t: TelaDoPedido | null) =>
  `Certo, ${t?.tipo === "comando" ? "não rodei" : t?.tipo === "abrir" ? "não abri" : "não mexi em nada"}. Se mudar de ideia, é só pedir.`;

/** "Movendo o arquivo 14 de 37" */
export function andandoMexer(t: TelaDoPedido | null, a: AcaoDoPedido | AcaoMexer | null | undefined): string {
  const p = a?.progresso;
  if (t?.tipo === "comando")
    return p?.de && p.de > 1 ? `Rodando o comando ${p.feitos} de ${p.de}` : "Rodando o comando";
  if (!p?.de) return t?.tipo === "abrir" ? "Abrindo" : "Fazendo agora";
  return `Movendo o arquivo ${p.feitos} de ${p.de}`;
}

const UNS = ["nenhum", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez"];
/** A frase dela em cima do cartão de um plano feito. */
export function fraseDoFeito(a: AcaoMexer): string {
  const n = a.ficaram.length;
  if (!n) return "Pronto.";
  const quantos = UNS[n] ?? String(n);
  return `Pronto. ${quantos[0].toUpperCase()}${quantos.slice(1)} ${n === 1 ? "arquivo" : "arquivos"} eu não consegui mexer.`;
}
/** "35 de 37 arquivos arrumados" */
export function tituloDoFeito(a: AcaoMexer): string {
  const feitos = a.grupos.reduce((n, g) => n + g.nomes.length, 0);
  const total = feitos + a.ficaram.length;
  const nomes = total === 1 ? "arquivo arrumado" : "arquivos arrumados";
  return a.ficaram.length ? `${feitos} de ${total} ${nomes}` : `${feitos} ${nomes}`;
}
/** "3 em Documentos › Notas fiscais" */
export const linhaDoGrupo = (g: GrupoFeito, curto = false) =>
  g.op === "lixeira"
    ? `${numero(g.nomes.length)} na Lixeira`
    : `${numero(g.nomes.length)} em ${curto ? g.destino.split(" › ").pop() : g.destino}`;
/** ["2 ficaram onde estavam.", "IMG_2055.jpg está aberto em outro programa, e …"] */
export function quemFicou(a: AcaoMexer, juntos = true): [string, string] {
  const n = a.ficaram.length;
  const forte = n === 1 ? "1 ficou onde estava." : `${n} ficaram onde estavam.`;
  const poucos = a.ficaram.slice(0, 3).map((f) => {
    const m = f.motivo.replace(/\.$/, "");
    return `${f.nome} ${m[0].toLowerCase()}${m.slice(1)}`;
  });
  const resto = n > 3 ? ` Os outros ${n - 3} também ficaram.` : "";
  return [
    forte,
    juntos && poucos.length === 2 && !resto ? `${poucos[0]}, e ${poucos[1]}.` : `${poucos.join(". ")}.${resto}`,
  ];
}
/** "Você deixou, às 10:26" */
export function voceDeixou(a: AcaoMexer, agora: Date = new Date(), noCelular = false): string {
  const iso = a.aprovado_em ?? a.em;
  const d = diaRelativo(iso, agora);
  const quando =
    d === "hoje" ? `às ${horaSemZero(iso)}` : `${d === "ontem" ? "ontem" : `em ${d}`} às ${horaSemZero(iso)}`;
  if (!noCelular) return `Você deixou, ${quando}`;
  return `Você deixou ${quando}${a.confirmado_com ? (a.confirmado_com === "pin" ? ", com a senha do celular" : ", com a digital") : ""}`;
}
export const voltouTudo = (a: AcaoMexer) => `Tudo voltou como estava antes das ${horaSemZero(a.em)}.`;
export const parouNoArquivo = (a: AcaoMexer) =>
  a.abrir?.parou ? `Parei no arquivo ${a.abrir.parou[0]} de ${a.abrir.parou[1]}.` : "";
export const soVolta = (a: AcaoMexer): [string, string] => {
  const n = (a.voltam ?? 0) + (a.nao_voltam ?? 0);
  return [
    `Consigo voltar ${a.voltam} dos ${n}.`,
    a.nao_voltam === 1
      ? "O outro mudou, saiu do lugar ou saiu da Lixeira depois."
      : `Os outros ${a.nao_voltam} mudaram, saíram do lugar ou saíram da Lixeira depois.`,
  ];
};
export const CONTINUAM_FORA =
  "Continuam fora, sempre: senhas dos navegadores, chaves de acesso, programas, arquivos do sistema e a pasta da própria Alice.";
export const FRASE_GRANDE: [string, string] = [
  "Essa pasta tem quase tudo do seu computador.",
  "Eu só abro o que servir à sua pergunta. Se souber onde está, uma pasta menor é mais rápida.",
];
/** Uma falha com a primeira frase em destaque. */
export function emDestaque(frase: string): [string, string] {
  const i = frase.indexOf(". ");
  return i < 0 ? [frase, ""] : [frase.slice(0, i + 1), frase.slice(i + 2)];
}
/** "Desde 20 de dezembro", "Desde hoje" */
export const desdeDia = (iso: string, agora: Date = new Date()) => `Desde ${diaRelativo(iso, agora)}`;
export { diaDoMes };

/** O que ela quer fazer, sem o ponto de interrogação: "Arrumar 38 arquivos em Downloads". */
export function oQueQuer(t: TelaDoPedido): string {
  switch (t.tipo) {
    case "criar":
      return `Criar ${t.nome} em ${t.onde}`;
    case "mudar":
      return `Mudar ${t.nome}: ${t.o_que}`;
    case "abrir":
      return `Abrir o ${t.programa}${t.arquivo ? ` em ${t.arquivo}` : ""}`;
    default:
      return t.titulo.replace(/[.?]$/, "");
  }
}
/** A pergunta da digital, no celular: "Arrumar 37 arquivos no PC de casa?" */
export function perguntaDaDigital(t: TelaDoPedido, fora: Set<string> = new Set()): { titulo: string; texto: string } {
  if (t.tipo === "plano")
    return { titulo: `${simDoPlano(t.total - fora.size)} no PC de casa?`, texto: resumoDoPlano(t.grupos, fora) };
  if (t.tipo === "comando")
    return {
      titulo: `Rodar ${t.comandos.length === 1 ? "o comando" : `${t.comandos.length} comandos`} no PC de casa?`,
      texto: `**${t.titulo.replace(/\.$/, "")}.** ${t.explica}`,
    };
  if (t.tipo === "mudar") return { titulo: `Mudar ${t.nome} no PC de casa?`, texto: `${t.o_que}.` };
  if (t.tipo === "criar") return { titulo: `Criar ${t.nome} no PC de casa?`, texto: `Fica em ${t.onde}.` };
  return { titulo: `${oQueQuer(t)} no PC de casa?`, texto: "Abre na tela do computador." };
}
/** "Não usa a internet. Uns 6 minutos." */
export const comoRoda = (t: Extract<TelaDoPedido, { tipo: "comando" }>) =>
  [`${t.internet ? "Usa" : "Não usa"} a internet.`, t.demora && `${t.demora.replace(/\.$/, "")}.`]
    .filter(Boolean)
    .join(" ");
/** O que está sendo feito, no celular: "Arrumando no PC de casa, 14 de 37". */
export function andandoNoCelular(t: TelaDoPedido | null, a: AcaoDoPedido | AcaoMexer | null | undefined): string {
  const p = a?.progresso;
  const conta = p?.de && p.de > 1 ? `, ${p.feitos} de ${p.de}` : "";
  const verbo =
    t?.tipo === "comando" ? "Rodando" : t?.tipo === "plano" ? "Arrumando" : t?.tipo === "abrir" ? "Abrindo" : "Fazendo";
  return `${verbo} no PC de casa${conta}`;
}
/** Perdeu o contato no meio: onde estava da última vez que ele soube. */
export function perdiOContato(p?: { feitos?: number; de?: number } | null): string {
  const onde = p?.de && p.de > 1 ? ` no arquivo ${p.feitos ?? 0} de ${p.de}` : " no meio";
  return `**Perdi o contato com o PC${onde}.** Quando ele voltar, eu conto o que ficou pronto antes de continuar.`;
}
/** "3 em Notas fiscais, 20 em Fotos da festa e 12 na Lixeira." */
export const ondeFicaram = (a: AcaoMexer) => `${e(a.grupos.map((g) => linhaDoGrupo(g, true)))}.`;
/** "às 22:14 de ontem" */
export function deUltimaVez(iso: string, agora: Date = new Date()): string {
  const d = diaRelativo(iso, agora);
  return `às ${horaSemZero(iso)} de ${d}`;
}
