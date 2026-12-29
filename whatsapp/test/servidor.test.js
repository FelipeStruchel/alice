import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { canonico, resumoTexto } from "../aprovacao.js";
import { Conexao } from "../conexao.js";
import { FilaDeEventos } from "../eventos.js";
import { criarServidor } from "../servidor.js";
import { ClienteFalso } from "./falso.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const TOKEN = "t".repeat(64);
let cliente;
let fila;
let conexao;
let servidor;
let base;

const pedir = async (metodo, caminho, corpo, token = TOKEN) => {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  return { status: r.status, dados: await r.json() };
};

const aprovar = (pedido, para, texto, minutos = 30, arquivo = {}) => {
  const dados = {
    pedido,
    tipo: "mensagem",
    para,
    texto_sha256: resumoTexto(texto),
    aprovado_em: new Date().toISOString(),
    expira_em: new Date(Date.now() + minutos * 60_000).toISOString(),
    onde: "pc",
    ...arquivo,
  };
  return { dados, assinatura: sign(null, Buffer.from(canonico(dados)), privateKey).toString("base64url") };
};

before(async () => {
  fila = new FilaDeEventos();
  conexao = new Conexao({
    criarCliente: () => {
      cliente = new ClienteFalso();
      return cliente;
    },
    fila,
    jaVinculado: false,
    numero: "5514999990047",
    aparelho: "Alice · PC de casa",
  });
  await conexao.ligar();
  servidor = criarServidor({ conexao, fila, token: TOKEN, chave: publicKey });
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

test("sem o token certo, nada responde", async () => {
  assert.equal((await pedir("GET", "/estado", undefined, "errado")).status, 401);
  assert.equal((await pedir("GET", "/estado", undefined, "")).status, 401);
  assert.equal((await pedir("GET", "/saude", undefined, "errado")).status, 401);
  assert.deepEqual((await pedir("GET", "/saude")).dados, { ok: true, conexao: "desvinculado" });
});

test("vincular com QR e com código de 8 letras, e depois conectado", async () => {
  assert.equal((await pedir("GET", "/estado")).dados.conexao, "desvinculado");
  cliente.emit("qr", "2@abc,def");
  const qr = await pedir("POST", "/vincular", { modo: "qr" });
  assert.equal(qr.dados.qr, "2@abc,def");
  const cod = await pedir("POST", "/vincular", { modo: "codigo" });
  assert.equal(cod.dados.codigo, "K7QM-2XRP");
  cliente.conectar();
  const e = (await pedir("GET", "/estado")).dados;
  assert.equal(e.conexao, "conectado");
  assert.equal(e.numero_final, "47");
  assert.equal(e.aparelho, "Alice · PC de casa");
  assert.equal((await pedir("POST", "/vincular", { modo: "qr" })).status, 409);
});

test("mensagens chegam como eventos, com grupo e mídia", async () => {
  const { seq } = await (await pedir("GET", "/eventos?desde=0")).dados;
  cliente.chegar({ texto: "E aí, consegue levar a sobremesa no dia 24?" });
  cliente.chegar({ texto: "Perfeito! Levo o quê?", fromMe: true });
  cliente.chegar({ de: "1203@g.us", texto: "portão quebrado", grupo: { nome: "Condomínio Jardim", n: 214 } });
  cliente.chegar({ texto: "", tipo: "ptt" });
  await new Promise((ok) => setTimeout(ok, 20));
  const r = (await pedir("GET", `/eventos?desde=${seq}`)).dados;
  const [a, b, c, d] = r.eventos;
  assert.equal(a.tipo, "mensagem");
  assert.equal(a.conversa, "5514999990000@c.us");
  assert.equal(a.autor, "Marina");
  assert.equal(a.de_mim, false);
  assert.equal(a.participantes, 2);
  assert.equal(b.de_mim, true);
  assert.equal(b.conversa, "5514999990000@c.us");
  assert.equal(c.grupo, true);
  assert.equal(c.participantes, 214);
  assert.equal(c.nome_conversa, "Condomínio Jardim");
  assert.equal(d.texto, "[áudio]");
  assert.equal(d.midia, "ptt");
});

test("envia só com a aprovação assinada, uma vez, e conta a entrega", async () => {
  const para = "5514999990000@c.us";
  const texto = "Oi, Marina! Consigo sim: levo o pavê de jabuticaba.";
  assert.equal((await pedir("POST", "/enviar", { conversa: para, texto })).status, 403);
  assert.equal(
    (await pedir("POST", "/enviar", { conversa: para, texto: `${texto}!`, aprovacao: aprovar("p1", para, texto) }))
      .status,
    403,
  );
  assert.equal(
    (await pedir("POST", "/enviar", { conversa: para, texto, aprovacao: aprovar("p1", para, texto, -1) })).dados.erro,
    "a aprovação venceu",
  );
  assert.equal(cliente.enviadas.length, 0);

  const a = aprovar("p2", para, texto);
  const ok = await pedir("POST", "/enviar", { conversa: para, texto, aprovacao: a });
  assert.equal(ok.status, 200);
  assert.equal(cliente.enviadas.length, 1);
  assert.equal(cliente.enviadas[0].texto, texto);
  const repetido = await pedir("POST", "/enviar", { conversa: para, texto, aprovacao: a });
  assert.equal(repetido.status, 409);
  assert.equal(cliente.enviadas.length, 1);

  const { seq } = fila;
  cliente.emit("message_ack", { id: { _serialized: ok.dados.id } }, 2);
  const r = (await pedir("GET", `/eventos?desde=${seq}`)).dados;
  assert.deepEqual(
    r.eventos.map(({ tipo, envio_id, estado }) => ({ tipo, envio_id, estado })),
    [{ tipo: "entrega", envio_id: ok.dados.id, estado: "entregue" }],
  );
});

test("sem a chave pública da Alice, nada sai", async () => {
  const s = criarServidor({ conexao, fila, token: TOKEN, chave: null });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok));
  const r = await fetch(`http://127.0.0.1:${s.address().port}/enviar`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ conversa: "x@c.us", texto: "oi", aprovacao: aprovar("p9", "x@c.us", "oi") }),
  });
  assert.equal(r.status, 503);
  s.close();
});

