// O cliente do WhatsApp da Alice, com o Baileys (fala direto com o WhatsApp, sem navegador). Expõe para a Conexao o
// mesmo jeito de antes: eventos qr, ready, disconnected, message_create e message_ack, e as mensagens com id, de,
// para, corpo, tipo, autor, hora, conversa e contato. Assim o contrato com a Alice (docs/whatsapp.md) não muda.
//
// Conversa individual continua terminando em @c.us no contrato (o Baileys usa @s.whatsapp.net), e quando o
// WhatsApp manda só o identificador interno (@lid) com o número ao lado, vale o número.

import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CONTEUDO = {
  conversation: "chat",
  extendedTextMessage: "chat",
  imageMessage: "image",
  videoMessage: "video",
  audioMessage: "audio",
  documentMessage: "document",
  stickerMessage: "sticker",
  locationMessage: "location",
  liveLocationMessage: "location",
  contactMessage: "vcard",
  contactsArrayMessage: "vcard",
};
// Embrulhos que guardam a mensagem de verdade dentro (temporária, ver uma vez, documento com legenda, editada).
const EMBRULHOS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
];

export function paraAlice(jid) {
  if (!jid || !jid.endsWith("@s.whatsapp.net")) return jid;
  return `${jid.split("@")[0].split(":")[0]}@c.us`;
}

export function paraWhatsApp(conversa) {
  return conversa?.endsWith("@c.us") ? `${conversa.slice(0, -5)}@s.whatsapp.net` : conversa;
}

/** {tipo, corpo} de uma mensagem que interessa à Alice, ou null (reação, aviso de sistema, apagada...). */
export function lerConteudo(mensagem) {
  let m = mensagem;
  for (let i = 0; m && i < 4; i++) {
    const dentro = EMBRULHOS.find((k) => m[k]?.message);
    if (!dentro) break;
    m = m[dentro].message;
  }
  if (!m) return null;
  const chave = Object.keys(CONTEUDO).find((k) => m[k]);
  if (!chave) return null;
  const c = m[chave];
  let tipo = CONTEUDO[chave];
  if (chave === "audioMessage" && c.ptt) tipo = "ptt";
  const corpo =
    chave === "conversation" ? c : (c.text ?? c.caption ?? (chave === "contactMessage" ? c.displayName : "") ?? "");
  return { tipo, corpo: String(corpo ?? "") };
}

const MARCA = "vinculado"; // arquivo na pasta da sessão enquanto há um aparelho vinculado

/** A sessão guardada já tem um aparelho vinculado (não só o começo de um vínculo). */
export function vinculado(pasta) {
  return existsSync(join(pasta, MARCA));
}

// Quedas que o Baileys não tenta religar sozinho (defaultReconnectPolicy): precisam de uma pessoa.
const FIM = { 401: "LOGOUT", 403: "LOGOUT", 411: "LOGOUT", 440: "CONFLICT" };
const ESPERA_ANTES_DE_AVISAR_MS = 30_000; // uma queda curta de rede não vira "parado"

export class ClienteBaileys extends EventEmitter {
  /**
   * @param {object} o
   * @param {string} o.pasta  onde a sessão (o vínculo) fica guardada
   * @param {string} o.aparelho  nome do aparelho no WhatsApp
   * @param {object} [o.baileys]  o módulo (os testes passam um falso)
   */
  constructor({ pasta, aparelho, baileys = null, relogio = () => Date.now() }) {
    super();
    this.pasta = pasta;
    this.aparelho = aparelho;
    this.modulo = baileys;
    this.agora = relogio;
    this.info = null;
    this.sock = null;
    this.fechando = false;
    this.nomes = new Map(); // conversa ou autor -> nome que o WhatsApp mandou
    this.grupos = new Map(); // conversa do grupo -> Promise do {subject, participants}
    this.gruposProntos = new Map(); // os mesmos, já resolvidos (o Baileys usa para enviar em grupo)
    this.enviadas = new Map(); // id -> conteúdo do que a Alice mandou, para o WhatsApp pedir de novo
  }

  async initialize() {
    this.modulo ??= await import("baileys");
    this.versao = await this.modulo
      .fetchLatestBaileysVersion()
      .then((r) => r.version)
      .catch(() => undefined);
    mkdirSync(this.pasta, { recursive: true, mode: 0o700 });
    await this.#abrir();
  }

