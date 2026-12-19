import type { AbaAprovacoes } from "../nucleo";

/**
 * As rotas do PC moram no hash, como no frontend antigo: #/, #/c/<id>, #/cofre, #/celulares, #/celulares/parear,
 * e as da etapa 5: #/aprovacoes(/aprovadas|/recusadas), #/aprovacoes/p/<id>, #/whatsapp, #/whatsapp/conversas(/<id>),
 * e as dos conectores: #/conectores e #/conectores/<nome>.
 */
export type Rota =
  | { tela: "conversa"; id: string | null }
  | { tela: "cofre" }
  | { tela: "celulares" }
  | { tela: "parear" }
  | { tela: "aprovacoes"; aba: AbaAprovacoes }
  | { tela: "proposta"; id: string }
  | { tela: "whatsapp" }
  | { tela: "conversasZap"; id: string | null }
  | { tela: "conectores" }
  | { tela: "conector"; nome: string };

export function lerRota(hash: string): Rota {
  const h = hash.replace(/^#/, "") || "/";
  if (h === "/cofre") return { tela: "cofre" };
  if (h === "/celulares") return { tela: "celulares" };
  if (h === "/celulares/parear") return { tela: "parear" };
  if (h === "/aprovacoes") return { tela: "aprovacoes", aba: "pendentes" };
  if (h === "/aprovacoes/aprovadas") return { tela: "aprovacoes", aba: "aprovadas" };
  if (h === "/aprovacoes/recusadas") return { tela: "aprovacoes", aba: "recusadas" };
  if (h.startsWith("/aprovacoes/p/")) return { tela: "proposta", id: decodeURIComponent(h.slice(14)) };
  if (h === "/whatsapp") return { tela: "whatsapp" };
  if (h === "/whatsapp/conversas") return { tela: "conversasZap", id: null };
  if (h.startsWith("/whatsapp/conversas/"))
    return { tela: "conversasZap", id: decodeURIComponent(h.slice("/whatsapp/conversas/".length)) };
  if (h === "/conectores") return { tela: "conectores" };
  if (h.startsWith("/conectores/")) return { tela: "conector", nome: decodeURIComponent(h.slice(12)) };
  if (h.startsWith("/c/")) return { tela: "conversa", id: decodeURIComponent(h.slice(3)) };
  return { tela: "conversa", id: null };
}

export const hashDaConversa = (id: string | null) => (id ? `#/c/${id}` : "#/");
