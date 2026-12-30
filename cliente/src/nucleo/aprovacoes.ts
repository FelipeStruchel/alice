/** O que o PC e o celular dividem nas telas de Aprovações e WhatsApp: textos, agrupamentos e a comparação. */
import { haQuanto, metaDaFerramenta } from "./ferramentas";
import { grupo } from "./formatos";
import type { ConexaoWhatsApp, DadosConvite, DadosNavegador, Pedido, ResumoWhatsApp } from "./tipos";

const fmtHora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const fmtDiaMes = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });

/** "21:14" */
export const hora = (iso: string) => fmtHora.format(new Date(iso));
/** "14/12" */
export const diaMes = (iso: string) => fmtDiaMes.format(new Date(iso));

/** "hoje 21:14", "ontem 18:03" ou "14/12 09:00" */
export function quando(iso: string, agora: Date = new Date()): string {
  const g = grupo(iso, agora);
  if (g === "Hoje") return `hoje ${hora(iso)}`;
  if (g === "Ontem") return `ontem ${hora(iso)}`;
  return `${diaMes(iso)} ${hora(iso)}`;
}

/** O texto que sai de verdade: sem as marcas [[ ]] de memória. */
export const semMarcas = (t: string) => t.replace(/\[\[([\s\S]+?)\]\]/g, "$1");

/** O resumo de uma ação ou sugestão em pedaços: **nome** sai em negrito, como no design ("Criar o evento **X**"). */
export function negritos(t: string): { texto: string; forte: boolean }[] {
  return t
    .split(/\*\*([\s\S]+?)\*\*/g)
    .map((texto, i) => ({ texto, forte: i % 2 === 1 }))
    .filter((x) => x.texto);
}

/** O trecho marcado ([[ ]]) do rascunho que veio desta lembrança, se houver: é o que a lista "O que ela usou" mostra. */
export function trechoDaLembranca(rascunho: string, lembranca: string): string | null {
  const l = lembranca.toLocaleLowerCase("pt-BR");
  for (const m of rascunho.matchAll(/\[\[([\s\S]+?)\]\]/g))
    if (l.includes(m[1].toLocaleLowerCase("pt-BR"))) return m[1];
  return null;
}

export const ROTULO_TIPO: Record<Pedido["tipo"], string> = {
  mensagem: "Mensagem em seu nome",
  ferramenta: "Ação de ferramenta",
  segredo: "Pedido de segredo",
  frente: "Sugestão da Alice",
  navegador: "Ação no navegador",
  convite: "Convite em seu nome",
};

/** Uma ação de ferramenta leva o nome do conector ("Google Agenda"). */
export const rotuloDoPedido = (p: Pedido) =>
  p.arquivo ? "Mensagem com arquivo" : (texto(p.dados, "acao") && texto(p.dados, "ferramenta")) || ROTULO_TIPO[p.tipo];

const GRUPO_TIPO: Record<Pedido["tipo"], string> = {
  mensagem: "Mensagens em seu nome",
  ferramenta: "Ações de ferramenta",
  segredo: "Pedidos de segredo",
  frente: "Sugestões da Alice",
  navegador: "Navegador",
  convite: "Convites em seu nome",
};

const texto = (d: Record<string, unknown> | null, k: string) => (d && typeof d[k] === "string" ? (d[k] as string) : "");

// --- navegador -------------------------------------------------------------------------------

/** Os dados de um pedido do navegador (ou null, se não for um). */
export const dadosNav = (p: Pedido): DadosNavegador | null =>
  p.tipo === "navegador" && p.dados ? (p.dados as unknown as DadosNavegador) : null;

/** Passo dele que o app preenche: login, senha ou código, com os campos que a Alice achou. */
export const ehLogin = (d: DadosNavegador | null) =>
  !!d && d.pedido === "hand_off" && ["login", "senha", "2fa"].includes(d.handoff ?? "") && d.campos.length > 0;

/** Usuário e senha de um site: entra com o cofre ou com o que ele digitar (o código que o site manda não é daqui). */
export const loginNoSite = (d: DadosNavegador | null) =>
  ehLogin(d) && d?.handoff === "login" && d.campos.some((c) => c.chave !== "codigo");
/** O site imita o endereço de um login do cofre: ela parou antes de preencher. */
export const pareceGolpe = (d: DadosNavegador | null) => !!(d as { parece?: unknown } | null)?.parece;

/** "Ação no navegador", "Login no navegador" ou "Passo seu no navegador". */
export function rotuloNav(d: DadosNavegador): string {
  if (d.pedido === "confirmacao") return "Ação no navegador";
  if (loginNoSite(d)) return "Navegador";
  return ["login", "senha", "2fa"].includes(d.handoff ?? "") ? "Login no navegador" : "Passo seu no navegador";
}