test("um arquivo só sai se for exatamente o que foi aprovado, com o nome aprovado", async () => {
  const pasta = mkdtempSync(join(tmpdir(), "alice-envio-"));
  try {
    const caminho = join(pasta, "lista.pdf");
    writeFileSync(caminho, "versão aprovada");
    const sha = createHash("sha256").update("versão aprovada").digest("hex");
    const para = "5514999990000@c.us";
    const corpo = (pedido, assinado, extra = {}) => ({
      conversa: para,
      texto: "Segue a lista",
      aprovacao: aprovar(pedido, para, "Segue a lista", 30, assinado),
      arquivo: { caminho, nome: "lista.pdf", mime: "application/pdf", ...extra },
    });
    const certo = { arquivo_sha256: sha, arquivo_nome: "lista.pdf" };
    const ok = await pedir("POST", "/enviar", corpo("arq-1", certo));
    assert.equal(ok.status, 200);
    const saiu = cliente.enviadas.at(-1);
    assert.equal(saiu.arquivo.dados.toString(), "versão aprovada");
    assert.equal(saiu.arquivo.nome, "lista.pdf");

    const antes = cliente.enviadas.length;
    assert.equal((await pedir("POST", "/enviar", corpo("arq-2", certo, { nome: "outro.pdf" }))).status, 403);
    assert.equal((await pedir("POST", "/enviar", corpo("arq-3", {}))).status, 403); // aprovou só o texto
    const { arquivo: _, ...semArquivo } = corpo("arq-4", certo); // aprovou com arquivo e ele não veio
    assert.equal((await pedir("POST", "/enviar", semArquivo)).status, 403);
    writeFileSync(caminho, "outra coisa");
    assert.equal((await pedir("POST", "/enviar", corpo("arq-5", certo))).status, 403);
    assert.equal((await pedir("POST", "/enviar", corpo("arq-6", certo, { caminho: join(pasta, "nada") }))).status, 409);
    assert.equal(cliente.enviadas.length, antes);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test("caiu: fica parado com o motivo; desvincular sai do aparelho e volta esperando QR", async () => {
  cliente.emit("disconnected", "NAVIGATION");
  let e = (await pedir("GET", "/estado")).dados;
  assert.equal(e.conexao, "parado");
  assert.match(e.motivo, /a conexão caiu/);
  await pedir("POST", "/religar");
  cliente.conectar();
  const velho = cliente;
  await pedir("POST", "/desvincular");
  assert.equal(velho.saiu, true);
  e = (await pedir("GET", "/estado")).dados;
  assert.equal(e.conexao, "desvinculado");
  assert.equal(e.numero_final, null);
});
