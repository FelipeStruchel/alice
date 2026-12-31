import {
  createContext,
  Fragment,
  memo,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import {
  type Achados,
  type AnexosDaMensagem,
  type ApiAlice,
  type Arquivo,
  acharNaConversa,
  anexosNovos,
  type CartaoAlice,
  type CartaoEntendi,
  type Conversa,
  casarDele,
  classificarErro,
  comApagadas,
  comecoDaConversa,
  DICA_ARQUIVOS,
  dia,
  diaDaSemana,
  type EventoResposta,
  eCartaoGuardado,
  eCartaoMexer,
  FRASE_PRIMEIRA_VEZ,
  type Frente,
  type FrentesDaConversa,
  fraseParouMontando,
  iconeDaTrilha,
  type LeituraPasta,
  type Lembranca,
  type LembrancaSabe,
  lembrancaLimpa,
  ler,
  type Marcacao,
  type Mensagem,
  marcarBlocos,
  NADA_ACHADO,
  notaDaOrigem,
  type OrigemLembranca,
  oQueFaltou,
  type PerguntaAlice,
  pedacos,
  plano,
  RespostaAoVivo,
  ROTULO_INICIAL,
  resumir,
  SUGESTOES,
  type SugestaoMover,
  saudacao,
  soNome,
  type TipoArquivo,
  temMarca,
  textoSabe,
  versoesDoDesenho,
} from "../nucleo";
import { AnexosNaCaixa, Clipe, Soltar, useCaixaDeArquivos } from "./arquivos/Caixa";
import { type AcoesDasPerguntas, ArquivosDela, ArquivosDele, LeituraDaPasta, PerguntaDela } from "./arquivos/Cartoes";
import { useAoMudarArquivos, useArquivos } from "./arquivos/contexto";
import { useEstiloArquivos } from "./arquivos/pecas";
import { FaixaDeAchar, NomeNoAlto } from "./conversas/NaConversa";
import { EtiquetasAlimenta, ExtrasDaResposta, type FrentesDoBloco, SugestaoDeMover } from "./frentes/conversa-frentes";
import { useEstiloRevisar } from "./frentes/revisar-comum";
import { CartoesDoGuardado } from "./guardados/CartoesDaConversa";
import { Calendario, Onda } from "./icones";
import { CartoesDaResposta } from "./lembretes/CartaoDaAlice";
import { CartoesDoMexer } from "./mexer/CartoesDaConversa";
import { OQueEuEntendi } from "./OQueEuEntendi";
import { PrimeirosPassos, useEstiloPrimeirosPassos } from "./PrimeirosPassos";
import { Ic } from "./pecas";
import { hashDaConversa, hashDeCorrigir } from "./rotas";
import { useEstiloSabe } from "./sabe/comum";
import { EsquecerUma } from "./sabe/Esquecer";
import { Achando, type BlocoDesenho, type DaMensagem, MensagemVisual } from "./visual/contexto";
import { CopiarResposta, ehSoFrase, Fios, Resposta } from "./visual/Texto";
import { LinhaDaFoto, SoFrase, TextoDele, temForma } from "./visual/TextoDele";

type Bloco =
  /** mid: id da mensagem no núcleo (as marcas de frentes usam); as novas ganham depois da resposta */
  | ({ tipo: "felipe"; chave: number; texto: string; mid?: number; apagada?: boolean } & AnexosDaMensagem)
  | ({
      tipo: "alice";
      chave: number;
      mid?: number;
      /** quando ela respondeu */
      em?: string;
      texto: string;
      lembrancas: Lembranca[] | null;
      cursor: boolean;
      /** linha viva ("Procurando na memória") antes de o texto começar */
      etapa?: string | null;
      /** o que ela usou, no passado ("Olhou sua agenda") */
      trilha?: string[];
      demorando?: boolean;
      /** o Felipe apertou Parar: o que chegou fica, com "Tentar de novo" */
      parada?: boolean;
      /** lembretes e tarefas que ela propôs nesta resposta */
      cartoes?: CartaoAlice[];
      /** arquivos que ela começou a fazer nesta resposta */
      montando?: { nome: string; tipo: TipoArquivo }[];
    } & AnexosDaMensagem)
  /** arquivo: o que ela não conseguiu ler */
  | { tipo: "erro"; chave: number; mensagem: string; tentar: boolean; arquivo?: string };

type Props = {
  api: ApiAlice;
  id: string | null;
  /** quem veio de "Abrir a conversa": ela abre nesta mensagem, e não no fim */
  mensagem?: number;
  /** quem veio da busca: as palavras que ele procurou */
  achar?: string;
  mensagens: Mensagem[];
  /** null: a lista ainda não abriu */
  conversas: Conversa[] | null;
  anunciar: (t: string) => void;
  /** a conversa nova ganhou id no primeiro envio */
  aoCriar: (id: string) => void;
  /** a conversa em que a Alice está respondendo, ou null: a casca não troca de tela no meio */
  aoEnviar: (respondendo: string | null) => void;
  aoResponder: () => void;
};

const semEspacos = (t: string) => t.replace(/[\s[\]]+/g, "");
const mesmoTexto = (bs: ReturnType<typeof ler>, texto: string) =>
  semEspacos(bs.map((b) => (b.t === "p" ? plano(b.c) : "")).join("")) === semEspacos(texto);

let proximaChave = 1;
const chave = () => proximaChave++;

/** Um texto para a caixa de mensagem da próxima conversa que abrir (ele revisa e envia; nada vai sozinho).
 * Usado por "Pedir outro horário" no convite da agenda. */
let rascunhoPendente: string | null = null;
export function deixarRascunho(texto: string) {
  rascunhoPendente = texto;
}

export function TelaConversa(props: Props) {
  const { api, id, mensagens, conversas, anunciar } = props;
  useEstiloResposta();

  // Tudo que o frontend antigo calculava uma vez ao montar a tela.
  const [saud] = useState(() => saudacao(new Date().getHours()));
  const [hoje] = useState(() => diaDaSemana(new Date()));
  /** o nome até a lista trazer a conversa */
  const [titulo, setTitulo] = useState(() =>
    !id || !mensagens.length ? "Nova conversa" : comecoDaConversa(mensagens[0].texto),
  );
  const [blocos, setBlocos] = useState<Bloco[]>(() =>
    mensagens.map((m) =>
      m.papel === "felipe"
        ? {
            tipo: "felipe",
            chave: chave(),
            texto: m.texto,
            mid: m.id,
            apagada: m.apagada,
            arquivos: m.arquivos,
            pastas: m.pastas,
          }
        : {
            tipo: "alice",
            chave: chave(),
            mid: m.id,
            em: m.em,
            texto: m.texto,
            lembrancas: m.lembrancas ?? null,
            cursor: false,
            trilha: m.trilha ?? [],
            cartoes: m.cartoes,
            arquivos: m.arquivos,
            leituras: m.leituras,
            perguntas: m.perguntas,
            fotos: m.fotos,
          },
    ),
  );
  const [vazio, setVazio] = useState(!mensagens.length);
  // Primeiros passos no topo de toda conversa nova; a primeira de todas abre com a pergunta do primeiro dia.
  const [nova] = useState(id === null && !mensagens.length);
  const [primeira] = useState(id === null && !mensagens.length && conversas?.length === 0);
  const [nome, setNome] = useState("");
  useEffect(() => {
    api.primeirosPassos().then(
      (d) => setNome(d.nome),
      () => {},
    );
  }, [api]);
  const [enviando, setEnviando] = useState(false);
  const [esquecidos, setEsquecidos] = useState<ReadonlySet<string>>(new Set());
  /** a lembrança de uma nota que ele pediu para esquecer: abre a pergunta */
  const [paraEsquecer, setParaEsquecer] = useState<LembrancaSabe | null>(null);
  // Frentes: null enquanto não carregou ou quando a alice-api não tem frentes (aí nada muda na tela).
  const [frentes, setFrentes] = useState<Frente[] | null>(null);
  const [fc, setFc] = useState<FrentesDaConversa | null>(null);
  // O que eu entendi (D2): os cartões desta conversa; vazio quando a alice-api não tem o primeiro dia.
  const [cartoes, setCartoes] = useState<CartaoEntendi[]>([]);

  const cid = useRef(id);
  const envio = useRef(false);
  const fio = useRef<HTMLDivElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLFormElement>(null);

  /** O id desta conversa; cria uma se ele mandar um arquivo antes da primeira mensagem. */
  const criando = useRef<Promise<string> | null>(null);
  function garantirConversa(): Promise<string> {
    if (cid.current) return Promise.resolve(cid.current);
    criando.current ??= api.novaConversa().then(
      (c) => {
        cid.current = c.id;
        return c.id;
      },
      (e) => {
        criando.current = null;
        throw e;
      },
    );
    return criando.current;
  }
  const caixa = useCaixaDeArquivos(api, garantirConversa, enviando);
  useAoMudarArquivos(() => {
    const conversa = cid.current;
    const espera = (b: Bloco) => temAnexos(b) || (b.tipo === "alice" && b.texto.includes("```"));
    if (!conversa || envio.current || !blocosRef.current.some(espera)) return;
    // a foto que o celular pediu entra numa resposta que não tinha arquivo nenhum
    const comNovos = (b: Exclude<Bloco, { tipo: "erro" }>, ms: Mensagem[]) => {
      const m = b.mid === undefined ? undefined : ms.find((x) => x.id === b.mid);
      return (m?.arquivos?.length ?? 0) > (b.arquivos?.length ?? 0)
        ? { ...b, arquivos: m?.arquivos }
        : anexosNovos(b, ms);
    };
    api.mensagens(conversa).then(
      (ms) => setBlocos((bs) => bs.map((b) => (b.tipo === "erro" ? b : comNovos(b, ms)))),
      () => {},
    );
  });
  const blocosRef = useRef(blocos);
  blocosRef.current = blocos;

  const noFim = () => {
    const f = fio.current;
    if (f) f.scrollTop = f.scrollHeight;
  };
  /** Continua no fim enquanto as prévias carregam e a conversa cresce, até ele mexer em algo. */
  const soltarDoFim = useRef(() => {});
  const grudarNoFim = () => {
    soltarDoFim.current();
    const miolo = fio.current?.firstElementChild;
    if (!miolo || typeof ResizeObserver !== "function") return;
    const o = new ResizeObserver(noFim);
    const eventos = ["wheel", "pointerdown", "keydown", "touchstart"] as const;
    const parar = () => {
      o.disconnect();
      clearTimeout(t);
      for (const e of eventos) window.removeEventListener(e, parar, true);
    };
    const t = setTimeout(parar, 8000);
    for (const e of eventos) window.addEventListener(e, parar, { capture: true, passive: true });
    o.observe(miolo);
    soltarDoFim.current = parar;
  };
  useEffect(() => () => soltarDoFim.current(), []);
  const perto = () => {
    const f = fio.current;
    return !!f && f.scrollHeight - f.scrollTop - f.clientHeight < 120;
  };
  const ajustar = () => {
    const t = ta.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 220)}px`;
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: só ao abrir a conversa
  useEffect(() => {
    const t = ta.current;
    if (!rascunhoPendente || !t) return;
    t.value = rascunhoPendente;
    rascunhoPendente = null;
    ajustar();
    t.focus();
  }, [id]);

  /** O que parecia segredo na mensagem dele volta escondido. */
  async function sincronizarDele(conversa: string) {
    const ms = await api.mensagens(conversa);
    setBlocos((bs) => casarDele(bs, ms));
  }
  const sincronizarRef = useRef(sincronizarDele);
  sincronizarRef.current = sincronizarDele;

  /** O que a conversa mostra das frentes. `sincronizar`: dá o id do núcleo às mensagens novas dele. */
  async function carregarFrentes(conversa: string, sincronizar = false) {
    let r: FrentesDaConversa;
    try {
      r = await api.frentesDaConversa(conversa);
    } catch {
      return; // sem frentes na alice-api: a conversa fica como sempre foi
    }
    if (sincronizar) {
      try {
        await sincronizarDele(conversa);
      } catch {
        /* sem ids, as marcas novas esperam a próxima vez */
      }
    }
    if (cid.current === conversa) setFc(r);
  }
  async function carregarCartoes(conversa: string) {
    try {
      const r = await api.cartoesEntendi(conversa);
      if (cid.current === conversa) setCartoes(r);
    } catch {
      /* sem o primeiro dia na alice-api: nada muda */
    }
  }
  const cartoesRef = useRef(carregarCartoes);
  cartoesRef.current = carregarCartoes;
  // Enquanto lê, o cartão mostra o andamento; "nada ligado" confere de vez em quando se a pessoa ligou algo.
  useEffect(() => {
    const lendo = cartoes.some((c) => c.fase === "lendo");
    const nada = cartoes.some((c) => c.fase === "nada");
    if (!lendo && !nada) return;
    const t = setTimeout(() => cid.current && cartoesRef.current(cid.current), lendo ? 2500 : 15000);
    return () => clearTimeout(t);
  }, [cartoes]);
  const mudarCartao = useCallback((c: CartaoEntendi) => {
    setCartoes((cs) => cs.map((x) => (x.id === c.id ? c : x)).filter((x) => x.fase !== "cancelada"));
  }, []);
  const trazer = useCallback(async () => {
    if (!cid.current) return;
    try {
      const novo = await api.trazerDeOutroAssistente(cid.current);
      setCartoes((cs) => [...cs, novo]);
      requestAnimationFrame(() => {
        const f = fio.current;
        if (f) f.scrollTop = f.scrollHeight;
      });
    } catch {
      /* sem o primeiro dia na alice-api */
    }
  }, [api]);

  // ---- procurar nesta conversa: a faixa abre com Ctrl F, pelo menu, ou já aberta por quem veio da busca
  const [achar, setAchar] = useState<{ q: string; atual: number; daBusca: boolean } | null>(() =>
    props.achar ? { q: props.achar, atual: 0, daBusca: true } : null,
  );
  const procurada = useDeferredValue(achar?.q ?? "");
  const daBusca = achar?.daBusca === true;
  const achados = useMemo<Achados>(
    () =>
      procurada.trim()
        ? acharNaConversa(
            blocos.flatMap((b) =>
              b.tipo === "erro" || (b.tipo === "felipe" && b.apagada)
                ? []
                : [{ chave: b.chave, papel: b.tipo, texto: b.texto }],
            ),
            procurada,
            daBusca,
          )
        : NADA_ACHADO,
    [blocos, procurada, daBusca],
  );
  const atual = achar && achados.total ? Math.min(achar.atual, achados.total - 1) : -1;
  // biome-ignore lint/correctness/useExhaustiveDependencies: palavras novas também levam ao trecho
  useEffect(() => {
    if (atual >= 0) fio.current?.querySelector(`[data-acha="${atual}"]`)?.scrollIntoView?.({ block: "center" });
  }, [atual, procurada]);
  const procurarNela = useCallback(() => {
    setAchar((a) => a ?? { q: "", atual: 0, daBusca: false });
    document.getElementById("achar-na-conversa")?.focus();
  }, []);
  useEffect(() => {
    if (vazio) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "f" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      e.preventDefault();
      procurarNela();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [vazio, procurarNela]);

  const carregarRef = useRef(carregarFrentes);
  carregarRef.current = carregarFrentes;
  const recarregarFrentes = useCallback(() => {
    if (cid.current) carregarRef.current(cid.current);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: só ao montar
  useEffect(() => {
    let vivo = true;
    api.frentes().then(
      (l) => vivo && setFrentes(l.frentes),
      () => {},
    );
    if (cid.current) {
      carregarFrentes(cid.current);
      carregarCartoes(cid.current);
    }
    return () => {
      vivo = false;
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: só ao montar, como o antigo
  useLayoutEffect(() => {
    const raf = requestAnimationFrame(() => {
      // ao montar, cada bloco é um filho do fio, na mesma ordem
      const i = props.mensagem === undefined ? -1 : blocos.findIndex((b) => "mid" in b && b.mid === props.mensagem);
      const alvo = i < 0 ? null : fio.current?.firstElementChild?.children[i];
      const trecho = i < 0 ? undefined : achados.em.get(blocos[i].chave);
      if (trecho) setAchar((a) => a && { ...a, atual: trecho.inicio });
      if (alvo) (alvo.querySelector("[data-acha]") ?? alvo).scrollIntoView?.({ block: "center" });
      else {
        noFim();
        grudarNoFim();
      }
      if (!props.achar) ta.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  function atualizarUltimaAlice(f: (b: Extract<Bloco, { tipo: "alice" }>) => Partial<Bloco>, k: number) {
    flushSync(() =>
      setBlocos((bs) => bs.map((b) => (b.chave === k && b.tipo === "alice" ? ({ ...b, ...f(b) } as Bloco) : b))),
    );
  }

  const nasceu = useRef(id !== null);
  async function enviarMensagem(texto: string, reenviar = false, anexos?: ReturnType<typeof caixa.levar>) {
    if (envio.current) return;
    if (!nasceu.current) {
      try {
        await garantirConversa();
      } catch (e) {
        const b: Bloco = { tipo: "erro", chave: chave(), mensagem: (e as Error).message, tentar: false };
        setBlocos((bs) => [...bs, b]);
        return;
      }
      nasceu.current = true;
      history.replaceState(null, "", hashDaConversa(cid.current));
      props.aoCriar(cid.current as string);
    }
    const conversa = cid.current as string;
    const k = chave();
    const nomeSemTexto = anexos?.arquivos[0]?.nome.replace(/\.[^.]+$/, "") ?? anexos?.pastas[0]?.nome ?? "";
    const novos: Bloco[] = reenviar
      ? []
      : [
          {
            tipo: "felipe",
            chave: chave(),
            texto,
            arquivos: anexos?.arquivos,
            pastas: anexos?.pastas,
          },
        ];
    novos.push({
      tipo: "alice",
      chave: k,
      em: new Date().toISOString(),
      texto: "",
      lembrancas: null,
      cursor: true,
      etapa: ROTULO_INICIAL,
    });
    flushSync(() => {
      setVazio(false);
      setBlocos((bs) => [...bs, ...novos]);
      if (!reenviar) setTitulo((t) => (t === "Nova conversa" ? (texto || nomeSemTexto).slice(0, 60) : t));
      setEnviando(true);
    });
    noFim();
    anunciar("A Alice está pensando.");
    envio.current = true;
    props.aoEnviar(conversa);
    // Linha viva, etapas e texto suave: um quadro por frame enquanto algo muda (ver nucleo/aoVivo).
    const ao = new RespostaAoVivo(performance.now(), !menosMovimento());
    let desenhado = "";
    let quadro = 0;
    const desenhar = () => {
      const q = ao.quadro(performance.now());
      const marca = `${q.etapa}|${q.texto.length}|${q.trilha.length}|${q.demorando}`;
      if (marca !== desenhado) {
        desenhado = marca;
        const colar = perto();
        atualizarUltimaAlice(() => ({ texto: q.texto, etapa: q.etapa, trilha: q.trilha, demorando: q.demorando }), k);
        if (colar) noFim();
      }
      quadro = ao.emMovimento ? requestAnimationFrame(desenhar) : 0;
    };
    quadro = requestAnimationFrame(desenhar);
    let erro: string | null = null;
    let semLer: string | undefined;
    let parou = false;
    try {
      const fluxo: AsyncIterable<EventoResposta> = reenviar
        ? api.reenviar(conversa)
        : api.responder(
            conversa,
            texto,
            anexos && { arquivos: anexos.arquivos.map((a) => a.id), pastas: anexos.pastas.map((p) => p.id) },
          );
      for await (const ev of fluxo) {
        if (ev.tipo === "lembrancas") atualizarUltimaAlice(() => ({ lembrancas: ev.itens }), k);
        else if (ev.tipo === "cartoes") atualizarUltimaAlice(() => ({ cartoes: ev.itens }), k);
        else if (ev.tipo === "arquivos")
          atualizarUltimaAlice((b) => ({ ...ev.anexos, mid: ev.mensagem_id ?? b.mid }), k);
        else if (ev.tipo === "montando")
          atualizarUltimaAlice((b) => ({ montando: [...(b.montando ?? []), { nome: ev.nome, tipo: ev.arquivo }] }), k);
        else if (ev.tipo === "erro") {
          erro = ev.mensagem;
          semLer = ev.arquivo;
        }
        if (ev.tipo === "parada") parou = true;
        const frase = ao.evento(ev, performance.now());
        if (frase) anunciar(frase);
      }
    } catch (e) {
      erro = erro || (e as Error).message;
    }
    ao.evento({ tipo: "fim" }, performance.now());
    cancelAnimationFrame(quadro);
    envio.current = false;
    props.aoEnviar(null);
    const final = ao.completo;
    const trilha = [...ao.trilha];
    const blocoErro: Bloco | null =
      erro !== null && !parou ? { tipo: "erro", chave: chave(), mensagem: erro, tentar: true, arquivo: semLer } : null;
    flushSync(() => {
      setEnviando(false);
      setBlocos((bs) => {
        let r = bs.map((b) =>
          b.chave === k && b.tipo === "alice"
            ? {
                ...b,
                texto: final,
                cursor: false,
                etapa: null,
                demorando: false,
                trilha,
                parada: parou,
                // parou ou deu erro: o que ela estava fazendo não ficou guardado
                ...(parou || erro !== null
                  ? { arquivos: undefined, leituras: undefined, perguntas: undefined, fotos: undefined }
                  : {}),
                montando: parou ? b.montando : undefined,
              }
            : b,
        );
        if (blocoErro) {
          if (!final) r = r.filter((b) => b.chave !== k);
          r = [...r, blocoErro];
        }
        return r;
      });
    });
    anunciar(
      parou ? "Você parou a resposta." : erro !== null ? "A Alice não conseguiu responder." : "Resposta pronta.",
    );
    noFim();
    grudarNoFim();
    ta.current?.focus();
    props.aoResponder();
    await carregarFrentes(conversa, true);
    carregarCartoes(conversa);
  }

  // Funções estáveis: os blocos que não mudaram não são desenhados de novo a cada pedaço da resposta.
  const enviarRef = useRef(enviarMensagem);
  enviarRef.current = enviarMensagem;
  const tentarDeNovo = useCallback(() => {
    setBlocos((bs) => bs.slice(0, -1));
    enviarRef.current("", true);
  }, []);
  const trocarArquivo = useCallback((a: Arquivo) => {
    setBlocos((bs) =>
      bs.map((b) =>
        b.tipo !== "erro" && b.arquivos?.some((x) => x.id === a.id)
          ? { ...b, arquivos: b.arquivos.map((x) => (x.id === a.id ? a : x)) }
          : b,
      ),
    );
  }, []);
  const caixaRef = useRef(caixa);
  caixaRef.current = caixa;
  const perguntas = useMemo<AcoesDasPerguntas>(
    () => ({
      escolherPasta: (aoLiberar) => caixaRef.current.escolherPasta(aoLiberar),
      digitarSenha: async (pasta, arquivo) => {
        if (cid.current) caixaRef.current.fila.porPronto(await api.trazerDaPasta(pasta, arquivo, cid.current));
      },
      dizer: (t) => enviarRef.current(t),
      sincronizar: () => {
        if (cid.current) sincronizarRef.current(cid.current).catch(() => {});
      },
    }),
    [api],
  );
  // O que as peças de uma resposta pedem à conversa: versões do desenho, a caixa de escrever e mandar por ele.
  const daConversa = useMemo<DaConversa>(
    () => ({
      versoes: (b, k) => {
        const bs = blocosRef.current;
        const ate = bs.findIndex((x) => x.chave === k);
        return versoesDoDesenho(
          bs.slice(0, ate < 0 ? undefined : ate + 1).flatMap((x) => (x.tipo === "alice" ? [x.texto] : [])),
          b,
        );
      },
      escrever: (t) => {
        const c = ta.current;
        if (!c) return;
        c.value = t;
        c.style.height = "auto";
        c.style.height = `${Math.min(c.scrollHeight, 220)}px`;
        c.focus();
      },
      dizer: (t) => enviarRef.current(t),
    }),
    [],
  );
  const parar = useCallback(() => {
    if (cid.current) api.parar(cid.current).catch(() => {}); // já terminou: o fluxo fecha sozinho
  }, [api]);

  const perguntarEsquecer = useCallback(
    async (l: Lembranca, aoFalhar: (msg: string) => void) => {
      try {
        setParaEsquecer(await api.lembrancaSabe(l.episodio_id));
      } catch (e) {
        aoFalhar((e as Error).message);
      }
    },
    [api],
  );

  /** Levanta o erro da API: a pergunta continua aberta. */
  async function esquecer(ids: string[], naConversa: boolean) {
    const r = await api.esquecerSabe({ ids, na_conversa: naConversa });
    if (r.faltaram.length) throw new Error("não consegui esquecer");
    setEsquecidos((s) => new Set([...s, ...ids]));
    anunciar(ids.length === 1 ? "Lembrança esquecida." : "Lembranças esquecidas.");
    if (!naConversa) return;
    // A mensagem apagada pode ser desta conversa, e o título podia ser o texto dela.
    props.aoResponder();
    if (!cid.current) return;
    // já esqueceu: se esta leitura falhar, a conversa se acerta quando ele abrir de novo
    const ms = await api.mensagens(cid.current).catch(() => []);
    setBlocos((bs) => comApagadas(bs, ms));
  }

  // ---- frentes (nada disto aparece quando a alice-api não tem frentes)
  const ativas = useMemo(() => frentes?.filter((f) => f.status === "ativa") ?? [], [frentes]);
  const sugestoesPorMensagem = useMemo(() => {
    const m = new Map<number, SugestaoMover[]>();
    for (const s of fc?.sugestoes ?? []) {
      const ultima = s.mensagem_ids[s.mensagem_ids.length - 1];
      if (ultima === undefined) continue;
      m.set(ultima, [...(m.get(ultima) ?? []), s]);
    }
    return m;
  }, [fc]);
  const conversaAtual = cid.current;
  const comEtiquetas =
    !!fc && !!conversaAtual && (fc.alimenta.length > 0 || ativas.some((f) => !fc.alimenta.some((a) => a.id === f.id)));
  useEstiloRevisar(!!fc || ativas.length > 0);

  /** O que vai sob a resposta da Alice que veio depois da mensagem `mid` dele (undefined: nada). */
  function abaixoDa(mid: number | undefined, cartoes?: CartaoAlice[]) {
    const marcas = marcasDa(mid);
    if (!cartoes?.length) return marcas;
    return (
      <>
        {marcas}
        <CartoesDaResposta itens={cartoes} api={api} frentes={frentes ?? []} anunciar={anunciar} />
      </>
    );
  }

  function marcasDa(mid: number | undefined) {
    if (!fc || !conversaAtual || mid === undefined) return undefined;
    const extras: FrentesDoBloco = { marcas: fc.trechos[String(mid)], cartao: fc.demandas[String(mid)] };
    if (!extras.marcas?.length && !extras.cartao) return undefined;
    return (
      <ExtrasDaResposta
        extras={extras}
        api={api}
        conversaId={conversaAtual}
        mensagemId={mid}
        ativas={ativas}
        anunciar={anunciar}
        aoMudar={setFc}
      />
    );
  }

  const cartoesDe = (mid: number | undefined) =>
    cartoes
      .filter((c) => c.depois_de !== null && c.depois_de === mid)
      .map((c) => (
        <OQueEuEntendi key={c.id} api={api} cartao={c} aoMudar={mudarCartao} aoTrazer={trazer} anunciar={anunciar} />
      ));
  const comLugar = new Set(blocos.flatMap((b) => (b.tipo === "felipe" && b.mid !== undefined ? [b.mid] : [])));
  const noFimDoFio = cartoes.filter((c) => c.depois_de === null || !comLugar.has(c.depois_de));

  const conversa = conversas?.find((c) => c.id === conversaAtual);
  let ultimaDele: number | undefined;
  return (
    <Achando.Provider value={atual}>
      <header className={comEtiquetas ? "cab-conversa rv-com-frentes" : "cab-conversa"} hidden={vazio && !primeira}>
        {conversa ? (
          <NomeNoAlto conversa={conversa} provisorio={titulo} procurarNela={procurarNela} />
        ) : (
          <h1>{titulo}</h1>
        )}
        <span>{hoje}</span>
        {comEtiquetas && fc && conversaAtual && (
          <EtiquetasAlimenta
            api={api}
            conversaId={conversaAtual}
            fc={fc}
            ativas={ativas}
            anunciar={anunciar}
            aoMudar={recarregarFrentes}
          />
        )}
      </header>
      {achar && (
        <FaixaDeAchar
          q={achar.q}
          mudar={(q) => setAchar((a) => a && { ...a, q, atual: 0 })}
          total={achados.total}
          atual={atual}
          irPara={(n) => setAchar((a) => a && { ...a, atual: n })}
          daBusca={achar.daBusca}
          aoFechar={() => {
            setAchar(null);
            ta.current?.focus();
          }}
        />
      )}
      <div className="vazio" hidden={!vazio || primeira}>
        <div className="vazio-miolo">
          {nova && !primeira && <PrimeirosPassos api={api} />}
          <h1>{nome ? `${saud}, ${nome}.` : `${saud}.`}</h1>
          <p className="sub">
            Me conte o que importa e eu guardo. Pergunte depois, em outra conversa ou em outro dia, e eu lembro.
          </p>
          <p className="chamada">Para começar, toque numa frase ou escreva a sua:</p>
          <div className="sugestoes">
            {SUGESTOES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  if (!ta.current) return;
                  ta.current.value = s;
                  ajustar();
                  ta.current.focus();
                }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="fio" id="fio" ref={fio} hidden={vazio && !primeira}>
        <div className="fio-miolo" aria-busy={enviando ? "true" : undefined}>
          {nova && (primeira || !vazio) && <PrimeirosPassos api={api} />}
          {primeira && blocos.length === 0 && (
            <PerguntaDoPrimeiroDia
              nome={nome}
              escolher={(t) => {
                if (!ta.current) return;
                ta.current.value = t;
                ajustar();
                ta.current.focus();
              }}
            />
          )}
          {blocos.map((b) => {
            if (b.tipo === "felipe") {
              ultimaDele = b.mid;
              return (
                <BlocoFelipe
                  key={b.chave}
                  texto={b.texto}
                  apagada={b.apagada}
                  arquivos={b.arquivos}
                  pastas={b.pastas}
                  achou={achados.em.get(b.chave)}
                />
              );
            }
            if (b.tipo !== "alice")
              return (
                <BlocoErro
                  key={b.chave}
                  mensagem={b.mensagem}
                  arquivo={b.arquivo}
                  tentar={b.tentar ? tentarDeNovo : undefined}
                />
              );
            const sugestoes = ultimaDele === undefined ? undefined : sugestoesPorMensagem.get(ultimaDele);
            const doCartao = b.cursor ? [] : cartoesDe(ultimaDele);
            const alice = (
              <BlocoAlice
                key={b.chave}
                bloco={b}
                esquecidos={esquecidos}
                esquecer={perguntarEsquecer}
                abaixo={b.cursor ? undefined : abaixoDa(ultimaDele, b.cartoes)}
                tentar={b.parada ? tentarDeNovo : undefined}
                trocarArquivo={trocarArquivo}
                conversa={daConversa}
                achou={achados.em.get(b.chave)}
                perguntas={perguntas}
                // as perguntas dela só valem na última resposta
                ultima={b === blocos[blocos.length - 1]}
              />
            );
            if ((!sugestoes?.length || b.cursor) && !doCartao.length) return alice;
            return (
              <Fragment key={b.chave}>
                {alice}
                {!b.cursor &&
                  sugestoes?.map((s) => (
                    <SugestaoDeMover key={s.id} s={s} api={api} anunciar={anunciar} aoMudar={recarregarFrentes} />
                  ))}
                {doCartao}
              </Fragment>
            );
          })}
          {noFimDoFio.map((c) => (
            <OQueEuEntendi
              key={c.id}
              api={api}
              cartao={c}
              aoMudar={mudarCartao}
              aoTrazer={trazer}
              anunciar={anunciar}
            />
          ))}
        </div>
      </div>
      <div className="compositor-area">
        <form
          ref={form}
          className={caixa.resumo ? "compositor aq" : "compositor"}
          onSubmit={(e) => {
            e.preventDefault();
            const t = ta.current?.value.trim() ?? "";
            if ((!t && !caixa.temAnexo) || caixa.presa || envio.current || !ta.current) return;
            ta.current.value = "";
            ajustar();
            enviarMensagem(t, false, caixa.temAnexo ? caixa.levar() : undefined);
          }}
        >
          {caixa.resumo && <AnexosNaCaixa caixa={caixa} />}
          {caixa.resumo && <Clipe caixa={caixa} desligado={enviando} />}
          <textarea
            ref={ta}
            id="msg"
            rows={1}
            placeholder="Escreva para a Alice"
            aria-label="Mensagem para a Alice"
            disabled={enviando}
            onInput={ajustar}
            onPaste={caixa.colou}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                form.current?.requestSubmit();
              }
            }}
          />
          {enviando ? (
            <button className="btn sec btn-parar" type="button" onClick={parar}>
              <span className="quadrado" aria-hidden="true" />
              Parar
            </button>
          ) : (
            <button className="btn" type="submit" disabled={caixa.presa || undefined}>
              Enviar
            </button>
          )}
        </form>
        <p className="dica">
          {caixa.resumo?.primeiro && caixa.quadro.itens.length > 0
            ? FRASE_PRIMEIRA_VEZ
            : ativas.length > 0
              ? "Peça “deixa uma demanda em…” para ela trabalhar sozinha numa frente. Cada trecho vai para a frente certa; você troca quando quiser."
              : caixa.resumo
                ? DICA_ARQUIVOS
                : "Enter envia, Shift+Enter quebra a linha. Tudo que você escreve fica guardado; senhas e chaves vão no cofre."}
        </p>
      </div>
      {caixa.soltando && <Soltar />}
      {paraEsquecer && (
        <EsquecerUma api={api} l={paraEsquecer} esquecer={esquecer} aoFechar={() => setParaEsquecer(null)} />
      )}
    </Achando.Provider>
  );
}

const BlocoFelipe = memo(function BlocoFelipe({
  texto,
  apagada,
  arquivos,
  pastas,
  achou,
}: { texto: string; apagada?: boolean; achou?: Marcacao } & AnexosDaMensagem) {
  if (!apagada && texto && temForma(texto))
    return (
      <div className="msg-felipe vs-dele">
        {(!!arquivos?.length || !!pastas?.length) && <ArquivosDele arquivos={arquivos} pastas={pastas} />}
        <TextoDele texto={texto} achou={achou} />
      </div>
    );
  const frase = <p>{achou ? <SoFrase texto={texto} achou={achou} /> : texto}</p>;
  if (!arquivos?.length && !pastas?.length) return <div className="msg-felipe">{apagada ? <Apagada /> : frase}</div>;
  return (
    <div className="msg-felipe aq">
      <ArquivosDele arquivos={arquivos} pastas={pastas} />
      {apagada ? <Apagada /> : texto && frase}
    </div>
  );
});

const temAnexos = (b: Bloco) =>
  b.tipo !== "erro" && !!(b.arquivos?.length || b.pastas?.length || b.leituras?.length || b.fotos?.length);

type DaConversa = {
  versoes: (b: BlocoDesenho, chave: number) => BlocoDesenho[];
  escrever: (t: string) => void;
  dizer: (t: string) => void;
};

const BlocoAlice = memo(function BlocoAlice({
  bloco,
  esquecidos,
  esquecer,
  abaixo,
  tentar,
  trocarArquivo,
  perguntas,
  ultima,
  conversa,
  achou,
}: {
  bloco: Extract<Bloco, { tipo: "alice" }>;
  esquecidos: ReadonlySet<string>;
  esquecer: (l: Lembranca, aoFalhar: (msg: string) => void) => void;
  /** frentes: marca do trecho e cartão de demanda, sob o texto (só existe quando há frentes) */
  abaixo?: React.ReactNode;
  /** resposta parada: "Tentar de novo" */
  tentar?: () => void;
  trocarArquivo: (a: Arquivo) => void;
  perguntas: AcoesDasPerguntas;
  ultima: boolean;
  conversa: DaConversa;
  /** o que a busca achou nesta resposta */
  achou?: Marcacao;
}) {
  const { texto, lembrancas, cursor, etapa, trilha, demorando, parada, arquivos, leituras, montando, fotos } = bloco;
  // Como no antigo: as notas aparecem se havia lembranças e o texto tem marca.
  const comNotas = !!lembrancas?.length && temMarca(texto);
  const { formas, frase } = useMemo(() => {
    const lidos = ler(texto, cursor);
    const bs = achou ? marcarBlocos(lidos, achou) : lidos;
    // o começo de uma tabela fica guardado enquanto não se sabe o que é: aí a frase não é tudo o que chegou
    const so = ehSoFrase(lidos) && mesmoTexto(lidos, texto);
    return { formas: so ? null : bs, frase: so && achou && bs[0]?.t === "p" ? bs[0].c : null };
  }, [texto, cursor, achou]);
  const { chave: k, em } = bloco;
  const mensagem = useMemo<DaMensagem>(
    () => ({
      em,
      chegando: cursor,
      parada,
      lembrancas,
      temLink: /https?:\/\//.test(texto),
      versoes: (b) => conversa.versoes(b, k),
      escrever: conversa.escrever,
      // desenhar de novo só vale enquanto ela não está respondendo
      dizer: conversa.dizer,
    }),
    [em, cursor, parada, lembrancas, texto, conversa, k],
  );
  const paragrafo = formas ? (
    <MensagemVisual.Provider value={mensagem}>
      <Resposta bs={formas} texto={texto} cursor={cursor} copiavel />
    </MensagemVisual.Provider>
  ) : (
    <p className="alice-texto">
      {frase ? (
        <Fios c={frase} />
      ) : (
        pedacos(texto).map((p, i) =>
          p.marcado ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
            <span key={i} className="mem">
              {p.texto}
            </span>
          ) : (
            p.texto
          ),
        )
      )}
      {cursor && <span className="cursor" aria-hidden="true" />}
    </p>
  );
  const [perto, setPerto] = useState(false);
  const faltou = parada && !montando?.length ? oQueFaltou(formas) : null;
  const viva = !!etapa && !texto;
  const fez = !!arquivos?.length || (!!montando?.length && !parada);
  const todas = (!cursor && bloco.perguntas) || [];
  const perguntou = ultima ? todas.filter((p): p is PerguntaAlice => !eCartaoGuardado(p) && !eCartaoMexer(p)) : [];
  const guardados = todas.filter(eCartaoGuardado);
  const mexidos = todas.filter(eCartaoMexer);
  const extras =
    viva ||
    !!trilha?.length ||
    !!parada ||
    fez ||
    !!fotos?.length ||
    !!leituras?.length ||
    perguntou.length > 0 ||
    guardados.length > 0 ||
    mexidos.length > 0;
  const corpo = viva ? (
    <div className="etapa-viva">
      <p role="status">
        <Onda />
        <span>{etapa}</span>
      </p>
      {demorando && <p className="demora">Está demorando mais que o normal. Ela continua trabalhando.</p>}
    </div>
  ) : (
    paragrafo
  );
  const coluna = extras ? (
    <div className={fez || leituras?.length ? "alice-col com-arquivo" : "alice-col"}>
      {!!trilha?.length && <Trilha itens={trilha} />}
      {!viva &&
        leituras?.map((l) => <LeituraDaPasta key={l.id} l={l} tentar={() => ultima && tentarPasta(l, perguntas)} />)}
      {corpo}
      {fez && <ArquivosDela arquivos={arquivos ?? []} montando={cursor ? montando : []} aoTrocar={trocarArquivo} />}
      {!cursor && fotos?.map((f) => <LinhaDaFoto key={f.id} f={f} />)}
      {perguntou.map((p) => (
        <PerguntaDela key={p.id} p={p} acoes={perguntas} />
      ))}
      {guardados.length > 0 && (
        <CartoesDoGuardado cartoes={guardados} ultima={ultima} recarregar={perguntas.sincronizar} />
      )}
      {mexidos.length > 0 && <CartoesDoMexer cartoes={mexidos} ultima={ultima} conversa={conversa} />}
      {parada && (
        <div className="parada">
          <span>
            {montando?.length
              ? fraseParouMontando(montando[0].tipo)
              : faltou
                ? `Você parou antes de ${faltou}.`
                : "Você parou a resposta aqui."}
          </span>
          {tentar && (
            <button className="btn sec" type="button" onClick={tentar}>
              Tentar de novo
            </button>
          )}
        </div>
      )}
      {abaixo}
    </div>
  ) : null;
  return (
    <div className="alice" onPointerEnter={cursor || formas || !texto ? undefined : () => setPerto(true)}>
      {coluna ??
        (abaixo ? (
          <div className="rv-coluna">
            {paragrafo}
            {abaixo}
          </div>
        ) : (
          paragrafo
        ))}
      {perto && !formas && !cursor && <CopiarResposta texto={texto} />}
      <div className="notas" hidden={!comNotas}>
        {lembrancas
          ?.slice(0, 4)
          .filter((l) => !esquecidos.has(l.episodio_id))
          .map((l) => (
            <Nota key={l.episodio_id} lembranca={l} esquecer={esquecer} />
          ))}
      </div>
    </div>
  );
});

const tentarPasta = (l: LeituraPasta, p?: AcoesDasPerguntas) => p?.dizer(`Tente ler a pasta ${l.pasta.nome} de novo.`);

/** O que ela usou para responder, no passado, discreto sobre o texto. */
function Trilha({ itens }: { itens: string[] }) {
  return (
    <div className="trilha">
      {itens.map((t) => (
        <p key={t}>
          <IconeDaTrilha t={t} />
          <span>{t}</span>
        </p>
      ))}
    </div>
  );
}

function IconeDaTrilha({ t }: { t: string }) {
  const n = iconeDaTrilha(t);
  if (n === "cal") return <Calendario tamanho={15} />;
  return n === "check" ? <Ferramenta /> : <Ic n={n === "folha" ? "arquivo" : n} t={15} e="2" />;
}

function Ferramenta() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/** Carrega resposta.css uma vez (o app.css aprovado não muda). */
function useEstiloResposta() {
  useEffect(() => {
    if (document.querySelector('link[data-estilo="resposta"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "resposta.css";
    l.dataset.estilo = "resposta";
    document.head.append(l);
  }, []);
}

function menosMovimento(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Esta Alice tem a lista do que ela sabe? Sem ela, não há onde corrigir, e a nota fica como sempre foi. */
export const ComSabe = createContext(true);

function Nota({
  lembranca: l,
  esquecer,
}: {
  lembranca: Lembranca;
  esquecer: (l: Lembranca, aoFalhar: (msg: string) => void) => void;
}) {
  const [aberta, setAberta] = useState(false);
  const [falhas, setFalhas] = useState<string[]>([]);
  const comSabe = useContext(ComSabe);
  const frase = lembrancaLimpa(l.texto);
  const aoEsquecer = () => esquecer(l, (m) => setFalhas((f) => [...f, m]));
  if (l.origem) return <NotaDoArquivo l={l} o={l.origem} falhas={falhas} esquecer={aoEsquecer} />;
  return (
    <section className="nota" data-ep={l.episodio_id}>
      <div className="quando">{`Você contou em ${dia(l.ocorreu_em)}`}</div>
      <p className="resumo">{resumir(frase)}</p>
      {aberta ? (
        <NotaAberta l={l} aoFechar={() => setAberta(false)} aoEsquecer={aoEsquecer} />
      ) : !comSabe ? (
        <div>
          <button className="link-btn" type="button" aria-expanded="false" onClick={() => setAberta(true)}>
            Ver o que você disse
          </button>
        </div>
      ) : (
        <AcoesDaNota
          l={l}
          abrir={resumir(frase) === frase ? undefined : () => setAberta(true)}
          aoEsquecer={aoEsquecer}
        />
      )}
      {falhas.map((m, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: avisos só crescem
        <p key={i} className="msg-form ruim" role="alert">
          {`Não consegui abrir: ${m}`}
        </p>
      ))}
    </section>
  );
}

function AcoesDaNota({ l, abrir, aoEsquecer }: { l: Lembranca; abrir?: () => void; aoEsquecer: () => void }) {
  useEstiloSabe();
  return (
    <div className="sb-nota-acoes">
      {abrir && (
        <button className="lb-link menor" type="button" aria-expanded="false" onClick={abrir}>
          Ver o que você disse
        </button>
      )}
      <a className="lb-link menor" href={hashDeCorrigir(l.episodio_id)}>
        Corrigir
      </a>
      <button className="lb-link menor" type="button" onClick={aoEsquecer}>
        Esquecer
      </button>
    </div>
  );
}

/** A lembrança que ela tirou de um arquivo ou de uma pasta: diz de qual, mostra o trecho e abre na página certa. */
function NotaDoArquivo({
  l,
  o,
  falhas,
  esquecer,
}: {
  l: Lembranca;
  o: OrigemLembranca;
  falhas: string[];
  esquecer: () => void;
}) {
  useEstiloArquivos();
  const { abrir } = useArquivos();
  const [aberta, setAberta] = useState(false);
  const n = notaDaOrigem(o, new Date());
  const existe = o.tipo === "arquivo" && o.arquivo.estado === "pronto" && !o.arquivo.sumiu;
  return (
    <section className="nota" data-ep={l.episodio_id}>
      <div className="quando">{n.quando}</div>
      <p className="resumo">{resumir(lembrancaLimpa(l.texto))}</p>
      {(o.tipo === "arquivo" || o.lidos.length > 0) && (
        <button className="link-btn" type="button" aria-expanded={aberta} onClick={() => setAberta((x) => !x)}>
          {aberta ? "Fechar" : n.ver}
        </button>
      )}
      {o.tipo === "arquivo" ? (
        aberta && (
          <div className="aq-nota">
            {n.citacao && <p>{n.citacao}</p>}
            {!existe && <p>Este arquivo não está mais na conversa.</p>}
            <span>
              {existe && (
                <button
                  type="button"
                  className="aq-link"
                  onClick={() => abrir({ arquivo: o.arquivo.id, pagina: o.pagina })}
                >
                  Abrir o arquivo
                </button>
              )}
              <button type="button" className="aq-link perigo" onClick={esquecer}>
                Esquecer isto
              </button>
            </span>
          </div>
        )
      ) : (
        <>
          {aberta && (
            <ul className="aq-nota-lista">
              {o.lidos.map((f) => (
                <li key={f}>
                  <button type="button" className="aq-link" onClick={() => abrir({ pasta: o.pasta.id, nome: f })}>
                    {soNome(f)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="aq-link perigo aq-nota-esquecer" onClick={esquecer}>
            Esquecer isto
          </button>
        </>
      )}
      {falhas.map((m, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: avisos só crescem
        <p key={i} className="msg-form ruim" role="alert">
          {`Não consegui abrir: ${m}`}
        </p>
      ))}
    </section>
  );
}

/** À parte para o CSS de "O que a Alice sabe" só carregar quando uma nota abre. */
function NotaAberta({ l, aoFechar, aoEsquecer }: { l: Lembranca; aoFechar: () => void; aoEsquecer: () => void }) {
  useEstiloSabe();
  return (
    <>
      <div className="sb-nota-acoes">
        <button className="lb-link menor" type="button" aria-expanded="true" onClick={aoFechar}>
          Fechar
        </button>
        <a className="lb-link menor" href={hashDeCorrigir(l.episodio_id)}>
          Corrigir
        </a>
        <button className="lb-link menor perigo" type="button" onClick={aoEsquecer}>
          Esquecer
        </button>
      </div>
      <p className="sb-nota-frase">{`"${textoSabe(l.texto)}"`}</p>
      <p className="sb-nota-tudo">
        <a className="lb-link menor" href="#/sabe">
          Ver tudo o que a Alice sabe
        </a>
      </p>
    </>
  );
}

function Apagada() {
  useEstiloSabe();
  return <p className="sb-apagada">Você apagou esta mensagem</p>;
}

const BlocoErro = memo(function BlocoErro({
  mensagem,
  arquivo,
  tentar,
}: {
  mensagem: string;
  arquivo?: string;
  tentar?: () => void;
}) {
  const e = classificarErro(mensagem);
  if (arquivo)
    return (
      <div className="aq-alerta" role="alert">
        <p>
          <Ic n="alert" t={20} e="2" />
          <span>
            <strong>{`Não consegui ler ${arquivo} agora.`}</strong> O arquivo está guardado aqui, é só tentar de novo.
          </span>
        </p>
        {tentar && (
          <span>
            <button className="lb-btn" type="button" onClick={tentar}>
              Tentar de novo
            </button>
          </span>
        )}
      </div>
    );
  return (
    <div className="erro" role="alert">
      <p>
        {e.tipo === "sem-claude" ? (
          <>
            <strong>Não encontrei o Claude neste computador. </strong>
            {"Abra o terminal, rode "}
            <code>claude</code>
            {" e entre na sua conta. Depois volte e tente de novo."}
          </>
        ) : e.tipo === "limite" ? (
          <>
            <strong>A Alice não conseguiu responder. </strong>
            {"O limite do seu plano do Claude acabou por agora. Sua mensagem ficou guardada, então nada se perde."}
          </>
        ) : (
          <>
            <strong>A Alice não conseguiu responder. </strong>
            {`Sua mensagem ficou guardada. ${e.detalhe ? `Detalhe: ${e.detalhe}` : ""}`}
          </>
        )}
      </p>
      {tentar && (
        <div className="acao-erro">
          <button className="btn" type="button" onClick={tentar}>
            Tentar de novo
          </button>
        </div>
      )}
    </div>
  );
});

/** A única pergunta do primeiro dia (quadro "Primeira conversa"): os atalhos só preenchem a caixa de texto. */
const COMECOS = ["Organizar minha semana", "Não esquecer contas e datas", "Responder mensagens com calma"];
function PerguntaDoPrimeiroDia({ nome, escolher }: { nome: string; escolher: (t: string) => void }) {
  useEstiloPrimeirosPassos();
  return (
    <div className="pp-pergunta">
      <p className="pp-fala">{nome ? `Oi, ${nome}. Que bom ter você por aqui.` : "Oi. Que bom ter você por aqui."}</p>
      <p className="pp-fala">
        O que você me contar fica guardado neste computador, e eu uso depois para lembrar, organizar e responder por
        você. Por onde você quer começar?
      </p>
      <div className="pp-comecos">
        {COMECOS.map((c) => (
          <button key={c} type="button" onClick={() => escolher(c)}>
            {c}
          </button>
        ))}
      </div>
      <p className="pp-nota">
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 11v5M12 8v.5" />
        </svg>
        <span>Não precisa me contar tudo agora. Se você ligar o WhatsApp ou a Agenda, eu aprendo o resto lendo.</span>
      </p>
    </div>
  );
}