/** O site sem o "www." do começo, como o design mostra na etiqueta ("amazon.com.br"). */
export const siteCurto = (dominio: string | null) => (dominio ?? "").replace(/^www\./, "");

/** "Ícone do app no celular" sem as aspas e o papel ("textbox"): o título da ação no cartão. */
export function tituloDaAcao(d: DadosNavegador): string {
  if (d.pedido === "hand_off") {
    if (d.handoff === "captcha") return "Resolver o desafio “Não sou um robô”";
    if (d.handoff === "2fa" || d.campos.every((c) => c.chave === "codigo")) return "Código de verificação";
    return `Entrar na sua conta em ${d.dominio ?? "um site"}`;
  }
  const nome = /"([^"]+)"/.exec(d.elemento)?.[1];
  if (d.acao === "click") return nome ? `Clicar em “${nome}”` : d.efeito;
  if (d.acao === "type" || d.acao === "fill_form") return nome ? `Digitar em “${nome}”` : d.efeito;
  if (d.acao === "select_option") return nome ? `Escolher em “${nome}”` : d.efeito;
  return d.efeito;
}

/** Por que a ação pede o sim, em palavras do Felipe. */
export function porQuePede(d: DadosNavegador): string {
  if (d.sensivel) return "";
  if (/confirmação para escrever/.test(d.motivo))
    return `Pede o seu sim porque o ${d.dominio ?? "site"} está como confirmar na sua lista de sites.`;
  return d.motivo;
}

/** A linha cinza ao lado do tipo: para quem, por onde e quando, conforme a situação. */
export function metaDoPedido(p: Pedido, agora: Date = new Date(), curta = false): string {
  if (p.tipo === "convite") return metaDoConvite(p, agora, curta);
  if (p.tipo === "ferramenta" && p.dados?.acao) return metaDaFerramenta(p, agora, curta);
  const nav = dadosNav(p);
  if (p.estado === "pendente" && nav && loginNoSite(nav)) {
    const o_que = pareceGolpe(nav) ? "Parei antes de entrar" : "Entrar na sua conta";
    return `${o_que} · ${haQuanto(p.criado_em, agora)}`;
  }
  if (p.estado === "pendente" && p.tipo === "segredo" && texto(p.dados, "quem_titulo"))
    return `${texto(p.dados, "quem_titulo")} · ${haQuanto(p.criado_em, agora)}`;
  if (nav) {
    const partes = [siteCurto(nav.dominio)];
    if (!curta && nav.titulo && p.estado === "pendente" && nav.pedido === "confirmacao")
      partes.push(`aba “${nav.titulo}”`);
    const em = (iso: string | null) => (iso ? (curta ? hora(iso) : quando(iso, agora)) : "");
    if (p.estado === "pendente") partes.push(em(p.criado_em));
    else if (p.estado === "feita")
      partes.push(`${nav.pedido === "hand_off" ? "feito" : "feita"} ${em(p.resolvido_em)}`);
    else if (p.estado === "falhou") partes.push(`aprovada ${em(p.aprovado_em)}`);
    else if (p.estado === "recusada") partes.push(`recusada por você ${em(p.resolvido_em)}`);
    else if (p.estado === "vencida") partes.push(`venceu ${em(p.resolvido_em)}`);
    else partes.push(`cancelado ${em(p.resolvido_em)}`);
    return partes.filter(Boolean).join(" · ");
  }
  const para =
    p.tipo === "mensagem"
      ? `Para ${p.destino}`
      : texto(p.dados, "ferramenta") || texto(p.dados, "quem_titulo") || texto(p.dados, "quem");
  const partes: string[] = para ? [para] : [];
  const em = (iso: string | null) => (iso ? (curta ? hora(iso) : quando(iso, agora)) : "");
  // Em Aprovadas, como no design: "aprovada 03:50" e "enviada 21:16" hoje, "enviada ontem 18:03" antes.
  const emFeita = (iso: string | null) => (iso && !curta && grupo(iso, agora) === "Hoje" ? hora(iso) : em(iso));
  switch (p.estado) {
    case "pendente":
      if (p.arquivo) partes.splice(0, 1, `WhatsApp para ${p.destino}`);
      else if (p.tipo === "mensagem" && !curta) partes.push("WhatsApp");
      partes.push(em(p.criado_em));
      break;
    case "enviada":
      partes.push(curta ? em(p.resolvido_em) : `enviada ${emFeita(p.resolvido_em)}`);
      break;
    case "aprovada":
    case "falhou":
      if (!curta) partes.push(`aprovada ${emFeita(p.aprovado_em)}`);
      break;
    case "feita":
      partes.push(`feita ${em(p.resolvido_em)}`);
      break;
    case "recusada":
      if (p.nota) partes.push(`envio cancelado por você ${em(p.resolvido_em)}`);
      else partes.push(`${p.tipo === "segredo" ? "negado" : "recusada"} por você ${em(p.resolvido_em)}`);
      break;
    case "descartada":
      partes.push(`descartada pela Alice ${em(p.resolvido_em)}`);
      break;
    case "cancelada":
      partes.push(`aprovação cancelada ${em(p.resolvido_em)}`);
      break;
    case "vencida":
      partes.push(`venceu ${em(p.resolvido_em)}`);
      break;
  }
  return partes.filter(Boolean).join(" · ");
}

