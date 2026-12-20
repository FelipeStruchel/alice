/**
 * A alice-api de mentira da tela "Ver trechos" (desenho de 20/12): as conversas do WhatsApp com as frentes que
 * alimentam e os trechos da Marina em Natal 2026 e em Rotina. Tirar e Desfazer mudam a lista em memória.
 */
import type { ConversaZap, StatusFrente, TrechoZap } from "../src/nucleo";

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

/** Domingo, 20/12/2026, de manhã. */
export const AGORA_TRECHOS = "2026-12-20T12:00:00-03:00";

const t = (id: string, em: string, texto: string, de_mim = false, outras: TrechoZap["outras"] = []): TrechoZap => ({
  id,
  autor: de_mim ? "Felipe" : "Marina",
  de_mim,
  texto,
  em,
  outras,
});

const SHOPPING = "Boa. Amanhã depois do trabalho eu passo no shopping e vejo o presente do Pedro.";

/** Os 6 mais novos de Natal 2026 (a frente tem 31) e os 4 de Rotina, como no desenho. */
export function trechosIniciais(): Record<string, TrechoZap[]> {
  const natal = [
    t("n1", "2026-12-20T09:12:00-03:00", "Confirmado então: dia 24 ao meio-dia aqui em casa. Já somos 14!"),
    t("n2", "2026-12-20T09:20:00-03:00", "Fechado! Eu levo o pavê de jabuticaba.", true),
    t("n3", "2026-12-20T09:21:00-03:00", "Perfeito. Alguém já viu o presente do Pedro?"),
    t("n4", "2026-12-19T18:40:00-03:00", "A tia Lu vai levar a farofa, então não precisa se preocupar com isso."),
    t("n5", "2026-12-19T18:55:00-03:00", SHOPPING, true, [{ id: "rotina", nome: "Rotina" }]),
    t("n6", "2026-12-15T21:03:00-03:00", "Pensei em fazer amigo secreto só das crianças. O que acha?"),
  ];
  for (let i = 7; i <= 31; i++) natal.push(t(`n${i}`, `2026-12-0${(i % 9) + 1}T10:00:00-03:00`, `Trecho antigo ${i}`));
  const rotina = [
    t("r1", "2026-12-19T18:55:00-03:00", SHOPPING, true, [{ id: "natal", nome: "Natal 2026" }]),
    t("r2", "2026-12-18T07:30:00-03:00", "Hoje não consigo buscar as crianças, você pega às 17h?"),
    t("r3", "2026-12-18T07:41:00-03:00", "Pego sim, saio mais cedo.", true),
    t("r4", "2026-12-14T12:10:00-03:00", "Lembra que a reunião da escola mudou para quarta."),
  ];
  return { natal, rotina };
}

type Opcoes = {
  status?: StatusFrente;
  /** a primeira busca dos trechos falha (o núcleo não respondeu) */
  falharAoCarregar?: boolean;
  falharAoTirar?: boolean;
  /** os trechos não chegam nunca (para ver o carregando) */
  semResposta?: boolean;
  vazio?: boolean;
};

export function servidorDeTrechos(o: Opcoes = {}) {
  const trechos = trechosIniciais();
  if (o.vazio) trechos.natal = [];
  const fora: Record<string, TrechoZap[]> = { natal: [], rotina: [] };
  const frentes = {
    natal: { id: "natal", nome: "Natal 2026", inicial: "N", cor: "laranja" as const },
    rotina: { id: "rotina", nome: "Rotina", inicial: "R", cor: "verde" as const },
  };
  let falhas = o.falharAoCarregar ? 1 : 0;
  const pedidos: string[] = [];
  const ordenar = (l: TrechoZap[]) => [...l].sort((a, b) => (a.em < b.em ? 1 : a.em > b.em ? -1 : 0));
  const statusDe = (k: string): StatusFrente => (k === "natal" ? (o.status ?? "ativa") : "ativa");
  const daConversa = (): ConversaZap["frentes"] =>
    (["natal", "rotina"] as const)
      .filter((k) => trechos[k].length > 0)
      .map((k) => ({ ...frentes[k], status: statusDe(k), trechos: trechos[k].length }));
  const conversas = (): ConversaZap[] => [
    {
      id: "marina",
      nome: "Marina",
      grupo: false,
      participantes: 2,
      ultima_em: "2026-12-20T09:21:00-03:00",
      memoria: true,
      sugerir: true,
      retencao_dias: 365,
      nova: false,
      grande: false,
      guardadas: 412,
      frentes: daConversa(),
    },
    {
      id: "rogerio",
      nome: "Oficina do Rogério",
      grupo: false,
      participantes: 2,
      ultima_em: "2026-12-20T09:05:00-03:00",
      memoria: true,
      sugerir: true,
      retencao_dias: 365,
      nova: false,
      grande: false,
      guardadas: 12,
      frentes: [],
    },
  ];

  const buscar = async (url: string, init?: RequestInit) => {
    const u = new URL(url, "http://127.0.0.1:8766");
    const caminho = u.pathname;
    const metodo = init?.method ?? "GET";
    pedidos.push(`${metodo} ${caminho}`);
    if (caminho === "/api/conversas") return json([]);
    if (caminho === "/api/frentes") return json({ frentes: [], sugestoes: [], cores: [] });
    if (caminho === "/api/whatsapp/conversas") return json(conversas());
    const m = /^\/api\/whatsapp\/conversas\/([^/]+)\/frentes\/([^/]+)(?:\/trechos\/([^/]+))?$/.exec(caminho);
    if (m && m[1] === "marina" && (m[2] === "natal" || m[2] === "rotina")) {
      const fid = m[2];
      if (!m[3]) {
        if (o.semResposta) return new Promise<Response>(() => {});
        if (falhas > 0) {
          falhas -= 1;
          return json({ detail: "a Alice no PC não respondeu" }, 503);
        }
        const limite = Number(u.searchParams.get("limite") ?? 30);
        const lista = ordenar(trechos[fid]);
        const st = statusDe(fid);
        const finalizada_em = st === "finalizada" ? "2026-12-26T18:00:00-03:00" : null;
        return json({
          conversa: { id: "marina", nome: "Marina", retencao_dias: 365 },
          frente: { ...frentes[fid], status: st, finalizada_em },
          frentes: daConversa(),
          total: lista.length,
          trechos: lista.slice(0, limite),
        });
      }
      if (metodo === "DELETE") {
        if (o.falharAoTirar) return json({ detail: "a Alice não respondeu" }, 503);
        const x = trechos[fid].find((y) => y.id === m[3]);
        if (!x) return json({ detail: "trecho não está nessa frente" }, 404);
        trechos[fid] = trechos[fid].filter((y) => y.id !== m[3]);
        fora[fid].push(x);
        return json({ ok: true });
      }
      if (metodo === "POST") {
        const x = fora[fid].find((y) => y.id === m[3]);
        if (!x) return json({ detail: "essa mensagem não está guardada" }, 404);
        fora[fid] = fora[fid].filter((y) => y.id !== m[3]);
        trechos[fid].push(x);
        return json({ ok: true });
      }
    }
    return json({ detail: "não existe" }, 404);
  };
  return { buscar, pedidos };
}
