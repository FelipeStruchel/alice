// As notificações do sistema (tela "Notificações do Windows", aprovada em 19/12/2026): o texto de cada uma, a
// partir dos avisos da alice-api (/api/avisos) e das mudanças do supervisor. Saem decifradas no próprio PC.
import type { Ajustes } from "./ajustes";
import { nomeNaFrase, parteNaFrase } from "./menu";
import type { EstadoAlice, Parte } from "./supervisor";

export type Botao = { acao: string; rotulo: string };
export type Notificacao = {
  id: string;
  titulo: string;
  texto: string;
  abrir: string;
  botoes: Botao[];
  tipo: TipoAviso;
  /** o lembrete de que ela fala: some da tela quando ele é resolvido em outro lugar */
  lembrete?: AlvoLembrete;
  /** fica na tela até ele escolher um botão ou fechar */
  fixa?: boolean;
};
/** `ocorrencia` diz de qual vez é o aviso: num que se repete, um aviso antigo não mexe na vez seguinte. */
export type AlvoLembrete = { id: string; ocorrencia: string; titulo: string };
export type TipoAviso = "lembrete" | "aprovacao" | "relatorio" | "peca" | "atualizacao" | "bandeja" | "conta";

export type AvisoApi = { seq: number; titulo: string; texto: string; caminho: string; tipo?: string; ref?: string };
export type PedidoApi = {
  id: string;
  tipo: string;
  destino?: string;
  por_que?: string;
  resumo?: string;
  dados?: Record<string, unknown> | null;
};

/** Sem o conteúdo, a notificação diz só o tipo. */
const SO_O_TIPO: Partial<Record<TipoAviso, string>> = {
  lembrete: "Um lembrete para você",
  aprovacao: "Uma aprovação nova",
  relatorio: "Um relatório novo",
};

export const BOTOES_DO_LEMBRETE: Botao[] = [
  { acao: "lembrete-feito", rotulo: "Feito" },
  { acao: "lembrete-1h", rotulo: "Daqui a 1 hora" },
  { acao: "lembrete-amanha", rotulo: "Amanhã" },
];

function alvo(a: AvisoApi): AlvoLembrete | undefined {
  try {
    const { id, ocorrencia } = JSON.parse(a.ref ?? "") as Partial<AlvoLembrete>;
    if (id && ocorrencia) return { id, ocorrencia, titulo: a.titulo };
  } catch {}
  return undefined;
}

function frase(t: string): string {
  const s = t.trim().replace(/\s+/g, " ");
  return s && !/[.!?…]$/.test(s) ? `${s}.` : s;
}

const ACAO = /^[\w-]{1,40}$/;
const VER: Record<string, string> = { plano: "Ver o plano", criar: "Ver o arquivo", mudar: "Ver o que muda" };
const DEPOIS: Botao = { acao: "depois", rotulo: "Depois" };
/** O Mexer no PC (quadro "A bandeja e as notificações", aprovado em 30/12/2026): resolvem sem abrir a Alice. */
const MEXER: Record<string, (a: AvisoApi) => Partial<Notificacao> & Pick<Notificacao, "botoes">> = {
  mexer_pedido: (a) => ({ botoes: [{ acao: "abrir", rotulo: VER[a.ref ?? ""] ?? "Ver o pedido" }, DEPOIS] }),
  mexer_feito: (a) => ({
    botoes: ACAO.test(a.ref ?? "")
      ? [
          { acao: `mexer-abrir:${a.ref}`, rotulo: "Abrir" },
          { acao: `mexer-desfazer:${a.ref}`, rotulo: "Desfazer" },
        ]
      : [{ acao: "abrir", rotulo: "Ver" }],
  }),
  // "Até meia-noite. Se não foi você, toque para desligar." é o texto do celular
  mexer: (a) => ({
    titulo: `O PC inteiro está ligado ${a.texto.charAt(0).toLowerCase()}${a.texto.slice(1).split(".")[0]}`,
    texto: "Se não foi você, desligue agora.",
    botoes: [{ acao: "mexer-desligar", rotulo: "Desligar" }],
  }),
  mexer_comando: (a) => ({
    botoes: [
      ACAO.test(a.ref ?? "")
        ? { acao: `mexer-pasta:${a.ref}`, rotulo: "Abrir a pasta" }
        : { acao: "abrir", rotulo: "Ver" },
    ],
  }),
  mexer_erro: () => ({ botoes: [{ acao: "abrir", rotulo: "Ver o que houve" }] }),
  mexer_barrado: () => ({ botoes: [{ acao: "abrir", rotulo: "Ver" }] }),
  // deixado pelo celular: espera na tela até ele resolver
  no_pc: () => ({ botoes: [{ acao: "abrir", rotulo: "Abrir a conversa" }, DEPOIS], fixa: true }),
};

