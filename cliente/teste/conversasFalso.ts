import {
  acharNaConversa,
  type Conversa,
  type ConversaAchada,
  type FrenteDaConversa,
  type Mensagem,
  type MudancaDaConversa,
  procuraDe,
  temTodas,
} from "../src/nucleo";

/** Buscar, renomear e fixar numa alice-api de mentira, com os mesmos formatos (ver src/alice/api.py). */
export type DadosConversas = {
  conversas: Conversa[];
  mensagens: Record<string, Mensagem[]>;
};
export type FalhasConversas = {
  /** a próxima resposta destas rotas é um erro */
  falhar?: Set<"lista" | "buscar" | "mudar" | "nome">;
  /** o que a Alice responde quando ele pede um nome, na ordem */
  nomes?: string[];
};

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { "Content-Type": "application/json" } });
const erro = () => json({ detail: "não deu" }, 503);

export function ordenar(cs: Conversa[]): Conversa[] {
  const outras = cs.filter((c) => !c.fixada).sort((a, b) => b.atualizada_em.localeCompare(a.atualizada_em));
  return [...cs.filter((c) => c.fixada), ...outras];
}

export function procurar(d: DadosConversas, q: string): { total: number; itens: ConversaAchada[] } {
  const b = procuraDe(q);
  const nome = (c: Conversa) => temTodas(c.titulo, b);
  const daFrente = (c: Conversa) => c.frentes?.find((f: FrenteDaConversa) => temTodas(f.nome, b))?.nome ?? null;
  const itens = ordenar(d.conversas)
    .sort((a, z) => z.atualizada_em.localeCompare(a.atualizada_em))
    .sort((a, z) => Number(nome(z)) - Number(nome(a)))
    .flatMap((c): ConversaAchada[] => {
      const ms = d.mensagens[c.id] ?? [];
      const a = acharNaConversa(
        ms.map((m) => ({ chave: m.id, papel: m.papel, texto: m.texto })),
        q,
      );
      if (!a.total && !nome(c) && !daFrente(c)) return [];
      const m = ms.find((x) => a.em.has(x.id));
      const trecho = m ? { mensagem_id: m.id, papel: m.papel, texto: m.texto.replace(/\*\*|\[\[|\]\]/g, "") } : null;
      return [{ ...c, trecho, vezes: a.total, pela_frente: trecho || nome(c) ? null : daFrente(c) }];
    });
  return { total: itens.length, itens: itens.slice(0, 30) };
}

export function rotasDeConversas(d: DadosConversas, o: FalhasConversas = {}) {
  let dado = 0;
  return (metodo: string, caminho: string, busca: URLSearchParams, corpo: unknown): Response | null => {
    if (caminho === "/api/conversas" && metodo === "GET") {
      if (o.falhar?.has("lista")) return erro();
      const cs = ordenar(d.conversas.filter((c) => d.mensagens[c.id]?.length));
      const limite = Number(busca.get("limite") ?? cs.length);
      const fixadas = cs.filter((c) => c.fixada);
      return json([...fixadas, ...cs.slice(fixadas.length, fixadas.length + limite)]);
    }
    if (caminho === "/api/conversas/buscar")
      return o.falhar?.has("buscar") ? erro() : json(procurar(d, busca.get("q") ?? ""));
    const uma = /^\/api\/conversas\/([^/]+)(\/nome)?$/.exec(caminho);
    const c = uma && d.conversas.find((x) => x.id === decodeURIComponent(uma[1]));
    if (!uma || !c) return null;
    if (uma[2]) {
      if (o.falhar?.has("nome")) return erro();
      const nomes = o.nomes ?? ["Vazamento na pia"];
      return json({ nome: nomes[dado++ % nomes.length] });
    }
    if (metodo === "GET") return json(c);
    if (metodo !== "PATCH") return null;
    if (o.falhar?.has("mudar")) return erro();
    const m = corpo as MudancaDaConversa;
    if (m.titulo !== undefined) Object.assign(c, { titulo: m.titulo, nome_de: m.nome_de ?? "dele" });
    if (m.fixada !== undefined) {
      const resto = d.conversas.filter((x) => x !== c);
      c.fixada = m.fixada;
      const n = resto.filter((x) => x.fixada).length;
      const fixadas = resto.filter((x) => x.fixada);
      if (m.fixada) fixadas.splice(m.posicao ?? n, 0, c);
      const novas = [...fixadas, ...resto.filter((x) => !x.fixada), ...(m.fixada ? [] : [c])];
      d.conversas.splice(0, d.conversas.length, ...novas);
    }
    return json(c);
  };
}
