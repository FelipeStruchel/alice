/** Dar nome, fixar e mudar de lugar, com a barra que desfaz ou tenta de novo: o PC e o celular fazem igual. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Conversa, fraseVoltou, nomeDaConversa } from "../nucleo";
import type { ListaDeConversas } from "./useConversas";

const BARRA_MS = 10_000;
export type BarraDaMudanca = { texto: string; acao: "Desfazer" | "Tentar de novo"; fazer: () => void };

export type Mudancas = {
  barra: BarraDaMudanca | null;
  /** Levanta o erro: o campo do nome continua aberto. */
  darNome: (c: Conversa, titulo: string) => Promise<void>;
  porNoAlto: (c: Conversa, posicao?: number) => void;
  tirarDoAlto: (c: Conversa) => void;
  mover: (c: Conversa, posicao: number) => void;
};

export function useMudancas(
  lista: ListaDeConversas,
  anunciar: (t: string) => void,
  fraseDoNome: (nome: string) => string,
): Mudancas {
  const { renomear, fixar } = lista;
  const [barra, setBarra] = useState<BarraDaMudanca | null>(null);
  const frase = useRef(fraseDoNome);
  frase.current = fraseDoNome;
  const mostrar = useCallback(
    (texto: string, acao: BarraDaMudanca["acao"], fazer: () => void) => {
      setBarra({ texto, acao, fazer });
      anunciar(texto);
    },
    [anunciar],
  );
  useEffect(() => {
    if (!barra) return;
    const t = setTimeout(() => setBarra(null), BARRA_MS);
    return () => clearTimeout(t);
  }, [barra]);

  const darNome = useCallback(
    async (c: Conversa, titulo: string) => {
      await renomear(c.id, titulo);
      const devolver = () => {
        setBarra(null);
        renomear(c.id, c.titulo, c.nome_de).catch(() =>
          mostrar("Não consegui desfazer agora.", "Tentar de novo", devolver),
        );
      };
      mostrar(frase.current(titulo), "Desfazer", devolver);
    },
    [renomear, mostrar],
  );

  const ordem = useRef<Conversa[]>([]);
  ordem.current = lista.lista ?? [];
  const mudarFixada = useCallback(
    (c: Conversa, sim: boolean, posicao: number | undefined, texto: string | null) => {
      const era = ordem.current.filter((x) => x.fixada).findIndex((x) => x.id === c.id);
      const tentar = () => {
        setBarra(null);
        fixar(c.id, sim, posicao).then(
          () => {
            if (!texto) return;
            const devolver = () => {
              setBarra(null);
              fixar(c.id, !sim, sim ? undefined : era).catch(() =>
                mostrar("Não consegui desfazer agora.", "Tentar de novo", devolver),
              );
            };
            mostrar(texto, "Desfazer", devolver);
          },
          () => mostrar(sim ? "Não consegui fixar agora." : "Não consegui tirar agora.", "Tentar de novo", tentar),
        );
      };
      tentar();
    },
    [fixar, mostrar],
  );
  const porNoAlto = useCallback(
    (c: Conversa, posicao?: number) => mudarFixada(c, true, posicao, `Fixei ${nomeDaConversa(c)}.`),
    [mudarFixada],
  );
  const tirarDoAlto = useCallback((c: Conversa) => mudarFixada(c, false, undefined, fraseVoltou(c)), [mudarFixada]);
  const mover = useCallback((c: Conversa, posicao: number) => mudarFixada(c, true, posicao, null), [mudarFixada]);
  return useMemo(
    () => ({ barra, darNome, porNoAlto, tirarDoAlto, mover }),
    [barra, darNome, porNoAlto, tirarDoAlto, mover],
  );
}
