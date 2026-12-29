/** As rotas de /api/sabe em memória, com os exemplos dos quadros "Alice: o que a Alice sabe". Quem decide de verdade o
 * que entra na lista, na busca e no esquecer é o núcleo (tests/test_sabe.py). */
import type {
  BlocoZap,
  CartaoEntendi,
  DetalheSabe,
  EscolhaSabe,
  FrenteSabe,
  LembrancaSabe,
  ListaSabe,
  OpcoesSabe,
} from "../src/nucleo";
import { servidorFalso } from "./servidorFalso";

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });
const p2 = (n: number) => String(n).padStart(2, "0");

/** O relógio dos quadros: segunda, 28/12/2026, 14:30. Quem usa estes dados para o relógio aqui. */
export const AGORA_DO_DESIGN = new Date(2026, 11, 28, 14, 30);

/** Um dia para trás (0: hoje) numa hora daqui. */
export function dia(atras: number, hora = "12:00"): string {
  const d = new Date();
  const [h, m] = hora.split(":").map(Number);
  d.setDate(d.getDate() - atras);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}
const isoDia = (em: string) => {
  const d = new Date(em);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};

export const THOR: FrenteSabe = { id: "f-thor", nome: "Thor", inicial: "T", cor: "verde", status: "ativa" };
export const CASA: FrenteSabe = { id: "f-casa", nome: "Casa", inicial: "C", cor: "laranja", status: "ativa" };

export function lembranca(m: Partial<LembrancaSabe> = {}): LembrancaSabe {
  const em = m.em ?? dia(0, "9:12");
  return {
    tipo: "lembranca",
    id: "l1",
    texto: "A ração do Thor é a de cordeiro. A de frango faz mal para ele.",
    em,
    dia: isoDia(em),
    quem: "felipe",
    de: "conversas",
    conversa: null,
    whatsapp: null,
    relatorio: null,
    frentes: [],
    corrigida_em: null,
    ...m,
  };
}

const BIA = { id: "bia", nome: "Grupo Festa da Bia" };
const PATAS = { id: "patas", nome: "Clínica Patas" };
const mensagem = (id: string, conversa: typeof BIA, quem: string, texto: string, em: string) =>
  lembranca({ id, texto, quem, em, de: "whatsapp", whatsapp: conversa });

/** As lembranças dos quadros. */
export function doDesign(): LembrancaSabe[] {
  const falas: [string, string][] = [
    ["Marina", "O salão está reservado das 17h às 22h"],
    ["felipe", "Sábado, 9/1, às 18h, no salão do prédio"],
    ["Marina", "A gente chega no sábado lá pelas 19h e leva os salgados"],
    ["Rafa", "Eu levo a caixa de som"],
    ["Marina", "O bolo fica por conta da minha mãe"],
    ["Rafa", "Levo gelo também"],
    ["Marina", "A Bia quer a vela de unicórnio"],
    ["felipe", "Eu compro a vela"],
    ["Marina", "São 22 crianças"],
    ["Rafa", "Vou de carro, cabem mais dois"],
    ["Marina", "O portão abre às 16h30"],
    ["felipe", "Chego às 17h para arrumar"],
    ["Marina", "Os doces chegam às 17h30"],
    ["Rafa", "Fechado, até sábado"],
  ];
  return [
    lembranca({
      id: "racao",
      em: dia(0, "9:12"),
      conversa: { id: "c-hoje", titulo: "Consulta do Thor", mensagem_id: 3 },
      frentes: [THOR],
    }),
    lembranca({
      id: "dentista",
      texto: "O dentista é na quinta, às 15h.",
      em: dia(0, "8:40"),
      conversa: { id: "c-ontem", titulo: "Horários da semana", mensagem_id: 1 },
    }),
    ...falas.map(([quem, texto], i) =>
      mensagem(`bia-${i + 1}`, BIA, quem, texto, dia(0, i < 3 ? ["8:02", "8:10", "8:14"][i] : `9:${17 + i}`)),
    ),
    lembranca({
      id: "encanador",
      texto: "O encanador bom é o Seu Nilton. Da última vez ele cobrou R$ 180 e veio no mesmo dia.",
      em: dia(1, "20:15"),
      conversa: { id: "c-pia", titulo: "Vazamento na pia", mensagem_id: 9 },
      frentes: [CASA],
    }),
    mensagem(
      "patas-1",
      PATAS,
      "Clínica Patas",
      "A V10 do Thor vence em 10/01. Temos horário na segunda cedo",
      dia(1, "10:20"),
    ),
    mensagem("patas-2", PATAS, "felipe", "Pode ser segunda às 8h", dia(1, "10:24")),
    mensagem("patas-3", PATAS, "Clínica Patas", "Marcado com o Dr. Paulo", dia(1, "10:26")),
    lembranca({
      id: "relatorio",
      texto: "A internet nova custa R$ 99 por mês, com instalação grátis.",
      quem: "alice",
      em: dia(40, "10:00"),
      de: "relatorios",
      relatorio: { id: "r-1", titulo: "Planos de internet", frente_id: "f-casa" },
      frentes: [CASA],
    }),
    lembranca({ id: "ana", texto: "O Thor fica com a Ana quando eu viajo.", em: dia(60, "19:44"), frentes: [] }),
  ];
}