/** De onde veio o rascunho: a Alice sugeriu (alguém perguntou) ou ele pediu numa conversa. */
export function origemDoPedido(p: Pedido): string | null {
  if (p.tipo !== "mensagem") return null;
  if (p.origem === "pedido") {
    return p.conversa_origem_titulo
      ? `Você pediu na conversa ${p.conversa_origem_titulo}.`
      : "Você pediu numa conversa com a Alice.";
  }
  if (p.responde)
    return `A Alice sugeriu: ${p.responde.nome} perguntou às ${hora(p.responde.em)} e você ainda não respondeu.`;
  return p.por_que ? `A Alice sugeriu: ${p.por_que}` : "A Alice sugeriu.";
}

/** "Aprovada por você no celular, com a digital" ou "Aprovada no PC". */
export function ondeAprovou(p: Pedido): string {
  if (p.aprovado_onde === "celular") {
    const com = p.confirmado_com === "pin" ? "com o PIN" : "com a digital";
    return `Aprovada por você no celular, ${com}`;
  }
  return "Aprovada no PC";
}

export const nomesDasFrentes = (nomes: string[]) =>
  nomes.length <= 1 ? (nomes[0] ?? "") : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;

// --- agrupar --------------------------------------------------------------------------------

export type Agrupar = "frente" | "tipo" | "data";
export type GrupoPedidos = { chave: string; titulo: string; conta: string; itens: Pedido[] };
export const SEM_FRENTE = "sem-frente";

function conta(itens: Pedido[]): string {
  const sugestoes = itens.every((p) => p.tipo === "frente");
  const n = itens.length;
  if (itens.every((p) => p.tipo === "navegador")) {
    // "2 ações e 1 passo seu", como no design
    const passos = itens.filter((p) => dadosNav(p)?.pedido === "hand_off").length;
    const acoes = n - passos;
    const partes = [];
    if (acoes) partes.push(acoes === 1 ? "1 ação" : `${acoes} ações`);
    if (passos) partes.push(passos === 1 ? "1 passo seu" : `${passos} passos seus`);
    return partes.join(" e ");
  }
  if (sugestoes) return n === 1 ? "1 sugestão" : `${n} sugestões`;
  return n === 1 ? "1 pedido" : `${n} pedidos`;
}

export function agrupar(itens: Pedido[], por: Agrupar, agora: Date = new Date()): GrupoPedidos[] {
  const mapa = new Map<string, GrupoPedidos>();
  const pegar = (chave: string, titulo: string) => {
    let g = mapa.get(chave);
    if (!g) {
      g = { chave, titulo, conta: "", itens: [] };
      mapa.set(chave, g);
    }
    return g;
  };
  for (const p of itens) {
    if (por === "frente") {
      const f = p.frentes[0];
      pegar(f ? f.id : SEM_FRENTE, f ? f.nome : "Sem frente").itens.push(p);
    } else if (por === "tipo") {
      pegar(p.tipo, GRUPO_TIPO[p.tipo]).itens.push(p);
    } else {
      // uma ação de ferramenta que ainda anda fica no alto, em "Agora"
      const g =
        p.tipo === "ferramenta" && p.estado === "aprovada" ? "Agora" : grupo(p.resolvido_em ?? p.atualizado_em, agora);
      pegar(g, g).itens.push(p);
    }
  }
  const grupos = [...mapa.values()];
  for (const g of grupos) g.conta = conta(g.itens);
  if (por === "frente")
    grupos.sort((a, b) => (a.chave === SEM_FRENTE ? 1 : b.chave === SEM_FRENTE ? -1 : b.itens.length - a.itens.length));
  if (por === "data") grupos.sort((a, b) => Number(b.chave === "Agora") - Number(a.chave === "Agora"));
  if (por === "tipo") {
    const ordem = ["navegador", "mensagem", "convite", "ferramenta", "segredo", "frente"];
    grupos.sort((a, b) => ordem.indexOf(a.chave) - ordem.indexOf(b.chave));
  }
  return grupos;
}

