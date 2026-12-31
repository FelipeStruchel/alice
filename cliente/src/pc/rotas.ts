import { type AbaAprovacoes, FILTROS_HISTORICO, type FiltroHistorico, type FiltrosSabe, SEM_FILTROS } from "../nucleo";

/**
 * As rotas do PC moram no hash, como no frontend antigo: #/, #/c/<id> (e #/c/<id>/m/<mensagem>, aberta nela, com ?achar=<palavras> quando veio da busca), #/cofre, #/celulares, #/celulares/parear,
 * e as da etapa 5: #/aprovacoes(/aprovadas|/recusadas), #/aprovacoes/p/<id>, #/whatsapp, #/whatsapp/conversas(/<id>),
 * #/whatsapp/conversas/<id>/frentes/<frente> (os trechos de uma conversa numa frente), as do navegador:
 * #/aprovacoes/n/<id> (detalhe de uma ação), #/navegador e #/navegador/entrar/<id>,
 * #/cofre(/pasta/<id>|/precisa), #/cofre/<id> e #/cofre/novo/<tipo>, #/dados(?procurar=…) e #/dados/notas/<id>,
 * as dos conectores: #/conectores e #/conectores/<nome> (e #/conectores/navegador(/atualizacao|/chrome), o navegador
 * como peça), as das ferramentas: #/conectores/regras (o que ela faz sem perguntar), #/conectores/historico(?conector=…&
 * filtro=…), #/conectores/adicionar e #/conectores/fora/<id>, e as das frentes: #/frentes, #/frentes/<id>,
 * #/frentes/relatorios/<id>, #/frentes/nova, #/frentes/sugestoes/<id> e #/frentes/<id>/finalizar, e a das
 * tarefas agendadas de todas as frentes: #/tarefas, a dos lembretes: #/avisos(/<id>, com ele aceso), a de "O que a Alice sabe":
 * #/sabe(?de=…&quem=…&frente=…), #/sabe/l/<lembrança>(/corrigir), e as do app de PC: #/computador, #/computador/registros(/<parte>)
 * #/computador/ajustes(/conta|/memoria|/avancado|/pedidos) e #/computador/atualizacao (o que mudou na versão nova).
 */
export type Rota =
  | { tela: "conversa"; id: string | null; mensagem?: number; achar?: string }
  /** `procurar`: as palavras que vieram da busca de conversas */
  | { tela: "sabe"; filtros: FiltrosSabe; lembranca: string | null; corrigir: boolean; procurar?: string }
  /** `pasta`: "precisa" (o que venceu ou vence), "sem" (sem pasta) ou o id de uma; `novo` abre a janela de guardar */
  | { tela: "cofre"; pasta?: string; novo?: string }
  /** `trocar`: já abre a janela de trocar a senha ou a chave */
  | { tela: "item"; id: string; trocar?: boolean }
  | { tela: "dados"; procurar?: string }
  | { tela: "nota"; id: string }
  | { tela: "celulares" }
  | { tela: "parear" }
  | { tela: "aprovacoes"; aba: AbaAprovacoes }
  | { tela: "proposta"; id: string }
  | { tela: "whatsapp" }
  | { tela: "conversasZap"; id: string | null }
  | { tela: "trechosZap"; conversa: string; frente: string }
  | { tela: "frentes" }
  | { tela: "tarefas" }
  | { tela: "avisos"; id: string | null }
  | { tela: "frente"; id: string }
  | { tela: "relatorio"; id: string }
  | { tela: "nova-frente" }
  | { tela: "sugestao"; id: string }
  | { tela: "finalizar"; id: string }
  | { tela: "pedidoNav"; id: string }
  | { tela: "navegador" }
  | { tela: "entrar"; id: string }
  | { tela: "conectores" }
  | { tela: "conector"; nome: string }
  | { tela: "mexer" }
  | { tela: "regrasDela" }
  | { tela: "historicoDela"; conector: string; filtro: FiltroHistorico }
  | { tela: "adicionarConector" }
  | { tela: "conectorDeFora"; id: string }
  | { tela: "ligarNav" }
  | { tela: "atualizacaoNav" }
  | { tela: "chromeNav" }
  | { tela: "computador" }
  | { tela: "registros"; parte: string | null }
  | { tela: "ajustes"; aba: "conta" | "app" | "memoria" | "avancado" | "pedidos" }
  | { tela: "atualizacao" };

