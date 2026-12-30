import type { Conversa, Lembranca, Mensagem, Segredo, UsoSegredo } from "../src/nucleo";
import { type FalhasConversas, rotasDeConversas } from "./conversasFalso";
import { type DadosFrentes, rotasDeFrentes } from "./frentesFalso";

/**
 * Uma alice-api de mentira, em memória, com as mesmas rotas e formatos. Serve aos dois frontends
 * (o antigo e o novo) nos testes de paridade.
 */
export type Dados = {
  conversas: Conversa[];
  mensagens: Record<string, Mensagem[]>;
  segredos: Segredo[];
  usos: UsoSegredo[];
};

export const AGORA = "2026-12-19T14:30:00-03:00";

const lembrancas: Lembranca[] = [
  {
    episodio_id: "ep-thor",
    texto: "Meu cachorro se chama Thor e o veterinário dele é o Dr. Paulo.",
    ocorreu_em: "2026-12-12T10:00:00-03:00",
  },
  {
    episodio_id: "ep-marina",
    texto: "Minha irmã Marina faz aniversário em 14 de março.",
    ocorreu_em: "2026-12-15T09:00:00-03:00",
  },
];

export function dadosIniciais(): Dados {
  return {
    conversas: [
      {
        id: "c-hoje",
        titulo: "Vacina do Thor",
        criada_em: "2026-12-19T13:00:00-03:00",
        atualizada_em: "2026-12-19T13:05:00-03:00",
      },
      {
        id: "c-ontem",
        titulo: "Presente da Marina",
        criada_em: "2026-12-18T20:00:00-03:00",
        atualizada_em: "2026-12-18T20:10:00-03:00",
      },
      {
        id: "c-semana",
        titulo: "Reuniões da semana que vem e o que precisa ficar livre",
        criada_em: "2026-12-15T09:00:00-03:00",
        atualizada_em: "2026-12-15T09:02:00-03:00",
      },
      {
        id: "c-antiga",
        titulo: "",
        criada_em: "2026-11-02T09:00:00-03:00",
        atualizada_em: "2026-11-02T09:02:00-03:00",
      },
    ],
    mensagens: {
      "c-hoje": [
        { id: 1, papel: "felipe", texto: "Quando é a vacina do meu cachorro?", em: "2026-12-19T13:00:00-03:00" },
        {
          id: 2,
          papel: "alice",
          texto: "A vacina do [[Thor]] é com o [[Dr. Paulo]]. Quer que eu te lembre na véspera?",
          em: "2026-12-19T13:00:05-03:00",
          lembrancas,
        },
        { id: 3, papel: "felipe", texto: "Sim, por favor.\nDe manhã cedo.", em: "2026-12-19T13:05:00-03:00" },
        {
          id: 4,
          papel: "alice",
          texto: "Combinado, te lembro às 8h.",
          em: "2026-12-19T13:05:03-03:00",
          lembrancas: [],
        },
      ],
      "c-ontem": [
        { id: 5, papel: "felipe", texto: "O que dou para a Marina?", em: "2026-12-18T20:00:00-03:00" },
        {
          id: 6,
          papel: "alice",
          texto: "Ela faz aniversário em [[14 de março]], ainda dá tempo de pensar.",
          em: "2026-12-18T20:00:04-03:00",
          lembrancas: [lembrancas[1]],
        },
      ],
      "c-semana": [{ id: 7, papel: "felipe", texto: "Prefiro reuniões de manhã.", em: "2026-12-15T09:00:00-03:00" }],
      "c-antiga": [{ id: 8, papel: "felipe", texto: "Teste antigo", em: "2026-11-02T09:00:00-03:00" }],
    },
    segredos: [
      {
        nome: "openai",
        descricao: "Chave pessoal",
        tipo: "chave_api",
        criado_em: "2026-12-10T10:00:00-03:00",
        rotacionado_em: "2026-12-10T10:00:00-03:00",
        validade: null,
      },
      {
        nome: "github",
        descricao: "",
        tipo: "token",
        criado_em: "2026-12-01T10:00:00-03:00",
        rotacionado_em: "2026-12-17T10:00:00-03:00",
        validade: "2027-03-01T00:00:00-03:00",
      },
    ],
    usos: [
      { em: "2026-12-18T21:15:00-03:00", nome: "openai", quem: "extração", motivo: "resumir conversa" },
      { em: "2026-12-17T08:02:00-03:00", nome: "github", quem: "navegador", motivo: "abrir PR" },
    ],
  };
}

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { "Content-Type": "application/json" } });

