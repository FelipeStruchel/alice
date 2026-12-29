import type { Arquivo, Mensagem, PastaLiberada, Previa } from "../src/nucleo";
import { tipoPeloNome } from "../src/nucleo";

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
export const MB = 1024 * 1024;
const LEIO = "Leio foto, PDF, planilha, documento do Word e texto.";

/** Um instante `min` minutos atrás. Sem data fixa: o teste vale em qualquer dia. */
export const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

export function arquivo(m: Partial<Arquivo> & { nome: string }): Arquivo {
  const { tipo, selo } = tipoPeloNome(m.nome);
  const detalhe = {
    foto: "Foto",
    pdf: "PDF, 1 página",
    planilha: "Planilha, 5 linhas",
    word: "Documento",
    texto: "Texto",
  };
  return {
    id: `a-${m.nome}`,
    tipo: tipo ?? "texto",
    selo,
    detalhe: detalhe[tipo ?? "texto"],
    autor: "felipe",
    estado: "pronto",
    sumiu: false,
    motivo: null,
    tamanho: 1000,
    recebido: 1000,
    versao: 1,
    versoes: 1,
    anterior: null,
    paginas: tipo === "pdf" ? 1 : null,
    largura: null,
    altura: null,
    da_pasta: false,
    criado_em: ha(5),
    mudado_em: null,
    apagado_em: null,
    ...m,
  };
}

type Buscar = (url: string, init?: RequestInit) => Promise<Response>;

