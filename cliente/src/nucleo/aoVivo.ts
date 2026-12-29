import type { EventoResposta } from "./tipos";

/** O que a tela desenha da resposta em curso, a cada quadro. */
export type QuadroResposta = {
  /** a linha viva ("Procurando na memória"); null quando o texto já começou ou acabou */
  etapa: string | null;
  /** o texto já mostrado (com [[ ]]); nunca fica muito atrás do que chegou */
  texto: string;
  /** o que fica sob a resposta: "Olhou sua agenda" */
  trilha: string[];
  /** 15 s sem nenhuma etapa nem texto novo, antes de o texto começar */
  demorando: boolean;
  /** chegou fim, erro ou parada, e todo o texto já está na tela */
  terminado: boolean;
};

export const ROTULO_INICIAL = "Pensando";
/** Sem nenhuma novidade por esse tempo, a linha viva ganha o aviso de demora. */
export const DEMORA_MS = 15_000;
/** Tempo mínimo de cada frase na linha viva, para dar para ler. Nunca segura o texto. */
export const ROTULO_MIN_MS = 700;
/** O texto mostrado não fica mais que isso atrás do que chegou. */
export const ATRASO_MAX_MS = 150;

export function rotuloLembrancas(n: number): string {
  return n === 1 ? "Achei 1 lembrança" : `Achei ${n} lembranças`;
}

/**
 * A resposta em curso, sem relógio próprio: a tela passa o tempo em cada chamada e desenha `quadro()`.
 * Etapas reais ("etapa", "lembrancas") viram a linha viva; o texto aparece suavizado só o bastante para não
 * chegar aos trancos (`suave`), sem nunca segurar mais que ATRASO_MAX_MS; no fim aparece tudo na hora.
 */
export class RespostaAoVivo {
  private alvo = "";
  private mostrado = 0;
  private ultimoQuadro: number;
  private rotulo: string;
  private rotuloDesde: number;
  private pendente: string | null = null;
  private novidade: number;
  private acabou = false;
  readonly trilha: string[] = [];

  constructor(
    agora: number,
    private readonly suave = true,
  ) {
    this.ultimoQuadro = agora;
    this.rotulo = ROTULO_INICIAL;
    this.rotuloDesde = agora;
    this.novidade = agora;
  }

  /** Um evento do fluxo. Devolve a frase nova da linha viva, para o leitor de tela anunciar (ou null). */
  evento(ev: EventoResposta, agora: number): string | null {
    this.novidade = agora;
    if (ev.tipo === "texto") {
      this.alvo += ev.texto;
      return null;
    }
    if (ev.tipo === "etapa") {
      if (ev.depois && !this.trilha.includes(ev.depois)) this.trilha.push(ev.depois);
      return this.alvo ? null : this.trocar(ev.rotulo, agora);
    }
    if (ev.tipo === "lembrancas") {
      return ev.itens.length && !this.alvo ? this.trocar(rotuloLembrancas(ev.itens.length), agora) : null;
    }
    if (ev.tipo === "arquivos") {
      if (ev.trilha) this.trilha.splice(0, this.trilha.length, ...ev.trilha); // a do fim já vem sem repetição
      return null;
    }
    if (ev.tipo === "montando" || ev.tipo === "cartoes") return null;
    this.acabou = true;
    return null;
  }

  /** O texto inteiro que chegou até agora (o que fica na conversa). */
  get completo(): string {
    return this.alvo;
  }

  quadro(agora: number): QuadroResposta {
    if (this.pendente !== null && agora - this.rotuloDesde >= ROTULO_MIN_MS) {
      this.rotulo = this.pendente;
      this.rotuloDesde = agora;
      this.pendente = null;
    }
    const falta = this.alvo.length - this.mostrado;
    if (this.acabou || !this.suave) this.mostrado = this.alvo.length;
    else if (falta > 0) {
      const dt = Math.max(0, agora - this.ultimoQuadro);
      this.mostrado += Math.min(falta, Math.max(1, Math.ceil((falta * dt) / ATRASO_MAX_MS)));
      this.mostrado = semCortarMarca(this.alvo, this.mostrado);
    }
    this.ultimoQuadro = agora;
    const texto = this.alvo.slice(0, this.mostrado);
    return {
      etapa: this.acabou || this.alvo ? null : this.rotulo,
      texto,
      trilha: [...this.trilha],
      demorando: !this.acabou && !this.alvo && agora - this.novidade >= DEMORA_MS,
      terminado: this.acabou && this.mostrado >= this.alvo.length,
    };
  }

  /** Ainda vai mudar sem evento novo: texto por mostrar, frase esperando a vez ou a demora por vir. */
  get emMovimento(): boolean {
    return !this.acabou || this.mostrado < this.alvo.length;
  }

  private trocar(rotulo: string, agora: number): string | null {
    if (rotulo === (this.pendente ?? this.rotulo)) return null;
    if (agora - this.rotuloDesde >= ROTULO_MIN_MS) {
      this.rotulo = rotulo;
      this.rotuloDesde = agora;
      this.pendente = null;
    } else this.pendente = rotulo;
    return rotulo;
  }
}

/** Não para no meio de "[[" ou "]]", que ainda não viraram marca e apareceriam como colchete solto. */
function semCortarMarca(texto: string, n: number): number {
  if (n > 0 && n < texto.length) {
    const par = texto.slice(n - 1, n + 1);
    if (par === "[[" || par === "]]") return n + 1;
  }
  return n;
}