/** As linhas do filtro por frente: Todas, cada frente com pedidos e Sem frente. */
export function filtroDeFrentes(itens: Pedido[]): { chave: string; nome: string; n: number }[] {
  const linhas = new Map<string, { chave: string; nome: string; n: number }>();
  let sem = 0;
  for (const p of itens) {
    if (!p.frentes.length) sem++;
    for (const f of p.frentes) {
      const l = linhas.get(f.id) ?? { chave: f.id, nome: f.nome, n: 0 };
      l.n++;
      linhas.set(f.id, l);
    }
  }
  // Mais pedidos primeiro; no empate, na ordem em que aparecem na fila (a mesma dos grupos), como no design.
  const lista = [...linhas.values()].sort((a, b) => b.n - a.n);
  return [
    { chave: "todas", nome: "Todas", n: itens.length },
    ...lista,
    ...(sem ? [{ chave: SEM_FRENTE, nome: "Sem frente", n: sem }] : []),
  ];
}

export function filtrar(itens: Pedido[], chave: string): Pedido[] {
  if (chave === "todas") return itens;
  if (chave === SEM_FRENTE) return itens.filter((p) => !p.frentes.length);
  return itens.filter((p) => p.frentes.some((f) => f.id === chave));
}

// --- o que ele mudou ------------------------------------------------------------------------

export type Trecho = { tipo: "igual" | "tirou" | "pos"; texto: string };

/** Comparação por palavras entre o que a Alice escreveu e o que saiu (para "Editada por você"). */
export function comparar(antes: string, depois: string): Trecho[] {
  const a = antes.split(/(\s+)/).filter(Boolean);
  const b = depois.split(/(\s+)/).filter(Boolean);
  const n = a.length;
  const m = b.length;
  if (n * m > 250_000) return [{ tipo: "pos", texto: depois }];
  const t: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const saida: Trecho[] = [];
  const por = (tipo: Trecho["tipo"], s: string) => {
    const u = saida[saida.length - 1];
    if (u && u.tipo === tipo) u.texto += s;
    else saida.push({ tipo, texto: s });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      por("igual", a[i]);
      i++;
      j++;
    } else if (t[i + 1][j] >= t[i][j + 1]) por("tirou", a[i++]);
    else por("pos", b[j++]);
  }
  while (i < n) por("tirou", a[i++]);
  while (j < m) por("pos", b[j++]);
  // espaço sozinho entre duas mudanças fica neutro, para a leitura não picotar
  return saida.map((s) => (s.tipo !== "igual" && !s.texto.trim() ? { tipo: "igual", texto: s.texto } : s));
}

// --- WhatsApp -------------------------------------------------------------------------------

export type Tom = "ok" | "warn" | "bad" | "neutro";

export function estadoDoZap(r: { configurado: boolean; conexao: ConexaoWhatsApp; pausado?: boolean }): {
  tom: Tom;
  linha: string;
} {
  if (!r.configurado) return { tom: "neutro", linha: "WhatsApp não configurado" };
  if (r.conexao === "conectado")
    return { tom: r.pausado ? "warn" : "ok", linha: r.pausado ? "WhatsApp: leitura pausada" : "WhatsApp conectado" };
  if (r.conexao === "vincular") return { tom: "warn", linha: "WhatsApp: vincular de novo" };
  if (r.conexao === "parado") return { tom: "bad", linha: "WhatsApp parado" };
  return { tom: "neutro", linha: "WhatsApp desvinculado" };
}

/** Quantos segundos faltam até `iso` (para o "muda sozinho em 18 s"). */
export const segundosAte = (iso: string | null | undefined, agora = Date.now()) =>
  iso ? Math.max(0, Math.round((new Date(iso).getTime() - agora) / 1000)) : 0;

export const esperandoSair = (r: ResumoWhatsApp) => r.esperando ?? [];

// --- convite da agenda ---------------------------------------------------------------------

/** Os dados de um convite do Google Agenda (ou null, se o pedido não for um). */
export const dadosConvite = (p: Pedido): DadosConvite | null =>
  p.tipo === "convite" && p.dados ? (p.dados as unknown as DadosConvite) : null;

