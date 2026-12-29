// O que as páginas do app podem pedir (preload-paginas.ts).
import type { Cartao } from "./cartao";

export type PaginaAlice = {
  acao(acao: string): Promise<void>;
  sair(desligar: boolean, naoPerguntar: boolean): Promise<void>;
  tamanho(altura: number): Promise<void>;
  perguntar(texto: string, anexos?: { conversa: string; arquivos: string[]; pastas: string[] }): Promise<string>;
  arquivos(metodo: string, caminho: string, corpo?: unknown): Promise<{ status: number; corpo: unknown }>;
  prender(sim: boolean): Promise<void>;
  salvarArquivo(id: string): Promise<{ salvo?: string; onde?: string } | null>;
  abrirArquivo(conversa: string, id: string): Promise<void>;
  caminhoSolto(f: File): string;
  cartao(id: string, acao: string, corpo?: unknown): Promise<Cartao>;
  entender(quando: string): Promise<{ texto: string | null; erro: string | null }>;
  frentes(): Promise<{ id: string; nome: string; status: string }[]>;
  avisos(id?: string): Promise<void>;
  continuarNaJanela(id: string): Promise<void>;
  ligarEPerguntar(): Promise<void>;
  ligar(): Promise<unknown>;
  info(): Promise<{ atalho: string[]; nomeDoSistema: string }>;
  estado(): Promise<{ alice: { estado: string; desde: string; como: string } }>;
  naoConfere(): Promise<DetalhesNaoConfere | null>;
  continuarConferida(): Promise<void>;
  baixarTelas(): Promise<{ ok: boolean; proxima?: string }>;
  copiar(t: string): Promise<void>;
  no(canal: string, f: (dados: never) => void): void;
};

export type DetalhesNaoConfere = {
  motivo: string;
  arquivo: string;
  esperado: string;
  recebido: string;
  versao: string;
  commit: string;
  aberta: { versao: string; conferidasEm: string } | null;
};

export const pagina = (globalThis as unknown as { paginaAlice: PaginaAlice }).paginaAlice;