/** Um aviso da alice-api vira a notificação do desenho. `pedido` é o pedido da fila, quando o aviso é de um. */
export function deAviso(a: AvisoApi, pedido: PedidoApi | null): Notificacao | null {
  const id = `aviso-${a.seq}`;
  const abrir = `#/${a.caminho}`;
  if (a.tipo === "lembrete") {
    const lembrete = alvo(a);
    const botoes = lembrete ? BOTOES_DO_LEMBRETE : [{ acao: "abrir", rotulo: "Abrir" }];
    return { id, tipo: "lembrete", titulo: a.titulo, texto: a.texto, abrir, botoes, lembrete, fixa: true };
  }
  if (a.tipo === "lembretes") {
    const botoes = [{ acao: "abrir", rotulo: "Ver em Avisos" }];
    return { id, tipo: "lembrete", titulo: a.titulo, texto: a.texto, abrir, botoes, fixa: true };
  }
  if (a.tipo === "cofre" && a.ref) {
    // o que vence no cofre: trocar já ou deixar para amanhã
    const troca = /\b(troque|nova)\b/i.test(a.texto);
    const botoes = [
      { acao: "abrir", rotulo: troca ? "Trocar agora" : "Abrir" },
      { acao: `cofre-amanha:${a.ref}`, rotulo: "Amanhã" },
    ];
    return { id, tipo: "lembrete", titulo: a.titulo, texto: a.texto, abrir: troca ? `${abrir}/trocar` : abrir, botoes };
  }
  const pronto = /^frentes\/[^/]+\/relatorios\/([^/]+)$/.exec(a.caminho);
  if (pronto)
    return {
      id,
      tipo: "relatorio",
      titulo: a.titulo,
      texto: frase(a.texto),
      abrir: `#/frentes/relatorios/${pronto[1]}`,
      botoes: [{ acao: "abrir", rotulo: "Ver relatório" }],
    };
  if (a.caminho.startsWith("frentes/")) {
    const relatorio = /^(.*): relatório pronto$/.exec(a.titulo);
    if (relatorio)
      return {
        id,
        tipo: "relatorio",
        titulo: `Frente ${relatorio[1]}: relatório pronto`,
        texto: frase(a.texto),
        abrir,
        botoes: [{ acao: "abrir", rotulo: "Ver relatório" }],
      };
    return {
      id,
      tipo: "relatorio",
      titulo: a.titulo,
      texto: frase(a.texto),
      abrir,
      botoes: [{ acao: "abrir", rotulo: "Abrir" }],
    };
  }
  const doMexer = MEXER[a.tipo ?? ""]?.(a);
  if (doMexer) return { id, tipo: "aprovacao", texto: frase(a.texto), abrir, titulo: a.titulo, ...doMexer };
  if (a.caminho === "whatsapp") return null; // o supervisor avisa das peças que param (só depois de 3 tentativas)
  if (!a.caminho.startsWith("aprovacoes/")) {
    return {
      id,
      tipo: "aprovacao",
      titulo: a.titulo,
      texto: frase(a.texto),
      abrir,
      botoes: [{ acao: "abrir", rotulo: "Abrir" }],
    };
  }
  if (pedido?.tipo === "mensagem" && /^Aprovar mensagem para /.test(a.titulo)) {
    const pq = pedido.por_que?.trim();
    return {
      id,
      tipo: "aprovacao",
      titulo: `Responder a ${pedido.destino || "alguém"}?`,
      texto: `${pq ? `${frase(pq)} ` : ""}A Alice deixou um rascunho em Aprovações.`,
      abrir,
      botoes: [{ acao: "abrir", rotulo: "Abrir" }],
    };
  }
  if (pedido?.tipo === "ferramenta" && /convite/i.test(JSON.stringify(pedido.dados ?? {}))) {
    return {
      id,
      tipo: "aprovacao",
      titulo: "Convite para aprovar",
      texto: frase(pedido.resumo || a.texto),
      abrir,
      botoes: [{ acao: "abrir", rotulo: "Abrir" }],
    };
  }
  return {
    id,
    tipo: "aprovacao",
    titulo: a.titulo,
    texto: frase(a.texto),
    abrir,
    botoes: [{ acao: "abrir", rotulo: "Abrir" }],
  };
}

