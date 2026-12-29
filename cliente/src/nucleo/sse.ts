import type { AnexosDaMensagem, TipoArquivo } from "./arquivos";
import type { EventoResposta } from "./tipos";

/**
 * Lê o text/event-stream da alice-api aos pedaços. Cada bloco termina em linha em branco e tem
 * `event:` e `data:` (JSON). Eventos desconhecidos são ignorados.
 */
export class LeitorSse {
  private buf = "";

  alimentar(pedaco: string): EventoResposta[] {
    this.buf += pedaco;
    const saida: EventoResposta[] = [];
    let i = this.buf.indexOf("\n\n");
    while (i >= 0) {
      const bloco = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 2);
      const ev = converter(bloco);
      if (ev) saida.push(ev);
      i = this.buf.indexOf("\n\n");
    }
    return saida;
  }
}

function converter(bloco: string): EventoResposta | null {
  const nome = /^event: (.+)$/m.exec(bloco)?.[1];
  const dados = JSON.parse(/^data: (.+)$/m.exec(bloco)?.[1] || "{}");
  if (nome === "etapa") return { tipo: "etapa", rotulo: String(dados.rotulo ?? ""), depois: dados.depois ?? null };
  if (nome === "parada") return { tipo: "parada" };
  if (nome === "lembrancas") return { tipo: "lembrancas", itens: dados.itens ?? [] };
  if (nome === "texto") return { tipo: "texto", texto: dados.texto ?? "" };
  if (nome === "cartoes") return { tipo: "cartoes", itens: dados.itens ?? [] };
  if (nome === "montando" || nome === "arquivos") return eventoDeArquivo(nome, dados);
  if (nome === "erro") return erroDaResposta(dados);
  if (nome === "fim") return { tipo: "fim" };
  return null;
}

/** Os eventos de arquivo, iguais no HTTP local e no relay. */
export function eventoDeArquivo(nome: "montando" | "arquivos", d: Record<string, unknown>): EventoResposta {
  if (nome === "montando")
    return { tipo: "montando", nome: String(d.nome ?? ""), arquivo: (d.tipo ?? "pdf") as TipoArquivo };
  const { trilha, mensagem_id, ...anexos } = d as AnexosDaMensagem & { trilha?: string[]; mensagem_id?: number };
  return { tipo: "arquivos", anexos, trilha, mensagem_id };
}

/** `arquivo`: o que ela não conseguiu ler, quando foi isso. */
export function erroDaResposta(d: Record<string, unknown>): EventoResposta {
  return { tipo: "erro", mensagem: String(d.mensagem ?? ""), ...(d.arquivo ? { arquivo: String(d.arquivo) } : {}) };
}
