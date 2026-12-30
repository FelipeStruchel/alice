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
      const cs = ordenar(d.conversas.filter((c) => d.mensagens[c.id]?.length)).map((c) => ({
        ultima: d.mensagens[c.id].at(-1)?.texto.replace(/\*\*/g, ""),
        ...c,
      }));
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

// ------------------------------------------------------------------ os exemplos do design

const thor = { id: "f-thor", nome: "Thor", inicial: "T", cor: "laranja" as const };
let mid = 0;

export function conversa(id: string, titulo: string, dia: string, textos: string[], resto: Partial<Conversa> = {}) {
  const em = dia.length > 5 ? dia : `2026-${dia}T09:00:00-03:00`;
  const c: Conversa = { id, titulo, criada_em: em, atualizada_em: em, nome_de: "comeco", ...resto };
  const ms = textos.map(
    (texto, i): Mensagem => ({ id: ++mid, papel: i % 2 ? "alice" : "felipe", texto, em, lembrancas: [] }),
  );
  return [c, ms] as const;
}

/** As conversas dos quadros aprovados: as fixadas, as de hoje até o ano passado, e uma frente. */
export function dadosDeConversas() {
  mid = 0;
  const todas = [
    conversa(
      "contas",
      "Contas da casa",
      "12-20",
      ["quanto deu?", "Neste mês foram R$ 212 de ração e R$ 90 de banho."],
      {
        fixada: true,
        frentes: [{ id: "f-casa", nome: "Casa", inicial: "C", cor: "verde" }],
      },
    ),
    conversa("festa", "Convidados da festa", "12-10", ["lista de convidados"], { fixada: true }),
    conversa(
      "thor",
      "Consulta do Thor",
      "12-28",
      [
        "A ração do Thor acabou. Compro a de frango ou a de cordeiro?",
        "A ração de cordeiro. Você me contou que [[a de frango faz mal para ele]].",
        "Boa. E a consulta?",
        "É na segunda. Leve o **nome da ração**.",
      ],
      { frentes: [thor], nome_de: "dele" },
    ),
    conversa("pia", "Vazamento na pia", "12-27", ["a pia está vazando"]),
    conversa("marina", "Presente da Marina", "12-24", ["ela pinta aquarela"]),
    conversa("sala", "Pintura da sala", "12-14", ["o orçamento chegou"]),
    conversa("carnaval", "Viagem de carnaval", "11-02", ["deixo a ração separada em potes"]),
    conversa("mudanca", "Mudança para a casa nova", "2025-12-12T09:00:00-03:00", ["caixas"]),
  ];
  return {
    conversas: todas.map(([c]) => c),
    mensagens: Object.fromEntries(todas.map(([c, ms]) => [c.id, ms])),
    segredos: [],
    usos: [],
  };
}