function sse(eventos: [string, unknown][]): Response {
  const enc = new TextEncoder();
  const corpo = new ReadableStream<Uint8Array>({
    start(c) {
      for (const [ev, d] of eventos) c.enqueue(enc.encode(`event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`));
      c.close();
    },
  });
  return new Response(corpo, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

/** Resposta roteirizada: "FALHA" no texto dá erro; "LIMITE" dá erro de limite; o resto responde com marca. */
function roteiro(texto: string): [string, unknown][] {
  if (texto.includes("FALHA")) return [["erro", { mensagem: "o processo do claude caiu" }]];
  if (texto.includes("LIMITE"))
    return [
      ["texto", { texto: "Começando" }],
      ["erro", { mensagem: "usage limit reached" }],
    ];
  const pedacos = ["Anotado. O ", "[[Thor]] tem ", "vacina com o [[Dr. ", "Paulo]]."];
  return [
    ["lembrancas", { itens: lembrancas }],
    ...pedacos.map((t): [string, unknown] => ["texto", { texto: t }]),
    ["fim", {}],
  ];
}

/** `frentes`: liga as rotas /api/frentes (sem isso dão 404, como numa alice-api sem frentes). */
export function servidorFalso(
  dados: Dados = dadosIniciais(),
  opcoes: { frentes?: DadosFrentes } & FalhasConversas = {},
) {
  let n = 0;
  const conversas = rotasDeConversas(dados, opcoes);
  const frentes = opcoes.frentes ? rotasDeFrentes(opcoes.frentes, AGORA) : null;
  return async (url: string, init: RequestInit = {}): Promise<Response> => {
    const metodo = init.method ?? "GET";
    const u = new URL(url, "http://127.0.0.1:8766");
    const caminho = u.pathname;
    const corpo = init.body ? JSON.parse(String(init.body)) : undefined;
    const casa = (re: RegExp) => re.exec(caminho);

    if (frentes && caminho.startsWith("/api/frentes")) {
      const r = frentes(metodo, caminho, u.searchParams, corpo);
      if (r) return r;
    }

    // A lista de primeiros passos já fechada: as telas aprovadas antes dela ficam como eram.
    if (caminho === "/api/primeiros-passos")
      return json({ fechada_em: "2026-12-19T12:00:00Z", concluida_em: null, ja_fechou: true, nome: "Felipe" });
    const daConversa = conversas(metodo, caminho, u.searchParams, corpo);
    if (daConversa) return daConversa;
    if (caminho === "/api/conversas" && metodo === "POST") {
      n += 1;
      const c = { id: `nova-${n}`, titulo: "", criada_em: AGORA, atualizada_em: AGORA };
      dados.conversas.unshift(c);
      dados.mensagens[c.id] = [];
      return json(c, 201);
    }
    const msgs = casa(/^\/api\/conversas\/([^/]+)\/mensagens$/);
    if (msgs) {
      const id = msgs[1];
      if (!dados.mensagens[id]) return json({ detail: "conversa não existe" }, 404);
      if (metodo === "GET") return json(dados.mensagens[id]);
      const texto: string = corpo.reenviar ? "" : corpo.texto;
      const lista = dados.mensagens[id];
      if (!corpo.reenviar) lista.push({ id: lista.length + 100, papel: "felipe", texto, em: AGORA });
      const c = dados.conversas.find((x) => x.id === id);
      if (c && !c.titulo) c.titulo = texto.trim().slice(0, 60);
      const ev = roteiro(corpo.reenviar ? "ok" : texto);
      if (!ev.some(([e]) => e === "erro")) {
        const resposta = ev
          .filter(([e]) => e === "texto")
          .map(([, d]) => (d as { texto: string }).texto)
          .join("");
        lista.push({ id: lista.length + 100, papel: "alice", texto: resposta, em: AGORA, lembrancas });
      }
      return sse(ev);
    }
    const mem = casa(/^\/api\/memoria\/([^/]+)$/);
    if (mem && metodo === "DELETE") return json({ esquecidos: [decodeURIComponent(mem[1])] });
    if (caminho === "/api/cofre" && metodo === "GET") return json(dados.segredos);
    if (caminho === "/api/cofre/historico") return json(dados.usos);
    if (caminho === "/api/cofre" && metodo === "POST") {
      if (dados.segredos.some((s) => s.nome === corpo.nome))
        return json({ detail: "já existe um segredo com esse nome" }, 400);
      const s = {
        nome: corpo.nome,
        descricao: corpo.descricao,
        tipo: corpo.tipo,
        criado_em: AGORA,
        rotacionado_em: AGORA,
        validade: null,
      };
      dados.segredos.push(s);
      dados.segredos.sort((a, b) => a.nome.localeCompare(b.nome));
      return json(s, 201);
    }
    const valor = casa(/^\/api\/cofre\/([^/]+)\/valor$/);
    if (valor && metodo === "PUT") {
      const s = dados.segredos.find((x) => x.nome === decodeURIComponent(valor[1]));
      if (!s) return json({ detail: "segredo não existe" }, 404);
      s.rotacionado_em = AGORA;
      return json(s);
    }
    const seg = casa(/^\/api\/cofre\/([^/]+)$/);
    if (seg && metodo === "DELETE") {
      dados.segredos = dados.segredos.filter((x) => x.nome !== decodeURIComponent(seg[1]));
      return new Response(null, { status: 204 });
    }
    return json({ detail: "não existe" }, 404);
  };
}
