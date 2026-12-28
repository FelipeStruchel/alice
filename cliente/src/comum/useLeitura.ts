import { useEffect, useState } from "react";
import type { ApiAlice } from "../nucleo";

/** Espera ele parar de digitar antes de ler o "quando". */
const PAUSA_MS = 350;
export type Leitura = { texto: string | null; erro: string | null };

/** Como a Alice entende o "quando" enquanto ele digita: a linha verde, ou a frase que diz como escrever. */
export function useLeitura(api: ApiAlice, quando: string, ligada = true): Leitura {
  const [r, setR] = useState<Leitura & { de: string }>({ texto: null, erro: null, de: "" });
  const q = quando.trim();
  useEffect(() => {
    if (!ligada || !q) return;
    let vivo = true;
    const t = setTimeout(() => {
      api.entenderQuando(q).then(
        (x) => vivo && setR({ texto: x.texto, erro: null, de: q }),
        (e) => vivo && setR({ texto: null, erro: (e as Error).message, de: q }),
      );
    }, PAUSA_MS);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [api, q, ligada]);
  return r.de === q && q ? r : { texto: null, erro: null };
}
