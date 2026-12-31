/** O que os cartões do Mexer no PC fazem igual no PC e no celular; cada um desenha do seu jeito. */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type AcaoMexer,
  type ApiAlice,
  dadosFerramenta,
  ErroDaApi,
  type Pedido,
  type TelaDoPedido,
  telaDoPedido,
} from "../nucleo";

const frase = (e: unknown) => (e as Error).message || "Algo deu errado. Tente de novo.";
const FAZENDO = 1000;
const ESPERANDO = 6000;

/** Lê já e de novo de tempos em tempos, enquanto `cada` disser. */
function useDeNovo<T>(ler: () => Promise<T>, cada: (v: T) => number | null) {
  const [v, setV] = useState<T | null>(null);
  const [sumiu, setSumiu] = useState(false);
  const vivo = useRef(true);
  const relogio = useRef<ReturnType<typeof setTimeout>>(undefined);
  const de = useRef({ ler, cada });
  de.current = { ler, cada };
  const olhar = useCallback(async () => {
    clearTimeout(relogio.current);
    let espera: number | null = ESPERANDO;
    try {
      const novo = await de.current.ler();
      if (!vivo.current) return;
      setV(novo);
      espera = de.current.cada(novo);
    } catch (e) {
      if (!vivo.current) return;
      if (e instanceof ErroDaApi && e.status === 404) {
        setSumiu(true);
        return;
      }
    }
    clearTimeout(relogio.current);
    if (espera !== null) relogio.current = setTimeout(olhar, espera);
  }, []);
  useEffect(() => {
    vivo.current = true;
    olhar();
    return () => {
      vivo.current = false;
      clearTimeout(relogio.current);
    };
  }, [olhar]);
  return { v, sumiu, olhar };
}

/** Uma ação que ela fez (ou está fazendo), com desfazer, refazer, continuar e parar. */
export function useAcaoMexer(api: ApiAlice, id: string) {
  const {
    v: a,
    sumiu,
    olhar,
  } = useDeNovo(
    () => api.acaoMexer(id),
    (x: AcaoMexer) => (x.estado === "fazendo" ? FAZENDO : null),
  );
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const tentar = useCallback(
    async (f: () => Promise<unknown>) => {
      setErro(null);
      setOcupado(true);
      try {
        await f();
      } catch (e) {
        setErro(frase(e));
      }
      await olhar();
      setOcupado(false);
    },
    [olhar],
  );
  return {
    a,
    sumiu,
    erro,
    ocupado,
    desfazer: () => tentar(() => api.desfazerAcao(id)),
    refazer: () => tentar(() => api.refazerMexer(id)),
    continuar: () => tentar(() => api.continuarMexer(id)),
    parar: () => tentar(() => api.pararAcao(id)),
  };
}

export type SimDoMexer = {
  /** as que ficaram sem a marca no plano */
  fora?: Iterable<string>;
  escrever?: "uma" | "sempre";
  nao_perguntar?: boolean;
  confirmado_com?: "digital" | "pin";
};
/** As escolhas dele viram os campos que o núcleo confere. */
export function camposDoSim(o: SimDoMexer = {}): Record<string, string> | undefined {
  const fora = [...(o.fora ?? [])];
  if (!fora.length && !o.escrever) return undefined;
  return { ...(fora.length > 0 && { fora: fora.join(",") }), ...(o.escrever && { escrever: o.escrever }) };
}
export type FaseDoPedido = "espera" | "mudou" | "fazendo" | "feito" | "nao" | "venceu" | "falhou";

const faseDe = (p: Pedido): FaseDoPedido => {
  if (p.estado === "pendente") return dadosFerramenta(p)?.mudou ? "mudou" : "espera";
  if (p.estado === "aprovada") return "fazendo";
  if (p.estado === "falhou") return "falhou";
  if (p.estado === "vencida") return "venceu";
  return p.estado === "enviada" || p.estado === "feita" ? "feito" : "nao";
};

/** Um pedido dela, na conversa: some e vira outra coisa quando ele responde aqui, em Aprovações ou no outro aparelho. */
export function usePedidoMexer(api: ApiAlice, id: string) {
  const [local, setLocal] = useState<Pedido | null>(null);
  const {
    v,
    sumiu,
    olhar: deNovo,
  } = useDeNovo(
    () => api.pedido(id).then((d) => d.pedido),
    (p) => ({ fazendo: FAZENDO, espera: ESPERANDO, mudou: ESPERANDO })[faseDe(p) as string] ?? null,
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: o que veio do núcleo vale mais do que a resposta do clique
  useEffect(() => setLocal(null), [v]);
  const olhar = deNovo;
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const p = local ?? v;
  const fazer = async (f: () => Promise<Pedido>) => {
    setErro(null);
    setOcupado(true);
    try {
      setLocal(await f());
    } catch (e) {
      setErro(frase(e));
    }
    await olhar();
    setOcupado(false);
  };
  const tela: TelaDoPedido | null = p && telaDoPedido(p);
  return {
    p,
    tela,
    fase: p && faseDe(p),
    sumiu,
    erro,
    ocupado,
    aprovar: (o: SimDoMexer = {}) => {
      if (!p) return;
      fazer(() =>
        api.aprovar(p.id, {
          campos: camposDoSim(o),
          nao_perguntar: !!o.nao_perguntar,
          visto: dadosFerramenta(p)?.marca ?? "",
          ...(o.confirmado_com && { confirmado_com: o.confirmado_com }),
        }),
      );
    },
    recusar: () => p && fazer(() => api.recusar(p.id)),
    deNovo: () => p && fazer(() => api.tentarEnvio(p.id)),
    parar: () => p?.acao && fazer(() => api.pararAcao((p.acao as { id: string }).id).then(() => p)),
  };
}
