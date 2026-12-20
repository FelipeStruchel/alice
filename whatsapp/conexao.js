// A conexão com o WhatsApp do Felipe, como mais um aparelho vinculado (whatsapp-web.js, portado do bot
// comojaedia), traduzida para o contrato da Alice: estado, eventos, envio, vincular, desvincular e religar.
//
// Nada aqui decide o que vai para a memória ou o que sai em nome dele: isso é da Alice, no PC. O worker só
// repassa o que chega e só envia o que vem com a aprovação assinada.

const MOTIVOS_DE_SAIDA = new Set(["LOGOUT", "UNPAIRED", "UNPAIRED_IDLE", "CONFLICT"]);
const QR_VALE_MS = 20_000;
const CODIGO_VALE_MS = 180_000;

const midia = {
  ptt: "[áudio]",
  audio: "[áudio]",
  image: "[imagem]",
  video: "[vídeo]",
  document: "[documento]",
  sticker: "[figurinha]",
  location: "[localização]",
  vcard: "[contato]",
};

export class ErroDoWorker extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

export class Conexao {
  #cadeia = Promise.resolve();

  /**
   * @param {object} o
   * @param {() => any} o.criarCliente  fábrica do cliente (whatsapp-web.js ou um falso nos testes)
   * @param {import("./eventos.js").FilaDeEventos} o.fila
   * @param {boolean} o.jaVinculado  havia sessão guardada quando o worker subiu
   * @param {string|null} o.numero  número do Felipe (só para o código de 8 letras)
   * @param {string} o.aparelho  nome do aparelho que aparece no WhatsApp dele
   */
  constructor({ criarCliente, fila, jaVinculado, numero = null, aparelho, relogio = () => new Date() }) {
    this.criarCliente = criarCliente;
    this.fila = fila;
    this.numero = numero;
    this.aparelho = aparelho;
    this.agora = relogio;
    this.conexao = jaVinculado ? "parado" : "desvinculado";
    this.jaVinculado = jaVinculado;
    this.desde = null;
    this.numeroFinal = null;
    this.motivo = null;
    this.tentativas = 0;
    this.qr = null;
    this.enviadas = new Set(); // ids das mensagens que a Alice mandou (para as entregas)
    this.cliente = null;
    this.subindo = null;
    // Se o módulo que dá nome ao aparelho não aparece no WhatsApp Web (o index.js espera por ele), o
    // whatsapp-web.js quebra ao abrir ("reading 'info'"). Aí a conexão sobe sem o nome, o padrão do WhatsApp.
    this.semNome = false;
  }

  // ---------- ciclo de vida ----------
  async ligar() {
    if (this.subindo) return this.subindo;
    const c = this.criarCliente({ semNome: this.semNome });
    this.cliente = c;
    c.on("qr", (qr) => {
      this.qr = { qr, em: this.agora().getTime() };
      this.#mudar(this.jaVinculado ? "vincular" : "desvinculado");
    });
    c.on("ready", () => {
      this.jaVinculado = true;
      this.qr = null;
      this.motivo = null;
      this.tentativas = 0;
      this.desde = this.agora().toISOString();
      const user = c.info?.wid?.user ?? "";
      this.numeroFinal = user ? user.slice(-2) : null;
      this.#mudar("conectado");
    });
    c.on("auth_failure", (m) => {
      this.motivo = `o WhatsApp recusou a sessão guardada (${m})`;
      this.#mudar("vincular");
    });
    c.on("disconnected", (motivo) => {
      if (MOTIVOS_DE_SAIDA.has(String(motivo))) {
        this.motivo = "o WhatsApp desconectou este aparelho";
        this.#mudar(this.conexao === "desvinculado" ? "desvinculado" : "vincular");
      } else {
        this.motivo = `a conexão caiu (${motivo})`;
        this.#mudar("parado");
      }
      this.#religarDepois();
    });
    // uma de cada vez, para os eventos saírem na ordem em que as mensagens chegaram
    c.on("message_create", (m) => {
      this.#cadeia = this.#cadeia.then(() => this.#mensagem(m)).catch(() => {});
    });
    c.on("message_ack", (m, ack) => this.#entrega(m, ack));
    this.subindo = c
      .initialize()
      .catch((e) => {
        const msg = String(e?.message ?? e);
        if (!this.semNome && msg.includes("reading 'info'")) {
          this.semNome = true;
          console.warn("[whatsapp] o WhatsApp Web não aceitou o nome do aparelho; tentando sem ele");
        } else this.tentativas += 1;
        this.motivo = `o WhatsApp Web não abriu (${msg})`;
        this.#mudar("parado");
        this.#religarDepois();
      })
      .finally(() => {
        this.subindo = null;
      });
    return this.subindo;
  }

  #religarDepois() {
    if (this.conexao !== "parado" || this.tentativas >= 5) return;
    const ms = Math.min(60_000, 2_000 * 2 ** this.tentativas);
    setTimeout(() => this.religar().catch(() => {}), ms).unref?.();
  }

