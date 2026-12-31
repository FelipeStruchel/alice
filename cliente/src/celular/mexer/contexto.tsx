/**
 * O Mexer no PC neste celular: se o PC inteiro está ligado, e o que ele pediu com o PC desligado. Tirar um acesso vale
 * assim que o PC liga, antes de qualquer pedido; depois vão as mensagens que ficaram anotadas.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ApiAlice, PcInteiro } from "../../nucleo";
import { guardarOutro, lerOutro } from "../conversas/guarda";

export type Fala = { id: string; conversa: string; texto: string; em: string };
type NaPasta = { id: string; como: "tirar" | "ler" };
type Espera = { pastas: NaPasta[]; falas: Fala[] };
const NADA: Espera = { pastas: [], falas: [] };

type Valor = {
  /** null: desligado, ou o PC não respondeu */
  inteiro: PcInteiro | null;
  desligarInteiro: () => Promise<unknown>;
  pastasNaEspera: NaPasta[];
  mudarPasta: (id: string, como: NaPasta["como"]) => void;
  falas: Fala[];
  anotar: (conversa: string, texto: string) => void;
  desanotar: (id: string) => void;
  /** tira da espera, para a conversa aberta mandar ela mesma; false: já foi */
  pegar: (id: string) => boolean;
  /** o que tem de valer no PC antes de qualquer pedido */
  antes: () => Promise<void>;
};
const Contexto = createContext<Valor | null>(null);
export function useMexerCel(): Valor {
  const c = useContext(Contexto);
  if (!c) throw new Error("useMexerCel fora do ProvedorDoMexer");
  return c;
}

export function ProvedorDoMexer({
  api,
  pcLigado,
  inteiro,
  aberta,
  aoMudar,
  children,
}: {
  api: ApiAlice;
  pcLigado: boolean;
  inteiro?: PcInteiro;
  /** a conversa na tela, que manda sozinha o que é dela */
  aberta: string | null;
  aoMudar: () => void;
  children: React.ReactNode;
}) {
  const [espera, setEspera] = useState<Espera>(NADA);
  const atual = useRef<Espera>(NADA);
  const lida = useRef<Promise<void>>(undefined);
  lida.current ??= lerOutro<Espera>("espera").then((e) => {
    if (!e) return;
    atual.current = { pastas: [...e.pastas, ...atual.current.pastas], falas: [...e.falas, ...atual.current.falas] };
    setEspera(atual.current);
  });
  const mudar = useCallback((f: (e: Espera) => Espera) => {
    atual.current = f(atual.current);
    setEspera(atual.current);
    void lida.current?.then(() => guardarOutro("espera", atual.current));
  }, []);

  const indo = useRef<Promise<void> | null>(null);
  const antes = useCallback(async () => {
    await lida.current;
    if (!atual.current.pastas.length) return;
    indo.current ??= (async () => {
      for (const p of atual.current.pastas) {
        // já não existe (404) é o mesmo que tirada; sem contato, fica para a próxima
        const foi = await (p.como === "tirar" ? api.tirarPastaMexer(p.id) : api.modoDaPasta(p.id, "ler")).then(
          () => true,
          (e: { status?: number }) => e.status === 404,
        );
        if (!foi) throw new Error("Não consegui tirar o acesso que você pediu. Tente de novo em instantes.");
        mudar((e) => ({ ...e, pastas: e.pastas.filter((x) => x !== p) }));
      }
    })().finally(() => {
      indo.current = null;
    });
    return indo.current;
  }, [api, mudar]);

  const pegar = useCallback(
    (id: string) => {
      if (!atual.current.falas.some((f) => f.id === id)) return false;
      mudar((e) => ({ ...e, falas: e.falas.filter((f) => f.id !== id) }));
      return true;
    },
    [mudar],
  );
  const abertaAgora = useRef(aberta);
  abertaAgora.current = aberta;
  // O PC ligou: primeiro as pastas, depois as mensagens das conversas que não estão na tela, uma de cada vez.
  useEffect(() => {
    if (!pcLigado) return;
    let vivo = true;
    (async () => {
      await antes();
      for (const f of atual.current.falas) {
        if (!vivo) return;
        if (f.conversa === abertaAgora.current || !pegar(f.id)) continue;
        try {
          for await (const _ of api.responder(f.conversa, f.texto)); // a resposta ele lê quando abrir a conversa
        } catch {
          mudar((e) => ({ ...e, falas: [f, ...e.falas] }));
          return;
        }
      }
    })().catch(() => {});
    return () => {
      vivo = false;
    };
  }, [api, pcLigado, antes, pegar, mudar]);

  const valor = useMemo<Valor>(
    () => ({
      inteiro: pcLigado && inteiro?.ligado ? inteiro : null,
      desligarInteiro: () => api.desligarInteiro().finally(aoMudar),
      pastasNaEspera: espera.pastas,
      mudarPasta: (id, como) =>
        mudar((e) => ({ ...e, pastas: [...e.pastas.filter((p) => p.id !== id), { id, como }] })),
      falas: espera.falas,
      anotar: (conversa, texto) => {
        const em = new Date().toISOString();
        const fala = { id: `${em}-${atual.current.falas.length}`, conversa, texto, em };
        mudar((e) => ({ ...e, falas: [...e.falas, fala] }));
      },
      desanotar: (id) => void pegar(id),
      pegar,
      antes,
    }),
    [api, pcLigado, inteiro, espera, aoMudar, mudar, pegar, antes],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}
