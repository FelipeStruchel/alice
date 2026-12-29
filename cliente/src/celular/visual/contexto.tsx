/** O que uma peça da resposta precisa saber da mensagem em que está, no celular. */
import { createContext, useContext } from "react";
import { Platform, useWindowDimensions } from "react-native";
import type { Bloco } from "../../nucleo";

export type BlocoDesenho = Extract<Bloco, { t: "desenho" }>;
export type DaMensagem = {
  /** quando ela respondeu */
  em?: string;
  chegando?: boolean;
  /** ele apertou Parar */
  parada?: boolean;
  /** com o PC desligado, o que não chegou inteiro espera por ele */
  semPc?: boolean;
  /** a resposta traz um link (o da foto que ficou de fora de um desenho) */
  temLink?: boolean;
  /** as versões deste desenho na conversa, da primeira até esta */
  versoes?: (b: BlocoDesenho) => BlocoDesenho[];
  /** manda como mensagem dele */
  dizer?: (texto: string) => void;
  /** o que o celular não consegue fotografar, o PC faz e põe na conversa */
  deixarNoPc?: (titulo: string) => Promise<unknown>;
  /** é a foto: sem botões e sem o amarelo da memória */
  foto?: boolean;
  /** a largura de quem não ocupa a conversa toda */
  largura?: number;
};
export const MensagemVisual = createContext<DaMensagem>({});
export const useMensagem = () => useContext(MensagemVisual);

/** O trecho em que a busca nesta conversa está, a partir de zero; -1: há marcas, nenhuma escolhida; null: sem busca. */
export const Achando = createContext<number | null>(null);

/** A largura do que ela escreve: a tela menos as margens da conversa. */
export function useLargura(): number {
  const { largura } = useMensagem();
  const { width } = useWindowDimensions();
  return largura ?? Math.min(width - 32, 640);
}

export const MONO = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "ui-monospace, 'Cascadia Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace",
}) as string;