  #mudar(conexao) {
    if (this.conexao === conexao) return;
    this.conexao = conexao;
    this.fila.adicionar({ tipo: "conexao" });
  }

  async religar() {
    const velho = this.cliente;
    this.cliente = null;
    if (velho) await velho.destroy().catch(() => {});
    this.tentativas += this.conexao === "parado" ? 1 : 0;
    await this.ligar();
  }

  async desvincular() {
    if (this.cliente && this.conexao === "conectado") await this.cliente.logout().catch(() => {});
    this.jaVinculado = false;
    this.numeroFinal = null;
    this.desde = null;
    this.#mudar("desvinculado");
    const velho = this.cliente;
    this.cliente = null;
    if (velho) await velho.destroy().catch(() => {});
    await this.ligar(); // volta esperando um QR novo
  }

  // ---------- o contrato ----------
  estado() {
    const ok = this.conexao === "conectado";
    const conexaoPeca = ok
      ? { nome: "Conexão com o WhatsApp", estado: "No ar", tom: "ok", detalhe: `desde ${this.desde}` }
      : this.conexao === "parado"
        ? { nome: "Conexão com o WhatsApp", estado: "Parada", tom: "bad", detalhe: this.motivo ?? "" }
        : { nome: "Conexão com o WhatsApp", estado: "Esperando vínculo", tom: "warn", detalhe: "QR ou código" };
    return {
      conexao: this.conexao,
      desde: this.desde,
      numero_final: this.numeroFinal,
      aparelho: this.semNome ? null : this.aparelho, // sem o nome, o WhatsApp mostra o dele
      motivo: ok ? null : this.motivo,
      tentativas: this.tentativas,
      pecas: [
        conexaoPeca,
        {
          nome: "Fila de entrada",
          estado: "Em dia",
          tom: "ok",
          detalhe: `${this.fila.pendentes} esperando a Alice ler`,
        },
        { nome: "Fila de envio", estado: "Em dia", tom: "ok", detalhe: "só aceita envio assinado" },
      ],
    };
  }

  async vincular(modo) {
    if (modo !== "qr" && modo !== "codigo") throw new ErroDoWorker(400, "modo deve ser qr ou codigo");
    if (this.conexao === "conectado") throw new ErroDoWorker(409, "o WhatsApp já está conectado");
    if (!this.cliente) await this.ligar();
    if (modo === "codigo") {
      if (!this.numero) throw new ErroDoWorker(409, "falta o número (ALICE_WHATSAPP_NUMERO) para o código");
      const cod = String(await this.cliente.requestPairingCode(this.numero)).replace(/[^A-Z0-9]/gi, "");
      const codigo = cod.length === 8 ? `${cod.slice(0, 4)}-${cod.slice(4)}` : cod;
      const expira = new Date(this.agora().getTime() + CODIGO_VALE_MS).toISOString();
      return { qr: null, codigo, expira_em: expira };
    }
    const qr = await this.#qrNovo();
    return { qr: qr.qr, codigo: null, expira_em: new Date(qr.em + QR_VALE_MS).toISOString() };
  }

  async #qrNovo(esperaMs = 15_000) {
    const fim = Date.now() + esperaMs;
    while (Date.now() < fim) {
      if (this.qr && this.agora().getTime() - this.qr.em < QR_VALE_MS) return this.qr;
      await new Promise((ok) => setTimeout(ok, 200));
    }
    throw new ErroDoWorker(503, "o WhatsApp Web ainda não mostrou o QR");
  }

  async enviar(conversa, texto) {
    if (this.conexao !== "conectado" || !this.cliente) throw new ErroDoWorker(503, "o WhatsApp não está conectado");
    const m = await this.cliente.sendMessage(conversa, texto);
    const id = m?.id?._serialized;
    if (!id) throw new ErroDoWorker(502, "o WhatsApp não devolveu o id da mensagem");
    this.enviadas.add(id);
    return id;
  }

  // ---------- o que chega ----------
  async #mensagem(m) {
    const conversa = m.fromMe ? m.to : m.from;
    if (!conversa || conversa === "status@broadcast") return;
    const chat = await m.getChat().catch(() => null);
    const grupo = !!chat?.isGroup;
    let autor = "Você";
    if (!m.fromMe) {
      const contato = await m.getContact().catch(() => null);
      autor = contato?.pushname || contato?.name || contato?.number || (grupo ? m.author : chat?.name) || "?";
    }
    const texto = m.body || "";
    this.fila.adicionar({
      tipo: "mensagem",
      id: m.id?._serialized,
      conversa,
      nome_conversa: chat?.name || autor,
      grupo,
      participantes: grupo ? (chat?.participants?.length ?? 0) : 2,
      autor,
      de_mim: !!m.fromMe,
      texto: m.type in midia ? [midia[m.type], texto].filter(Boolean).join(" ") : texto,
      midia: m.type in midia ? m.type : null,
      em: new Date((m.timestamp ?? Math.floor(this.agora().getTime() / 1000)) * 1000).toISOString(),
    });
  }

  #entrega(m, ack) {
    const id = m?.id?._serialized;
    if (!id || !this.enviadas.has(id)) return;
    const estado = ack >= 3 ? "lida" : ack === 2 ? "entregue" : ack === 1 ? "enviada" : ack < 0 ? "falhou" : null;
    if (!estado) return;
    if (ack >= 3) this.enviadas.delete(id);
    this.fila.adicionar({ tipo: "entrega", envio_id: id, estado });
  }
}
