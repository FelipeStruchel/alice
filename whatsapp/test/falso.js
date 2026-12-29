// Um cliente de mentira, com o mesmo jeito do ClienteBaileys: emite os mesmos eventos e guarda o que foi enviado.
import { EventEmitter } from "node:events";

export class ClienteFalso extends EventEmitter {
  constructor() {
    super();
    this.enviadas = [];
    this.info = null;
    this.saiu = false;
  }
  async initialize() {}
  async destroy() {}
  async logout() {
    this.saiu = true;
  }
  async requestPairingCode() {
    return "K7QM2XRP";
  }
  async sendMessage(conversa, texto, arquivo = null) {
    const id = { _serialized: `true_${conversa}_ID${this.enviadas.length + 1}` };
    this.enviadas.push(arquivo ? { conversa, texto, id, arquivo } : { conversa, texto, id });
    return { id };
  }
  conectar(numero = "5514999990047") {
    this.info = { wid: { user: numero } };
    this.emit("ready");
  }
  chegar({ de = "5514999990000@c.us", texto, fromMe = false, grupo = null, tipo = "chat", nome = "Marina" }) {
    const chat = grupo
      ? { name: grupo.nome, isGroup: true, participants: new Array(grupo.n).fill({}) }
      : { name: nome, isGroup: false };
    this.emit("message_create", {
      id: { _serialized: `false_${de}_X${Math.random().toString(16).slice(2)}` },
      from: fromMe ? "5514999990047@c.us" : de,
      to: fromMe ? de : "5514999990047@c.us",
      fromMe,
      body: texto,
      type: tipo,
      author: grupo ? "5514988887777@c.us" : undefined,
      timestamp: 1797725400,
      getChat: async () => chat,
      getContact: async () => ({ pushname: nome }),
    });
  }
}