const O_QUE_PARA: Record<string, string> = {
  whatsapp: "Mensagens novas não chegam até ele voltar.",
  busca: "Enquanto isso, a Alice procura só por palavras.",
  grafo: "A Alice continua lembrando pelo resto da memória.",
  navegador: "As tarefas no navegador esperam ele voltar.",
  no: "O celular não fala com a Alice até ela voltar.",
};

/** Peças que acabaram de parar (de qualquer situação para "parado"): só depois das 3 tentativas. */
export function pecasQuePararam(antes: EstadoAlice | null, agora: EstadoAlice): Notificacao[] {
  const eram = new Map((antes?.partes ?? []).map((p) => [p.nome, p.situacao]));
  return agora.partes
    .filter((p) => p.situacao === "parado" && eram.get(p.nome) !== "parado" && p.motivo.includes("tentativas"))
    .map((p: Parte) => ({
      id: `peca-${p.nome}-${p.desde}`,
      tipo: "peca" as const,
      titulo: `${nomeNaFrase(p)} parou`,
      texto: `Tentei religar ${p.tentativas} vezes. ${O_QUE_PARA[p.nome] ?? `${nomeNaFrase(p)} fica parado até você tentar de novo.`}`,
      abrir: "#/computador",
      botoes: [
        { acao: "abrir", rotulo: "Ver o que aconteceu" },
        { acao: `tentar:${p.nome}`, rotulo: "Tentar de novo" },
      ],
    }));
}

// Avisos da conta (quadro "Avisos da conta e do primeiro dia", aprovado em 21/12/2026).
export const ACESSO_APROVADO: Notificacao = {
  id: "acesso-aprovado",
  tipo: "conta",
  titulo: "Seu acesso à Alice foi aprovado",
  texto: "Já dá para parear o celular e falar com ela fora de casa.",
  abrir: "#/celulares/parear",
  botoes: [{ acao: "abrir", rotulo: "Parear o celular" }],
};

export const ACESSO_RECUSADO: Notificacao = {
  id: "acesso-recusado",
  tipo: "conta",
  titulo: "O acesso à Alice não foi aprovado",
  texto: "Ela continua funcionando neste PC. O celular fica de fora por enquanto.",
  abrir: "#/computador/ajustes/conta",
  botoes: [{ acao: "abrir", rotulo: "Ver detalhes" }],
};

