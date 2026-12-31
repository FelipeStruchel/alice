/** Os lembretes neste celular: a lista guardada, o que ele marcou sem o PC e os avisos do sistema, num lugar só. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  type AcaoLembrete,
  type AcaoNaFila,
  avisosParaMarcar,
  comAFila,
  contarAtrasados,
  ErroDaApi,
  type Lembrete,
  type ListaLembretes,
  type OpcaoAdiar,
  resultadoNaFila,
} from "../nucleo";
import {
  guardarAjustes,
  guardarFilaDeLembretes,
  guardarListaDeLembretes,
  lerAjustes,
  lerFilaDeLembretes,
  lerListaDeLembretes,
} from "./armazenamento";
import {
  avisarDoMexer,
  avisarRelatorio,
  desmarcarAvisos,
  lerPermissao,
  marcarAvisos,
  type Permissao,
  pedirPermissao,
} from "./avisosDoSistema";
import { useConexao } from "./conexao";

type Lembretes = {
  /** null: ainda não carregou, ou o PC não tem lembretes */
  lista: ListaLembretes | null;
  /** o PC está ligado e respondendo: dá para criar e editar */
  pcLigado: boolean;
  /** a lista nunca chegou a este celular, e a tentativa falhou */
  naoAbriu: boolean;
  atrasados: number;
  carregar: () => Promise<void>;
  feito: (l: Lembrete) => Promise<AcaoLembrete>;
  adiar: (l: Lembrete, opcao: OpcaoAdiar) => Promise<AcaoLembrete>;
  desfazer: (acao: string) => Promise<void>;
  /** avisar neste celular; undefined: ele ainda não escolheu */
  avisaAqui: boolean | undefined;
  mudarAvisaAqui: (v: boolean) => Promise<void>;
  permissao: Permissao | null;
};

const Contexto = createContext<Lembretes | null>(null);
export function useLembretes(): Lembretes {
  const c = useContext(Contexto);
  if (!c) throw new Error("sem ProvedorDeLembretes");
  return c;
}

/** O relógio da lista: o que venceu vira atrasado sem ninguém tocar na tela. */
const RELOGIO_MS = 30_000;
let proximo = 1;

