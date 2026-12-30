import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ACESA_SABE_MS,
  type AndamentoEsquecer,
  type ApiAlice,
  type BlocoZap,
  DESFAZER_MS,
  ESQUECI_MS,
  type EscolhaSabe,
  type FiltrosSabe,
  fraseDeEsquecidas,
  type LembrancaSabe,
  type LinhaSabe,
  type ListaSabe,
  type OpcoesSabe,
  type PedidoEsquecer,
  type ResultadoSabe,
  temFiltro,
} from "../nucleo";

/** Espera ele parar de digitar antes de procurar. */
const PAUSA_MS = 450;
const CONFERIR_MS = 800;
const POR_PAGINA = 30;

export type BarraSabe = { texto: string; desfazer?: () => void };
export type Apagando = { andamento: AndamentoEsquecer; da?: string };
export type Falta = { feitas: number; ids: string[]; da?: string };

/** O que está sendo esquecido continua mesmo que ele saia da tela: quando volta, ela retoma daqui. */
let emCurso: Apagando | null = null;
export const esquecerEmCurso = () => {
  emCurso = null; // só para os testes começarem do zero
};

export const chaveDoBloco = (b: Pick<BlocoZap, "conversa" | "dia">) => `${b.conversa.id}|${b.dia}`;

export type Selecao = { ids: ReadonlySet<string>; blocos: ReadonlyMap<string, BlocoZap>; tudo: boolean };
const NADA: Selecao = { ids: new Set(), blocos: new Map(), tudo: false };

/**
 * Tudo o que a tela "O que a Alice sabe" faz, igual no PC e no celular: a lista em páginas, a busca, os filtros, a
 * correção com Desfazer, a escolha de várias e o esquecer que segue sozinho.
 */