  async #abrir() {
    const b = this.modulo;
    // A sessão num SQLite (o useMultiFileAuthState é só para teste, diz a documentação do Baileys), com o
    // node:sqlite do próprio Node, sem módulo nativo para compilar.
    const auth = await b.useSqliteAuthState({ dbPath: join(this.pasta, "sessao.db"), driver: "node:sqlite" });
    this.fecharAuth = auth.close;
    const silencioso = { level: "silent", child: () => silencioso };
    for (const n of ["trace", "debug", "info", "warn", "error", "fatal"]) silencioso[n] = () => {};
    const sock = b.makeWASocket({
      auth: { creds: auth.state.creds, keys: b.makeCacheableSignalKeyStore(auth.state.keys, silencioso) },
      ...(this.versao ? { version: this.versao } : {}),
      // o nome que aparece em Aparelhos vinculados
      browser: b.Browsers.appropriate(this.aparelho),
      logger: silencioso,
      // o celular dele continua recebendo as notificações, e o histórico antigo não vem
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      // o Baileys religa sozinho nas quedas comuns (e logo depois de ler o QR); para nas que precisam de alguém
      autoConnect: false,
      getMessage: async (key) => this.enviadas.get(key?.id),
      cachedGroupMetadata: async (jid) => this.gruposProntos.get(jid),
    });
    this.sock = sock;
    sock.ev.on("creds.update", auth.saveCreds);
    sock.ev.on("connection.update", (u) => this.#conexao(sock, u));
    sock.ev.on("messages.upsert", ({ messages, type }) => {
      for (const m of messages ?? []) this.#chegou(sock, m, type);
    });
    sock.ev.on("messages.update", (lista) => {
      for (const { key, update } of lista ?? []) {
        if (update?.status == null || !key?.fromMe) continue;
        // Baileys: 0 erro, 1 pendente, 2 servidor, 3 entregue, 4 lida, 5 ouvida; a Conexao conta como antes (-1..4)
        this.emit("message_ack", { id: { _serialized: this.#id(key) } }, update.status - 1);
      }
    });
    const nomes = (lista) => {
      for (const c of lista ?? []) {
        const nome = c.notify || c.name || c.verifiedName;
        if (c.id && nome) this.nomes.set(paraAlice(c.id), nome);
        if (c.phoneNumber && nome) this.nomes.set(paraAlice(c.phoneNumber), nome);
      }
    };
    sock.ev.on("contacts.upsert", nomes);
    sock.ev.on("contacts.update", nomes);
    sock.ev.on("groups.update", (lista) => {
      for (const g of lista ?? []) {
        this.grupos.delete(g.id);
        this.gruposProntos.delete(g.id);
      }
    });
    await sock.connect();
  }

  #conexao(sock, { connection, lastDisconnect, qr }) {
    if (sock !== this.sock) return;
    if (qr) this.emit("qr", qr);
    if (connection === "open") {
      clearTimeout(this.avisoDeQueda);
      this.abertoEm = this.agora();
      const user = this.modulo.jidDecode?.(sock.user?.id)?.user ?? String(sock.user?.id ?? "").split(/[:@]/)[0];
      this.info = { wid: { user } };
      writeFileSync(join(this.pasta, MARCA), new Date(this.agora()).toISOString());
      this.emit("ready");
    }
    if (connection !== "close" || this.fechando) return;
    const codigo = lastDisconnect?.error?.output?.statusCode;
    if (FIM[codigo]) {
      if (FIM[codigo] === "LOGOUT") this.#apagarSessao();
      this.emit("disconnected", FIM[codigo]);
      return;
    }
    if (codigo === this.modulo.DisconnectReason?.restartRequired) return; // parte do vínculo; ele religa já
    if (!vinculado(this.pasta)) {
      // sem vínculo, o Baileys para quando os QRs acabam: abre de novo para ter um QR quando a Alice pedir
      setTimeout(() => {
        if (sock === this.sock && !this.fechando) this.#reabrir();
      }, 5_000).unref?.();
      return;
    }
    clearTimeout(this.avisoDeQueda);
    this.avisoDeQueda = setTimeout(() => {
      if (sock === this.sock && !this.fechando) this.emit("reconectando", `a conexão caiu (código ${codigo ?? "?"})`);
    }, ESPERA_ANTES_DE_AVISAR_MS);
    this.avisoDeQueda.unref?.();
  }

  #reabrir() {
    const velho = this.sock;
    this.sock = null;
    velho?.end?.(undefined);
    this.fecharAuth?.();
    this.#abrir().catch((e) => this.emit("disconnected", `não abriu de novo (${e?.message ?? e})`));
  }

  #apagarSessao() {
    try {
      this.fecharAuth?.();
    } catch {}
    this.fecharAuth = null;
    if (existsSync(this.pasta)) rmSync(this.pasta, { recursive: true, force: true });
  }

