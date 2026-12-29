import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ClienteBaileys, lerConteudo, paraAlice, paraWhatsApp, vinculado } from "../baileys.js";

// Um Baileys de mentira: guarda os sockets criados e deixa o teste mandar eventos.
function baileysFalso() {
  const sockets = [];
  const mod = {
    sockets,
    DisconnectReason: { restartRequired: 515, loggedOut: 401, connectionReplaced: 440, connectionLost: 408 },
    Browsers: { appropriate: (nome) => ["Ubuntu", nome, "1"] },
    fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1] }),
    useSqliteAuthState: async () => ({ state: { creds: {}, keys: {} }, saveCreds: async () => {}, close: () => {} }),
    makeCacheableSignalKeyStore: (k) => k,
    jidDecode: (jid) => ({ user: jid.split(/[:@]/)[0] }),
    makeWASocket: (opcoes) => {
      const sock = {
        opcoes,
        ev: new EventEmitter(),
        user: { id: "5514999990047:3@s.whatsapp.net" },
        enviadas: [],
        connect: async () => {},
        end: () => {
          sock.fechado = true;
        },
        logout: async () => {},
        requestPairingCode: async () => "K7QM2XRP",
        groupMetadata: async (jid) => ({ id: jid, subject: "Família", participants: [{}, {}, {}] }),
        sendMessage: async (jid, conteudo) => {
          sock.enviadas.push({ jid, conteudo });
          return { key: { id: `ID${sock.enviadas.length}`, remoteJid: jid, fromMe: true }, message: conteudo };
        },
      };
      sockets.push(sock);
      return sock;
    },
  };
  return mod;
}

const novo = () => {
  const baileys = baileysFalso();
  const pasta = join(mkdtempSync(join(tmpdir(), "alice-baileys-")), "sessao");
  const cliente = new ClienteBaileys({ pasta, aparelho: "Alice · PC de casa", baileys });
  return { baileys, cliente, pasta };
};

test("conversa individual no formato do contrato (@c.us) e de volta", () => {
  assert.equal(paraAlice("5514999990000@s.whatsapp.net"), "5514999990000@c.us");
  assert.equal(paraAlice("5514999990000:7@s.whatsapp.net"), "5514999990000@c.us");
  assert.equal(paraAlice("1203630@g.us"), "1203630@g.us");
  assert.equal(paraWhatsApp("5514999990000@c.us"), "5514999990000@s.whatsapp.net");
  assert.equal(paraWhatsApp("1203630@g.us"), "1203630@g.us");
});

test("lê texto, legenda, áudio de voz e ignora reação", () => {
  assert.deepEqual(lerConteudo({ conversation: "oi" }), { tipo: "chat", corpo: "oi" });
  assert.deepEqual(lerConteudo({ extendedTextMessage: { text: "link" } }), { tipo: "chat", corpo: "link" });
  assert.deepEqual(lerConteudo({ imageMessage: { caption: "olha" } }), { tipo: "image", corpo: "olha" });
  assert.deepEqual(lerConteudo({ audioMessage: { ptt: true } }), { tipo: "ptt", corpo: "" });
  assert.deepEqual(lerConteudo({ ephemeralMessage: { message: { conversation: "some" } } }), {
    tipo: "chat",
    corpo: "some",
  });
  assert.equal(lerConteudo({ reactionMessage: { text: "👍" } }), null);
  assert.equal(lerConteudo(undefined), null);
});