const TRAZER = "Trazer o que outro assistente sabe";
const cartaoDeTrazer = (conversa_id: string): CartaoEntendi => ({
  id: "e-trazer",
  conversa_id,
  depois_de: null,
  tipo: "arquivo",
  fase: "escolher",
  andamento: null,
  itens: [],
  guardadas: 0,
  corrigidas: 0,
  aviso: false,
});

type Op = {
  itens?: LembrancaSabe[];
  vazias?: LembrancaSabe[];
  soPalavras?: boolean;
  parecidas?: Record<string, string[]>;
  pausado?: boolean;
  falhas?: {
    lista?: boolean;
    busca?: boolean;
    /** de onde veio uma lembrança, e as mensagens de um grupo */
    abrir?: boolean;
    corrigir?: boolean;
    esquecer?: string[];
    trazer?: boolean;
  };
  outras?: (url: string, init?: RequestInit) => Promise<Response>;
};

export function servidorDoSabe(op: Op = {}) {
  let itens = op.itens ?? doDesign();
  let vazias = op.vazias ?? [
    lembranca({ id: "oi", texto: "oi", em: dia(2, "9:00") }),
    lembranca({ id: "pergunta", texto: "que horas são?", em: dia(3, "9:00") }),
  ];
  const antigas = new Map<string, LembrancaSabe>();
  const pedidos: { rota: string; corpo?: unknown }[] = [];
  const falhas = { ...op.falhas };
  const trabalhos = new Map<string, { total: number; feitas: number; faltaram: string[]; terminou: boolean }>();
  /** o que falta para o trabalho em curso andar: cada consulta faz mais 90 */
  let fila: string[] = [];
  let n = 0;
  let trazido: CartaoEntendi | null = null;
  const outras = op.outras ?? servidorFalso();
  const daVez = (q: URLSearchParams | Record<string, string | undefined>) => {
    const v = (k: string) => (q instanceof URLSearchParams ? q.get(k) : q[k]) ?? "";
    return itens
      .filter(
        (l) =>
          (!v("de") || v("de") === l.de || v("de") === `whatsapp:${l.whatsapp?.id}`) &&
          (!v("quem") || v("quem") === l.quem) &&
          (!v("frente") ||
            (v("frente") === "nenhuma" ? !l.frentes.length : l.frentes.some((f) => f.id === v("frente")))) &&
          (!v("desde") || l.dia >= v("desde")) &&
          (!v("ate") || l.dia <= v("ate")),
      )
      .sort((a, b) => b.em.localeCompare(a.em));
  };
  const linhas = (ls: LembrancaSabe[]) => {
    const out: (LembrancaSabe | BlocoZap)[] = [];
    for (const l of ls) {
      const junto = ls.filter((x) => l.whatsapp && x.whatsapp?.id === l.whatsapp.id && x.dia === l.dia);
      if (junto.length < 2 || !l.whatsapp) out.push(l);
      else if (junto[0] === l)
        out.push({
          tipo: "whatsapp",
          conversa: l.whatsapp,
          dia: l.dia,
          n: junto.length,
          inicio: junto[junto.length - 1].em,
          fim: l.em,
          amostra: { quem: l.quem, texto: l.texto },
          frentes: [],
          chave: `${l.whatsapp.id}|${l.dia}`,
        } as BlocoZap);
    }
    return out;
  };
  const contar = (ls: LembrancaSabe[]): ListaSabe["whatsapp"] => ({
    mensagens: ls.filter((l) => l.whatsapp).length,
    conversas: new Set(ls.flatMap((l) => (l.whatsapp ? [l.whatsapp.id] : []))).size,
    pausado: !!op.pausado,
    pausado_desde: op.pausado ? dia(1, "8:00") : null,
  });
  const escolhidas = (e: EscolhaSabe) => {
    const f = daVez((e.filtro ?? {}) as Record<string, string>);
    if (e.vazias && !e.tudo) return vazias;
    if (e.tudo) return f;
    const ids = new Set([
      ...(e.ids ?? []),
      ...(e.blocos ?? [])
        .flatMap((b) => f.filter((l) => l.whatsapp?.id === b.conversa && l.dia === b.dia))
        .map((l) => l.id),
    ]);
    return [...itens, ...vazias].filter((l) => ids.has(l.id));
  };
  const tirar = (ids: string[]) => {
    const s = new Set(ids);
    itens = itens.filter((l) => !s.has(l.id));
    vazias = vazias.filter((l) => !s.has(l.id));
  };
  const opcoes = (): OpcoesSabe => {
    const quantas = (f: (l: LembrancaSabe) => boolean) => itens.filter(f).length;
    const zaps = new Map(itens.flatMap((l) => (l.whatsapp ? [[l.whatsapp.id, l.whatsapp.nome]] : [])));
    return {
      de: {
        todos: itens.length,
        tipos: (["conversas", "whatsapp", "relatorios"] as const).map((id) => ({ id, n: quantas((l) => l.de === id) })),
        whatsapp: [...zaps].map(([id, nome]) => ({ id, nome, n: quantas((l) => l.whatsapp?.id === id) })),
      },
      quem: [...new Set(itens.map((l) => l.quem))].map((id) => ({ id, n: quantas((l) => l.quem === id) })),
      frentes: [THOR, CASA].map((f) => ({
        id: f.id,
        nome: f.nome,
        n: quantas((l) => l.frentes.some((x) => x.id === f.id)),
      })),
      sem_frente: quantas((l) => !l.frentes.length),
    };
  };

  const buscar = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url, "http://127.0.0.1:8766");
    const metodo = init.method ?? "GET";
    if (metodo === "POST" && u.pathname === "/api/entendi/arquivo") {
      const corpo = JSON.parse(String(init.body));
      pedidos.push({ rota: `POST ${u.pathname}`, corpo });
      if (falhas.trazer) return json({ detail: "fora do ar" }, 500);
      trazido = cartaoDeTrazer(corpo.conversa ?? "c-trazer");
      return json(trazido);
    }
    if (trazido && u.pathname === "/api/entendi")
      return json(u.searchParams.get("conversa") === trazido.conversa_id ? [trazido] : []);
    if (trazido && metodo === "GET" && u.pathname === "/api/conversas") {
      const c = { id: "c-trazer", titulo: TRAZER, criada_em: dia(0), atualizada_em: dia(0), ultima: TRAZER };
      return json([c, ...(await (await outras(url, init)).json())]);
    }
    if (trazido && u.pathname === "/api/conversas/c-trazer/mensagens")
      return json([{ id: 900, papel: "felipe", texto: TRAZER, em: dia(0), apagada: false }]);
    if (!u.pathname.startsWith("/api/sabe")) {
      if (metodo !== "GET") pedidos.push({ rota: `${metodo} ${u.pathname}` });
      return outras(url, init);
    }
    const q = u.searchParams;
    const corpo = init.body ? JSON.parse(String(init.body)) : undefined;
    const [a, b, c] = u.pathname.split("/").slice(3).map(decodeURIComponent);
    if (metodo !== "GET") pedidos.push({ rota: `${metodo} ${u.pathname}`, corpo });
    if (!a) {
      if (falhas.lista) return json({ detail: "fora do ar" }, 500);
      const ls = daVez(q);
      const todas = linhas(ls);
      const limite = Number(q.get("limite") ?? 30);
      const de = Number(q.get("antes") || 0);
      const com = itens.find((l) => l.id === q.get("com"));
      return json({
        tudo: itens.length,
        total: ls.length,
        vazias: vazias.length,
        whatsapp: contar(ls),
        linhas: todas.slice(de, de + limite),
        proxima: todas.length > de + limite ? String(de + limite) : null,
        alvo: com ? { id: com.id, conversa: com.whatsapp?.id ?? null, dia: com.dia } : null,
      });
    }
    if (falhas.abrir && (a === "dia" || (a === "lembrancas" && metodo === "GET" && !c)))
      return json({ detail: "fora do ar" }, 500);
    if (a === "filtros") return json(opcoes());
    if (a === "vazias") return json(vazias);
    if (a === "dia")
      return json(
        daVez(q)
          .filter((l) => l.whatsapp?.id === q.get("conversa") && l.dia === q.get("dia"))
          .reverse(),
      );
    if (a === "procurar") {
      if (falhas.busca) return json({ detail: "fora do ar" }, 500);
      const t = (q.get("q") ?? "").toLowerCase();
      // "cachorro" acha o Thor, como a busca pelo sentido
      const acha = (l: LembrancaSabe) => {
        const x = l.texto.toLowerCase();
        return x.includes(t) || (!op.soPalavras && t.includes("cachorro") && x.includes("thor"));
      };
      return json({ itens: daVez(q).filter(acha), cortou: false, so_palavras: !!op.soPalavras });
    }
    if (a === "previa") {
      const ls = escolhidas(corpo);
      const dias = ls.map((l) => l.dia).sort();
      return json({
        total: ls.length,
        resumo: linhas([...ls].sort((x, y) => y.em.localeCompare(x.em))).slice(0, 5),
        conversas: [...new Map(ls.flatMap((l) => (l.conversa ? [[l.conversa.id, l.conversa]] : []))).values()],
        whatsapp: ls.filter((l) => l.whatsapp).length,
        corrigidas: 0,
        de: dias[0] ?? null,
        ate: dias[dias.length - 1] ?? null,
      });
    }
    if (a === "esquecer") {
      if (b) {
        const t = trabalhos.get(b);
        if (!t) return json({ detail: "não existe" }, 404);
        tirar(fila.splice(0, 90));
        t.feitas = t.total - fila.length;
        t.terminou = !fila.length;
        return json({ id: b, ...t });
      }
      const ids = escolhidas(corpo).map((l) => l.id);
      const faltaram = ids.filter((i) => falhas.esquecer?.includes(i));
      const id = `e${++n}`;
      if (ids.length > 50) {
        fila = ids;
        const t = { total: ids.length, feitas: 0, faltaram: [], terminou: false };
        trabalhos.set(id, t);
        return json({ id, ...t });
      }
      tirar(ids.filter((i) => !faltaram.includes(i)));
      return json({ id, total: ids.length, feitas: ids.length - faltaram.length, faltaram, terminou: true });
    }
    const l = [...itens, ...vazias].find((x) => x.id === b);
    if (a !== "lembrancas" || !l) return json({ detail: "essa lembrança não existe" }, 404);
    if (c === "parecidas") {
      const ids = op.parecidas?.[q.get("da_antiga") ? `${b}*` : b] ?? [];
      return json(itens.filter((x) => ids.includes(x.id)));
    }
    if (c === "corrigir") {
      if (falhas.corrigir) return json({ detail: "fora do ar" }, 500);
      const tirou = /senha/i.test(corpo.texto);
      const nova = { ...l, id: `${l.id}~`, quem: "felipe", texto: corpo.texto, corrigida_em: dia(0, "14:30") };
      antigas.set(nova.id, l);
      itens = itens.map((x) => (x === l ? nova : x));
      return json({ lembranca: nova, tirou_segredo: tirou, antiga_id: l.id });
    }
    if (c === "voltar") {
      const antiga = antigas.get(l.id) as LembrancaSabe;
      itens = itens.map((x) => (x === l ? antiga : x));
      return json(antiga);
    }
    const antiga = antigas.get(l.id);
    const fala = (quem: string, texto: string, esta = false) => ({ quem, texto, em: l.em, esta, apagada: false });
    const d: DetalheSabe = {
      ...l,
      em_volta: [
        fala("alice", "Quer que eu coloque a ração na lista do mercado?"),
        fala(l.quem, l.texto, true),
        fala("alice", "Anotado. Coloquei a de cordeiro na lista."),
      ],
      usos: {
        respostas: l.id === "racao" ? 1 : 0,
        ultima:
          l.id === "racao"
            ? { conversa_id: "c-ontem", titulo: "Lista do mercado", mensagem_id: 2, em: dia(0, "9:40") }
            : null,
      },
      antiga: antiga ? { texto: antiga.texto, quem: antiga.quem, em: antiga.em } : null,
    };
    return json(d);
  };
  return { buscar, pedidos, falhas };
}