/** Só na conta que cuida do servidor: um pedido novo, ou dois ou mais num aviso só. */
export function pedidosNovos(
  novos: { nome: string; email: string | null; maquina: string | null }[],
): Notificacao | null {
  if (!novos.length) return null;
  const base = {
    tipo: "conta" as const,
    abrir: "#/computador/ajustes/pedidos",
    botoes: [{ acao: "abrir", rotulo: "Ver pedidos" }],
  };
  if (novos.length === 1) {
    const p = novos[0];
    const pc = p.maquina ? ` no PC ${p.maquina}` : "";
    return {
      ...base,
      id: `pedido-${p.email}`,
      titulo: `Pedido de acesso: ${p.nome}`,
      texto: `${p.email ?? p.nome} quer usar a Alice${pc}.`,
    };
  }
  const nomes = novos.map((p) => p.nome);
  const lista =
    nomes.length === 2
      ? `${nomes[0]} e ${nomes[1]}.`
      : `${nomes[0]}, ${nomes[1]} e mais ${nomes.length - 2} ${nomes.length - 2 === 1 ? "pessoa" : "pessoas"}.`;
  return { ...base, id: "pedidos", titulo: `${novos.length} pedidos de acesso esperando você`, texto: lista };
}

/** O botão de um aviso que não deu certo: ela diz, em vez de fingir que funcionou. */
export function naoDeu(acao: string, l: AlvoLembrete, ligada: boolean): Notificacao {
  const feito = acao === "lembrete-feito";
  const o_que = feito ? `marcar “${l.titulo}” como feito` : `adiar “${l.titulo}”`;
  return {
    id: `nao-deu-${l.id}`,
    tipo: "lembrete",
    titulo: feito ? "Não consegui marcar o lembrete como feito" : "Não consegui adiar o lembrete",
    texto: ligada ? `Abra Avisos para ${o_que}.` : `A Alice está desligada. Ligue para ${o_que}.`,
    abrir: `#/avisos/${l.id}`,
    botoes: [ligada ? { acao: "abrir", rotulo: "Ver em Avisos" } : { acao: "ligar", rotulo: "Ligar a Alice" }],
  };
}

export const ATUALIZACAO: Notificacao = {
  id: "atualizacao",
  tipo: "atualizacao",
  titulo: "Versão nova da Alice",
  texto: "Baixada e conferida. Reiniciar leva uns 20 segundos.",
  abrir: "#/computador",
  botoes: [
    { acao: "atualizar", rotulo: "Reiniciar agora" },
    { acao: "depois", rotulo: "Depois" },
  ],
};

export const AINDA_NA_BANDEJA: Notificacao = {
  id: "bandeja",
  tipo: "bandeja",
  titulo: "A Alice continua ligada",
  texto: "Ela está aqui na bandeja. Para desligar, use o menu do ícone.",
  abrir: "#/",
  botoes: [],
};

/** Aplica os ajustes: o que está desligado não sai, e sem conteúdo toda notificação vira a genérica. */
export function filtrar(n: Notificacao, a: Ajustes): Notificacao | null {
  if (n.tipo === "lembrete" && !a.notificarLembretes) return null;
  if (n.tipo === "aprovacao" && !a.notificarAprovacoes) return null;
  if (n.tipo === "relatorio" && !a.notificarRelatorios) return null;
  if (n.tipo === "peca" && !a.notificarPecas) return null;
  if (!a.mostrarConteudo && n.tipo !== "bandeja")
    return {
      ...n,
      titulo: SO_O_TIPO[n.tipo] ?? "Um aviso novo",
      texto: "Abra a Alice para ver.",
      botoes: [{ acao: "abrir", rotulo: "Abrir" }],
    };
  return n;
}

export { parteNaFrase };

const CLIQUE: Record<string, string> = {
  "Ver relatório": "Clique para ver o relatório.",
  "Ver o que aconteceu": "Clique para ver o que aconteceu.",
  "Reiniciar agora": "Clique para abrir a Alice e reiniciar.",
  "Ver o plano": "Clique para ver o plano.",
  "Ver o arquivo": "Clique para ver o arquivo.",
  "Ver o que muda": "Clique para ver o que muda.",
  "Ver o que houve": "Clique para ver o que houve.",
  "Abrir a conversa": "Clique para abrir a conversa.",
  Desligar: "Clique para abrir a Alice e desligar.",
  Feito: "Clique para marcar como feito ou adiar.",
  "Ligar a Alice": "Clique para abrir a Alice e ligar.",
};

