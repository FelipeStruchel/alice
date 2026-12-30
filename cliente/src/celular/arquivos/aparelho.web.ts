/** aparelho.ts no navegador, em memória: os testes e a vitrine da medição usam as telas do celular por aqui. */
import type { Escolhido, Previa } from "../../nucleo";

type Falso = {
  /** o que a câmera, as fotos e os arquivos devolvem; null: sem permissão para a câmera */
  escolhas: Escolhido[] | null;
  /** o que saiu daqui: "compartilhar lista.pdf" */
  saiu: string[];
  /** onde ele escolheu salvar; null: desistiu */
  onde: string | null;
  cabe: boolean;
  /** o que a galeria responde, e se a foto sai */
  galeria: "salva" | "negado" | "sem_espaco";
  fotografa: boolean;
  /** o que foi copiado: texto, e html quando tem */
  copiado: { texto?: string; html?: string; foto?: string } | null;
};
export const falso: Falso = {
  escolhas: [],
  saiu: [],
  onde: "Documentos",
  cabe: true,
  galeria: "salva",
  fotografa: true,
  copiado: null,
};

const arquivos = new Map<string, string>();
const previas = new Map<string, Previa>();
const chaveDo = (...p: string[]) => p.join("/");

export const tirarFoto = async () => falso.escolhas;
export const escolherFotos = async (_ate: number) => falso.escolhas ?? [];
export const escolherArquivos = async () => falso.escolhas ?? [];

export const guardado = (id: string, versao: string, nome: string) =>
  arquivos.has(chaveDo(id, versao, nome)) ? `memoria:${nome}` : null;
export function receber(id: string, versao: string, nome: string) {
  let tudo = "";
  return {
    por: async (b64: string, recomecou: boolean) => {
      tudo = (recomecou ? "" : tudo) + atob(b64);
    },
    pronto: () => {
      arquivos.set(chaveDo(id, versao, nome), tudo);
      return `memoria:${nome}`;
    },
    largar: () => {},
  };
}
export const previaGuardada = async (id: string, chave: string) => previas.get(chaveDo(id, chave)) ?? null;
export const guardarPrevia = (id: string, chave: string, p: Previa) => void previas.set(chaveDo(id, chave), p);
export function esquecerCopia(id?: string) {
  for (const m of [arquivos, previas]) for (const k of m.keys()) if (!id || k.startsWith(`${id}/`)) m.delete(k);
}
export const guardados = new Map<string, Uint8Array>();
export const escreverGuardado = (nome: string, dados: Uint8Array) => void guardados.set(nome, dados);
export const lerGuardado = async (nome: string) => guardados.get(nome) ?? null;
export const apagarGuardado = (nome?: string) => (nome ? void guardados.delete(nome) : guardados.clear());

export const cabe = (_tamanho: number) => falso.cabe;
export const compartilhar = async (_uri: string, _mime: string, nome: string) =>
  void falso.saiu.push(`compartilhar ${nome}`);
export const compartilharTexto = async (texto: string) => void falso.saiu.push(`compartilhar texto: ${texto}`);
export async function salvar(_uri: string, nome: string, _mime: string) {
  if (falso.onde) falso.saiu.push(`salvar ${nome}`);
  return falso.onde;
}

export async function fotografar(vista: { current: unknown }): Promise<string> {
  if (!falso.fotografa || !vista.current) throw new Error("não deu");
  return "memoria:foto.png";
}
export const comNome = async (_uri: string, nome: string) => `memoria:${nome}`;
export async function arquivoDeTexto(nome: string, texto: string) {
  arquivos.set(nome, texto);
  return `memoria:${nome}`;
}
export async function naGaleria(uri: string) {
  if (falso.galeria === "salva") falso.saiu.push(`galeria ${uri.replace("memoria:", "")}`);
  return falso.galeria;
}
export const lerTexto = async (uri: string) =>
  [...arquivos].find(([k]) => k.endsWith(uri.replace("memoria:", "")))?.[1] ?? "";
export const copiarFoto = async (uri: string) => {
  falso.copiado = { foto: uri };
};
export const copiarTexto = async (texto: string) => {
  falso.copiado = { texto };
};
export const copiarRico = async (html: string, texto: string) => {
  falso.copiado = { html, texto };
};
export const abrirAjustes = () => void falso.saiu.push("ajustes");
export const deixarVirar = () => () => {};
export const ficarEmPe = () => {};
export const letrasDoDesenho = async () => "";