export function ProvedorDeLembretes({ children }: { children: React.ReactNode }) {
  const conexao = useConexao();
  const pareado = conexao.fase === "pareado" ? conexao : null;
  const api = pareado?.api;
  const canal = pareado?.canal;
  const pcLigado = pareado?.estado.tipo === "pronto" && pareado.estado.pcLigado;
  const [doPc, setDoPc] = useState<ListaLembretes | null>(null);
  const [fila, setFila] = useState<AcaoNaFila[]>([]);
  const [lido, setLido] = useState(false);
  const [naoAbriu, setNaoAbriu] = useState(false);
  const [agora, setAgora] = useState(() => new Date());
  const [avisaAqui, setAvisaAqui] = useState<boolean | undefined>(undefined);
  const [permissao, setPermissao] = useState<Permissao | null>(null);
  const filaAtual = useRef<AcaoNaFila[]>([]);

  const mudarFila = useCallback((f: AcaoNaFila[]) => {
    filaAtual.current = f;
    setFila(f);
    return guardarFilaDeLembretes(f);
  }, []);

  useEffect(() => {
    Promise.all([lerListaDeLembretes(), lerFilaDeLembretes(), lerAjustes()]).then(([l, f, a]) => {
      setDoPc((x) => x ?? l);
      filaAtual.current = [...f, ...filaAtual.current];
      setFila(filaAtual.current);
      setAvisaAqui(a.lembretes);
      setLido(true);
    });
  }, []);

  // Uma ida ao PC por vez: primeiro o que ele marcou aqui, depois a lista, que já volta com isso feito.
  const indo = useRef<Promise<void> | null>(null);
  const deNovo = useRef(false);
  const carregar = useCallback((): Promise<void> => {
    if (!api || !pcLigado || !lido) return Promise.resolve();
    if (indo.current) {
      deNovo.current = true;
      return indo.current;
    }
    const ida = (async () => {
      do {
        deNovo.current = false;
        try {
          const chegaram = new Set<string>();
          for (const a of filaAtual.current) {
            const vez = { ocorrencia: a.ocorrencia, em: a.em };
            try {
              if (a.tipo === "feito") await api.lembreteFeito(a.lembrete, vez);
              else await api.adiarLembrete(a.lembrete, { ...vez, opcao: a.opcao });
            } catch (e) {
              // O PC recusou (já não existe, por exemplo): não adianta guardar. Sem resposta, fica para depois.
              if (!(e instanceof ErroDaApi) || e.status >= 500) throw e;
            }
            chegaram.add(a.id);
          }
          const l = await api.lembretes();
          setDoPc(l);
          setAgora(new Date());
          setNaoAbriu(false);
          if (chegaram.size) await mudarFila(filaAtual.current.filter((a) => !chegaram.has(a.id)));
          await guardarListaDeLembretes(l);
        } catch {
          setNaoAbriu(true);
        }
      } while (deNovo.current);
    })().finally(() => {
      indo.current = null;
    });
    indo.current = ida;
    return ida;
  }, [api, pcLigado, lido, mudarFila]);

  const conferirPermissao = useCallback(() => {
    lerPermissao().then(setPermissao, () => {});
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);
  useEffect(() => {
    conferirPermissao();
    const t = setInterval(() => setAgora(new Date()), RELOGIO_MS);
    // Voltou para o app: a hora andou, o PC pode ter mudado e ele pode ter mexido nos ajustes do aparelho.
    const s = AppState.addEventListener("change", (e) => {
      if (e !== "active") return;
      setAgora(new Date());
      conferirPermissao();
      carregar();
    });
    return () => {
      clearInterval(t);
      s.remove();
    };
  }, [carregar, conferirPermissao]);
  useEffect(
    () =>
      canal?.aoAvisar((tipo, corpo) => {
        if (tipo === "lembretes") carregar();
        const relatorio = /^frentes\/[^/]+\/relatorios\/([^/]+)$/.exec(String(corpo.caminho ?? ""))?.[1];
        if (tipo === "aviso" && relatorio && avisaAqui)
          avisarRelatorio(String(corpo.titulo ?? ""), String(corpo.texto ?? ""), relatorio).catch(() => {});
        if (tipo === "aviso" && corpo.tipo === "mexer")
          avisarDoMexer(String(corpo.titulo ?? ""), String(corpo.texto ?? ""), "inteiro").catch(() => {});
        // com a Alice na tela, o pedido já aparece na conversa e na aba Aprovações
        if (tipo === "aviso" && corpo.tipo === "mexer_pedido" && AppState.currentState !== "active")
          avisarDoMexer(String(corpo.titulo ?? ""), "Espera o seu sim.", "pedido").catch(() => {});
      }),
    [canal, carregar, avisaAqui],
  );

  // Despareou: a lista, a fila e os avisos deste celular saem junto com as chaves.
  const semPar = conexao.fase === "sem-par";
  useEffect(() => {
    if (!semPar) return;
    setDoPc(null);
    mudarFila([]);
    guardarListaDeLembretes(null);
    desmarcarAvisos().catch(() => {});
  }, [semPar, mudarFila]);

  const lista = useMemo(() => doPc && comAFila(doPc, fila, agora), [doPc, fila, agora]);

  // Os avisos do sistema seguem a lista, um acerto por vez.
  const marcando = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!lista || avisaAqui === undefined) return;
    const avisos = avisaAqui && permissao?.avisar ? avisosParaMarcar(lista.lembretes, new Date()) : [];
    const esperando = new Set(avisaAqui ? lista.lembretes.map((l) => `${l.id}|${l.ocorrencia}`) : []);
    marcando.current = marcando.current.then(() => marcarAvisos(avisos, esperando)).catch(() => {});
  }, [lista, avisaAqui, permissao?.avisar]);

  const agir = useCallback(
    async (l: Lembrete, a: Pick<AcaoNaFila, "tipo" | "opcao">): Promise<AcaoLembrete> => {
      const acao: AcaoNaFila = {
        ...a,
        id: `aqui-${Date.now()}-${proximo++}`,
        lembrete: l.id,
        ocorrencia: l.ocorrencia,
        em: new Date().toISOString(),
      };
      if (api && pcLigado) {
        const vez = { ocorrencia: l.ocorrencia };
        try {
          const r =
            a.tipo === "feito"
              ? await api.lembreteFeito(l.id, vez)
              : await api.adiarLembrete(l.id, { ...vez, opcao: a.opcao });
          await carregar();
          return r;
        } catch (e) {
          if (e instanceof ErroDaApi) throw e;
          // A conexão caiu no meio: vale daqui, e chega ao PC quando ele voltar (a mesma vez não conta duas vezes).
        }
      }
      await mudarFila([...filaAtual.current, acao]);
      return resultadoNaFila(l, acao);
    },
    [api, pcLigado, carregar, mudarFila],
  );

  const desfazer = useCallback(
    async (acao: string) => {
      if (filaAtual.current.some((a) => a.id === acao))
        return mudarFila(filaAtual.current.filter((a) => a.id !== acao));
      if (!api) return;
      await api.desfazerLembrete(acao);
      await carregar();
    },
    [api, carregar, mudarFila],
  );

  const mudarAvisaAqui = useCallback(async (v: boolean) => {
    if (v) setPermissao(await pedirPermissao());
    setAvisaAqui(v);
    await guardarAjustes({ ...(await lerAjustes()), lembretes: v });
  }, []);

  const valor: Lembretes = {
    lista,
    pcLigado: !!pcLigado,
    naoAbriu: naoAbriu && !lista,
    atrasados: lista ? contarAtrasados(lista.lembretes, agora) : 0,
    carregar,
    feito: (l) => agir(l, { tipo: "feito" }),
    adiar: (l, opcao) => agir(l, { tipo: "adiar", opcao }),
    desfazer,
    avisaAqui,
    mudarAvisaAqui,
    permissao,
  };
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}