/**
 * O Linux não deixa pôr botões no aviso (quadro aprovado em 20/12/2026): o clique abre a Alice na tela certa,
 * e o texto troca o botão por uma frase que diz o que o clique faz.
 */
export function semBotoes(n: Notificacao): Notificacao {
  if (!n.botoes.length) return n;
  if (n.tipo === "conta") return { ...n, texto: `${n.texto} Abra a Alice para ver.`, botoes: [] };
  if (n.texto.endsWith("A Alice deixou um rascunho em Aprovações."))
    return {
      ...n,
      texto: n.texto.replace(
        "A Alice deixou um rascunho em Aprovações.",
        "Abra a Alice para ver o rascunho e aprovar.",
      ),
      botoes: [],
    };
  if (n.texto === "Abra a Alice para ver.") return { ...n, botoes: [] };
  // Vários atrasados, ou um botão que falhou: a frase ocupa o lugar dos nomes, que não cabem no aviso do Linux.
  if (n.botoes[0].rotulo === "Ver em Avisos") return { ...n, texto: "Clique para ver em Avisos.", botoes: [] };
  const frase = CLIQUE[n.botoes[0].rotulo] ?? "Clique para abrir na Alice.";
  return { ...n, texto: `${n.texto} ${frase}`, botoes: [] };
}

// --- lembretes ----------------------------------------------------------------------------------------------

export type MudancaApi = { seq: number; lembrete: string };
export type LembreteApi = { id: string; em: string; ocorrencia: string };

/** Avisos e mudanças na ordem em que aconteceram. A alice-api manda no máximo 50 avisos por vez: o que vem depois do
 * último deles fica para a próxima leitura. */
export function emOrdem(avisos: AvisoApi[], mudancas: MudancaApi[]): (AvisoApi | MudancaApi)[] {
  const ate = avisos.length >= 50 ? avisos[avisos.length - 1].seq : Number.POSITIVE_INFINITY;
  return [...avisos, ...mudancas].filter((x) => x.seq <= ate).sort((a, b) => a.seq - b.seq);
}

/** Dos avisos que o app não leu, só os lembretes que continuam vencidos, na mesma vez, e um aviso por lembrete. */
export function aindaEsperam(avisos: AvisoApi[], lembretes: LembreteApi[], agora = new Date()): Notificacao[] {
  const vencidos = new Map(lembretes.filter((l) => new Date(l.em) <= agora).map((l) => [l.id, l.ocorrencia]));
  const ultimos = new Map<string, Notificacao>();
  for (const a of avisos) {
    if (a.tipo !== "lembrete" && a.tipo !== "lembretes") continue;
    const n = deAviso(a, null);
    if (!n) continue;
    if (n.lembrete ? vencidos.get(n.lembrete.id) !== n.lembrete.ocorrencia : vencidos.size < 3) continue;
    ultimos.set(n.lembrete?.id ?? "varios", n);
  }
  return [...ultimos.values()];
}

/** Os botões do Windows voltam por um endereço alice://acao/..., que leva junto de qual lembrete e de qual vez é. */
export function alvoNaUrl(n: Notificacao): string {
  const l = n.lembrete;
  return l
    ? `&amp;id=${encodeURIComponent(l.id)}&amp;vez=${encodeURIComponent(l.ocorrencia)}&amp;titulo=${encodeURIComponent(l.titulo)}`
    : "";
}

export function alvoDaUrl(u: URL): AlvoLembrete | undefined {
  const id = u.searchParams.get("id") ?? "";
  const ocorrencia = u.searchParams.get("vez") ?? "";
  if (!/^[\w-]{1,60}$/.test(id) || Number.isNaN(Date.parse(ocorrencia))) return undefined;
  return { id, ocorrencia, titulo: (u.searchParams.get("titulo") ?? "").slice(0, 120) };
}
