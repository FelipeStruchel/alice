/**
 * Cofre, dados e notas (canvas "Alice: ferramentas, cofre e mexer no PC"): o que as telas mostram de cada item e as
 * frases das situações. Nenhum tipo daqui traz senha, chave ou valor protegido.
 */
import type { NomeDesenho } from "./desenhos";
import { diaDoMes, horaSemZero } from "./ferramentas";
import { capitalizar } from "./formatos";
import type { Mensagem, Pedido } from "./tipos";

export type TipoItem = "login" | "chave" | "dado" | "nota";
export type Prazo = "vez" | "frente" | "dias" | "sempre";

export type Liberacao = {
  id: string;
  quem: string;
  quem_titulo: string;
  onde: string;
  campo: string;
  prazo: Prazo;
  ate: string | null;
  frente: string;
  criada_em: string;
  sem_perguntar: boolean;
};

export type ItemCofre = {
  id: string;
  tipo: TipoItem;
  nome: string;
  site: string;
  usuario: string;
  serve: string;
  criado_em: string;
  trocado_em: string;
  ciclo: number | null;
  pasta: { id: string; nome: string } | null;
  campos: string[];
  vence_em: string | null;
  dias: number | null;
  situacao: "ok" | "vence_logo" | "venceu";
  quem: Liberacao[];
};
export type UsoDoItem = { campo: string; quem: string; texto: string; em: string };
export type ItemAberto = ItemCofre & { acabaram: Liberacao[]; usos: UsoDoItem[]; abertas: UsoDoItem[] };
export type PastaCofre = { id: string; nome: string; n: number };
export type DaCasa = { nome: string; serve: string; quem: string; criado_em: string };
export type CofreInteiro = { itens: ItemCofre[]; pastas: PastaCofre[]; da_casa: DaCasa[] };

export type Vence = { vence_em: string | null; ciclo: number | null };
export type CampoNovo = { nome: string; valor: string; antes?: string };
export type NovoItem = Partial<Vence> & {
  tipo: TipoItem;
  nome: string;
  site?: string;
  usuario?: string;
  serve?: string;
  campos: CampoNovo[];
  pasta_id?: string | null;
};
export type MudancaDoItem = Partial<Omit<NovoItem, "tipo">> & { nota?: string };
/** Como ele confirmou que é ele: no celular, o aparelho; no PC, o próprio sistema pergunta. */
export type Confirmado = { confirmado_com?: "digital" | "pin"; mesmo_assim?: boolean };

export type OrigemDoDado = { tipo?: string; conversa?: string | null; titulo?: string; quem?: string; em?: string };
export type Dado = {
  id: string;
  sobre: string;
  nome: string;
  valor: string;
  cofre_id: string | null;
  de: OrigemDoDado;
  criado_em: string;
  mudado_em: string;
};
export type NotaCurta = { id: string; nome: string; resumo: string; mudada_em: string };
export type SugestaoGuardar = {
  id: string;
  tipo: "nota" | "dado";
  nome: string;
  sobre: string;
  linhas: [string, string][];
  de: OrigemDoDado;
  em: string;
};
export type DadosENotas = {
  grupos: { sobre: string; itens: Dado[] }[];
  notas: NotaCurta[];
  sugestoes: SugestaoGuardar[];
  sugerir: boolean;
  vazio: boolean;
};
export type NotaAberta = {
  id: string;
  nome: string;
  texto: string;
  de: OrigemDoDado;
  criada_em: string;
  mudada_em: string;
  versoes: { id: number; o_que: "criou" | "mudou" | "completou"; em: string }[];
  usos: { conversa: string; titulo: string; em: string }[];
};

