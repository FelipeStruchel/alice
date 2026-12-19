// Fila de eventos com número de sequência, lida pela Alice com espera longa (GET /eventos?desde=N&espera=S).
//
// O conteúdo das mensagens só fica na memória até a Alice confirmar que leu (pedindo depois daquele número):
// o worker não guarda conversa nenhuma. Só o último número vai para o disco, para a sequência continuar
// crescendo depois de um reinício e a Alice não confundir eventos novos com velhos.

import { readFileSync, writeFileSync } from "node:fs";

export class FilaDeEventos {
  #eventos = [];
  #esperando = new Set();

  constructor({ arquivo = null, limite = 5000 } = {}) {
    this.arquivo = arquivo;
    this.limite = limite;
    this.seq = 0;
    if (arquivo) {
      try {
        this.seq = Number(JSON.parse(readFileSync(arquivo, "utf8")).seq) || 0;
      } catch {
        this.seq = 0;
      }
    }
  }

  get pendentes() {
    return this.#eventos.length;
  }

  adicionar(evento) {
    this.seq += 1;
    this.#eventos.push({ seq: this.seq, ...evento });
    if (this.#eventos.length > this.limite) this.#eventos.splice(0, this.#eventos.length - this.limite);
    if (this.arquivo) writeFileSync(this.arquivo, JSON.stringify({ seq: this.seq }), { mode: 0o600 });
    for (const acordar of this.#esperando) acordar();
    return this.seq;
  }

  // Devolve {seq, eventos} depois de `desde`, esperando até `esperaMs` se não houver nada.
  async ler(desde, esperaMs = 0) {
    // número maior que o nosso: o arquivo da sequência se perdeu; manda tudo e a Alice recomeça daqui
    if (desde > this.seq) desde = 0;
    this.#eventos = this.#eventos.filter((e) => e.seq > desde); // o que a Alice já leu sai da memória
    if (!this.#eventos.length && esperaMs > 0) {
      await new Promise((ok) => {
        const acordar = () => {
          clearTimeout(t);
          this.#esperando.delete(acordar);
          ok();
        };
        const t = setTimeout(acordar, esperaMs);
        this.#esperando.add(acordar);
      });
    }
    const eventos = this.#eventos.filter((e) => e.seq > desde);
    return { seq: this.seq, eventos };
  }
}
