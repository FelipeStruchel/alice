/** PaginaDesenho no navegador, para os testes e a vitrine: a mesma página, numa moldura sem permissão nenhuma. */
import { useEffect, useMemo, useRef } from "react";
import { paginaDoDesenho } from "../../nucleo";
import type { PaginaDesenho as Nativa } from "./PaginaDesenho";

export function PaginaDesenho({ d, largura, palavras, zoom }: Parameters<typeof Nativa>[0]) {
  const html = useMemo(() => paginaDoDesenho(d, largura, LETRAS, zoom), [d, largura, zoom]);
  const moldura = useRef<HTMLIFrameElement>(null);
  // o celular encolhe a página para caber; aqui quem encolhe é a moldura
  useEffect(() => {
    const e = moldura.current;
    const caixa = e?.parentElement;
    if (!e || !caixa || typeof ResizeObserver === "undefined") return;
    const olho = new ResizeObserver(() => {
      const k = caixa.clientWidth / largura || 1;
      e.style.transform = `scale(${k})`;
      e.style.height = `${caixa.clientHeight / k}px`;
    });
    olho.observe(caixa);
    return () => olho.disconnect();
  }, [largura]);
  return (
    <iframe
      title={palavras}
      sandbox=""
      srcDoc={html}
      ref={moldura}
      style={{
        border: 0,
        width: largura,
        height: "100%",
        flexShrink: 0,
        transformOrigin: "0 0",
        pointerEvents: "none",
      }}
    />
  );
}
const LETRAS = "";