/** Os cartões de dados e cofre embaixo de uma resposta (`pergunta` na API). */
export type CartaoGuardado = { id: string; resolvida: string | null } & (
  | {
      tipo: "dado_guardado";
      dado: string;
      sobre: string;
      nome: string;
      valor: string;
      item?: string;
      no_cofre?: string;
    }
  | { tipo: "dado_trocar"; dado: string; sobre: string; nome: string; valor: string; antes: string; desde: string }
  | { tipo: "dado_guardar"; sobre: string; nome: string; valor: string }
  | {
      tipo: "dado_escrever";
      sobre: string;
      nome: string;
      /** onde ele falou disso antes */
      conversa?: { id: string; mensagem: number; titulo: string };
    }
  | {
      tipo: "nota_sugerida";
      sugestao: string;
      nome: string;
      linhas: [string, string][];
      protegidos?: string[];
      quem?: string;
      nota?: string;
    }
  | { tipo: "nota_completar"; nota: string; nome: string; texto: string }
  | { tipo: "escondido"; parece: string; nome: string; numero: boolean; pediu: boolean }
  | { tipo: "cofre_pedir"; item: TipoItem; nome: string; campo: string; pasta: string; site: string }
  | { tipo: "cofre_mostrar"; item: string; nome: string; tipo_do_item: TipoItem; campo: string }
  | { tipo: "cofre_guardou"; item: string; nome: string; campo: string; pasta: string }
  | { tipo: "cofre_trocar"; pedido: string; item: string; nome: string }
  | { tipo: "ja_sabia"; dia: string; n: number }
);
const TIPOS_DE_CARTAO = ["dado_", "nota_", "cofre_", "escondido", "ja_sabia"];
export const eCartaoGuardado = (p: { tipo: string }): p is CartaoGuardado =>
  TIPOS_DE_CARTAO.some((t) => p.tipo.startsWith(t));

/** Numa resposta antiga ficam as linhas do que já foi guardado; as perguntas saem com o assunto. */
export const soLinha = (c: CartaoGuardado) =>
  c.tipo === "cofre_guardou" || (c.tipo === "dado_guardado" && c.resolvida !== "nao") || c.resolvida === "guardada";
/** "Não é uma chave", conforme o que parecia. */
export const frasesDoEscondido = (c: { parece: string }) => ({ naoEra: `Não é ${c.parece}` });

/** O que vai junto de um clique num cartão. */
export type CliqueGuardado = Partial<Vence> & {
  valor?: string;
  usuario?: string;
  site?: string;
  nome?: string;
  texto?: string;
  pasta_id?: string | null;
  esquecer?: boolean;
  trocar?: boolean;
};

export type Liberar = Partial<Vence> &
  Confirmado & { prazo?: Prazo; valor?: string; so_agora?: boolean; pasta_id?: string | null };

// ------------------------------------------------------------------ os quatro tipos
export const TIPOS_ITEM: Record<
  TipoItem,
  { aba: string; titulo: string; icone: NomeDesenho; sobre: string; botao: string }
> = {
  login: {
    aba: "Login",
    titulo: "Login de um site",
    icone: "pessoa",
    sobre: "Usuário e senha. A Alice preenche a página por você, e nunca lê a senha.",
    botao: "Guardar um login",
  },
  chave: {
    aba: "Chave",
    titulo: "Chave ou token",
    icone: "chave",
    sobre: "O código que um programa usa para entrar, como o de um serviço de clima.",
    botao: "Guardar uma chave",
  },
  dado: {
    aba: "Dado",
    titulo: "Dado protegido",
    icone: "etiqueta",
    sobre: "Um nome e um valor, como o CPF ou o número da carteirinha. Você vê quando quiser, e a Alice usa sem ler.",
    botao: "Guardar um dado",
  },
  nota: {
    aba: "Nota",
    titulo: "Nota segura",
    icone: "nota",
    sobre: "Um texto que só você lê, como as instruções do alarme. A Alice não usa.",
    botao: "Guardar uma nota",
  },
};

export const listaComE = (p: string[]) =>
  p.length > 1 ? `${p.slice(0, -1).join(", ")} e ${p[p.length - 1]}` : (p[0] ?? "");

export function subDoItem(i: ItemCofre): string {
  if (i.tipo === "login") return i.usuario || i.site || "Login de um site";
  if (i.tipo === "chave") return i.serve || "Chave ou token";
  if (i.tipo === "dado") return listaComE(i.campos);
  return "Nota segura, só você abre";
}

const FMT_LONGO = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long" });
const FMT_ANO = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric" });
/** Um dia solto ("2027-01-04") é daqui, não de Londres. */
const data = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
export const ate = (iso: string) => `${data(iso).getDate()}/${data(iso).getMonth() + 1}`;
export const ateLongo = (iso: string) => FMT_LONGO.format(data(iso));
export const comAno = (iso: string) => FMT_ANO.format(data(iso));
const SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
export const semanaEDia = (iso: string) => `${SEMANA[data(iso).getDay()]}, ${ateLongo(iso)}`;

