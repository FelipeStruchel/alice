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
};
export const falso: Falso = { escolhas: [], saiu: [], onde: "Documentos", cabe: true };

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
export const cabe = (_tamanho: number) => falso.cabe;
export const compartilhar = async (_uri: string, _mime: string, nome: string) =>
  void falso.saiu.push(`compartilhar ${nome}`);
export async function salvar(_uri: string, nome: string, _mime: string) {
  if (falso.onde) falso.saiu.push(`salvar ${nome}`);
  return falso.onde;
}