export function useSabe(
  api: ApiAlice,
  inicial: { filtros: FiltrosSabe; com?: string | null; busca?: string },
  avisar: (t: string) => void = () => {},
) {
  const [filtros, setFiltros] = useState(inicial.filtros);
  const [busca, setBusca] = useState(inicial.busca ?? "");
  const [lista, setLista] = useState<ListaSabe | null>(null);
  const [naoAbriu, setNaoAbriu] = useState(false);
  const [mais, setMais] = useState<"indo" | "falhou" | null>(null);
  const [resultado, setResultado] = useState<(ResultadoSabe & { de: string }) | null>(null);
  const [buscaFalhou, setBuscaFalhou] = useState(false);
  const [opcoes, setOpcoes] = useState<OpcoesSabe | null>(null);
  const [vazias, setVazias] = useState<LembrancaSabe[] | null>(null);
  const [barra, setBarra] = useState<BarraSabe | null>(null);
  const [acesa, setAcesa] = useState<string | null>(null);
  /** logo depois de corrigir: as que ainda dizem o antigo, e se um segredo foi tirado do texto */
  const [depois, setDepois] = useState<{ id: string; parecidas: LembrancaSabe[]; tirou: boolean } | null>(null);
  const [selecionando, setSelecionando] = useState(false);
  const [selecao, setSelecao] = useState<Selecao>(NADA);
  const [apagando, setApagando] = useState<Apagando | null>(emCurso);
  const [falta, setFalta] = useState<Falta | null>(null);
  /** muda a cada correção ou esquecimento: quem mostra uma lembrança aberta lê de novo */
  const [versao, setVersao] = useState(0);
  const pedido = useRef(0);
  const comRef = useRef(inicial.com ?? null);
  const quantas = useRef(POR_PAGINA);
  const relogio = useRef<ReturnType<typeof setTimeout>>(undefined);
  const vivo = useRef(true);
  const avisarRef = useRef(avisar);
  avisarRef.current = avisar;

  const termo = busca.trim();
  const [procurando, setProcurando] = useState("");
  useEffect(() => {
    if (!termo) return setProcurando("");
    const t = setTimeout(() => setProcurando(termo), PAUSA_MS);
    return () => clearTimeout(t);
  }, [termo]);

  const carregar = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const d = procurando
        ? await api.procurarSabe(procurando, filtros)
        : await api.sabe(filtros, { limite: quantas.current, com: comRef.current ?? undefined });
      if (n !== pedido.current || !vivo.current) return;
      if (procurando) setResultado({ ...(d as ResultadoSabe), de: procurando });
      else {
        setLista(d as ListaSabe);
        setResultado(null);
      }
      setNaoAbriu(false);
      setBuscaFalhou(false);
    } catch {
      if (n !== pedido.current || !vivo.current) return;
      if (procurando) setBuscaFalhou(true);
      else setNaoAbriu(true);
    }
  }, [api, filtros, procurando]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `versao` refaz as contas depois de mudar algo
  useEffect(() => {
    let v = true;
    api.opcoesSabe(filtros).then(
      (o) => v && setOpcoes(o),
      () => {}, // sem os números, os filtros abrem só com a primeira escolha
    );
    return () => {
      v = false;
    };
  }, [api, filtros, versao]);

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
      clearTimeout(relogio.current);
    };
  }, []);

  const mostrarBarra = useCallback((b: BarraSabe) => {
    setBarra(b);
    avisarRef.current(b.texto);
    clearTimeout(relogio.current);
    relogio.current = setTimeout(() => setBarra(null), b.desfazer ? DESFAZER_MS : ESQUECI_MS);
  }, []);

  const acender = useCallback((id: string) => {
    setAcesa(id);
    setTimeout(() => vivo.current && setAcesa((x) => (x === id ? null : x)), ACESA_SABE_MS);
  }, []);

  const recarregar = useCallback(async () => {
    setVersao((v) => v + 1);
    await carregar();
  }, [carregar]);

  /** Trocar o filtro ou a busca volta ao começo da lista e larga o que estava marcado. */
  const filtrar = useCallback((f: FiltrosSabe) => {
    quantas.current = POR_PAGINA;
    comRef.current = null;
    setSelecao(NADA);
    setVazias(null);
    setDepois(null);
    setLista((l) => (l ? { ...l, linhas: [], proxima: null } : l));
    setFiltros(f);
  }, []);
  const procurar = useCallback((q: string) => {
    setSelecao(NADA);
    setBusca(q);
    if (!q.trim()) setResultado(null);
  }, []);

  async function maisAntigas() {
    if (!lista?.proxima || mais === "indo") return;
    const n = pedido.current;
    setMais("indo");
    try {
      const d = await api.sabe(filtros, { antes: lista.proxima, limite: POR_PAGINA });
      if (n === pedido.current && vivo.current) {
        setLista((l) => (l ? { ...l, linhas: [...l.linhas, ...d.linhas], proxima: d.proxima } : l));
        quantas.current = Math.min(500, lista.linhas.length + d.linhas.length);
      }
      setMais(null);
    } catch {
      setMais("falhou");
    }
  }

  const mostrarVazias = async () => setVazias(await api.vaziasSabe(filtros));

  // ---------------------------------------------------------------- corrigir

  const voltar = useCallback(
    async (id: string) => {
      const antiga = await api.voltarSabe(id);
      setDepois(null);
      setBarra(null);
      acender(antiga.id);
      await recarregar();
      return antiga;
    },
    [api, acender, recarregar],
  );

  /** Levanta o erro da API: o campo continua aberto com o texto dele. */
  const corrigir = useCallback(
    async (id: string, texto: string, frase = "Corrigido. Daqui em diante uso a sua versão.") => {
      const r = await api.corrigirSabe(id, texto.trim());
      const nova = r.lembranca.id;
      setDepois({ id: nova, parecidas: [], tirou: r.tirou_segredo });
      acender(nova);
      mostrarBarra({
        texto: frase,
        desfazer: () => {
          voltar(nova).then(
            () => avisarRef.current("Desfeito."),
            () => mostrarBarra({ texto: "Não consegui desfazer agora. Abra a lembrança e use Voltar à antiga." }),
          );
        },
      });
      await recarregar();
      api.parecidasSabe(nova, true).then(
        (parecidas) => vivo.current && setDepois((d) => (d?.id === nova ? { ...d, parecidas } : d)),
        () => {},
      );
      return r;
    },
    [api, acender, mostrarBarra, recarregar, voltar],
  );

  // ---------------------------------------------------------------- escolher várias

  const linhas: LinhaSabe[] | LembrancaSabe[] = resultado?.itens ?? lista?.linhas ?? [];
  const totalTela = resultado ? resultado.itens.length : (lista?.total ?? 0);
  const marcadas = selecao.tudo
    ? totalTela
    : selecao.ids.size + [...selecao.blocos.values()].reduce((n, b) => n + b.n, 0);

  const sairDaSelecao = useCallback(() => {
    setSelecionando(false);
    setSelecao(NADA);
  }, []);
  const marcarUma = useCallback((id: string) => {
    setSelecao((s) => {
      const ids = new Set(s.tudo ? [] : s.ids);
      if (!ids.delete(id)) ids.add(id);
      return { ids, blocos: s.blocos, tudo: false };
    });
  }, []);
  const marcarBloco = useCallback((b: BlocoZap) => {
    setSelecao((s) => {
      const blocos = new Map(s.blocos);
      if (!blocos.delete(chaveDoBloco(b))) blocos.set(chaveDoBloco(b), b);
      return { ids: s.ids, blocos, tudo: false };
    });
  }, []);
  /** Uma mensagem de um bloco aberto: se o bloco inteiro estava marcado, ficam as outras. */
  const marcarDoBloco = useCallback((b: BlocoZap, id: string, todas: string[]) => {
    setSelecao((s) => {
      const ids = new Set(s.ids);
      const blocos = new Map(s.blocos);
      if (blocos.delete(chaveDoBloco(b))) {
        for (const i of todas) if (i !== id) ids.add(i);
      } else if (!ids.delete(id)) ids.add(id);
      return { ids, blocos, tudo: false };
    });
  }, []);
  const marcarTudo = useCallback(() => {
    if (resultado) setSelecao({ ids: new Set(resultado.itens.map((x) => x.id)), blocos: new Map(), tudo: false });
    else setSelecao({ ...NADA, tudo: true });
  }, [resultado]);

  const escolha = useMemo<EscolhaSabe>(
    () =>
      selecao.tudo
        ? { tudo: true, filtro: filtros }
        : {
            ids: [...selecao.ids],
            blocos: [...selecao.blocos.values()].map((b) => ({ conversa: b.conversa.id, dia: b.dia })),
            filtro: filtros,
          },
    [selecao, filtros],
  );

  // ---------------------------------------------------------------- esquecer

  const terminou = useCallback(
    async ({ andamento: a, da }: Apagando) => {
      emCurso = null;
      setApagando(null);
      setVazias(null);
      if (a.faltaram.length) {
        setFalta({ feitas: a.feitas, ids: a.faltaram, da });
        setSelecao({ ids: new Set(a.faltaram), blocos: new Map(), tudo: false });
        avisarRef.current(`Esqueci ${a.feitas}. Faltaram ${a.faltaram.length}.`);
      } else {
        setFalta(null);
        sairDaSelecao();
        mostrarBarra({ texto: fraseDeEsquecidas(a.feitas, da) });
      }
      await recarregar();
    },
    [mostrarBarra, recarregar, sairDaSelecao],
  );

  /** Levanta o erro da API: a pergunta continua aberta. Devolve true se o trabalho segue sozinho. */
  const esquecer = useCallback(
    async (p: Pick<PedidoEsquecer, "escolha" | "da">, naConversa: boolean) => {
      const andamento = await api.esquecerSabe({ ...p.escolha, na_conversa: naConversa });
      const a = { andamento, da: p.da };
      setDepois(null);
      if (!andamento.terminou) {
        emCurso = a;
        setApagando(a);
        return true;
      }
      // uma só que falhou é um erro da pergunta, e não "uma parte ficou"
      if (andamento.total === 1 && andamento.faltaram.length) throw new Error("não consegui esquecer");
      await terminou(a);
      return false;
    },
    [api, terminou],
  );

  const andamentoId = apagando?.andamento.id;
  useEffect(() => {
    if (!andamentoId) return;
    let v = true;
    let falhas = 0;
    const t = setInterval(async () => {
      try {
        const andamento = await api.andamentoSabe(andamentoId);
        falhas = 0;
        if (!v || !emCurso) return;
        emCurso = { ...emCurso, andamento };
        if (andamento.terminou) {
          clearInterval(t);
          await terminou(emCurso);
        } else setApagando(emCurso);
      } catch {
        falhas += 1;
        if (falhas < 5 || !v) return;
        clearInterval(t); // a Alice reiniciou no meio: a lista mostra o que sobrou
        emCurso = null;
        setApagando(null);
        recarregar();
      }
    }, CONFERIR_MS);
    return () => {
      v = false;
      clearInterval(t);
    };
  }, [api, andamentoId, terminou, recarregar]);

  return {
    filtros,
    filtrar,
    comFiltro: temFiltro(filtros),
    busca,
    procurar,
    /** o que a lista mostra é resultado de uma busca */
    resultado,
    buscaFalhou,
    /** digitou e o resultado ainda é o de antes */
    procurandoAgora: !!termo && resultado?.de !== termo && !buscaFalhou,
    lista,
    naoAbriu,
    linhas,
    opcoes,
    mais,
    maisAntigas,
    vazias,
    mostrarVazias,
    esconderVazias: () => setVazias(null),
    barra,
    fecharBarra: () => setBarra(null),
    mostrarBarra,
    acesa,
    depois,
    deixarComoEsta: () => setDepois((d) => (d ? { ...d, parecidas: [] } : d)),
    corrigir,
    voltar,
    recarregar,
    versao,
    selecionando,
    selecionar: () => setSelecionando(true),
    sairDaSelecao,
    selecao,
    marcadas,
    marcarUma,
    marcarBloco,
    marcarDoBloco,
    marcarTudo,
    escolha,
    esquecer,
    apagando,
    falta,
    fecharFalta: () => setFalta(null),
    alvo: lista?.alvo ?? null,
  };
}
export type Sabe = ReturnType<typeof useSabe>;