export function lerRota(hash: string): Rota {
  const h = hash.replace(/^#/, "") || "/";
  if (h === "/cofre") return { tela: "cofre" };
  if (h === "/cofre/precisa") return { tela: "cofre", pasta: "precisa" };
  if (h.startsWith("/cofre/pasta/")) return { tela: "cofre", pasta: decodeURIComponent(h.slice(13)) };
  if (h.startsWith("/cofre/novo/")) return { tela: "cofre", novo: decodeURIComponent(h.slice(12)) };
  const it = /^\/cofre\/([^/]+)(\/trocar)?$/.exec(h);
  if (it) return { tela: "item", id: decodeURIComponent(it[1]), trocar: !!it[2] };
  if (h.startsWith("/dados/notas/")) return { tela: "nota", id: decodeURIComponent(h.slice(13)) };
  const dn = /^\/dados(?:\?(.*))?$/.exec(h);
  if (dn) return { tela: "dados", procurar: new URLSearchParams(dn[1] ?? "").get("procurar") ?? "" };
  if (h === "/celulares") return { tela: "celulares" };
  if (h === "/celulares/parear") return { tela: "parear" };
  if (h === "/aprovacoes") return { tela: "aprovacoes", aba: "pendentes" };
  if (h === "/aprovacoes/aprovadas") return { tela: "aprovacoes", aba: "aprovadas" };
  if (h === "/aprovacoes/recusadas") return { tela: "aprovacoes", aba: "recusadas" };
  if (h.startsWith("/aprovacoes/p/")) return { tela: "proposta", id: decodeURIComponent(h.slice(14)) };
  if (h.startsWith("/aprovacoes/n/")) return { tela: "pedidoNav", id: decodeURIComponent(h.slice(14)) };
  if (h === "/navegador") return { tela: "navegador" };
  if (h.startsWith("/navegador/entrar/")) return { tela: "entrar", id: decodeURIComponent(h.slice(18)) };
  if (h === "/whatsapp") return { tela: "whatsapp" };
  if (h === "/whatsapp/conversas") return { tela: "conversasZap", id: null };
  const vt = /^\/whatsapp\/conversas\/([^/]+)\/frentes\/([^/]+)$/.exec(h);
  if (vt) return { tela: "trechosZap", conversa: decodeURIComponent(vt[1]), frente: decodeURIComponent(vt[2]) };
  if (h.startsWith("/whatsapp/conversas/"))
    return { tela: "conversasZap", id: decodeURIComponent(h.slice("/whatsapp/conversas/".length)) };
  if (h === "/conectores") return { tela: "conectores" };
  // o Navegador como peça: ligar (antes, ligando, ligado), a versão nova que espera você e falta o Chrome
  if (h === "/conectores/navegador") return { tela: "ligarNav" };
  if (h === "/conectores/navegador/atualizacao") return { tela: "atualizacaoNav" };
  if (h === "/conectores/navegador/chrome") return { tela: "chromeNav" };
  if (h === "/conectores/regras") return { tela: "regrasDela" };
  if (h === "/conectores/adicionar") return { tela: "adicionarConector" };
  if (h === "/conectores/mexer") return { tela: "mexer" };
  if (h.startsWith("/conectores/fora/")) return { tela: "conectorDeFora", id: decodeURIComponent(h.slice(17)) };
  const hd = /^\/conectores\/historico(?:\?(.*))?$/.exec(h);
  if (hd) {
    const q = new URLSearchParams(hd[1] ?? "");
    const f = q.get("filtro");
    return {
      tela: "historicoDela",
      conector: q.get("conector") ?? "",
      filtro: FILTROS_HISTORICO.find((x) => x.chave === f)?.chave ?? "tudo",
    };
  }
  if (h.startsWith("/conectores/")) return { tela: "conector", nome: decodeURIComponent(h.slice(12)) };
  const cm = /^\/c\/([^/]+)\/m\/(\d+)(?:\?(.*))?$/.exec(h);
  if (cm) {
    const achar = new URLSearchParams(cm[3] ?? "").get("achar");
    return {
      tela: "conversa",
      id: decodeURIComponent(cm[1]),
      mensagem: Number(cm[2]),
      ...(achar ? { achar } : {}),
    };
  }
  if (h.startsWith("/c/")) return { tela: "conversa", id: decodeURIComponent(h.slice(3)) };
  const sb = /^\/sabe(?:\/l\/([^/?]+)(\/corrigir)?)?(?:\?(.*))?$/.exec(h);
  if (sb) {
    const q = new URLSearchParams(sb[3] ?? "");
    const filtros = { ...SEM_FILTROS };
    for (const k of Object.keys(filtros) as (keyof FiltrosSabe)[]) filtros[k] = q.get(k) ?? "";
    const procurar = q.get("procurar");
    return {
      tela: "sabe",
      filtros,
      lembranca: sb[1] ? decodeURIComponent(sb[1]) : null,
      corrigir: !!sb[2],
      ...(procurar ? { procurar } : {}),
    };
  }
  if (h === "/tarefas") return { tela: "tarefas" };
  if (h === "/avisos") return { tela: "avisos", id: null };
  if (h.startsWith("/avisos/")) return { tela: "avisos", id: decodeURIComponent(h.slice(8)) };
  // App de PC (só dentro do app; no navegador a casca não mostra o link).
  if (h === "/computador") return { tela: "computador" };
  if (h === "/computador/registros") return { tela: "registros", parte: null };
  if (h.startsWith("/computador/registros/"))
    return { tela: "registros", parte: decodeURIComponent(h.slice("/computador/registros/".length)) };
  if (h === "/computador/ajustes") return { tela: "ajustes", aba: "app" };
  if (h === "/computador/ajustes/conta") return { tela: "ajustes", aba: "conta" };
  if (h === "/computador/ajustes/pedidos") return { tela: "ajustes", aba: "pedidos" };
  if (h === "/computador/ajustes/memoria") return { tela: "ajustes", aba: "memoria" };
  if (h === "/computador/ajustes/avancado") return { tela: "ajustes", aba: "avancado" };
  if (h === "/computador/atualizacao") return { tela: "atualizacao" };
  if (h === "/frentes" || h === "/frentes/") return { tela: "frentes" };
  if (h === "/frentes/nova") return { tela: "nova-frente" };
  const m = /^\/frentes\/(?:(relatorios|sugestoes)\/([^/]+)|([^/]+)(\/finalizar)?)$/.exec(h);
  if (m) {
    if (m[1] === "relatorios") return { tela: "relatorio", id: decodeURIComponent(m[2]) };
    if (m[1] === "sugestoes") return { tela: "sugestao", id: decodeURIComponent(m[2]) };
    const id = decodeURIComponent(m[3]);
    return m[4] ? { tela: "finalizar", id } : { tela: "frente", id };
  }
  return { tela: "conversa", id: null };
}

/** Qualquer tela das frentes (o link Frentes da barra lateral fica marcado). */
export const emFrentes = (r: Rota | null) =>
  !!r && ["frentes", "frente", "relatorio", "nova-frente", "sugestao", "finalizar"].includes(r.tela);

export const hashDaConversa = (id: string | null) => (id ? `#/c/${id}` : "#/");

/** Conectores e o que mora dentro dele (o link da barra lateral fica marcado). */
export const emConectores = (r: Rota | null) =>
  !!r &&
  [
    "conectores",
    "conector",
    "mexer",
    "whatsapp",
    "conversasZap",
    "trechosZap",
    "regrasDela",
    "historicoDela",
    "adicionarConector",
    "conectorDeFora",
  ].includes(r.tela);

/** Telas do app de PC (o link Este computador da barra lateral fica marcado). */
export const emComputador = (r: Rota | null) =>
  !!r && ["computador", "registros", "ajustes", "atualizacao"].includes(r.tela);

/** O que a Alice sabe, já com um filtro ligado, procurando algo ou com uma lembrança aberta para corrigir. */
export const hashDoSabe = (f: Partial<FiltrosSabe> = {}, procurar = "") => {
  const q = new URLSearchParams(Object.entries({ ...f, procurar }).filter(([, v]) => v)).toString();
  return q ? `#/sabe?${q}` : "#/sabe";
};
export const hashDeCorrigir = (id: string) => `#/sabe/l/${encodeURIComponent(id)}/corrigir`;

/** "Ver trechos": os trechos de uma conversa do WhatsApp numa frente. */
export const hashDosTrechos = (conversa: string, frente: string) =>
  `#/whatsapp/conversas/${encodeURIComponent(conversa)}/frentes/${encodeURIComponent(frente)}`;