  #id(key) {
    const remoto = key.remoteJid?.endsWith("@lid") && key.remoteJidAlt ? key.remoteJidAlt : key.remoteJid;
    return `${!!key.fromMe}_${paraAlice(remoto)}_${key.id}`;
  }

  #chegou(sock, m, tipo) {
    if (tipo !== "notify" && tipo !== "append") return;
    const k = m.key ?? {};
    if (!k.remoteJid || k.remoteJid === "status@broadcast" || k.remoteJid.endsWith("@newsletter")) return;
    const conteudo = lerConteudo(m.message);
    if (!conteudo) return;
    const hora = Number(m.messageTimestamp ?? 0);
    // o que o WhatsApp entrega como "append" de antes de ligar é histórico, não mensagem nova
    if (tipo === "append" && this.abertoEm && hora * 1000 < this.abertoEm - 10 * 60_000) return;
    const remoto = k.remoteJid.endsWith("@lid") && k.remoteJidAlt ? k.remoteJidAlt : k.remoteJid;
    const conversa = paraAlice(remoto);
    const grupo = conversa.endsWith("@g.us");
    const autor = grupo ? paraAlice(k.participantAlt || k.participant) : conversa;
    if (!k.fromMe && m.pushName && autor) this.nomes.set(autor, m.pushName);
    const eu = this.info ? `${this.info.wid.user}@c.us` : "";
    const nomes = this.nomes;
    const metadados = () => {
      if (!this.grupos.has(conversa)) {
        this.grupos.set(
          conversa,
          sock
            .groupMetadata(paraWhatsApp(conversa))
            .then((g) => {
              if (g) this.gruposProntos.set(conversa, g);
              return g;
            })
            .catch(() => null),
        );
      }
      return this.grupos.get(conversa);
    };
    this.emit("message_create", {
      id: { _serialized: this.#id(k) },
      from: k.fromMe ? eu : conversa,
      to: k.fromMe ? conversa : eu,
      fromMe: !!k.fromMe,
      body: conteudo.corpo,
      type: conteudo.tipo,
      author: grupo ? autor : undefined,
      timestamp: hora || undefined,
      getChat: async () => {
        if (!grupo) return { name: nomes.get(conversa) ?? null, isGroup: false };
        const g = await metadados();
        return { name: g?.subject ?? null, isGroup: true, participants: g?.participants ?? [] };
      },
      getContact: async () => ({ pushname: m.pushName || nomes.get(autor) || null, number: autor?.split("@")[0] }),
    });
  }

  async requestPairingCode(numero) {
    return this.sock.requestPairingCode(numero);
  }

  // `arquivo`: {dados, nome, mime}. Foto vai como foto; o resto, como documento, com o nome dele. O texto vira a legenda.
  async sendMessage(conversa, texto, arquivo = null) {
    const conteudo = !arquivo
      ? { text: texto }
      : ["image/jpeg", "image/png"].includes(arquivo.mime)
        ? { image: arquivo.dados, mimetype: arquivo.mime, caption: texto }
        : { document: arquivo.dados, mimetype: arquivo.mime, fileName: arquivo.nome, caption: texto };
    const m = await this.sock.sendMessage(paraWhatsApp(conversa), conteudo);
    if (!m?.key) return null;
    this.enviadas.set(m.key.id, m.message);
    if (this.enviadas.size > 500) this.enviadas.delete(this.enviadas.keys().next().value);
    return { id: { _serialized: `true_${conversa}_${m.key.id}` } };
  }

  async logout() {
    this.fechando = true;
    await this.sock?.logout();
    this.sock = null;
    this.#apagarSessao();
  }

  async destroy() {
    this.fechando = true;
    clearTimeout(this.avisoDeQueda);
    this.sock?.end(undefined);
    this.sock = null;
    try {
      this.fecharAuth?.();
    } catch {}
    this.fecharAuth = null;
  }
}
