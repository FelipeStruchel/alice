// O contrato HTTP com a Alice: só em 127.0.0.1, com Authorization: Bearer <token>, JSON nos dois sentidos.
//
//   GET  /saude                       {ok: true} (o `alice status` usa)
//   GET  /estado                      estado da conexão e as peças
//   GET  /eventos?desde=N&espera=S    eventos depois de N, esperando até S segundos (no máximo 30)
//   POST /enviar                      {conversa, texto, aprovacao, arquivo?} -> {id}; confere a assinatura antes.
//                                     arquivo: {caminho, nome, mime}, lido daqui e conferido com o hash assinado
//   POST /vincular                    {modo: "qr" | "codigo"} -> {qr, codigo, expira_em}
//   POST /desvincular                 sai do aparelho
//   POST /religar                     sobe a conexão de novo

import { createHash, timingSafeEqual } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { AprovacaoInvalida, conferir, Usadas } from "./aprovacao.js";
import { ErroDoWorker } from "./conexao.js";

const LIMITE_CORPO = 64 * 1024;
const LIMITE_ARQUIVO = 100 * 1024 * 1024;

// Lê o arquivo uma vez só: o que é conferido com a assinatura é exatamente o que sai.
async function lerArquivo(a) {
  if (typeof a?.caminho !== "string" || typeof a?.nome !== "string" || !a.nome)
    throw new ErroDoWorker(400, "arquivo inválido");
  try {
    const s = await stat(a.caminho);
    if (!s.isFile()) throw new Error("não é arquivo");
    if (s.size > LIMITE_ARQUIVO) throw new ErroDoWorker(413, "o arquivo é grande demais");
    const dados = await readFile(a.caminho);
    const sha256 = createHash("sha256").update(dados).digest("hex");
    return { dados, sha256, nome: a.nome, mime: typeof a.mime === "string" ? a.mime : "application/octet-stream" };
  } catch (e) {
    if (e instanceof ErroDoWorker) throw e;
    throw new ErroDoWorker(409, "o arquivo não está mais no lugar");
  }
}

function lerCorpo(req) {
  return new Promise((ok, falha) => {
    let tamanho = 0;
    const partes = [];
    req.on("data", (p) => {
      tamanho += p.length;
      if (tamanho > LIMITE_CORPO) {
        falha(new ErroDoWorker(413, "corpo grande demais"));
        req.destroy();
      } else partes.push(p);
    });
    req.on("end", () => {
      if (!partes.length) return ok({});
      try {
        ok(JSON.parse(Buffer.concat(partes).toString("utf8")));
      } catch {
        falha(new ErroDoWorker(400, "JSON inválido"));
      }
    });
    req.on("error", falha);
  });
}

function responder(res, status, dados) {
  const corpo = dados === undefined ? "" : JSON.stringify(dados);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(corpo);
}

const mesmoToken = (a, b) => {
  const x = Buffer.from(a ?? "");
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * @param {object} o
 * @param {import("./conexao.js").Conexao} o.conexao
 * @param {import("./eventos.js").FilaDeEventos} o.fila
 * @param {string} o.token
 * @param {import("node:crypto").KeyObject|null} o.chave  chave pública da Alice (sem ela, nada é enviado)
 */
export function criarServidor({ conexao, fila, token, chave, relogio = () => new Date() }) {
  const usadas = new Usadas();

  const rotas = {
    "GET /saude": async () => ({ ok: true, conexao: conexao.conexao }),
    "GET /estado": async () => conexao.estado(),
    "GET /eventos": async (_corpo, url) => {
      const desde = Math.max(0, Number.parseInt(url.searchParams.get("desde") ?? "0", 10) || 0);
      const espera = Math.min(30, Math.max(0, Number(url.searchParams.get("espera") ?? "0") || 0));
      return fila.ler(desde, espera * 1000);
    },
    "POST /enviar": async ({ conversa, texto, aprovacao, arquivo: pedido }) => {
      if (typeof conversa !== "string" || typeof texto !== "string" || !texto)
        throw new ErroDoWorker(400, "conversa e texto são obrigatórios");
      if (!chave) throw new ErroDoWorker(503, "o worker não tem a chave pública da Alice, então não envia nada");
      const arquivo = pedido ? await lerArquivo(pedido) : null;
      let dados;
      try {
        dados = conferir(chave, aprovacao, { para: conversa, texto, arquivo, agora: relogio() });
      } catch (e) {
        if (e instanceof AprovacaoInvalida) throw new ErroDoWorker(403, e.message);
        throw e;
      }
      if (!usadas.marcar(dados.pedido, dados.expira_em, relogio().getTime()))
        throw new ErroDoWorker(409, "esta aprovação já foi usada");
      try {
        return { id: await conexao.enviar(conversa, texto, arquivo) };
      } catch (e) {
        usadas.soltar(dados.pedido); // não saiu: a Alice pode tentar de novo enquanto a aprovação valer
        throw e;
      }
    },
    "POST /vincular": async ({ modo }) => conexao.vincular(modo),
    "POST /desvincular": async () => {
      await conexao.desvincular();
      return {};
    },
    "POST /religar": async () => {
      await conexao.religar();
      return {};
    },
  };

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const auth = req.headers.authorization ?? "";
      if (!auth.startsWith("Bearer ") || !mesmoToken(auth.slice(7), token))
        return responder(res, 401, { erro: "token inválido" });
      const rota = rotas[`${req.method} ${url.pathname}`];
      if (!rota) return responder(res, 404, { erro: "rota não existe" });
      const corpo = req.method === "POST" ? await lerCorpo(req) : {};
      responder(res, 200, await rota(corpo, url));
    } catch (e) {
      const status = e instanceof ErroDoWorker ? e.status : 500;
      responder(res, status, { erro: e instanceof ErroDoWorker ? e.message : "erro interno do worker" });
      if (!(e instanceof ErroDoWorker)) console.error("[whatsapp]", e);
    }
  });
}