/** "Navegador, até 29/1", "Navegador, só na frente Provas", "Clima". */
export function quemCurto(l: Liberacao): string {
  const nome = l.quem_titulo.replace(" da Alice", "");
  if (l.prazo === "frente") return `${nome}, só na frente ${l.frente}`;
  return l.ate ? `${nome}, até ${ate(l.ate)}` : nome;
}

/** Embaixo de quem pode usar: "Só para entrar em x · até 29 de janeiro". */
export function comoPode(i: ItemCofre, l: Liberacao): string {
  const partes: string[] = [];
  if (i.tipo === "login") partes.push(`Só para entrar em ${l.onde}`);
  else if (i.tipo === "dado") partes.push(l.onde ? `Só ${l.campo}, em ${l.onde}` : `Só ${l.campo}`);
  else partes.push("Usa para funcionar");
  if (l.prazo === "frente") partes.push(`enquanto durar a frente ${l.frente}`);
  else partes.push(l.ate ? `até ${ateLongo(l.ate)}` : "até você tirar");
  return partes.join(" · ");
}

/** O selo de validade: "Vence em 5 dias", "Venceu ontem", "Vence em 10/03", "Não vence". */
export function seloDaValidade(i: Pick<ItemCofre, "vence_em" | "dias" | "situacao">): {
  texto: string;
  tom?: "warn" | "bad";
} {
  if (!i.vence_em || i.dias === null) return { texto: "Não vence" };
  if (i.situacao === "venceu") {
    const d = -i.dias;
    return { texto: d === 0 ? "Venceu hoje" : d === 1 ? "Venceu ontem" : `Venceu em ${ate(i.vence_em)}`, tom: "bad" };
  }
  if (i.situacao === "vence_logo")
    return { texto: i.dias === 1 ? "Vence amanhã" : `Vence em ${i.dias} dias`, tom: "warn" };
  const d = data(i.vence_em);
  return { texto: `Vence em ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}` };
}

