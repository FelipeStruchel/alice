/** As rotas de /api/lembretes em memória, para as telas do PC e do celular. O entendimento do "quando" de verdade é do
 * núcleo (tests/test_lembretes.py); aqui só "amanhã às 14h" é entendido. */
import type { CartaoAlice, Lembrete, ListaLembretes } from "../src/nucleo";
import { dadosDeFrentes } from "./frentesFalso";
import { dadosIniciais, servidorFalso } from "./servidorFalso";

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

/** Hoje, `min` minutos daqui (negativo: já passou). */
export const daqui = (min: number) => new Date(Date.now() + min * 60000).toISOString();

export function lembrete(m: Partial<Lembrete> = {}): Lembrete {
  const em = m.em ?? daqui(24 * 60 * 3);
  return {
    id: "l1",
    titulo: "Pagar o boleto da internet",
    em,
    ocorrencia: em,
    repete: false,
    repete_texto: "",
    quando: "amanhã às 9h",
    frente: null,
    parado: false,
    conversa: null,
    evento_em: null,
    status: "ativo",
    proximas: [em],
    ...m,
  };
}

export const cartaoCriado: Partial<CartaoAlice> = {
  situacao: "criado",
  partes: ["", "Lembrete criado", " para amanhã, às 9:00: pagar o boleto da internet."],
  lembrete: "l1",
};

export function cartao(m: Partial<CartaoAlice> = {}): CartaoAlice {
  return {
    id: "c1",
    tipo: "lembrete",
    situacao: "pronto",
    itens: [
      {
        titulo: "Pagar o boleto da internet",
        em: daqui(60 * 24),
        frente: null,
        repete: false,
        negrito: "Amanhã, terça, 29/12, às 9:00",
        resto: "",
        quando: "amanhã às 9h",
      },
    ],
    parecido: null,
    agenda: false,
    ...m,
  };
}

export function servidorDeLembretes(iniciais: Lembrete[], extra: { cartoes?: CartaoAlice[]; frentes?: boolean } = {}) {
  const base = extra.frentes ? servidorFalso(dadosIniciais(), { frentes: dadosDeFrentes() }) : servidorFalso();
  let lembretes = [...iniciais];
  const feitos: ListaLembretes["feitos"] = [];
  const antes = new Map<string, Lembrete>();
  const pedidos: { rota: string; corpo: unknown }[] = [];
  const estado = { falhar: false, mudouDepois: false };
  let n = 0;
  const agir = (l: Lembrete, novo: Partial<Lembrete> | null) => {
    const acao = `a${++n}`;
    antes.set(acao, l);
    lembretes = novo ? lembretes.map((x) => (x.id === l.id ? { ...x, ...novo } : x)) : lembretes.filter((x) => x !== l);
    return { lembrete: { ...l, ...novo }, acao, proximo: novo?.em ?? null };
  };
  const buscar = async (url: string, init: RequestInit = {}) => {
    const metodo = init.method ?? "GET";
    const u = new URL(url, "http://127.0.0.1:8766");
    if (extra.cartoes && u.pathname === "/api/conversas/c-hoje/mensagens" && metodo === "GET")
      return json([
        { id: 1, papel: "felipe", texto: "me lembra amanhã às 9 de pagar o boleto", em: daqui(-5) },
        { id: 2, papel: "alice", texto: "Deixei pronto.", em: daqui(-4), lembrancas: [], cartoes: extra.cartoes },
      ]);
    // O detalhe da frente traz os lembretes dela; a tela de finalizar, só quantos são.
    const f = /^\/api\/frentes\/(f-[^/]+)(\/finalizacao)?$/.exec(u.pathname);
    if (f && metodo === "GET") {
      const r = await base(url, init);
      const dela = lembretes.filter((l) => l.frente?.id === f[1]);
      return json({ ...(await r.json()), lembretes: f[2] ? dela.length : dela }, r.status);
    }
    if (!u.pathname.startsWith("/api/lembretes")) return base(url, init);
    const corpo = init.body ? JSON.parse(String(init.body)) : undefined;
    if (metodo !== "GET") {
      pedidos.push({ rota: `${metodo} ${u.pathname}`, corpo });
      if (estado.falhar) return json({ erro: "fora do ar" }, 503);
    }
    const p = u.pathname.split("/").slice(3);
    if (!p.length && metodo === "GET") {
      if (estado.falhar) return json({ erro: "fora do ar" }, 503);
      return json({ agora: daqui(0), lembretes, feitos, atrasados: 0 });
    }
    if (!p.length) {
      const l = lembrete({ id: `n${++n}`, titulo: corpo.titulo, em: daqui(60 * 24) });
      lembretes.push(l);
      return json(l, 201);
    }
    if (p[0] === "entender")
      return u.searchParams.get("quando") === "amanhã às 14h"
        ? json({ texto: "Amanhã, terça, 29/12, às 14:00", em: daqui(60 * 24), repete: false })
        : json({ erro: 'Não entendi o "quando". Escreva, por exemplo, "amanhã às 9h".' }, 422);
    if (p[0] === "cartoes") {
      const c = extra.cartoes?.find((x) => x.id === p[1]) ?? cartao();
      if (p[2] === "aceitar") return json({ ...c, ...cartaoCriado });
      if (p[2] === "desfazer") return json({ ...c, situacao: "recusado", frase: "Lembrete apagado." });
      return json({ ...c, situacao: "recusado", frase: "Não criei o lembrete." });
    }
    if (p[0] === "acoes") {
      if (estado.mudouDepois) return json({ erro: "Esse lembrete já mudou de novo depois disso." }, 409);
      const l = antes.get(p[1]) as Lembrete;
      lembretes = [...lembretes.filter((x) => x.id !== l.id), l];
      const i = feitos.findIndex((f) => f.acao === p[1]);
      if (i >= 0) feitos.splice(i, 1);
      return json({ lembrete: l });
    }
    const l = lembretes.find((x) => x.id === p[0]);
    if (!l) return json({ erro: "esse lembrete não existe" }, 404);
    if (p[1] === "feito") {
      const r = agir(l, null);
      feitos.push({ ...l, acao: r.acao, feito_em: daqui(0) });
      return json(r);
    }
    if (p[1] === "adiar") return json(agir(l, { em: daqui(60) }));
    if (metodo === "DELETE") return json(agir(l, null));
    if (metodo === "PATCH") return json(agir(l, { titulo: corpo.titulo ?? l.titulo }));
    return json(l);
  };
  return { buscar, pedidos, estado };
}
