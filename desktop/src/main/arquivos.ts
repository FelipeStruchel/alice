// Os arquivos da conversa no computador: abrir no programa padrão, salvar uma cópia, mostrar na pasta e copiar a
// imagem. As telas mandam só o id (ou o nome dentro de uma pasta liberada); o caminho vem da Alice deste PC.
import { Buffer } from "node:buffer";
import { basename, dirname, extname, join } from "node:path";

export type Alvo = { id: string } | { pasta: string; nome: string };
export type Caminho = { caminho: string; nome: string };

/** O pedido que diz onde o arquivo está, ou null se o alvo não é um dos dois jeitos. */
export function pedidoDoCaminho(alvo: unknown): string | null {
  const a = alvo as { id?: unknown; pasta?: unknown; nome?: unknown } | null;
  if (!a || typeof a !== "object") return null;
  if (typeof a.id === "string" && a.id) return `/api/no-pc/arquivos/${encodeURIComponent(a.id)}/caminho`;
  if (typeof a.pasta === "string" && a.pasta && typeof a.nome === "string" && a.nome)
    return `/api/no-pc/pastas/${encodeURIComponent(a.pasta)}/caminho?nome=${encodeURIComponent(a.nome)}`;
  return null;
}

// Os mesmos de src/alice/arquivos/tipos.py. O que não está aqui não abre, para nunca rodar um programa por engano.
const ABREM = new Set(
  "jpg jpeg png webp gif bmp pdf xlsx xlsm csv tsv docx txt md log json".split(" ").map((x) => `.${x}`),
);
export const podeAbrir = (caminho: string) => ABREM.has(extname(caminho).toLowerCase());

/** Um nome que serve nos três sistemas, sem pasta no meio. */
export function nomeLimpo(nome: unknown): string {
  const s = String(nome ?? "")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: são justamente os que o Windows não aceita
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, 120);
  return s || "arquivo";
}

/** O nome da pasta como ele a conhece: "Downloads", e não o caminho inteiro. */
export function nomeDaPasta(arquivo: string, downloads: string): string {
  const pasta = dirname(arquivo);
  return pasta === downloads ? "Downloads" : basename(pasta) || pasta;
}

/** 100 MB em base64: o maior arquivo que a conversa aceita. */
const MAIOR_CONTEUDO = 140_000_000;

export type Sistema = {
  caminho(pedido: string): Promise<Caminho | null>;
  abrir(caminho: string): Promise<string>;
  mostrar(caminho: string): void;
  /** pergunta onde salvar; null se ele desistiu */
  onde(sugestao: string): Promise<string | null>;
  copiar(de: string, para: string): void;
  gravar(para: string, dados: Uint8Array): void;
  downloads: string;
  imagens: string;
  documentos: string;
};

/** As ações, sem o Electron, para dar para testar. */
export class ArquivosNoPc {
  /** o que saiu daqui e pode ser mostrado na pasta */
  private salvos = new Set<string>();
  private ultimaPasta: string;
  /** onde ele guardou da última vez cada tipo de coisa que a conversa fez */
  private escolhidas = new Map<string, string>();

  constructor(private readonly s: Sistema) {
    this.ultimaPasta = s.downloads;
  }

  private async achar(alvo: unknown): Promise<Caminho | null> {
    const p = pedidoDoCaminho(alvo);
    return p ? this.s.caminho(p) : null;
  }

  async abrir(alvo: unknown): Promise<{ erro?: "sem_programa" | "sumiu" }> {
    const c = await this.achar(alvo);
    if (!c) return { erro: "sumiu" };
    if (!podeAbrir(c.caminho)) return { erro: "sem_programa" };
    return (await this.s.abrir(c.caminho)) ? { erro: "sem_programa" } : {};
  }

  async mostrar(alvo: unknown): Promise<{ erro?: "sumiu" }> {
    const c = await this.achar(alvo);
    if (!c) return { erro: "sumiu" };
    this.s.mostrar(c.caminho);
    return {};
  }

  /** null: desistiu. Sem `salvo`: a pasta não deixou, ou o arquivo não está mais lá. */
  async salvar(alvo: unknown): Promise<{ salvo?: string; onde?: string } | null> {
    const c = await this.achar(alvo);
    if (!c) return {};
    const para = await this.s.onde(join(this.ultimaPasta, c.nome));
    if (!para) return null;
    try {
      this.s.copiar(c.caminho, para);
    } catch {
      this.ultimaPasta = this.s.downloads;
      return {};
    }
    this.salvos.add(para);
    return { salvo: para, onde: nomeDaPasta(para, this.s.downloads) };
  }

  /** Uma foto, um código ou uma planilha feitos na própria janela. As respostas são as de `salvar`. */
  async salvarConteudo(c: unknown): Promise<{ salvo?: string; onde?: string; nome?: string } | null> {
    const { nome, dados, pasta } = (c ?? {}) as { nome?: unknown; dados?: unknown; pasta?: unknown };
    if (typeof dados !== "string" || dados.length > MAIOR_CONTEUDO) return {};
    const qual = pasta === "imagens" ? "imagens" : "documentos";
    const para = await this.s.onde(join(this.escolhidas.get(qual) ?? this.s[qual], nomeLimpo(nome)));
    if (!para) return null;
    try {
      this.s.gravar(para, Buffer.from(dados, "base64"));
    } catch {
      this.escolhidas.delete(qual);
      return {};
    }
    this.escolhidas.set(qual, dirname(para));
    this.salvos.add(para);
    const onde = [this.s.imagens, this.s.documentos].includes(dirname(para))
      ? dirname(para) === this.s.imagens
        ? "Imagens"
        : "Documentos"
      : nomeDaPasta(para, this.s.downloads);
    return { salvo: para, onde, nome: basename(para) };
  }

  mostrarSalvo(caminho: unknown): void {
    if (typeof caminho === "string" && this.salvos.has(caminho)) this.s.mostrar(caminho);
  }
}

// O que a caixa do atalho pode pedir à alice-api para mandar arquivos e mostrar uma pasta. Nada além disto.
const ROTAS_DA_CAIXA = [
  /^GET \/api\/arquivos$/,
  /^POST \/api\/arquivos\/envios$/,
  /^(PUT|DELETE) \/api\/arquivos\/envios\/[\w-]+$/,
  /^POST \/api\/arquivos\/[\w-]+\/senha$/,
  /^GET \/api\/arquivos\/[\w-]+$/,
  /^POST \/api\/conversas$/,
  /^POST \/api\/no-pc\/pastas(\/olhar)?$/,
];
export const daCaixa = (metodo: unknown, caminho: unknown) =>
  ROTAS_DA_CAIXA.some((r) => r.test(`${metodo} ${caminho}`));