test("QR, vínculo e o nome do aparelho", async () => {
  const { baileys, cliente, pasta } = novo();
  const vistos = [];
  cliente.on("qr", (q) => vistos.push(["qr", q]));
  cliente.on("ready", () => vistos.push(["ready", cliente.info.wid.user]));
  await cliente.initialize();
  const sock = baileys.sockets[0];
  assert.deepEqual(sock.opcoes.browser, ["Ubuntu", "Alice · PC de casa", "1"]);
  assert.equal(sock.opcoes.markOnlineOnConnect, false);
  assert.equal(sock.opcoes.syncFullHistory, false);
  sock.ev.emit("connection.update", { qr: "2@abc" });
  assert.equal(vinculado(pasta), false);
  // depois de ler o QR, o WhatsApp pede para abrir de novo: não é queda
  sock.ev.emit("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 515 } } } });
  sock.ev.emit("connection.update", { connection: "open" });
  assert.deepEqual(vistos, [
    ["qr", "2@abc"],
    ["ready", "5514999990047"],
  ]);
  assert.equal(vinculado(pasta), true);
  await cliente.destroy();
});

test("mensagens que chegam viram o formato de antes, com o número no lugar do @lid", async () => {
  const { baileys, cliente } = novo();
  const chegou = [];
  cliente.on("message_create", (m) => chegou.push(m));
  await cliente.initialize();
  const sock = baileys.sockets[0];
  sock.ev.emit("connection.update", { connection: "open" });
  sock.ev.emit("messages.upsert", {
    type: "notify",
    messages: [
      {
        key: { remoteJid: "999@lid", remoteJidAlt: "5514999990000@s.whatsapp.net", fromMe: false, id: "A1" },
        pushName: "Marina",
        messageTimestamp: 1797725400,
        message: { conversation: "Oi!" },
      },
      {
        key: { remoteJid: "1203630@g.us", participant: "888@lid", participantAlt: "5514988887777@s.whatsapp.net", id: "A2" },
        pushName: "Tio",
        messageTimestamp: 1797725401,
        message: { audioMessage: { ptt: true } },
      },
      { key: { remoteJid: "status@broadcast", id: "A3" }, message: { conversation: "status" } },
      { key: { remoteJid: "5514999990000@s.whatsapp.net", id: "A4" }, message: { reactionMessage: {} } },
    ],
  });
  assert.equal(chegou.length, 2);
  const [a, b] = chegou;
  assert.equal(a.id._serialized, "false_5514999990000@c.us_A1");
  assert.equal(a.from, "5514999990000@c.us");
  assert.equal(a.to, "5514999990047@c.us");
  assert.equal(a.body, "Oi!");
  assert.equal(a.type, "chat");
  assert.deepEqual(await a.getChat(), { name: "Marina", isGroup: false });
  assert.equal((await a.getContact()).pushname, "Marina");
  assert.equal(b.author, "5514988887777@c.us");
  assert.equal(b.type, "ptt");
  const chat = await b.getChat();
  assert.equal(chat.name, "Família");
  assert.equal(chat.participants.length, 3);
  assert.equal((await sock.opcoes.cachedGroupMetadata("1203630@g.us")).subject, "Família");
  await cliente.destroy();
});

test("envio no formato do WhatsApp, id do contrato e entrega", async () => {
  const { baileys, cliente } = novo();
  const acks = [];
  cliente.on("message_ack", (m, ack) => acks.push([m.id._serialized, ack]));
  await cliente.initialize();
  const sock = baileys.sockets[0];
  const m = await cliente.sendMessage("5514999990000@c.us", "Chego às 19h");
  assert.equal(m.id._serialized, "true_5514999990000@c.us_ID1");
  assert.deepEqual(sock.enviadas[0], { jid: "5514999990000@s.whatsapp.net", conteudo: { text: "Chego às 19h" } });
  assert.deepEqual(await sock.opcoes.getMessage({ id: "ID1" }), { text: "Chego às 19h" });
  const dados = Buffer.from("x");
  await cliente.sendMessage("5514999990000@c.us", "Segue", { dados, nome: "lista.pdf", mime: "application/pdf" });
  assert.deepEqual(sock.enviadas[1].conteudo, {
    document: dados,
    mimetype: "application/pdf",
    fileName: "lista.pdf",
    caption: "Segue",
  });
  await cliente.sendMessage("5514999990000@c.us", "Olha", { dados, nome: "thor.jpg", mime: "image/jpeg" });
  assert.deepEqual(sock.enviadas[2].conteudo, { image: dados, mimetype: "image/jpeg", caption: "Olha" });
  sock.ev.emit("messages.update", [
    { key: { remoteJid: "5514999990000@s.whatsapp.net", fromMe: true, id: "ID1" }, update: { status: 3 } },
    { key: { remoteJid: "5514999990000@s.whatsapp.net", fromMe: false, id: "X" }, update: { status: 4 } },
  ]);
  assert.deepEqual(acks, [["true_5514999990000@c.us_ID1", 2]]);
  await cliente.destroy();
});

test("desconectado pelo celular apaga a sessão; outro aparelho com a mesma sessão é conflito", async () => {
  const { baileys, cliente, pasta } = novo();
  const saidas = [];
  cliente.on("disconnected", (m) => saidas.push(m));
  await cliente.initialize();
  const sock = baileys.sockets[0];
  sock.ev.emit("connection.update", { connection: "open" });
  sock.ev.emit("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 440 } } } });
  sock.ev.emit("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 401 } } } });
  assert.deepEqual(saidas, ["CONFLICT", "LOGOUT"]);
  assert.equal(existsSync(pasta), false);
  await cliente.destroy();
});