export const PRAZOS_DE_VALIDADE: { texto: string; dias: number | null }[] = [
  { texto: "Não vence", dias: null },
  { texto: "30 dias", dias: 30 },
  { texto: "90 dias", dias: 90 },
  { texto: "1 ano", dias: 365 },
];
export function daquiA(dias: number, agora: Date = new Date()): string {
  const d = new Date(agora);
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const enderecoDeSite = (s: string) => /^[^\s]+\.[^\s.]{2,}/.test(s.trim());

/** Uma linha de "O que é" e "Valor" na tela. `antes`: o nome que ela já tinha guardada. */
export type CampoEditado = { id: number; nome: string; valor: string; antes?: string; aberto?: boolean };
let contador = 0;
export const campoVazio = (c: Partial<CampoEditado> = {}): CampoEditado => {
  contador += 1;
  return { nome: "", valor: "", ...c, id: contador };
};
/** Os que têm nome ou valor; os vazios ele nem viu. */
export const preenchidos = (cs: CampoEditado[]) => cs.filter((c) => c.nome.trim() || c.valor.trim());
/** O que falta escrever, ou null se está tudo certo. */
export function oQueFalta(cs: CampoEditado[]): { id: number; texto: string } | null {
  const uteis = preenchidos(cs);
  if (!uteis.length) return { id: cs[0]?.id ?? 0, texto: "Escreva o que é e o valor." };
  for (const c of uteis) {
    if (!c.nome.trim()) return { id: c.id, texto: "Diga o que é este valor." };
    if (!c.valor.trim() && !c.antes)
      return { id: c.id, texto: `Escreva o valor de ${c.nome.trim()} ou tire este campo.` };
  }
  return null;
}

/** "Trocar a senha de Conta de luz", "Trocar a chave do clima" (o nome já começa com "Chave"). */
export const tituloDeTrocar = (i: Pick<ItemCofre, "nome" | "tipo">) =>
  /^(chave|senha|token)\b/i.test(i.nome)
    ? `Trocar ${/^token/i.test(i.nome) ? "o" : "a"} ${i.nome.charAt(0).toLowerCase()}${i.nome.slice(1)}`
    : `Trocar a ${i.tipo === "login" ? "senha" : "chave"} de ${i.nome}`;

/** "Chave trocada. O Clima voltou a funcionar e a próxima troca é em 30 de março de 2027." */
export function fraseDaTroca(i: ItemAberto, tinhaVencido = false): string {
  const partes = [i.tipo === "login" ? "Senha trocada." : "Chave trocada."];
  const con = i.quem.find((q) => q.quem !== "navegador" && q.quem !== "whatsapp");
  const prox = i.vence_em ? `a próxima troca é em ${comAno(i.vence_em)}` : "";
  if (con && i.tipo === "chave")
    partes.push(
      `O ${con.quem_titulo} ${tinhaVencido ? "voltou a funcionar" : "já usa a nova"}${prox && ` e ${prox}`}.`,
    );
  else if (prox) partes.push(`${prox.charAt(0).toUpperCase()}${prox.slice(1)}.`);
  return partes.join(" ");
}

/** O que some se ele apagar um item em uso. */
export function sobreApagar(i: ItemCofre): string {
  const o = { login: "A senha", chave: "A chave", dado: "O valor", nota: "A nota" }[i.tipo];
  const fim = `${o} sai deste computador e não dá para desfazer.`;
  const q = i.quem[0];
  if (!q) return fim;
  const nome = q.quem === "navegador" ? "O Navegador" : `O ${q.quem_titulo}`;
  const isto = { login: "este login", chave: "esta chave", dado: "este dado", nota: "esta nota" }[i.tipo];
  const quando = q.ate ? ` até ${ateLongo(q.ate)}` : "";
  const falta =
    i.tipo === "login" ? " Sem ele, a Alice volta a pedir a senha." : i.tipo === "chave" ? " Sem ela, ele para." : "";
  return `${nome} usa ${isto}${quando}.${falta} ${fim}`;
}

/** "A chave do clima", "A senha de Conta de luz". */
/** "Carteirinha copiada", "CPF copiado", "Medidas copiadas": vai pela primeira palavra do nome. */
export function copiou(nome: string) {
  const [, fem, s] = /^\S*?(a|dade|o)?(s)?$/i.exec(nome.split(/[\s,]/)[0]) ?? [];
  const feminino = /^(a|dade)$/i.test(fem ?? "") && !/^(sistema|programa|problema|mapa|dia)s?\b/i.test(nome);
  return `${nome} copiad${feminino ? "a" : "o"}${s && fem ? "s" : ""}`;
}

const comArtigo = (i: Pick<ItemCofre, "nome" | "tipo">) =>
  i.tipo === "login"
    ? `A senha de ${i.nome}`
    : /^(chave|senha|token)\b/i.test(i.nome)
      ? `${/^token/i.test(i.nome) ? "O" : "A"} ${i.nome.charAt(0).toLowerCase()}${i.nome.slice(1)}`
      : i.nome;
export type VencimentoMarcado = { id: string; item: string; em: string; titulo: string; texto: string };
/** O que cada celular deixa marcado: às 9h do dia em que vence. */
export const vencimentosParaMarcar = (itens: ItemCofre[], agora: Date): VencimentoMarcado[] =>
  itens
    .filter((i) => i.vence_em && new Date(`${i.vence_em.slice(0, 10)}T09:00:00`) > agora)
    .map((i) => ({
      id: `cofre|${i.id}|${i.vence_em}`,
      item: i.id,
      em: new Date(`${(i.vence_em as string).slice(0, 10)}T09:00:00`).toISOString(),
      titulo: `${comArtigo(i)} venceu`,
      texto: i.tipo === "login" || i.tipo === "chave" ? "Toque para trocar." : "Toque para mudar a data.",
    }));

/** Em Avisos: o que venceu ou vence logo, com o que para de funcionar. */
export function avisoDoCofre(i: ItemCofre): { titulo: string; texto: string; troca: boolean } {
  const troca = i.tipo === "login" || i.tipo === "chave";
  const venceu = i.situacao === "venceu";
  const o_que = i.tipo === "login" ? `A senha de ${i.nome}` : i.nome;
  const titulo = `${o_que} ${venceu ? "venceu" : i.dias === 1 ? "vence amanhã" : `vence em ${i.dias} dias`}`;
  const con = i.tipo === "chave" ? i.quem.find((q) => q.quem !== "navegador" && q.quem !== "whatsapp") : undefined;
  const dia = i.vence_em ? `${semanaEDia(i.vence_em)}.` : "";
  if (!venceu) return { titulo, texto: dia, troca };
  return {
    titulo,
    troca,
    texto: con
      ? `O conector ${con.quem_titulo} parou de responder até você trocar a chave.`
      : `Ninguém usa até você ${troca ? "trocar" : "mudar a data"}.`,
  };
}

/** "Hoje, 10:02" ou "28 de nov.", para a lista de usos. */
const mesmoDia = (a: Date, b: Date) => a.toDateString() === b.toDateString();
export function quandoUsou(iso: string, agora: Date = new Date(), longo = false): string {
  const [dia, hora] = diaEHoraDoUso(iso, agora);
  if (dia === "Hoje" || dia === "Ontem") return `${dia}, ${hora}`;
  return longo ? ateLongo(iso) : dia;
}
/** ["Hoje", "10:21"], ["12 de dez.", "19:40"] */
export function diaEHoraDoUso(iso: string, agora: Date = new Date()): [string, string] {
  const d = new Date(iso);
  const ontem = new Date(agora);
  ontem.setDate(ontem.getDate() - 1);
  const dia = mesmoDia(d, agora)
    ? "Hoje"
    : mesmoDia(d, ontem)
      ? "Ontem"
      : diaDoMes(iso).replace(/( de \S{3})\S+$/, "$1.");
  return [dia, horaSemZero(iso)];
}

export const usoComoFrase = (i: ItemCofre, u: UsoDoItem) =>
  i.tipo === "dado" ? `${u.campo}, ${u.texto}` : u.quem === "navegador" ? `Navegador ${u.texto}` : capitalizar(u.texto);

const PASSADO: Record<string, string> = {
  ver: "viu",
  fazer: "fez",
  trazer: "trouxe",
  pôr: "pôs",
  dar: "deu",
  ir: "foi",
};
const noPassado = (v: string) => PASSADO[v] ?? v.replace(/ar$/, "ou").replace(/er$/, "eu").replace(/ir$/, "iu");
/** No celular, uma linha só: "Viu a conta de dezembro", "Carteirinha no site da clínica". */
export function usoCurto(i: ItemCofre, u: UsoDoItem): string {
  if (i.tipo === "dado")
    return `${u.campo} ${u.texto.replace(/^preenchid[oa] /, "").replace(/ que você aprovou$/, "")}`;
  const para = /^entrou .*? para ([a-zà-ú]+r) (.+)$/i.exec(u.texto);
  return para ? capitalizar(`${noPassado(para[1])} ${para[2]}`) : usoComoFrase(i, u);
}

const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Todas as palavras da busca aparecem em algum lugar do item. */
export function casaCom(busca: string, onde: string[]): boolean {
  const tudo = semAcento(onde.join(" "));
  return semAcento(busca)
    .split(/\s+/)
    .every((p) => tudo.includes(p));
}

// ------------------------------------------------------------------ dados e notas
/** De onde veio um dado. `longo`: "8 de dezembro" no lugar de "8/12", como nas sugestões. */
export function deOndeVeio(
  de: OrigemDoDado,
  longo = false,
): { antes: string; titulo?: string; conversa?: string; depois?: string } {
  const d = de.em ? new Date(de.em) : null;
  const dois = (n: number) => String(n).padStart(2, "0");
  const dia = !d ? "" : longo ? `, ${diaDoMes(de.em ?? "")}` : `, ${dois(d.getDate())}/${dois(d.getMonth() + 1)}`;
  if (de.tipo === "whatsapp" && de.quem)
    return { antes: longo ? `${de.quem} escreveu no WhatsApp${dia}` : `${de.quem}, no WhatsApp` };
  if (de.tipo === "relatorio" && de.titulo) return { antes: "Do relatório", titulo: de.titulo };
  if (de.tipo === "conversa")
    return de.conversa && de.titulo
      ? { antes: "Você contou em", titulo: de.titulo, conversa: de.conversa, depois: dia }
      : { antes: `Você contou numa conversa${dia}` };
  return { antes: "Você escreveu aqui" };
}
export const resumoDaSugestao = (s: SugestaoGuardar) => {
  const v = s.linhas.map(([n, t]) => (n && s.tipo === "nota" ? `${n} ${t}` : t));
  return v.length > 4 ? `${v.slice(0, 2).join(", ")}, e mais ${v.length - 2}` : v.join(", ");
};
export const nomeDaSugestao = (s: SugestaoGuardar) => (s.tipo === "dado" && s.sobre ? `${s.sobre}, ${s.nome}` : s.nome);
export function quandoMudou(iso: string, agora: Date = new Date()): string {
  const d = new Date(iso);
  if (mesmoDia(d, agora)) return "Mudou hoje";
  const ontem = new Date(agora);
  ontem.setDate(ontem.getDate() - 1);
  return mesmoDia(d, ontem) ? "Mudou ontem" : ateLongo(iso);
}

// ------------------------------------------------------------------ pedidos em Aprovações
/** O id e o texto das mensagens dele como o núcleo guardou: o que parecia segredo volta escondido. Casa de trás para
 * frente, porque as últimas mensagens dele são as que acabaram de ir. */
export function casarDele<
  A extends { tipo: string },
  B extends A & { tipo: "felipe"; mid?: number; texto: string; apagada?: boolean },
>(blocos: (A | B)[], mensagens: Mensagem[]): (A | B)[] {
  const dele = mensagens.filter((m) => m.papel === "felipe");
  let i = dele.length;
  const r = [...blocos];
  for (let k = r.length - 1; k >= 0; k--) {
    if (r[k].tipo !== "felipe") continue;
    const b = r[k] as B;
    i -= 1;
    if (i < 0) break;
    const { id: mid, texto, apagada } = dele[i];
    if (b.mid !== mid || b.texto !== texto || !!b.apagada !== !!apagada) r[k] = { ...b, mid, texto, apagada };
  }
  return r;
}

/** O texto da nota em blocos de linhas, com os títulos (`# Combate` ou `**Combate**` sozinho na linha) marcados. */
export const partesDaNota = (texto: string): { texto: string; titulo: boolean }[][] =>
  texto
    .trim()
    .split(/\n\s*\n/)
    .map((bloco) =>
      bloco.split("\n").map((l) => {
        const t = /^(?:#{1,4}\s+(.+)|\*\*(.+)\*\*:?)\s*$/.exec(l);
        return t ? { texto: t[1] ?? t[2], titulo: true } : { texto: l, titulo: false };
      }),
    );

export type DadosSegredo = {
  o_que: "campo" | "campo_falta" | "login" | "chave" | "falta" | "venceu";
  quem: string;
  quem_titulo: string;
  resumo: string;
  item_id?: string;
  nome: string;
  campo?: string;
  onde?: string;
  para?: string;
  ajuda?: string;
  link?: string;
  venceu_em?: string;
  prazo?: Prazo;
};
export const dadosSegredo = (p: Pedido): DadosSegredo | null =>
  p.tipo === "segredo" && p.dados && "o_que" in p.dados ? (p.dados as unknown as DadosSegredo) : null;

/** Por quanto tempo liberar: uma chave de conector não vale "só desta vez", ele usa para funcionar. */
/** O conector é quem diz o endereço: só abre se for uma página de verdade, com cadeado. */
export function linkSeguro(link?: string): boolean {
  try {
    return !!link && new URL(link).protocol === "https:";
  } catch {
    return false;
  }
}
export function prazosDoPedido(p: Pedido): { valor: Prazo; texto: string }[] {
  const chave = dadosSegredo(p)?.o_que === "chave";
  const frente = p.frentes[0]?.nome;
  return [
    ...(chave
      ? [{ valor: "sempre" as const, texto: "Até eu tirar" }]
      : [{ valor: "vez" as const, texto: "Só desta vez" }]),
    ...(frente ? [{ valor: "frente" as const, texto: `Enquanto durar a frente ${frente}` }] : []),
    { valor: "dias" as const, texto: "Por 7 dias" },
    ...(chave ? [] : [{ valor: "sempre" as const, texto: "Até eu tirar" }]),
  ];
}
export const textoDoCofreNaMensagem = (destino: string) =>
  `${destino} vai ver o valor. Se ele se repetir na conversa, a Alice também vê.`;
export const subDoLogin = (i: { usuario: string; pasta: string }) =>
  [i.usuario, i.pasta ? `da pasta ${i.pasta}` : "do cofre"].filter(Boolean).join(", ");

export type LoginsDoCofre = {
  do_cofre?: {
    id: string;
    nome: string;
    usuario: string;
    site: string;
    pasta: string;
    situacao: ItemCofre["situacao"];
  }[];
  recusado?: { id: string; nome: string };
  parece?: { id: string; nome: string; site: string; aberta: string };
  /** o usuário já entrou num passo antes; agora é só a senha */
  continua?: boolean;
};

/** Um pedaço de mensagem que entra só na hora de mandar: {{cofre:Plano de saúde/Carteirinha}}. */
const LUGAR = /\{\{\s*cofre:([^/{}|]+)(?:\/([^{}|]+))?(?:\|[^{}]*)?\s*\}\}/g;
export type PedacoDaMensagem = { texto: string; cofre?: boolean };
export function pedacosDoCofre(texto: string): PedacoDaMensagem[] {
  const out: PedacoDaMensagem[] = [];
  let i = 0;
  for (const m of texto.matchAll(LUGAR)) {
    if (m.index > i) out.push({ texto: texto.slice(i, m.index) });
    out.push({
      texto: [m[1], m[2]]
        .filter(Boolean)
        .map((x) => x.trim())
        .join(", "),
      cofre: true,
    });
    i = m.index + m[0].length;
  }
  if (i < texto.length) out.push({ texto: texto.slice(i) });
  return out;
}
export const temDoCofre = (texto: string) => texto.search(LUGAR) >= 0;

/** Na hora de editar, o lugar do cofre aparece como [Plano de saúde, Carteirinha]; ao mandar, volta a ser o lugar. */
const lugaresDe = (original: string) =>
  [...original.matchAll(LUGAR)].map((m) => ({ lugar: m[0], nome: pedacosDoCofre(m[0])[0].texto }));
export const paraEditar = (texto: string) =>
  lugaresDe(texto).reduce((t, l) => t.replaceAll(l.lugar, () => `[${l.nome}]`), texto);
export const deEditado = (editado: string, original: string) =>
  lugaresDe(original).reduce((t, l) => t.replaceAll(`[${l.nome}]`, () => l.lugar), editado);
/** O aviso embaixo do texto que ele está editando: o que vem do cofre, ou o que ele tirou. */
export function avisoAoEditar(editado: string, original: string): string | null {
  const nomes = lugaresDe(original).map((l) => l.nome);
  if (!nomes.length) return null;
  const fora = nomes.filter((n) => !editado.includes(`[${n}]`));
  return fora.length
    ? `A mensagem vai sem ${listaComE(fora)}. Para levar, escreva [${fora[0]}] no lugar.`
    : "O que está entre colchetes vem do cofre na hora de enviar. Mude só o resto do texto.";
}

/** O que a Alice tirou da mensagem aparece como "escondido por segurança"; o que é do cofre, pelo nome. */
const ESCONDIDO = /\[REDIGIDO:([^\]]*)\]/g;
export type PedacoEscondido = { texto: string; escondido?: "seguranca" | "cofre" };
export function pedacosEscondidos(texto: string): PedacoEscondido[] {
  const out: PedacoEscondido[] = [];
  let i = 0;
  for (const m of texto.matchAll(ESCONDIDO)) {
    if (m.index > i) out.push({ texto: texto.slice(i, m.index) });
    const doCofre = m[1].startsWith("cofre:") && m[1] !== "cofre:escondido";
    out.push(
      doCofre
        ? { texto: m[1].slice(6), escondido: "cofre" }
        : { texto: "escondido por segurança", escondido: "seguranca" },
    );
    i = m.index + m[0].length;
  }
  if (i < texto.length) out.push({ texto: texto.slice(i) });
  return out;
}

/** O nome da conversa tirado da primeira mensagem, sem as marcas do que foi escondido. */
export const comecoDaConversa = (texto: string) => texto.replace(/\s*\[REDIGIDO:[^\]]*\]/g, "…").slice(0, 60);
