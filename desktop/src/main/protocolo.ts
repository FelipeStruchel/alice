// alice://app/ — as telas conferidas e a ponte para a alice-api deste PC. A parte web pede /api/... como se a API
// estivesse no mesmo endereço; o app põe a chave da API em cada pedido, sem que as telas a vejam.
import { readFileSync } from "node:fs";
import { extname, join } from "node:path";

export const ESQUEMA = "alice";
export const ORIGEM = `${ESQUEMA}://app`;

export const CSP =
  "default-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
};

/** O arquivo que um caminho de alice://app/ pede, se ele está na lista do manifesto conferido. */
export function arquivoDasTelas(pasta: string, lista: ReadonlySet<string>, caminho: string): string | null {
  let nome: string;
  try {
    nome = decodeURIComponent(caminho).replace(/^\/+/, "");
  } catch {
    return null;
  }
  if (nome === "") nome = "index.html";
  if (!lista.has(nome)) return null;
  return join(pasta, ...nome.split("/"));
}

export function respostaArquivo(arquivo: string): Response {
  const corpo = readFileSync(arquivo);
  return new Response(corpo, {
    headers: {
      "Content-Type": TIPOS[extname(arquivo).toLowerCase()] ?? "application/octet-stream",
      "Content-Security-Policy": CSP,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache",
    },
  });
}

/** Repassa um pedido /api/... à alice-api local, com a chave. O corpo e a resposta passam em fluxo (SSE). */
export async function repassarApi(
  pedido: Request,
  api: string,
  token: string,
  buscar: typeof fetch = (u, i) => fetch(u, i),
): Promise<Response> {
  const u = new URL(pedido.url);
  if (!u.pathname.startsWith("/api/")) return new Response("não existe", { status: 404 });
  const cab = new Headers();
  const tipo = pedido.headers.get("content-type");
  if (tipo) cab.set("Content-Type", tipo);
  cab.set("Accept", pedido.headers.get("accept") ?? "*/*");
  cab.set("Authorization", `Bearer ${token}`);
  const comCorpo = !["GET", "HEAD"].includes(pedido.method);
  try {
    const r = await buscar(api + u.pathname + u.search, {
      method: pedido.method,
      headers: cab,
      body: comCorpo ? await pedido.arrayBuffer() : undefined,
    });
    const saida = new Headers();
    for (const k of ["content-type", "cache-control"]) {
      const v = r.headers.get(k);
      if (v) saida.set(k, v);
    }
    return new Response(r.body, { status: r.status, headers: saida });
  } catch {
    return new Response(JSON.stringify({ detail: "A Alice não respondeu neste PC." }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
}
