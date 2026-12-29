/** O que a Alice sabe (PC e celular): os dados da lista e as frases que as duas telas repetem. */
import type { NomeDesenho } from "./desenhos";
import { diasAte, horaCurta } from "./lembretes";
import type { CorFrente, StatusFrente } from "./tipos";
import { soTexto } from "./visual/leitor";

export type FiltrosSabe = {
  /** conversas, whatsapp, whatsapp:<conversa>, relatorios, entendi ou arquivos */
  de: string;
  quem: string;
  /** o id da frente, ou "nenhuma" */
  frente: string;
  /** dias (AAAA-MM-DD), os dois incluídos */
  desde: string;
  ate: string;
};
export const SEM_FILTROS: FiltrosSabe = { de: "", quem: "", frente: "", desde: "", ate: "" };
export const temFiltro = (f: FiltrosSabe) => Object.values(f).some(Boolean);

export type FrenteSabe = { id: string; nome: string; inicial: string; cor: CorFrente; status: StatusFrente };

export type LembrancaSabe = {
  tipo: "lembranca";
  id: string;
  texto: string;
  de: "conversas" | "whatsapp" | "relatorios" | "entendi" | "arquivos" | "outra";
  /** quem disse: "felipe" (ele), "alice" (relatório) ou o nome */
  quem: string;
  em: string;
  dia: string;
  corrigida_em: string | null;
  /** null: a conversa foi apagada */
  conversa: { id: string; titulo: string; mensagem_id: number } | null;
  whatsapp: { id: string; nome: string } | null;
  relatorio: { id: string; titulo: string; frente_id: string } | null;
  /** "Li no arquivo boleto-internet.pdf", "Li na pasta Contas de 2026" */
  fonte?: string;
  frentes: FrenteSabe[];
};

/** Mensagens de uma conversa do WhatsApp no mesmo dia: uma linha só. */
export type BlocoZap = {
  tipo: "whatsapp";
  conversa: { id: string; nome: string };
  dia: string;
  n: number;
  inicio: string;
  fim: string;
  amostra: { quem: string; texto: string };
  frentes: FrenteSabe[];
};
export type LinhaSabe = (LembrancaSabe | BlocoZap) & { chave: string };

export type ListaSabe = {
  /** quantas passam pelos filtros */
  total: number;
  /** quantas existem ao todo, sem filtro */
  tudo: number;
  whatsapp: { mensagens: number; conversas: number; pausado: boolean; pausado_desde: string | null };
  /** as que não contam nada ("oi", perguntas para ela) */
  vazias: number;
  linhas: LinhaSabe[];
  /** a lembrança pedida em `com`, se ela está na lista */
  alvo?: { id: string; conversa: string | null; dia: string } | null;
  proxima: string | null;
};

export type OpcoesSabe = {
  de: {
    todos: number;
    tipos: { id: "conversas" | "whatsapp" | "relatorios" | "entendi" | "arquivos"; n: number }[];
    whatsapp: { id: string; nome: string; n: number }[];
  };
  quem: { id: string; n: number }[];
  frentes: { id: string; nome: string; n: number }[];
  sem_frente: number;
};

export type ResultadoSabe = { itens: LembrancaSabe[]; cortou: boolean; so_palavras: boolean };

export type FalaSabe = { quem: string; texto: string; em: string; esta: boolean; apagada: boolean };
export type DetalheSabe = LembrancaSabe & {
  em_volta: FalaSabe[];
  usos: {
    respostas: number;
    ultima: { conversa_id: string; titulo: string; mensagem_id: number; em: string } | null;
  };
  antiga: { texto: string; quem: string; em: string } | null;
};

export type CorrecaoSabe = { lembranca: LembrancaSabe; tirou_segredo: boolean; antiga_id: string };

/** O que esquecer: linhas, blocos do WhatsApp, tudo o que o filtro mostra ou as que não contam nada. */
export type EscolhaSabe = {
  ids?: string[];
  blocos?: { conversa: string; dia: string }[];
  filtro?: FiltrosSabe;
  tudo?: boolean;
  vazias?: boolean;
};
export type PreviaEsquecer = {
  total: number;
  resumo: LinhaSabe[];
  conversas: { id: string; titulo: string }[];
  whatsapp: number;
  corrigidas: number;
  de: string | null;
  ate: string | null;
};
export type AndamentoEsquecer = {
  id: string;
  total: number;
  feitas: number;
  faltaram: string[];
  terminou: boolean;
};

