// ?conversas=<estado>: buscar, renomear e fixar com os exemplos dos quadros aprovados, no relógio deles (28/12, 19h).
//   lista, vazia, abrindo, naoabre, muitas (fixadas e meses), semfixadas, buscafalha, buscademora, naofixa, naosalva
import type { Conversa, FrenteDaConversa, Mensagem } from "../../../src/nucleo";
import type { FalhasConversas } from "../../../teste/conversasFalso";
import { dadosDeFrentes } from "../../../teste/frentesFalso";
import { servidorFalso } from "../../../teste/servidorFalso";

const THOR: FrenteDaConversa = { id: "f-thor", nome: "Thor", inicial: "T", cor: "laranja" };
const CASA: FrenteDaConversa = { id: "f-casa", nome: "Casa", inicial: "C", cor: "verde" };
const FESTA: FrenteDaConversa = { id: "f-festa", nome: "Festa da Bia", inicial: "F", cor: "rosa" };
const LONGO = "Comparação dos três orçamentos de pintura da sala, do corredor e do quarto da Bia";
let mid = 0;
type Dados = { conversas: Conversa[]; mensagens: Record<string, Mensagem[]> };

function por(d: Dados, id: string, titulo: string, em: string, textos: string[], resto: Partial<Conversa> = {}) {
  const quando = `${em.length > 11 ? em : `2026-${em}`}:00-03:00`;
  d.conversas.push({ id, titulo, criada_em: quando, atualizada_em: quando, nome_de: "dele", apagadas: 0, ...resto });
  d.mensagens[id] = textos.map((texto, i) => ({
    id: ++mid,
    papel: i % 2 ? "alice" : "felipe",
    texto,
    em: quando,
    lembrancas: [],
  }));
}

function doDesign(estado: string): Dados {
  const d: Dados = { conversas: [], mensagens: {} };
  if (estado === "vazia") return d;
  const fixada = estado !== "semfixadas";
  por(
    d,
    "contas",
    "Contas da casa",
    "12-20T10:00",
    ["quanto foi este mês?", "Neste mês foram R$ 212 de ração e R$ 90 de banho e tosa"],
    { fixada, frentes: [CASA] },
  );
  por(d, "convidados", "Convidados da festa", "12-23T10:00", ["quem já respondeu?"], { fixada });
  por(d, "treino", "Treino e academia", "12-15T10:00", ["segunda é perna"], { fixada });
  if (estado === "muitas") {
    por(d, "viagem", "Viagem de carnaval", "11-02T10:00", ["a Ana fica com ele"], { fixada });
    por(d, "pavê", "Receita do pavê", "12-08T10:00", ["duas latas de creme de leite"], { fixada });
    for (let i = 0; i < 4; i++) por(d, `mais-${i}`, `Rotina ${i + 1}`, "12-05T10:00", ["oi"], { fixada });
  }
  por(
    d,
    "thor",
    "Consulta do Thor",
    "12-28T09:12",
    [
      "A ração do Thor acabou. Compro a de frango ou a de cordeiro?",
      "A ração de cordeiro. Você me contou que [[a de frango faz mal para ele]].",
      "Boa. E a consulta, está de pé?",
      "Está. É na segunda, 4 de janeiro, às 9h, com o Dr. Paulo. Leve o nome da ração, ele sempre pergunta.",
    ],
    { frentes: [THOR], ultima: "Está. É na segunda, 4 de janeiro, às 9h, com o Dr. Paulo." },
  );
  por(d, "mercado", "Lista do mercado", "12-28T08:40", ["o que falta?", "Coloquei arroz, café e a comida do Thor."]);
  por(
    d,
    "pia",
    "Vazamento na pia",
    "12-27T20:15",
    [
      "oi, preciso ver um negócio do vazamento que apareceu na pia da cozinha",
      "Está pingando pelo cano ou pela torneira?",
      "pelo cano, embaixo",
      "Então feche o registro debaixo da pia. O [[Seu Nilton]] resolveu da última vez no mesmo dia. Quer que eu escreva para ele?",
    ],
    { frentes: [CASA], ultima: "O Seu Nilton vem na terça, às 10h." },
  );
  por(d, "marina", "Presente da Marina", "12-24T10:00", ["ela pinta aquarela, pensei em um estojo"], {
    frentes: [FESTA],
  });
  por(d, "rotina", "Rotina de janeiro", "12-22T10:00", ["voltar a acordar cedo"]);
  por(d, "sala", "Pintura da sala", "12-14T10:00", ["a tinta é a mesma do corredor"]);
  por(d, "racao", "Ração e petiscos do Thor", "12-12T10:00", ["o saco de 10 kg dá para o mês inteiro"], {
    frentes: [THOR],
  });
  por(d, "seguro", "Seguro do carro", "12-10T10:00", ["cobre vidro?"]);
  if (estado !== "muitas") por(d, "pave", "Receita do pavê", "12-08T10:00", ["duas latas de creme de leite"]);
  por(d, "carnaval", "Viagem de carnaval", "11-02T09:00", [
    "a Ana fica com ele, deixo a ração separada em potes",
    "Boa. Deixe a ração com o nome de cada dia.",
  ]);
  por(d, "chuveiro", "Troca do chuveiro", "10-11T10:00", ["queimou"]);
  por(d, "mudanca", "Mudança para a casa nova", "2025-12-12T10:00", ["as caixas chegam na sexta"]);
  if (estado === "longos") por(d, "longo", LONGO, "12-28T10:00", ["qual o menor preço?"]);
  return d;
}

export function conversasDaVitrine(estado: string, resto: (url: string, init?: RequestInit) => Promise<Response>) {
  const falhar: FalhasConversas["falhar"] = new Set(
    { naoabre: ["lista" as const], buscafalha: ["buscar" as const], naofixa: ["mudar" as const] }[estado] ?? [],
  );
  if (estado === "naosalva") for (const f of ["mudar", "nome"] as const) falhar.add(f);
  const d = doDesign(estado);
  const falso = servidorFalso(d, { falhar, nomes: ["Vazamento na pia"], frentes: dadosDeFrentes() });
  // o que a medição muda no meio: o nome que chega, uma falha que passa
  Object.assign(globalThis, { conversasFalsas: d, falharConversas: falhar });
  return async (url: string, init: RequestInit = {}) => {
    const caminho = new URL(url, "http://x").pathname;
    if (!caminho.startsWith("/api/conversas") && !caminho.startsWith("/api/frentes")) return resto(url, init);
    if (estado === "abrindo" && caminho === "/api/conversas") return new Promise<Response>(() => {});
    if (estado === "buscademora" && caminho.endsWith("/buscar")) return new Promise<Response>(() => {});
    if (estado === "pensando" && caminho.endsWith("/nome")) return new Promise<Response>(() => {});
    if (estado === "respondendo" && caminho.endsWith("/mensagens") && init.method === "POST")
      return new Response(
        new ReadableStream({
          start: (c) => c.enqueue(new TextEncoder().encode('event: etapa\ndata: {"rotulo":"Pensando"}\n\n')),
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    return falso(url, init);
  };
}