/** "Google Agenda · hoje 10:41", "enviado hoje 10:44", "recusado por você 11:02"... */
function metaDoConvite(p: Pedido, agora: Date, curta: boolean): string {
  const em = (iso: string | null) => (iso ? (curta ? hora(iso) : quando(iso, agora)) : "");
  const fonte = curta ? [] : ["Google Agenda"];
  switch (p.estado) {
    case "pendente":
      return [...fonte, em(p.criado_em)].join(" · ");
    case "feita":
      return [...fonte, `enviado ${em(p.resolvido_em)}`].join(" · ");
    case "recusada":
      return [...fonte, p.nota ? `recusado ${em(p.resolvido_em)}` : `recusado por você ${em(p.resolvido_em)}`].join(
        " · ",
      );
    case "vencida":
      return [...fonte, `venceu ${em(p.resolvido_em)}`].join(" · ");
    case "cancelada":
      return [...fonte, `tirado da fila ${em(p.resolvido_em)}`].join(" · ");
    default:
      return [...fonte, em(p.atualizado_em)].join(" · ");
  }
}

const fmtSemana = new Intl.DateTimeFormat("pt-BR", { weekday: "short" });
const fmtMes = new Intl.DateTimeFormat("pt-BR", { month: "short" });
const curto = (s: string) => s.replace(".", "");
const ehDia = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso);
const dataDe = (iso: string) => (ehDia(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso));

/** O quadradinho do calendário: { semana: "SÁB", dia: "27", mes: "dez" }. */
export function folhinha(d: DadosConvite): { semana: string; dia: string; mes: string } {
  const dt = dataDe(d.inicio);
  return {
    semana: curto(fmtSemana.format(dt)).toLocaleUpperCase("pt-BR"),
    dia: String(dt.getDate()),
    mes: curto(fmtMes.format(dt)),
  };
}

/** "09:00 às 10:00" (ou "Dia inteiro"). */
export function horarioDoEvento(d: DadosConvite): string {
  if (d.dia_inteiro || ehDia(d.inicio)) return "Dia inteiro";
  return d.fim ? `${hora(d.inicio)} às ${hora(d.fim)}` : hora(d.inicio);
}

/** "sáb, 27/12, 09:00": o evento numa linha, como nos cartões de Aprovadas e Recusadas. */
export function quandoEvento(d: DadosConvite): string {
  const dt = dataDe(d.inicio);
  const dia = `${curto(fmtSemana.format(dt))}, ${diaMes(dt.toISOString())}`;
  return d.dia_inteiro || ehDia(d.inicio) ? dia : `${dia}, ${hora(d.inicio)}`;
}

/** "Rogério", "Marina, Bia e Pedro" (quem não tem nome aparece pelo e-mail). */
export function quemConvida(pessoas: { nome: string; email: string }[], so?: string[]): string {
  const lista = so ? pessoas.filter((p) => so.some((e) => e.toLowerCase() === p.email.toLowerCase())) : pessoas;
  const nomes = lista.map((p) => p.nome || p.email);
  return nomes.length <= 1 ? (nomes[0] ?? "") : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

/** "Dentista, das 11:30 às 12:30": o outro evento dele no mesmo horário. */
export function choqueDoConvite(d: DadosConvite): string | null {
  const c = d.choque?.[0];
  if (!c) return null;
  return `“${c.titulo}”, das ${hora(c.inicio)} às ${hora(c.fim)}`;
}

/** "hoje, 10:41", "amanhã, 10:41" ou "02/01, 10:41": até quando o convite espera o sim. */
export function ateQuando(iso: string | null, agora = new Date()): string {
  if (!iso) return "";
  const dt = new Date(iso);
  const amanha = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1);
  const h = hora(iso);
  if (dt.toDateString() === agora.toDateString()) return `hoje, ${h}`;
  if (dt.toDateString() === amanha.toDateString()) return `amanhã, ${h}`;
  return `${diaMes(iso)}, ${h}`;
}

/** "Marina e Pedro" receberam; "Bia já estava na lista de convidados" (sem supor gênero de ninguém). */
export function jaEstavam(d: DadosConvite): string | null {
  if (!d.ja_estavam?.length) return null;
  const ja = quemConvida(d.pessoas, d.ja_estavam);
  return `${ja} já ${d.ja_estavam.length === 1 ? "estava" : "estavam"} na lista de convidados`;
}

/** O que o celular e o PC dizem quando o convite não saiu, conforme o motivo. */
export function porQueNaoSaiu(p: Pedido): "sem_conexao" | "precisa_conectar_de_novo" | "evento_sumiu" | "erro" | null {
  const d = dadosConvite(p);
  if (!d || p.estado !== "pendente" || !p.falha) return null;
  return d.erro ?? "erro";
}
