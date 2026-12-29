/** O que cada parte de uma resposta precisa saber da mensagem em que está, e como guardar e copiar no computador. */
import { createContext, useContext, useLayoutEffect } from "react";
import type { Bloco, Lembranca } from "../../nucleo";
import { ponte } from "../appPc";
import { useEstiloLembretes } from "../lembretes/comum";

/** Carrega visual.css uma vez (o app.css aprovado não muda). O menu e os botões são os de Avisos. */
export function useEstiloVisual(ativo = true) {
  useEstiloLembretes(ativo);
  useLayoutEffect(() => {
    if (!ativo || document.querySelector('link[data-estilo="visual"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "visual.css";
    l.dataset.estilo = "visual";
    document.head.append(l);
  }, [ativo]);
}

export type BlocoDesenho = Extract<Bloco, { t: "desenho" }>;
export type DaMensagem = {
  /** quando ela respondeu: "Visto hoje às 10:40", "Números de 28 de dezembro" */
  em?: string;
  chegando?: boolean;
  parada?: boolean;
  lembrancas?: Lembranca[] | null;
  /** a resposta tem um link (a foto que ficou de fora do desenho está nele) */
  temLink?: boolean;
  /** as versões deste desenho na conversa, da primeira até esta */
  versoes?: (b: BlocoDesenho) => BlocoDesenho[];
  /** põe um texto na caixa de escrever ("Pedir uma mudança") */
  escrever?: (t: string) => void;
  /** manda como mensagem dele ("Desenhar de novo") */
  dizer?: (t: string) => void;
  /** a foto: sem botões, sem nome de arquivo e sem o amarelo */
  foto?: boolean;
};
export const MensagemVisual = createContext<DaMensagem>({});
export const useMensagem = () => useContext(MensagemVisual);

/** O trecho em que a busca nesta conversa está, a partir de zero; -1: há marcas, nenhuma escolhida; null: sem busca. */
export const Achando = createContext<number | null>(null);

export const semMovimento = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------------ copiar e salvar

/** Copia com formatação quando dá, e em texto quando não dá. Levanta se nada funcionou. */
export async function copiar(texto: string, html?: string): Promise<void> {
  try {
    if (html && typeof ClipboardItem === "function") {
      const item = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([texto], { type: "text/plain" }),
      });
      await navigator.clipboard.write([item]);
      return;
    }
    await navigator.clipboard.writeText(texto);
  } catch (e) {
    const app = ponte();
    if (!app) throw e;
    await app.copiar(texto);
  }
}

export async function copiarImagem(png: Blob): Promise<void> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
  } catch (e) {
    const app = ponte();
    if (!app?.conteudoCopiarImagem) throw e;
    const r = await app.conteudoCopiarImagem(await emBase64(png));
    if (r.erro) throw new Error(r.erro);
  }
}

export async function emBase64(b: Blob): Promise<string> {
  const u = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

export type Salvo = { onde: string; nome: string; mostrar?: () => void } | "baixando" | "nao_salvou" | null;

/** O computador pergunta onde, começando em Imagens ou Documentos. Num navegador comum, a cópia é baixada. */
export async function salvarConteudo(nome: string, conteudo: Blob, pasta: "imagens" | "documentos"): Promise<Salvo> {
  const app = ponte();
  if (app?.conteudoSalvar) {
    try {
      const r = await app.conteudoSalvar({ nome, dados: await emBase64(conteudo), pasta });
      if (!r) return null; // desistiu de escolher onde
      const salvo = r.salvo;
      return salvo
        ? { onde: r.onde ?? "", nome: r.nome ?? nome, mostrar: () => app.mostrarSalvo?.(salvo) }
        : "nao_salvou";
    } catch {
      return "nao_salvou";
    }
  }
  const url = URL.createObjectURL(conteudo);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "baixando";
}
