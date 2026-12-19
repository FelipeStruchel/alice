/** As rotas do PC moram no hash, como no frontend antigo: #/, #/c/<id>, #/cofre, #/celulares, #/celulares/parear. */
export type Rota =
  { tela: "conversa"; id: string | null } | { tela: "cofre" } | { tela: "celulares" } | { tela: "parear" };

export function lerRota(hash: string): Rota {
  const h = hash.replace(/^#/, "") || "/";
  if (h === "/cofre") return { tela: "cofre" };
  if (h === "/celulares") return { tela: "celulares" };
  if (h === "/celulares/parear") return { tela: "parear" };
  if (h.startsWith("/c/")) return { tela: "conversa", id: decodeURIComponent(h.slice(3)) };
  return { tela: "conversa", id: null };
}

export const hashDaConversa = (id: string | null) => (id ? `#/c/${id}` : "#/");