/** As rotas de arquivos e pastas da alice-api, em memória, na frente de outra alice-api de mentira. */
export function arquivosFalso(
  base: Buscar,
  op: {
    arquivos?: Arquivo[];
    pastas?: PastaLiberada[];
    primeiro?: boolean;
    mensagens?: Mensagem[];
    pedaco?: number;
  } = {},
) {
  const arquivos = new Map((op.arquivos ?? []).map((a) => [a.id, a]));
  let pastas = op.pastas ?? [];
  const pedidos: { metodo: string; caminho: string; corpo: Record<string, unknown> | null }[] = [];
  /** chamado antes de cada pedido; pode levantar (sem internet) */
  const antes = { f: (_metodo: string, _caminho: string) => {} };
  let n = 0;
  const json = (d: unknown, status = 200) =>
    new Response(status === 204 ? null : JSON.stringify(d), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const buscar: Buscar = async (url, init = {}) => {
    const u = new URL(url, "http://127.0.0.1:8766");
    const metodo = init.method ?? "GET";
    const p = u.pathname.split("/").slice(2).map(decodeURIComponent);
    const corpo = typeof init.body === "string" ? JSON.parse(init.body) : null;
    if (op.mensagens && metodo === "GET" && p[0] === "conversas" && p[2] === "mensagens")
      return json(op.mensagens.map((m) => ({ ...m, arquivos: m.arquivos?.map((a) => arquivos.get(a.id) ?? a) })));
    const meu = ["arquivos", "pastas", "perguntas", "no-pc"].includes(p[0]);
    if (meu || (metodo === "POST" && p[2] === "mensagens"))
      pedidos.push({ metodo, caminho: u.pathname + u.search, corpo });
    if (!meu) return base(url, init);
    antes.f(metodo, u.pathname);
    const [a, b, c] = p;
    if (a === "arquivos") {
      if (!b)
        return json({
          arquivos: arquivos.size,
          bytes: 0,
          tamanho: "3 MB",
          quase_cheio: false,
          primeiro: op.primeiro ?? false,
          por_vez: 10,
          limite: 100 * MB,
          pedaco: op.pedaco ?? 192 * 1024,
        });
      if (b === "envios") {
        if (metodo === "POST") {
          const nome = String(corpo.nome);
          if (nome.endsWith(".mp4"))
            return json({ erro: `ficou de fora: ainda não consigo ver vídeo. ${LEIO}`, codigo: "tipo" }, 415);
          n += 1;
          const x = arquivo({ id: `e${n}`, nome, estado: "recebendo", tamanho: corpo.tamanho, recebido: 0 });
          arquivos.set(x.id, x);
          return json(x, 201);
        }
        const x = arquivos.get(c);
        if (metodo === "DELETE") {
          arquivos.delete(c);
          return json(null, 204);
        }
        if (!x) return json({ erro: "não existe", codigo: "inexistente" }, 404);
        if (corpo.de === x.recebido) x.recebido += atob(corpo.dados).length;
        if (x.recebido >= x.tamanho)
          x.estado = /senha/.test(x.nome) ? "senha" : /ruim/.test(x.nome) ? "ruim" : "pronto";
        if (x.estado === "ruim") x.motivo = "Este arquivo parece estragado.";
        return json({ ...x });
      }
      const x = arquivos.get(b);
      if (!x) return json({ erro: "não existe", codigo: "inexistente" }, 404);
      if (c === "senha") {
        if (corpo.senha !== "1234")
          return json({ erro: "Essa senha não abriu o PDF. Tente de novo.", codigo: "senha" }, 422);
        x.estado = "pronto";
        return json({ ...x });
      }
      if (c === "previa") {
        const pagina = Number(u.searchParams.get("pagina") ?? 1);
        const previa: Record<string, Previa> = {
          pdf: { tipo: "pdf", pagina, paginas: x.paginas ?? 1, imagem: PIXEL, largura: 10, altura: 14 },
          foto: { tipo: "foto", imagem: PIXEL, largura: 10, altura: 10 },
          planilha: {
            tipo: "planilha",
            abas: [
              {
                nome: "Por mês",
                total: 3,
                linhas: [
                  ["Gasto", "Dezembro"],
                  ["Luz", "R$ 212,10"],
                  ["Total", "R$ 212,10"],
                ],
              },
              { nome: "Recibos", total: 1, linhas: [["Mercado, dia 3"]] },
            ],
          },
          word: { tipo: "word", blocos: [{ t: "titulo", n: 1, texto: "Carta" }], cortado: false },
          texto: { tipo: "texto", texto: "pavê", cortado: false },
        };
        return json(previa[x.tipo]);
      }
      if (c === "pedaco")
        return json({ de: 0, dados: btoa("oi"), tamanho: 2, sha256: "s", nome: x.nome, mime: "text/plain" });
      if (c === "apagar")
        return json({
          nome: x.nome,
          autor: x.autor,
          versoes: x.versoes,
          lembrancas: 1,
          assuntos: ["o valor da internet"],
        });
      if (c === "tentar") {
        x.estado = "pronto";
        return json({ ...x });
      }
      if (metodo === "DELETE") {
        const y = { ...x, estado: "apagado" as const, apagado_em: ha(0) };
        arquivos.set(b, y);
        return json(y);
      }
      return json({ ...x, fotos: [] });
    }
    if (a === "pastas") {
      if (!b) return json({ pastas });
      if (c === "arquivo") return json(arquivo({ nome: String(u.searchParams.get("nome")) }));
      if (c === "previa") return json({ tipo: "pdf", pagina: 1, paginas: 1, imagem: PIXEL, largura: 10, altura: 14 });
      const x = arquivo({ id: "da-pasta", nome: String(corpo.nome), estado: "senha" });
      arquivos.set(x.id, x);
      return json(x);
    }
    if (a === "perguntas") return json({ id: b, tipo: "escolha", resolvida: corpo.como, opcoes: [] });
    // no-pc/pastas
    if (c === "olhar") {
      if (corpo.caminho === "/")
        return json({ erro: "Essa pasta tem quase tudo do seu computador.", codigo: "ampla" }, 409);
      const ja = pastas.find((x) => corpo.caminho.endsWith(x.nome));
      return json({
        nome: corpo.caminho.split("/").pop(),
        arquivos: 38,
        ja_pode: ja?.id ?? null,
        alcance: ja?.alcance ?? null,
      });
    }
    if (b === "arquivos") {
      const k = arquivos.size;
      arquivos.clear();
      return json({ apagados: k, liberei: "3 MB", ficaram: 0 });
    }
    if (!c) {
      const x = pasta({ id: "p-nova", nome: corpo.caminho.split("/").pop(), alcance: corpo.alcance });
      pastas = [...pastas, x];
      return json(x, 201);
    }
    const x = (op.pastas ?? []).find((y) => y.id === c) as PastaLiberada;
    if (p[3] === "tirar" && metodo === "GET") return json({ lembrancas: 3, assuntos: ["o total de luz do ano"] });
    if (p[3] === "tirar") pastas = pastas.filter((y) => y.id !== c);
    else pastas = [...pastas, x];
    return json({ id: c, nome: x.nome, esquecidas: 0 });
  };
  return { buscar, pedidos, antes, arquivos };
}

export const pasta = (m: Partial<PastaLiberada> & { nome: string }): PastaLiberada => ({
  id: `p-${m.nome}`,
  onde: "Em Documentos",
  alcance: "sempre",
  conversa: null,
  lida_em: null,
  problema: null,
  ...m,
});
