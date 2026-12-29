/** PaginaDesenho no navegador, para os testes e a vitrine: a mesma página, numa moldura sem permissão nenhuma. */
import { useMemo } from "react";
import { paginaDoDesenho } from "../../nucleo";
import type { PaginaDesenho as Nativa } from "./PaginaDesenho";

export function PaginaDesenho({ d, largura, palavras, zoom }: Parameters<typeof Nativa>[0]) {
  const html = useMemo(() => paginaDoDesenho(d, largura, LETRAS, zoom), [d, largura, zoom]);
  return (
    <iframe
      title={palavras}
      sandbox=""
      srcDoc={html}
      ref={(e) => {
        // o celular encolhe a página para caber; aqui quem encolhe é a moldura
        const caixa = e?.parentElement;
        if (!e || !caixa?.clientWidth) return;
        const k = caixa.clientWidth / largura;
        e.style.transform = `scale(${k})`;
        e.style.height = `${caixa.clientHeight / k}px`;
      }}
      style={{ border: 0, width: largura, height: "100%", transformOrigin: "0 0", pointerEvents: "none" }}
    />
  );
}
const LETRAS = "";