export const NOME_SABE = "O que a Alice sabe";
export const LIDE_SABE =
  "O que você me contou e o que li nas conversas que você ligou. Se algo mudou ou está errado, corrija aqui. " +
  "Se não quer que eu guarde, me peça para esquecer.";
export const NAO_USO_MAIS = "Não uso mais isso em nenhuma resposta. Não dá para desfazer.";
export const SO_A_MINHA_COPIA =
  "Apago a minha cópia e não uso mais. No seu WhatsApp a mensagem continua lá. Não dá para desfazer.";
export const AS_DUAS_VERSOES = "A versão antiga vai junto. Não uso mais nenhuma das duas. Não dá para desfazer.";
export const ACESA_SABE_MS = 5_000;
export const ESQUECI_MS = 6_000;
export const RESULTADOS_NO_FIM =
  "Mostrei as 50 mais parecidas. Para ver o resto, escreva mais detalhes ou use um filtro.";

/** Acima disto a pergunta diz de onde elas são, e o trabalho segue sozinho. */
export const MUITAS = 50;

export const contagem = (n: number, um: string, varios: string) =>
  `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** Um segredo tirado antes de guardar aparece como "[removida]". */
export const textoSabe = (t: string) => t.replace(/\[REDIGIDO:[^\]]*\]/g, "[removida]");

/** Uma lembrança que tinha código, lista ou negrito aparece só com as palavras. Quem corrige vê como foi escrita. */
export const lembrancaLimpa = (t: string) => {
  const s = textoSabe(t);
  return /[`*_]|\[\[|^\s*([-•#>|]|\d+[.)])\s/m.test(s) ? soTexto(s) : s;
};

export const quemDisse = (quem: string) => (quem === "felipe" ? "Você" : quem === "alice" ? "Alice" : quem);

const ddmm = (iso: string, agora: Date) => {
  const d = new Date(iso);
  const ano = d.getFullYear() === agora.getFullYear() ? "" : `/${d.getFullYear()}`;
  return `${d.getDate()}/${d.getMonth() + 1}${ano}`;
};
/** "2026-12-28" como meio-dia daqui: virar data não pode trocar de dia pelo fuso. */
export const doDia = (dia: string) => `${dia}T12:00:00`;

/** "hoje", "ontem", "22/12", "2/11/2025" */
export const diaSabe = (iso: string, agora: Date) =>
  ({ 0: "hoje", [-1]: "ontem" })[diasAte(iso, agora)] ?? ddmm(iso, agora);
/** Fora de um grupo: "hoje, 9:12", "15/12, 11:30" */
export const quandoSabe = (iso: string, agora: Date) => `${diaSabe(iso, agora)}, ${horaCurta(iso)}`;
/** Dentro de Hoje e Ontem basta a hora. */
export const horaNoGrupo = (iso: string, agora: Date) =>
  diasAte(iso, agora) >= -1 ? horaCurta(iso) : quandoSabe(iso, agora);
/** "8:02 às 9:30", "22/12, 8:02 às 9:30" */
export function periodoDoBloco(b: BlocoZap, agora: Date): string {
  const inicio = horaCurta(b.inicio);
  const fim = horaCurta(b.fim);
  const dia = diasAte(b.fim, agora) >= -1 ? "" : `${ddmm(b.fim, agora)}, `;
  return `${dia}${inicio === fim ? inicio : `${inicio} às ${fim}`}`;
}

const MESES = "Janeiro,Fevereiro,Março,Abril,Maio,Junho,Julho,Agosto,Setembro,Outubro,Novembro,Dezembro".split(",");
/** Hoje, Ontem, Neste mês e, para trás, mês a mês. */
export function grupoSabe(dia: string, agora: Date): string {
  const iso = doDia(dia);
  const n = diasAte(iso, agora);
  if (n >= 0) return "Hoje";
  if (n === -1) return "Ontem";
  const d = new Date(iso);
  if (d.getFullYear() !== agora.getFullYear()) return `${MESES[d.getMonth()]} de ${d.getFullYear()}`;
  return d.getMonth() === agora.getMonth() ? "Neste mês" : MESES[d.getMonth()];
}
export function agruparSabe<T extends { dia: string }>(linhas: T[], agora: Date): { nome: string; linhas: T[] }[] {
  const out: { nome: string; linhas: T[] }[] = [];
  for (const l of linhas) {
    const nome = grupoSabe(l.dia, agora);
    const ultimo = out[out.length - 1];
    if (ultimo?.nome === nome) ultimo.linhas.push(l);
    else out.push({ nome, linhas: [l] });
  }
  return out;
}

export const ICONE_DA_ORIGEM: Record<LembrancaSabe["de"], NomeDesenho> = {
  conversas: "chat",
  whatsapp: "zap",
  relatorios: "rel",
  entendi: "check",
  arquivos: "arquivo",
  outra: "chat",
};
/** De onde veio, em palavras. `nome` é o que vira link, quando há para onde ir. */
export function origemSabe(l: LembrancaSabe): { antes: string; nome?: string; href?: string } {
  if (l.de === "whatsapp") return { antes: `${quemDisse(l.quem)} no WhatsApp` };
  if (l.de === "relatorios")
    return l.relatorio
      ? {
          antes: "Do relatório ",
          nome: l.relatorio.titulo,
          href: `#/frentes/relatorios/${encodeURIComponent(l.relatorio.id)}`,
        }
      : { antes: "De um relatório que não existe mais" };
  if (l.de === "entendi") return { antes: "Você confirmou em O que eu entendi" };
  if (l.de === "arquivos") return { antes: l.fonte ?? "Li num arquivo" };
  if (l.de === "outra") return { antes: "Você me contou" };
  return l.conversa
    ? {
        antes: "Você me contou em ",
        nome: l.conversa.titulo,
        href: hashDaMensagem(l.conversa.id, l.conversa.mensagem_id),
      }
    : { antes: "Você me contou numa conversa que não existe mais" };
}
/** A conversa aberta na mensagem certa. */
export const hashDaMensagem = (conversa: string, mensagem: number) =>
  `#/c/${encodeURIComponent(conversa)}/m/${mensagem}`;

/** "398 lembranças." e "312 vieram de 4 conversas do WhatsApp." */
export function contaSabe(d: ListaSabe, f: FiltrosSabe): { total: string; resto: string } {
  const { mensagens, conversas } = d.whatsapp;
  const resto =
    !f.de && mensagens
      ? `${mensagens.toLocaleString("pt-BR")} ${mensagens === 1 ? "veio" : "vieram"} de ${contagem(conversas, "conversa", "conversas")} do WhatsApp.`
      : "";
  return { total: `${contagem(d.total, "lembrança", "lembranças")}.`, resto };
}

export function fraseDeUso(d: DetalheSabe, agora: Date): { antes: string; titulo: string; href: string } | null {
  const u = d.usos.ultima;
  if (!u) return null;
  const href = hashDaMensagem(u.conversa_id, u.mensagem_id);
  const dia = diaSabe(u.em, agora);
  const quando = /^\d/.test(dia) ? `em ${dia}` : dia;
  return d.usos.respostas === 1
    ? { antes: `Usei isto em uma resposta ${quando}, em `, titulo: u.titulo, href }
    : { antes: `Usei isto em ${d.usos.respostas} respostas. A última foi ${quando}, em `, titulo: u.titulo, href };
}

export const NOME_DO_TIPO: Record<OpcoesSabe["de"]["tipos"][number]["id"], string> = {
  conversas: "Conversas comigo",
  whatsapp: "WhatsApp",
  relatorios: "Relatórios das frentes",
  entendi: "O que eu entendi",
  arquivos: "Arquivos e pastas",
};

export type OpcaoFiltro = { valor: string; nome: string; n?: number; recuo?: boolean };
export type CampoFiltro = "de" | "quem" | "frente" | "quando";
export const ROTULO_FILTRO: Record<CampoFiltro, string> = {
  de: "De onde veio",
  quem: "Quem disse",
  frente: "Frente",
  quando: "Quando",
};

/** As escolhas de um filtro. Sem `o` (ainda carregando), só a primeira. */
export function opcoesDoFiltro(campo: CampoFiltro, o: OpcoesSabe | null): OpcaoFiltro[] {
  if (campo === "de")
    return [
      { valor: "", nome: "Qualquer lugar", n: o?.de.todos },
      ...(o?.de.tipos ?? []).flatMap((t) => [
        { valor: t.id, nome: NOME_DO_TIPO[t.id], n: t.n },
        ...(t.id === "whatsapp"
          ? (o?.de.whatsapp ?? []).map((c) => ({ valor: `whatsapp:${c.id}`, nome: c.nome, n: c.n, recuo: true }))
          : []),
      ]),
    ];
  if (campo === "quem")
    return [
      { valor: "", nome: "Todo mundo" },
      ...(o?.quem ?? []).map((p) => ({
        valor: p.id,
        nome: p.id === "alice" ? "Alice, nos relatórios" : quemDisse(p.id),
        n: p.n,
      })),
    ];
  if (campo === "frente")
    return [
      { valor: "", nome: "Qualquer frente" },
      ...(o?.frentes ?? []).map((f) => ({ valor: f.id, nome: f.nome, n: f.n })),
      { valor: "nenhuma", nome: "Sem frente", n: o?.sem_frente },
    ];
  return [
    { valor: "", nome: "Qualquer data" },
    { valor: "semana", nome: "Últimos 7 dias" },
    { valor: "mes", nome: "Último mês" },
    { valor: "ano", nome: "Este ano" },
    { valor: "datas", nome: "Escolher as datas" },
  ];
}

const isoDia = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** "Últimos 7 dias" vira o primeiro dia da janela. */
export function desdeQuando(valor: string, agora: Date): string {
  const d = new Date(agora);
  if (valor === "semana") d.setDate(d.getDate() - 6);
  else if (valor === "mes") d.setMonth(d.getMonth() - 1);
  else if (valor === "ano") d.setMonth(0, 1);
  else return "";
  return isoDia(d);
}
/** "22/12" ou "2/11/2025" digitado no celular. "" quando vazio e null quando não dá para entender. */
export function lerDia(texto: string, agora: Date): string | null {
  const t = texto.trim();
  if (!t) return "";
  const m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(t);
  if (!m) return null;
  const [dia, mes] = [Number(m[1]), Number(m[2]) - 1];
  let ano = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : agora.getFullYear();
  // sem o ano, "22/12" escrito em janeiro é o dezembro que passou
  if (!m[3] && new Date(ano, mes, dia) > agora) ano -= 1;
  const d = new Date(ano, mes, dia);
  return d.getMonth() === mes && d.getDate() === dia ? isoDia(d) : null;
}
export function valorDoQuando(f: FiltrosSabe, agora: Date): string {
  if (!f.desde && !f.ate) return "";
  if (!f.ate) for (const v of ["semana", "mes", "ano"]) if (f.desde === desdeQuando(v, agora)) return v;
  return "datas";
}
export function rotuloDasDatas(f: FiltrosSabe, agora: Date): string {
  const d = (x: string) => ddmm(doDia(x), agora);
  if (f.desde && f.ate) return f.desde === f.ate ? d(f.desde) : `${d(f.desde)} a ${d(f.ate)}`;
  return f.desde ? `Desde ${d(f.desde)}` : `Até ${d(f.ate)}`;
}

/** O que o filtro ligado mostra no botão, ou "" se ele está desligado. */
export function escolhaDoFiltro(campo: CampoFiltro, f: FiltrosSabe, o: OpcoesSabe | null, agora: Date): string {
  const valor = campo === "quando" ? valorDoQuando(f, agora) : f[campo];
  if (!valor) return "";
  if (valor === "datas") return rotuloDasDatas(f, agora);
  return opcoesDoFiltro(campo, o).find((x) => x.valor === valor)?.nome ?? ROTULO_FILTRO[campo];
}

/** "de Rafa": o nome vai sem artigo, para não supor o gênero de ninguém. */
const deQuem = (quem: string) => (quem === "felipe" ? "seu" : quem === "alice" ? "da Alice" : `de ${quem}`);

/** " na frente Casa", " no grupo Festa da Bia", " de Rafa nos últimos 7 dias" */
export function filtrosEmFrase(f: FiltrosSabe, o: OpcoesSabe | null, agora: Date): string {
  const partes: string[] = [];
  if (f.quem) partes.push(deQuem(f.quem));
  if (f.de) {
    const nome = escolhaDoFiltro("de", f, o, agora);
    partes.push(
      f.de.startsWith("whatsapp:")
        ? `em ${nome}`
        : ({
            conversas: "nas conversas comigo",
            whatsapp: "no WhatsApp",
            relatorios: "nos relatórios",
            entendi: "em O que eu entendi",
            arquivos: "nos arquivos e pastas",
          }[f.de] ?? ""),
    );
  }
  if (f.frente)
    partes.push(f.frente === "nenhuma" ? "sem frente" : `na frente ${escolhaDoFiltro("frente", f, o, agora)}`);
  const quando = valorDoQuando(f, agora);
  if (quando)
    partes.push(
      { semana: "nos últimos 7 dias", mes: "no último mês", ano: "este ano" }[quando] ??
        rotuloDasDatas(f, agora)
          .replace(/^(Desde|Até)/, (x) => x.toLowerCase())
          .replace(/^(\d.*) a /, "de $1 a "),
    );
  return partes.filter(Boolean).join(" ");
}

// ------------------------------------------------------------------ esquecer

/** De quem são, quando o filtro é de uma conversa só: "do grupo Festa da Bia", "da conversa Ana". */
export function daConversa(nome: string): string {
  return /^grupo /i.test(nome) ? `do grupo ${nome.slice(6)}` : `da conversa ${nome}`;
}
export const soDeUmaConversa = (f: FiltrosSabe) =>
  f.de.startsWith("whatsapp:") && !f.quem && !f.frente && !f.desde && !f.ate;

/** "Selecionar as 164 do grupo Festa da Bia" */
export function ofertaDeTodas(f: FiltrosSabe, o: OpcoesSabe | null, total: number, agora: Date): string {
  const n = total.toLocaleString("pt-BR");
  if (soDeUmaConversa(f)) return `Selecionar as ${n} ${daConversa(escolhaDoFiltro("de", f, o, agora))}`;
  return `Selecionar as ${n} ${temFiltro(f) ? "deste filtro" : "desta busca"}`;
}

export type PedidoEsquecer = {
  escolha: EscolhaSabe;
  previa: PreviaEsquecer;
  /** o filtro inteiro de uma conversa do WhatsApp: "do grupo Festa da Bia" */
  da?: string;
};
export function tituloDeVarias({ previa, da }: PedidoEsquecer): string {
  const n = previa.total.toLocaleString("pt-BR");
  if (previa.total === 1) return "Esquecer isto?";
  if (previa.total <= MUITAS && !da) return `Esquecer ${n} de uma vez?`;
  if (da) return `Esquecer as ${n} mensagens ${da}?`;
  return `Esquecer as ${n} lembranças que você marcou?`;
}
export function textoDeVarias({ previa }: PedidoEsquecer, agora: Date): string {
  const so = previa.whatsapp === previa.total;
  const janela =
    previa.total > MUITAS && previa.de && previa.ate
      ? `${so ? "São mensagens" : "São"} de ${diaSabe(doDia(previa.de), agora)} até ${diaSabe(doDia(previa.ate), agora)}. `
      : "";
  const zap = previa.whatsapp
    ? `No seu WhatsApp ${so && previa.total > MUITAS ? "elas" : "as mensagens"} continuam lá. `
    : "";
  return `${janela}Não uso mais nenhuma delas. ${zap}Não dá para desfazer.`;
}
/** No celular a pergunta cabe numa frase: "14 mensagens do grupo Festa da Bia, de hoje, e 1 coisa que você me contou
 * ontem. Não uso mais nenhuma delas. …" */
export function textoDeVariasNoCelular(p: PedidoEsquecer, agora: Date): string {
  const { previa, da } = p;
  if (previa.total > MUITAS || da || !previa.resumo.length) return textoDeVarias(p, agora);
  const de = (iso: string) => {
    const dia = diaSabe(iso, agora);
    return /^\d/.test(dia) ? `em ${dia}` : dia;
  };
  const blocos = new Map<string, { n: number; nome: string; dia: string }>();
  const soltas: LembrancaSabe[] = [];
  for (const x of previa.resumo) {
    if (x.tipo === "lembranca" && !x.whatsapp) {
      soltas.push(x);
      continue;
    }
    const b =
      x.tipo === "whatsapp"
        ? { n: x.n, nome: x.conversa.nome, dia: diaSabe(x.fim, agora) }
        : { n: 1, nome: x.whatsapp?.nome ?? "", dia: diaSabe(x.em, agora) };
    const chave = `${b.nome}|${b.dia}`;
    blocos.set(chave, { ...b, n: b.n + (blocos.get(chave)?.n ?? 0) });
  }
  const outras = previa.total - previa.whatsapp;
  // a prévia traz só as primeiras linhas: se faltar alguma, a frase fica com as contas
  const cortou = soltas.length < outras || [...blocos.values()].reduce((n, b) => n + b.n, 0) < previa.whatsapp;
  const partes =
    cortou || blocos.size > 2
      ? previa.whatsapp
        ? [`${contagem(previa.whatsapp, "mensagem", "mensagens")} do WhatsApp`]
        : []
      : [...blocos.values()].map((b) => `${contagem(b.n, "mensagem", "mensagens")} ${daConversa(b.nome)}, de ${b.dia}`);
  if (outras) {
    const dias = new Set(soltas.map((x) => de(x.em)));
    const quando = !cortou && dias.size === 1 ? ` ${[...dias][0]}` : "";
    partes.push(
      cortou || soltas.some((x) => x.quem !== "felipe")
        ? contagem(
            outras,
            previa.whatsapp ? "outra lembrança" : "lembrança",
            previa.whatsapp ? "outras lembranças" : "lembranças",
          )
        : `${contagem(outras, "coisa", "coisas")} que você me contou${quando}`,
    );
  }
  const ultima = partes.pop();
  const lista = partes.length
    ? `${partes.join(", ")}${/, de [^,]+$/.test(partes[partes.length - 1]) ? "," : ""} e ${ultima}`
    : ultima;
  return `${lista}. ${textoDeVarias(p, agora)}`;
}
export const caixaDaConversa = (conversas: { titulo: string }[]) =>
  conversas.length === 1
    ? `Apagar também a mensagem na conversa ${conversas[0].titulo}`
    : `Apagar também as mensagens nas ${conversas.length} conversas`;
export function fraseDeEsquecidas(n: number, da?: string): string {
  if (n === 1) return "Esqueci.";
  return da ? `Esqueci as ${n.toLocaleString("pt-BR")} mensagens ${da}.` : `Esqueci as ${n.toLocaleString("pt-BR")}.`;
}
/** A linha do resumo na pergunta: "14 mensagens do grupo Festa da Bia". */
export const resumoDoBloco = (b: BlocoZap) => `${b.n} mensagens ${daConversa(b.conversa.nome)}`;

// ------------------------------------------------------------------ procurar

const LIGACOES = new Set(
  "que com sem para por dos das nos nas uma uns umas ele ela meu minha seu sua como qual quando onde".split(" "),
);
const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** As palavras que ele digitou, quando aparecem no texto, vêm marcadas. */
export function realcar(texto: string, termo: string): { texto: string; marcado: boolean }[] {
  const procuradas = new Set(
    (termo.match(/[\p{L}\p{N}]+/gu) ?? []).map(semAcento).filter((p) => p.length >= 3 && !LIGACOES.has(p)),
  );
  const out: { texto: string; marcado: boolean }[] = [];
  for (const p of texto.split(/([\p{L}\p{N}]+)/u)) {
    if (!p) continue;
    const marcado = procuradas.has(semAcento(p));
    const ultimo = out[out.length - 1];
    if (ultimo && !marcado && !ultimo.marcado) ultimo.texto += p;
    else out.push({ texto: p, marcado });
  }
  return out;
}

/** "Não achei nada sobre "seguro do carro" na frente Casa" */
export const naoAchei = (q: string, f: FiltrosSabe, o: OpcoesSabe | null, agora: Date) =>
  `Não achei nada sobre "${q}" ${filtrosEmFrase(f, o, agora)}`.trim();
/** "Nada de Rafa nos últimos 7 dias" */
export const nadaNoFiltro = (f: FiltrosSabe, o: OpcoesSabe | null, agora: Date) =>
  `Nada ${filtrosEmFrase(f, o, agora)}`.trim();

export const PROCURO_PELO_SENTIDO = 'Procuro pelo sentido, e não só pela palavra: "cachorro" também acha o nome dele.';
export const SO_AS_MESMAS_PALAVRAS =
  'Agora só acho quando você usa as mesmas palavras. Procurar "cachorro" não acha o nome dele.';
export const SO_PALAVRAS_NO_CELULAR =
  "Agora só acho quando você usa as mesmas palavras. Dá para mudar nos Ajustes do computador.";
export const FORA_DA_LISTA = (celular = false) =>
  celular
    ? 'Mensagens como "oi" e perguntas para mim ficam fora desta lista e das minhas respostas.'
    : 'Mensagens que não contam nada, como "oi" e perguntas para mim, ficam fora desta lista e das minhas respostas.';

/** Depois de apagar também na conversa que está aberta: as mensagens dele que o PC já não mostra. */
export function comApagadas<B extends { tipo: string }>(
  blocos: B[],
  mensagens: { papel: string; apagada?: boolean }[],
): B[] {
  // as enviadas agora ainda não têm número na tela: o que as liga às do PC é a ordem
  const dele = mensagens.filter((m) => m.papel === "felipe");
  let i = 0;
  return blocos.map((b) => (b.tipo === "felipe" && dele[i++]?.apagada ? { ...b, texto: "", apagada: true } : b));
}
