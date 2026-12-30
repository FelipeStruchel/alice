import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ApiAlice } from "../nucleo/api";
import {
  type Aparelho,
  Canal,
  type EstadoCanal,
  guardarAparelho,
  lerAparelho,
  transporteRelay,
} from "../nucleo/relay/canal";
import { esquecerAparelho, guardarAparelhoNoSistema, lerAparelhoGuardado } from "./armazenamento";
import { esquecerCopia } from "./arquivos/aparelho";
import { esquecerConversas } from "./conversas/guarda";

type Conexao =
  | { fase: "carregando" }
  | { fase: "sem-par"; aoParear: (a: Aparelho) => Promise<void> }
  | {
      fase: "pareado";
      aparelho: Aparelho;
      api: ApiAlice;
      canal: Canal;
      estado: EstadoCanal;
      desparear: () => Promise<void>;
    };

const Contexto = createContext<Conexao>({ fase: "carregando" });
export const useConexao = () => useContext(Contexto);

export function useApi(): ApiAlice {
  const c = useConexao();
  if (c.fase !== "pareado") throw new Error("sem pareamento");
  return c.api;
}

/** Guarda o aparelho pareado, mantém o canal com o PC aberto e conta o estado para as telas. */
export function ProvedorDeConexao({ children }: { children: React.ReactNode }) {
  const [aparelho, setAparelho] = useState<Aparelho | null | undefined>(undefined);
  const [estado, setEstado] = useState<EstadoCanal>({ tipo: "conectando" });

  useEffect(() => {
    lerAparelhoGuardado()
      .then((g) => setAparelho(g ? lerAparelho(g) : null))
      .catch(() => setAparelho(null));
  }, []);

  const canal = useMemo(() => (aparelho ? new Canal(aparelho) : null), [aparelho]);
  const api = useMemo(() => (canal ? new ApiAlice(transporteRelay(canal)) : null), [canal]);

  useEffect(() => {
    if (!canal) return;
    const parar = canal.aoMudar(setEstado);
    canal.ligar();
    return () => {
      parar();
      canal.desligar();
    };
  }, [canal]);

  const aoParear = useCallback(async (a: Aparelho) => {
    await guardarAparelhoNoSistema(guardarAparelho(a));
    setAparelho(a);
  }, []);

  const desparear = useCallback(async () => {
    canal?.desligar();
    await esquecerAparelho();
    esquecerCopia();
    await esquecerConversas();
    setAparelho(null);
  }, [canal]);

  const valor: Conexao = useMemo(() => {
    if (aparelho === undefined) return { fase: "carregando" };
    if (!aparelho || !canal || !api) return { fase: "sem-par", aoParear };
    return { fase: "pareado", aparelho, canal, api, estado, desparear };
  }, [aparelho, canal, api, estado, aoParear, desparear]);

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}
