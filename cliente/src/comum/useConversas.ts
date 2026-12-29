/** A lista de conversas do PC e do celular: vem aos poucos, muda na hora e volta atrás se o PC não conseguir. */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ApiAlice,
  CONVERSAS_POR_VEZ,
  type Conversa,
  comFixada,
  type MudancaDaConversa,
  type NomeDe,
  noDiaDela,
  type ResultadoDaBusca,
} from "../nucleo";

/** De quanto em quanto tempo conferir enquanto ela pensa num nome, e por quantas vezes. */
const CONFERIR = 1500;
const CONFERIR_ATE = 40;

export type ListaDeConversas = {
  lista: Conversa[] | null;
  /** a última tentativa de abrir a lista falhou */
  erro: boolean;
  temMais: boolean;
  trazendo: boolean;
  recarregar: () => Promise<void>;
  trazerMais: () => void;
  /** Levanta o erro da API; a lista já voltou ao que era. */
  renomear: (id: string, titulo: string, nomeDe?: NomeDe) => Promise<void>;
  fixar: (id: string, fixada: boolean, posicao?: number) => Promise<void>;
};

/** `aberta`: a conversa em que ele está, que entra na lista mesmo quando é antiga demais para já ter vindo. */
export function useConversas(
  api: ApiAlice,
  aberta: string | null = null,
  aoCarregar?: (cs: Conversa[]) => void,
): ListaDeConversas {
  const [lista, setLista] = useState<Conversa[] | null>(null);
  const [erro, setErro] = useState(false);
  const [temMais, setTemMais] = useState(false);
  const [trazendo, setTrazendo] = useState(false);
  const atual = useRef(lista);
  atual.current = lista;
  const limite = useRef(CONVERSAS_POR_VEZ);
  const pedido = useRef(0);
  const mudando = useRef(0);
  const avisar = useRef(aoCarregar);
  avisar.current = aoCarregar;

  const nela = useRef(aberta);
  nela.current = aberta;

  const recarregar = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const vieram = await api.conversas(limite.current);
      const mais = vieram.filter((c) => !c.fixada).length >= limite.current;
      const falta = mais && nela.current && !vieram.some((c) => c.id === nela.current);
      const c = falta && nela.current ? await api.umaConversa(nela.current).catch(() => null) : null;
      const cs = c ? noDiaDela(vieram, c) : vieram;
      // uma mudança dele em curso vale mais do que a lista que saiu antes dela
      if (n !== pedido.current || mudando.current) return;
      setLista(cs);
      setErro(false);
      setTemMais(mais);
      avisar.current?.(cs);
    } catch {
      if (n === pedido.current) setErro(true);
    }
  }, [api]);

  // abriu, pela busca ou por um link, uma que a lista ainda não tem
  useEffect(() => {
    if (aberta && atual.current && !atual.current.some((c) => c.id === aberta)) recarregar();
  }, [aberta, recarregar]);

  const trazerMais = useCallback(() => {
    if (trazendo || !temMais) return;
    limite.current += CONVERSAS_POR_VEZ;
    setTrazendo(true);
    recarregar().finally(() => setTrazendo(false));
  }, [recarregar, temMais, trazendo]);

  // ela está pensando num nome: a lista confere até ele chegar
  const vezes = useRef(0);
  useEffect(() => {
    if (!lista?.some((c) => c.nomeando)) {
      vezes.current = 0;
      return;
    }
    if (vezes.current >= CONFERIR_ATE) return;
    const t = setTimeout(() => {
      vezes.current += 1;
      recarregar();
    }, CONFERIR);
    return () => clearTimeout(t);
  }, [lista, recarregar]);

  const mudar = useCallback(
    async (id: string, m: MudancaDaConversa, naLista: (cs: Conversa[]) => Conversa[]) => {
      const antes = atual.current;
      setLista((cs) => cs && naLista(cs));
      mudando.current += 1;
      try {
        await api.mudarConversa(id, m);
      } catch (e) {
        setLista(antes);
        throw e;
      } finally {
        mudando.current -= 1;
      }
      recarregar();
    },
    [api, recarregar],
  );
  const renomear = useCallback(
    (id: string, titulo: string, nomeDe: NomeDe = "dele") =>
      mudar(id, { titulo, nome_de: nomeDe }, (cs) =>
        cs.map((c) => (c.id === id ? { ...c, titulo, nome_de: nomeDe, nomeando: false } : c)),
      ),
    [mudar],
  );
  const fixar = useCallback(
    (id: string, fixada: boolean, posicao?: number) =>
      mudar(id, { fixada, ...(posicao === undefined ? {} : { posicao }) }, (cs) => comFixada(cs, id, fixada, posicao)),
    [mudar],
  );
  return { lista, erro, temMais, trazendo, recarregar, trazerMais, renomear, fixar };
}

// ------------------------------------------------------------------ procurar

const ESPERA = 180;
const DEMORA = 500;

export type BuscaDeConversas = {
  /** o que está na tela; continua lá até os novos chegarem */
  achadas: (ResultadoDaBusca & { q: string }) | null;
  demorando: boolean;
  erro: boolean;
  tentar: () => void;
};

export function useBuscaDeConversas(api: ApiAlice, texto: string, ligada = true): BuscaDeConversas {
  const q = texto.trim();
  const [achadas, setAchadas] = useState<BuscaDeConversas["achadas"]>(null);
  const [erro, setErro] = useState(false);
  const [demorando, setDemorando] = useState(false);
  const [vez, setVez] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `vez` procura de novo
  useEffect(() => {
    setErro(false);
    setDemorando(false);
    if (!q || !ligada) {
      setAchadas(null);
      return;
    }
    let vivo = true;
    const demora = setTimeout(() => vivo && setDemorando(true), ESPERA + DEMORA);
    const espera = setTimeout(() => {
      api.procurarConversas(q).then(
        (r) => {
          if (!vivo) return;
          setAchadas({ ...r, q });
          setDemorando(false);
          clearTimeout(demora);
        },
        () => {
          if (!vivo) return;
          setErro(true);
          setDemorando(false);
          clearTimeout(demora);
        },
      );
    }, ESPERA);
    return () => {
      vivo = false;
      clearTimeout(espera);
      clearTimeout(demora);
    };
  }, [api, q, ligada, vez]);
  return { achadas, demorando, erro, tentar: useCallback(() => setVez((n) => n + 1), []) };
}
