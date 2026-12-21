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
};
export type TipoAviso = "aprovacao" | "relatorio" | "peca" | "atualizacao" | "bandeja" | "conta";

export type AvisoApi = { seq: number; titulo: string; texto: string; caminho: string };
export type PedidoApi = {
  id: string;
  tipo: string;
  destino?: string;
  por_que?: string;
  resumo?: string;
  dados?: Record<string, unknown> | null;
};

const SEM_CONTEUDO = { titulo: "Uma aprovação nova", texto: "Abra a Alice para ver." };

function frase(t: string): string {
  const s = t.trim().replace(/\s+/g, " ");
  return s && !/[.!?…]$/.test(s) ? `${s}.` : s;
}

/** Um aviso da alice-api vira a notificação do desenho. `pedido` é o pedido da fila, quando o aviso é de um. */
export function deAviso(a: AvisoApi, pedido: PedidoApi | null): Notificacao | null {
  const id = `aviso-${a.seq}`;
  const abrir = `#/${a.caminho}`;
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
  if (n.tipo === "aprovacao" && !a.notificarAprovacoes) return null;
  if (n.tipo === "relatorio" && !a.notificarRelatorios) return null;
  if (n.tipo === "peca" && !a.notificarPecas) return null;
  if (!a.mostrarConteudo && n.tipo !== "bandeja")
    return { ...n, ...SEM_CONTEUDO, botoes: [{ acao: "abrir", rotulo: "Abrir" }] };
  return n;
}

export { parteNaFrase };

const CLIQUE: Record<string, string> = {
  "Ver relatório": "Clique para ver o relatório.",
  "Ver o que aconteceu": "Clique para ver o que aconteceu.",
  "Reiniciar agora": "Clique para abrir a Alice e reiniciar.",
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
  const frase = CLIQUE[n.botoes[0].rotulo] ?? "Clique para abrir na Alice.";
  return { ...n, texto: `${n.texto} ${frase}`, botoes: [] };
}
