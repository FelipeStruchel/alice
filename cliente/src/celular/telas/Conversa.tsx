import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BarraSabe } from "../../comum/useSabe";
import { type Achados, acharNaConversa, type Marcacao, NADA_ACHADO } from "../../nucleo/achar";
import { RespostaAoVivo, ROTULO_INICIAL } from "../../nucleo/aoVivo";
import {
  type AnexosDaMensagem,
  type Arquivo,
  anexosNovos,
  type FilaDeAnexos,
  fraseParouMontando,
  notaDaOrigem,
  type OrigemLembranca,
  soNome,
  type TipoArquivo,
} from "../../nucleo/arquivos";
import type { CartaoEntendi } from "../../nucleo/entendi";
import { classificarErro } from "../../nucleo/erros";
import { dia, resumir } from "../../nucleo/formatos";
import { casarDele, comecoDaConversa, eCartaoGuardado } from "../../nucleo/guardados";
import { type CartaoAlice, DESFAZER_MS } from "../../nucleo/lembretes";
import { temMarca } from "../../nucleo/marcado";
import { eCartaoMexer } from "../../nucleo/mexer";
import type { Passos } from "../../nucleo/primeirosPassos";
import { comApagadas, ESQUECI_MS, fraseDeEsquecidas, type LembrancaSabe, lembrancaLimpa } from "../../nucleo/sabe";
import type { EventoResposta, Lembranca, Mensagem } from "../../nucleo/tipos";
import { ler, oQueFaltou, versoesDoDesenho } from "../../nucleo/visual";
import { useCaixaDeArquivos } from "../arquivos/Caixa";
import {
  type AcoesDasPerguntas,
  ArquivosDela,
  ArquivosDele,
  EnviandoDele,
  LeituraDaPasta,
  PerguntaDela,
} from "../arquivos/Cartoes";
import { useAcoesDoArquivo, useAoMudarArquivos, useArquivos } from "../arquivos/contexto";
import { EtapaViva, Trilha, useMenosMovimento } from "../componentes/AoVivo";
import { AvisoDoPc } from "../componentes/AvisoDoPc";
import { Btn } from "../componentes/aprov";
import { Botao, T } from "../componentes/base";
import { CartaoDaAlice, QuerAvisoAqui } from "../componentes/CartaoDaAlice";
import { Compositor } from "../componentes/Compositor";
import { OQueEuEntendiCelular } from "../componentes/OQueEuEntendi";
import { type AbrirConversa, BarraDoSabe, FolhaDaLembranca, type ModoFolha, TireiASenha } from "../componentes/sabe";
import { Tela } from "../componentes/Tela";
import { useConexao } from "../conexao";
import { BarraDasConversas, useDasConversas } from "../conversas/contexto";
import { guardarConversa, lerConversa } from "../conversas/guarda";
import { Alto, FaixaDeAchar } from "../conversas/NaConversa";
import { CartoesDoGuardado, type Ir as IrGuardado } from "../guardados/Cartoes";
import { useLembretes } from "../lembretes";
import { CartoesDoMexer } from "../mexer/Cartoes";
import { useMexerCel } from "../mexer/contexto";
import { FaixaDoInteiro } from "../mexer/Painel";
import { cor, fonte } from "../tema";
import { Achando, type BlocoDesenho, type DaMensagem, MensagemVisual } from "../visual/contexto";
import { SegurarResposta } from "../visual/SegurarResposta";
import { Resposta } from "../visual/Texto";
import { LinhaDaFotoFeita, SoFrase, TextoDele, temForma } from "../visual/TextoDele";

type Bloco =
  | ({
      tipo: "felipe";
      chave: number;
      mid?: number;
      texto: string;
      apagada?: boolean;
      /** os arquivos ainda estão subindo para o PC */
      fila?: FilaDeAnexos;
    } & AnexosDaMensagem)
  | ({
      tipo: "alice";
      chave: number;
      mid?: number;
      /** quando ela respondeu */
      em?: string;
      texto: string;
      lembrancas: Lembranca[];
      cursor: boolean;
      etapa?: string | null;
      trilha?: string[];
      demorando?: boolean;
      parada?: boolean;
      cartoes?: CartaoAlice[];
      /** arquivos que ela começou a fazer nesta resposta */
      montando?: { nome: string; tipo: TipoArquivo }[];
    } & AnexosDaMensagem)
  /** arquivo: o que ela não conseguiu ler */
  | { tipo: "erro"; chave: number; mensagem: string; arquivo?: string };

const temAnexos = (b: Bloco) =>
  b.tipo !== "erro" && !!(b.arquivos?.length || b.pastas?.length || b.leituras?.length || b.fotos?.length);
/** Os arquivos que vieram da conversa nova, e a conversa em que já estão subindo. */
export type ArquivosDaPrimeira = { fila: FilaDeAnexos; conversa: () => Promise<string> };

let n = 1;

const doHistorico = (m: Mensagem): Bloco =>
  m.papel === "felipe"
    ? {
        tipo: "felipe",
        chave: n++,
        mid: m.id,
        texto: m.texto,
        apagada: m.apagada,
        arquivos: m.arquivos,
        pastas: m.pastas,
      }
    : {
        tipo: "alice",
        chave: n++,
        mid: m.id,
        em: m.em,
        texto: m.texto,
        lembrancas: m.lembrancas ?? [],
        cursor: false,
        trilha: m.trilha ?? [],
        cartoes: m.cartoes,
        arquivos: m.arquivos,
        leituras: m.leituras,
        perguntas: m.perguntas,
        fotos: m.fotos,
      };

type Props = {
  id: string | null;
  titulo?: string;
  primeira?: string;
  arquivos?: ArquivosDaPrimeira;
  /** quem veio de "Abrir a conversa": ela abre nesta mensagem, e não no fim */
  mensagem?: number;
  /** quem veio da busca: as palavras que ele procurou */
  achar?: string;
  voltar: () => void;
  abrirFrente: (id: string) => void;
  aoCriar: (id: string) => void;
  irPara?: (p: keyof Passos) => void;
  verAvisos: (lembrete?: string) => void;
  verAprovacoes: () => void;
  abrirConversa: AbrirConversa;
  abrirCofre: () => void;
  abrirItem: (id: string) => void;
  abrirDado: (id: string) => void;
};

export function Conversa({
  id,
  titulo: tituloInicial,
  primeira,
  arquivos,
  mensagem,
  achar: procurou,
  voltar,
  abrirFrente,
  aoCriar,
  irPara,
  verAvisos,
  verAprovacoes,
  abrirConversa,
  abrirCofre,
  abrirItem,
  abrirDado,
}: Props) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado, canal } = conexao;
  const [blocos, setBlocos] = useState<Bloco[]>([]);
  const [titulo, setTitulo] = useState(tituloInicial ?? "Conversa nova");
  const [enviando, setEnviando] = useState(false);
  const [esquecidos, setEsquecidos] = useState<ReadonlySet<string>>(new Set());
  /** a nota corrigida aqui mostra logo a versão nova */
  const [corrigidas, setCorrigidas] = useState<Record<string, Lembranca>>({});
  const [folha, setFolha] = useState<{ nota: string; l: LembrancaSabe; modo: ModoFolha } | null>(null);
  const [barra, setBarra] = useState<BarraSabe | null>(null);
  const [tirouSenha, setTirouSenha] = useState<string | null>(null);
  const relogio = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(relogio.current), []);
  const alvo = useRef(mensagem);
  const cid = useRef(id);
  const criando = useRef<Promise<string> | null>(null);
  /** O id desta conversa; cria uma se ele puser um arquivo antes da primeira mensagem. */
  const garantirConversa = useCallback(() => {
    if (cid.current) return Promise.resolve(cid.current);
    criando.current ??= (arquivos ? arquivos.conversa() : api.novaConversa().then((c) => c.id)).then(
      (novo) => {
        cid.current = novo;
        return novo;
      },
      (e) => {
        criando.current = null;
        throw e;
      },
    );
    return criando.current;
  }, [api, arquivos]);
  const caixa = useCaixaDeArquivos(garantirConversa);
  const { devolver } = caixa;
  const [voltou, setVoltou] = useState<{ texto: string }>();
  const rolagem = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const baixo = useSafeAreaInsets().bottom;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;
  const menosMovimento = useMenosMovimento();
  // O que eu entendi (D2): os cartões desta conversa, depois da resposta à mensagem que começou a leitura.
  const [cartoes, setCartoes] = useState<CartaoEntendi[]>([]);
  const lerCartoes = useCallback(() => {
    const conversa = cid.current;
    if (!conversa) return;
    api.cartoesEntendi(conversa).then(
      (r) => cid.current === conversa && setCartoes(r),
      () => {},
    );
  }, [api]);
  useEffect(() => {
    const lendo = cartoes.some((c) => c.fase === "lendo");
    const nada = cartoes.some((c) => c.fase === "nada");
    if (!lendo && !nada) return;
    const t = setTimeout(lerCartoes, lendo ? 3000 : 15000);
    return () => clearTimeout(t);
  }, [cartoes, lerCartoes]);
  const lembretes = useLembretes();
  /** o bloco do lembrete criado agora, para perguntar embaixo dele se este celular avisa também */
  const [perguntarEm, setPerguntarEm] = useState<number | null>(null);

  const { lista, sabe, recarregar, estaEm } = useDasConversas();
  const daLista = lista?.find((c) => c.id === (id ?? cid.current));
  useEffect(() => {
    if (id) estaEm(id);
  }, [id, estaEm]);
  useEffect(() => () => estaEm(null), [estaEm]);
  const sabeRef = useRef(sabe);
  sabeRef.current = sabe;
  /** A cópia deste celular, para ler com o PC desligado. */
  const guardar = useCallback((conversa: string, ms: Mensagem[]) => {
    void guardarConversa(conversa, sabeRef.current ? ms.filter((m) => m.apagada).length : undefined, ms);
  }, []);

  // Com o PC desligado, o que ele escreve numa conversa que já existe fica anotado aqui e vai quando ele ligar.
  const { falas, anotar, desanotar, pegar, antes } = useMexerCel();
  const anotadas = falas.filter((f) => f.conversa === cid.current);

  // Só carrega o histórico de uma conversa que já existia ao abrir a tela. Quando a conversa nova ganha id
  // no primeiro envio, o histórico já está na tela (recarregar aqui duplicaria a mensagem).
  const idInicial = useRef(id).current;
  /** de onde veio o que está na tela; `falta`: sem o PC, e ela não está guardada aqui */
  const [veioDe, setVeioDe] = useState<"pc" | "copia" | "falta" | null>(null);
  const doPc = veioDe === "pc";
  useEffect(() => {
    if (!idInicial || doPc) return;
    let vivo = true;
    const por = (ms: Mensagem[], de: "pc" | "copia") => {
      setBlocos(ms.map(doHistorico));
      setVeioDe(de);
      if (!tituloInicial && ms[0]) setTitulo(comecoDaConversa(ms[0].texto));
    };
    const daCopia = async (erro?: Error) => {
      const ms = await lerConversa(idInicial);
      if (!vivo) return;
      if (ms) por(ms, "copia");
      else if (erro) setBlocos([{ tipo: "erro", chave: n++, mensagem: erro.message }]);
      else setVeioDe("falta");
    };
    if (pcLigado)
      api.mensagens(idInicial).then(
        (ms) => {
          if (!vivo) return;
          por(ms, "pc");
          guardar(idInicial, ms);
          lerCartoes();
        },
        (e) => {
          if (vivo) void daCopia(e as Error);
        },
      );
    else void daCopia();
    return () => {
      vivo = false;
    };
  }, [api, idInicial, tituloInicial, lerCartoes, pcLigado, doPc, guardar]);

  // ---- procurar nesta conversa: a faixa abre pelos três pontos, ou já aberta por quem veio da busca
  const [achar, setAchar] = useState<{ q: string; atual: number; daBusca: boolean } | null>(() =>
    procurou ? { q: procurou, atual: 0, daBusca: true } : null,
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
  const procurarNela = useCallback(() => setAchar((a) => a ?? { q: "", atual: 0, daBusca: false }), []);
  // quem veio da busca começa no trecho que ela mostrou
  const comecou = useRef(false);
  useEffect(() => {
    if (comecou.current || !procurou || !blocos.length) return;
    comecou.current = true;
    const b = blocos.find((x) => x.tipo !== "erro" && x.mid === mensagem);
    const trecho = b && achados.em.get(b.chave);
    if (trecho) setAchar((a) => a && { ...a, atual: trecho.inicio });
  }, [procurou, mensagem, blocos, achados]);

  /** onde cada bloco ficou na conversa, e até onde rolar quando ele aparecer */
  const lugares = useRef(new Map<number, { y: number; altura: number }>()).current;
  const tela = useRef(0);
  const irAte = useRef<{ chave: number; parte: number; ate: number } | null>(null);
  const rolarAteOTrecho = useCallback(() => {
    const p = irAte.current;
    const onde = p && lugares.get(p.chave);
    if (!p || !onde || Date.now() > p.ate) return;
    const y = onde.y + onde.altura * p.parte - tela.current / 3;
    rolagem.current?.scrollTo({ y: Math.max(0, y), animated: false });
  }, [lugares]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: palavras novas também levam ao trecho
  useEffect(() => {
    if (atual < 0) return;
    for (const [chave, m] of achados.em) {
      if (atual < m.inicio || atual >= m.inicio + m.quantos) continue;
      // uma mensagem que abre por causa do trecho ainda muda de tamanho: vale por um instante
      irAte.current = { chave, parte: m.altura[atual - m.inicio], ate: Date.now() + 1000 };
      rolarAteOTrecho();
    }
  }, [atual, procurada, blocos.length, rolarAteOTrecho]);

  // Um arquivo mudou ou foi apagado, aqui ou no PC: a conversa busca como ele está agora.
  // A lista desce sozinha quando chega mensagem e enquanto a resposta cresce, se ele estiver no fim. Abrir um código
  // longo ou salvar um gráfico lá em cima também muda a altura, e aí ela fica onde está.
  const noFim = useRef(true);
  const descerAte = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: cada mensagem nova desce a lista
  useLayoutEffect(() => {
    noFim.current = true;
    descerAte.current = Date.now() + 1500;
  }, [blocos.length]);
  const blocosRef = useRef(blocos);
  blocosRef.current = blocos;
  const enviandoRef = useRef(enviando);
  enviandoRef.current = enviando;
  useAoMudarArquivos(() => {
    if (!cid.current || enviandoRef.current || !blocosRef.current.some(temAnexos)) return;
    api.mensagens(cid.current).then(
      (ms) => setBlocos((bs) => bs.map((b) => (b.tipo === "erro" ? b : anexosNovos(b, ms)))),
      () => {},
    );
  });

  const nasceu = useRef(id !== null);
  /** o envio dos arquivos em curso: Parar traz tudo de volta para a caixa */
  const subindo = useRef<(() => void) | null>(null);
  const enviar = useCallback(
    async (texto: string, reenviar = false, fila?: FilaDeAnexos) => {
      if (enviando) return;
      alvo.current = undefined;
      setAchar(null);
      setEnviando(true);
      try {
        let anexos: ReturnType<FilaDeAnexos["levar"]> | undefined;
        if (fila) {
          const eu = n++;
          setBlocos((bs) => [...bs, { tipo: "felipe", chave: eu, texto, fila }]);
          const foi = await subirTudo(fila, (parar) => {
            subindo.current = parar;
          });
          subindo.current = null;
          setBlocos((bs) => bs.filter((b) => b.chave !== eu));
          if (!foi) {
            devolver(fila);
            setVoltou({ texto });
            return;
          }
          anexos = fila.levar();
        }
        await antes();
        await garantirConversa();
        if (!nasceu.current) {
          nasceu.current = true;
          aoCriar(cid.current as string);
          setTitulo((texto || anexos?.arquivos[0]?.nome.replace(/\.[^.]+$/, "") || "").slice(0, 60));
        }
        const conversa = cid.current as string;
        const k = n++;
        setBlocos((bs) => [
          ...(reenviar ? bs.slice(0, -1) : bs),
          ...(reenviar ? [] : [{ tipo: "felipe" as const, chave: n++, texto, arquivos: anexos?.arquivos }]),
          { tipo: "alice", chave: k, texto: "", lembrancas: [], cursor: true, etapa: ROTULO_INICIAL },
        ]);
        let erro: string | null = null;
        let semLer: string | undefined;
        let parou = false;
        const muda = (f: (b: Extract<Bloco, { tipo: "alice" }>) => Partial<Bloco>) =>
          setBlocos((bs) => bs.map((b) => (b.chave === k && b.tipo === "alice" ? ({ ...b, ...f(b) } as Bloco) : b)));
        // Linha viva, etapas e texto suave: um quadro por frame enquanto algo muda (ver nucleo/aoVivo).
        const ao = new RespostaAoVivo(Date.now(), !menosMovimento);
        let desenhado = "";
        let quadro = 0;
        const desenhar = () => {
          const q = ao.quadro(Date.now());
          const marca = `${q.etapa}|${q.texto.length}|${q.trilha.length}|${q.demorando}`;
          if (marca !== desenhado) {
            desenhado = marca;
            muda(() => ({ texto: q.texto, etapa: q.etapa, trilha: q.trilha, demorando: q.demorando }));
          }
          quadro = ao.emMovimento ? requestAnimationFrame(desenhar) : 0;
        };
        quadro = requestAnimationFrame(desenhar);
        AccessibilityInfo.announceForAccessibility("A Alice está pensando.");
        try {
          const fluxo: AsyncIterable<EventoResposta> = reenviar
            ? api.reenviar(conversa)
            : api.responder(conversa, texto, anexos && { arquivos: anexos.arquivos.map((a) => a.id) });
          for await (const ev of fluxo) {
            if (ev.tipo === "lembrancas") muda(() => ({ lembrancas: ev.itens }));
            else if (ev.tipo === "cartoes") muda(() => ({ cartoes: ev.itens }));
            else if (ev.tipo === "arquivos") muda((b) => ({ ...ev.anexos, mid: ev.mensagem_id ?? b.mid }));
            else if (ev.tipo === "montando")
              muda((b) => ({ montando: [...(b.montando ?? []), { nome: ev.nome, tipo: ev.arquivo }] }));
            else if (ev.tipo === "erro") {
              erro = ev.mensagem;
              semLer = ev.arquivo;
            }
            if (ev.tipo === "parada") parou = true;
            const frase = ao.evento(ev, Date.now());
            if (frase) AccessibilityInfo.announceForAccessibility(frase);
          }
        } catch (e) {
          erro = erro || (e as Error).message;
        }
        ao.evento({ tipo: "fim" }, Date.now());
        cancelAnimationFrame(quadro);
        const final = ao.completo;
        const trilha = [...ao.trilha];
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
          if (erro !== null && !parou) {
            if (!final) r = r.filter((b) => b.chave !== k);
            r = [...r, { tipo: "erro", chave: n++, mensagem: erro, arquivo: semLer }];
          }
          return r;
        });
        AccessibilityInfo.announceForAccessibility(parou ? "Você parou a resposta." : "Resposta pronta.");
        lerCartoes();
        // a lista muda de ordem e de nome, e a cópia deste celular acompanha
        recarregar()
          .then(() => api.mensagens(conversa))
          .then(
            (ms) => {
              guardar(conversa, ms);
              setBlocos((bs) => casarDele(bs, ms)); // o que parecia segredo volta escondido
            },
            () => {},
          );
      } catch (e) {
        setBlocos((bs) => [...bs, { tipo: "erro", chave: n++, mensagem: (e as Error).message }]);
      } finally {
        setEnviando(false);
      }
    },
    [api, aoCriar, enviando, menosMovimento, lerCartoes, garantirConversa, devolver, recarregar, guardar, antes],
  );
  const proxima = anotadas[0];
  useEffect(() => {
    if (!pcLigado || enviando || !proxima || (idInicial && !doPc)) return;
    if (pegar(proxima.id)) void enviar(proxima.texto);
  }, [pcLigado, enviando, proxima, idInicial, doPc, pegar, enviar]);
  const parar = useCallback(() => {
    if (subindo.current) subindo.current();
    else if (cid.current) api.parar(cid.current).catch(() => {}); // já terminou: o fluxo fecha sozinho
  }, [api]);

  // A primeira mensagem vem da tela de conversa nova.
  const jaMandou = useRef(false);
  useEffect(() => {
    if ((primeira || arquivos) && !jaMandou.current) {
      jaMandou.current = true;
      enviar(primeira ?? "", false, arquivos?.fila);
    }
  }, [primeira, arquivos, enviar]);

  const trocarArquivo = useCallback((a: Arquivo) => {
    setBlocos((bs) =>
      bs.map((b) =>
        b.tipo !== "erro" && b.arquivos?.some((x) => x.id === a.id)
          ? { ...b, arquivos: b.arquivos.map((x) => (x.id === a.id ? a : x)) }
          : b,
      ),
    );
  }, []);
  const perguntas: AcoesDasPerguntas = {
    digitarSenha: async (pasta, arquivo) => {
      if (cid.current) caixa.fila.porPronto(await api.trazerDaPasta(pasta, arquivo, cid.current));
    },
    dizer: (t) => enviar(t),
  };
  const sincronizar = () => {
    const conversa = cid.current;
    if (!conversa) return;
    api.mensagens(conversa).then(
      (ms) => {
        guardar(conversa, ms);
        setBlocos((bs) => casarDele(bs, ms));
      },
      () => {},
    );
  };

  // ---- a lembrança de uma nota: Ver, Corrigir e Esquecer abrem a mesma folha de "O que a Alice sabe"
  const mostrarBarra = (b: BarraSabe) => {
    setBarra(b);
    clearTimeout(relogio.current);
    relogio.current = setTimeout(() => setBarra(null), b.desfazer ? DESFAZER_MS : ESQUECI_MS);
  };
  const abrirNota = useCallback(
    async (nota: string, episodio: string, modo: ModoFolha) => {
      try {
        setFolha({ nota, l: await api.lembrancaSabe(episodio), modo });
      } catch (e) {
        Alert.alert("Não consegui abrir", (e as Error).message);
      }
    },
    [api],
  );
  const naNota = (nota: string, l: LembrancaSabe) =>
    setCorrigidas((x) => ({
      ...x,
      [nota]: { episodio_id: l.id, texto: l.texto, ocorreu_em: l.em, corrigida_em: l.corrigida_em },
    }));
  async function voltarAntiga(nota: string, id: string) {
    naNota(nota, await api.voltarSabe(id));
    setBarra(null);
    setTirouSenha(null);
  }
  async function corrigir(nota: string, l: LembrancaSabe, texto: string) {
    const r = await api.corrigirSabe(l.id, texto);
    naNota(nota, r.lembranca);
    setTirouSenha(r.tirou_segredo ? nota : null);
    mostrarBarra({
      texto: "Corrigido.",
      desfazer: () => {
        voltarAntiga(nota, r.lembranca.id).catch(() =>
          mostrarBarra({ texto: "Não consegui desfazer agora. Abra a lembrança e use Voltar à antiga." }),
        );
      },
    });
  }
  async function esquecer(nota: string, ids: string[], naConversa: boolean) {
    const r = await api.esquecerSabe({ ids, na_conversa: naConversa });
    if (r.faltaram.length) throw new Error("não consegui esquecer");
    setEsquecidos((x) => new Set([...x, ...ids, nota]));
    mostrarBarra({ texto: fraseDeEsquecidas(ids.length) });
    if (!naConversa || !cid.current) return;
    // a mensagem apagada pode ser desta conversa
    // já esqueceu: se esta leitura falhar, a conversa se acerta quando ele abrir de novo
    const ms = await api.mensagens(cid.current).catch(() => []);
    setBlocos((bs) => comApagadas(bs, ms));
  }

  /** Guarda onde o bloco ficou. Abrir na mensagem pedida rola até ela quando o tamanho aparece, e não para o fim. */
  const noLugar =
    ({ chave, mid }: { chave: number; mid?: number }) =>
    (ev: LayoutChangeEvent) => {
      const { y, height } = ev.nativeEvent.layout;
      lugares.set(chave, { y, altura: height });
      if (irAte.current?.chave === chave) rolarAteOTrecho();
      else if (!achar && mid !== undefined && mid === alvo.current)
        rolagem.current?.scrollTo({ y: Math.max(0, y - 40), animated: false });
    };

  const mudarCartao = (c: CartaoEntendi) =>
    setCartoes((cs) => cs.map((x) => (x.id === c.id ? c : x)).filter((x) => x.fase !== "cancelada"));
  const cartao = (c: CartaoEntendi) => (
    <OQueEuEntendiCelular key={c.id} api={api} cartao={c} aoMudar={mudarCartao} irPara={irPara ?? (() => {})} />
  );
  /** o que as peças da resposta perguntam à conversa */
  const daConversa: DaConversa = {
    versoes: (b, chave) => {
      const ate = blocos.findIndex((x) => x.chave === chave);
      return versoesDoDesenho(
        blocos.slice(0, ate + 1).flatMap((x) => (x.tipo === "alice" ? [x.texto] : [])),
        b,
      );
    },
    dizer: pcLigado && !enviando ? (t) => enviar(t) : undefined,
    semPc: !pcLigado,
    pedirFoto: pcLigado
      ? async (b, t) => {
          // a resposta que acabou de chegar ainda não sabe o próprio número
          const ms = b.mid === undefined && cid.current ? await api.mensagens(cid.current) : [];
          const mid = b.mid ?? ms.findLast((m) => m.papel === "alice" && m.texto === b.texto)?.id;
          if (mid === undefined) throw new Error("não achei a resposta");
          return api.pedirFoto(mid, t);
        }
      : undefined,
  };
  const comLugar = new Set(blocos.flatMap((b) => (b.tipo === "felipe" && b.mid !== undefined ? [b.mid] : [])));
  let ultimaDele: number | undefined;

  return (
    <Tela>
      <Alto
        c={daLista}
        provisorio={titulo}
        nova={!idInicial}
        voltar={voltar}
        procurarNela={procurarNela}
        abrirFrente={abrirFrente}
      />
      <FaixaDoInteiro />
      {achar && (
        <FaixaDeAchar
          q={achar.q}
          mudar={(q) => setAchar((a) => ({ q, atual: 0, daBusca: !!a?.daBusca && !!q }))}
          total={achados.total}
          atual={atual}
          irPara={(k) => setAchar((a) => a && { ...a, atual: k })}
          focar={!achar.daBusca}
          aoFechar={() => {
            setAchar(null);
            irAte.current = null;
          }}
        />
      )}
      <AvisoDoPc estado={estado} tentarAgora={() => canal.tentarAgora()} />
      <Achando.Provider value={achar ? atual : null}>
        <ScrollView
          ref={rolagem}
          style={{ flex: 1 }}
          contentContainerStyle={estilos.fio}
          onLayout={(e) => {
            tela.current = e.nativeEvent.layout.height;
          }}
          onContentSizeChange={() => {
            if (alvo.current !== undefined || achar?.q) return;
            if (Date.now() < descerAte.current || (enviandoRef.current && noFim.current))
              rolagem.current?.scrollToEnd({ animated: false });
          }}
          scrollEventThrottle={64}
          onScroll={({ nativeEvent: e }) => {
            noFim.current = e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 60;
          }}
          keyboardShouldPersistTaps="handled"
        >
          {veioDe === "falta" && (
            <T style={estilos.falta}>
              Esta conversa ainda não está neste celular. Ela abre aqui quando o PC de casa ligar.
            </T>
          )}
          {blocos.map((b) => {
            if (b.tipo === "felipe") {
              ultimaDele = b.mid;
              const achou = achados.em.get(b.chave);
              const sozinho = !b.fila && !b.arquivos?.length && !b.pastas?.length;
              const balao =
                temForma(b.texto) && !b.apagada ? (
                  <View key={b.chave} style={{ alignSelf: "stretch" }} onLayout={sozinho ? noLugar(b) : undefined}>
                    <TextoDele texto={b.texto} balao={estilos.felipe} achou={achou} />
                  </View>
                ) : (
                  <View
                    key={b.chave}
                    style={[estilos.felipe, b.apagada && estilos.apagada]}
                    onLayout={sozinho ? noLugar(b) : undefined}
                  >
                    <T style={[estilos.felipeTexto, b.apagada && { color: cor.nevoa }]}>
                      {b.apagada ? (
                        "Você apagou esta mensagem"
                      ) : achou ? (
                        <SoFrase texto={b.texto} achou={achou} />
                      ) : (
                        b.texto
                      )}
                    </T>
                  </View>
                );
              if (sozinho) return balao;
              return (
                <View key={b.chave} style={estilos.comAnexos} onLayout={noLugar(b)}>
                  {b.fila ? <EnviandoDele fila={b.fila} /> : <ArquivosDele arquivos={b.arquivos} pastas={b.pastas} />}
                  {(b.apagada || !!b.texto) && balao}
                </View>
              );
            }
            if (b.tipo !== "alice")
              return (
                <BlocoErro
                  key={b.chave}
                  mensagem={b.mensagem}
                  arquivo={b.arquivo}
                  tentar={pcLigado ? () => enviar("", true) : undefined}
                />
              );
            const aqui = b.cursor ? [] : cartoes.filter((c) => c.depois_de !== null && c.depois_de === ultimaDele);
            return (
              <View key={b.chave} style={{ gap: 14 }} onLayout={noLugar(b)}>
                <BlocoAlice
                  bloco={b}
                  achou={achados.em.get(b.chave)}
                  esquecidos={esquecidos}
                  corrigidas={corrigidas}
                  abrirNota={abrirNota}
                  tirouSenha={tirouSenha}
                  abrirCofre={abrirCofre}
                  trocarArquivo={trocarArquivo}
                  perguntas={perguntas}
                  irGuardado={{ item: abrirItem, nota: abrirDado, conversa: abrirConversa }}
                  sincronizar={sincronizar}
                  conversa={daConversa}
                  verAprovacoes={verAprovacoes}
                  // as perguntas dela só valem na última resposta
                  ultima={b === blocos[blocos.length - 1]}
                  tentar={b.parada && pcLigado ? () => enviar("", true) : undefined}
                >
                  {!b.cursor &&
                    b.cartoes?.map((c) => (
                      <CartaoDaAlice
                        key={c.id}
                        api={api}
                        cartao={c}
                        desligado={!pcLigado}
                        verAvisos={verAvisos}
                        verAprovacoes={verAprovacoes}
                        aoCriar={() => {
                          setPerguntarEm(b.chave);
                          lembretes.carregar();
                        }}
                      />
                    ))}
                  {perguntarEm === b.chave && lembretes.avisaAqui === undefined && (
                    <QuerAvisoAqui aoEscolher={lembretes.mudarAvisaAqui} />
                  )}
                </BlocoAlice>
                {aqui.map(cartao)}
              </View>
            );
          })}
          {cartoes.filter((c) => c.depois_de === null || !comLugar.has(c.depois_de)).map(cartao)}
          {!pcLigado &&
            anotadas.map((a) => (
              <View key={a.id} style={{ gap: 14 }}>
                <View style={estilos.felipe}>
                  <T style={estilos.felipeTexto}>{a.texto}</T>
                </View>
                <T style={estilos.anotado}>O PC de casa está desligado. Anotei e faço quando ele ligar.</T>
                <Btn
                  rotulo="Não precisa mais"
                  tipo="secundario"
                  style={{ alignSelf: "flex-start" }}
                  onPress={() => desanotar(a.id)}
                />
              </View>
            ))}
        </ScrollView>
      </Achando.Provider>
      {!barra && (
        <View>
          <BarraDasConversas />
        </View>
      )}
      {barra && (
        <View>
          <BarraDoSabe barra={barra} aoFechar={() => setBarra(null)} dizer />
        </View>
      )}
      {folha && (
        <FolhaDaLembranca
          api={api}
          l={folha.l}
          modo={folha.modo}
          abrirConversa={abrirConversa}
          corrigir={(l, t) => corrigir(folha.nota, l, t)}
          voltarAntiga={(l) => voltarAntiga(folha.nota, l.id)}
          esquecer={(ids, c) => esquecer(folha.nota, ids, c)}
          aoFechar={() => setFolha(null)}
        />
      )}
      <View style={[estilos.rodape, { paddingBottom: Math.max(baixo, 12) + 8 }]}>
        <Compositor
          aoEnviar={(texto, fila) => {
            if (pcLigado) enviar(texto, false, fila);
            else if (cid.current) {
              descerAte.current = Date.now() + 1500;
              anotar(cid.current, texto);
            }
          }}
          ocupado={enviando}
          desligado={!pcLigado}
          anota={nasceu.current}
          aoParar={parar}
          arquivos={caixa}
          voltou={voltou}
        />
      </View>
    </Tela>
  );
}

/** Espera os arquivos chegarem ao PC. false: um deles precisa dele (senha, ficou de fora) ou ele cancelou. */
function subirTudo(fila: FilaDeAnexos, aoParar: (parar: () => void) => void): Promise<boolean> {
  fila.limparAvisos();
  return new Promise((ok) => {
    const largar = fila.ouvir(() => ver());
    const fim = (r: boolean) => {
      largar();
      ok(r);
    };
    const total = fila.quadro().itens.length;
    const ver = () => {
      const q = fila.quadro();
      if (q.itens.length < total || q.avisos.length || q.itens.some((i) => i.estado === "senha" || i.estado === "ruim"))
        fim(false);
      else if (fila.podeMandar) fim(true);
    };
    aoParar(() => fim(false));
    ver();
  });
}

function BlocoAlice({
  bloco,
  achou,
  esquecidos,
  corrigidas,
  abrirNota,
  tirouSenha,
  abrirCofre,
  tentar,
  trocarArquivo,
  perguntas,
  irGuardado,
  sincronizar,
  conversa,
  verAprovacoes,
  ultima,
  children,
}: {
  bloco: Extract<Bloco, { tipo: "alice" }>;
  /** o que a busca nesta conversa achou nela */
  achou?: Marcacao;
  esquecidos: ReadonlySet<string>;
  corrigidas: Record<string, Lembranca>;
  abrirNota: AbrirNota;
  /** a nota cujo texto tinha uma senha, tirada antes de guardar */
  tirouSenha: string | null;
  abrirCofre: () => void;
  /** resposta parada: "Tentar de novo" */
  tentar?: () => void;
  trocarArquivo: (a: Arquivo) => void;
  perguntas: AcoesDasPerguntas;
  irGuardado: IrGuardado;
  /** a mensagem dele mudou: algo foi escondido, esquecido ou voltou a aparecer */
  sincronizar: () => void;
  conversa: DaConversa;
  verAprovacoes: () => void;
  ultima: boolean;
  /** os cartões de lembrete e tarefa */
  children?: React.ReactNode;
}) {
  const [aberta, setAberta] = useState(false);
  const { texto, cursor, parada, em, chave } = bloco;
  const { pedirFoto } = conversa;
  const mensagem: DaMensagem = {
    em,
    chegando: cursor,
    parada,
    semPc: conversa.semPc,
    temLink: /https?:\/\//.test(texto),
    versoes: (b) => conversa.versoes(b, chave),
    dizer: conversa.dizer,
    deixarNoPc: pedirFoto && ((t) => pedirFoto(bloco, t)),
  };
  const faltou = parada && !bloco.montando?.length ? oQueFaltou(ler(texto)) : null;
  const notas = bloco.lembrancas.slice(0, 4).filter((l) => !esquecidos.has(l.episodio_id));
  const comNotas = notas.length > 0 && temMarca(bloco.texto) && !bloco.cursor;
  const rotulo = aberta
    ? `Esconder ${notas.length === 1 ? "a lembrança" : `as ${notas.length} lembranças`}`
    : `${notas.length} ${notas.length === 1 ? "lembrança" : "lembranças"} desta resposta`;
  return (
    <View style={{ gap: 8 }}>
      {!!bloco.trilha?.length && <Trilha itens={bloco.trilha} />}
      {bloco.leituras?.map((l) => (
        <LeituraDaPasta key={l.id} l={l} />
      ))}
      {bloco.etapa && !bloco.texto ? (
        <EtapaViva rotulo={bloco.etapa} demorando={bloco.demorando} />
      ) : (
        <MensagemVisual.Provider value={mensagem}>
          <SegurarResposta texto={texto} parado={cursor}>
            <Resposta texto={texto} cursor={cursor} achou={achou} />
          </SegurarResposta>
        </MensagemVisual.Provider>
      )}
      {(!!bloco.arquivos?.length || (bloco.cursor && !!bloco.montando?.length)) && (
        <ArquivosDela
          arquivos={bloco.arquivos ?? []}
          montando={bloco.cursor ? bloco.montando : []}
          aoTrocar={trocarArquivo}
          dizer={perguntas.dizer}
        />
      )}
      {!cursor && bloco.fotos?.map((f) => <LinhaDaFotoFeita key={f.id} f={f} verAprovacoes={verAprovacoes} />)}
      {ultima &&
        !bloco.cursor &&
        bloco.perguntas?.map(
          (p) => !eCartaoGuardado(p) && !eCartaoMexer(p) && <PerguntaDela key={p.id} p={p} acoes={perguntas} />,
        )}
      {!bloco.cursor && !!bloco.perguntas?.some(eCartaoMexer) && (
        <CartoesDoMexer cartoes={bloco.perguntas.filter(eCartaoMexer)} ultima={ultima} dizer={perguntas.dizer} />
      )}
      {!bloco.cursor && !!bloco.perguntas?.some(eCartaoGuardado) && (
        <CartoesDoGuardado
          cartoes={bloco.perguntas.filter(eCartaoGuardado)}
          ultima={ultima}
          ir={irGuardado}
          recarregar={sincronizar}
        />
      )}
      {bloco.parada && (
        <View style={estilos.parada}>
          <T style={estilos.paradaTexto}>
            {bloco.montando?.length
              ? fraseParouMontando(bloco.montando[0].tipo)
              : faltou
                ? `Você parou antes de ${faltou}.`
                : "Você parou a resposta aqui."}
          </T>
          {tentar && <Botao rotulo="Tentar de novo" tipo="secundario" onPress={tentar} />}
        </View>
      )}
      {children}
      {comNotas && (
        <Pressable
          accessibilityRole="button"
          aria-expanded={aberta}
          onPress={() => setAberta(!aberta)}
          style={estilos.chip}
        >
          <View style={estilos.chipMarca} />
          <T style={estilos.chipTexto}>{rotulo}</T>
        </Pressable>
      )}
      {comNotas && aberta && (
        <View style={{ gap: 12, marginTop: 4 }}>
          {notas.map((l) => (
            <View key={l.episodio_id} style={{ gap: 8 }}>
              <Nota nota={l.episodio_id} lembranca={corrigidas[l.episodio_id] ?? l} abrir={abrirNota} />
              {tirouSenha === l.episodio_id && <TireiASenha abrirCofre={abrirCofre} />}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

type DaConversa = {
  semPc: boolean;
  versoes: (b: BlocoDesenho, chave: number) => BlocoDesenho[];
  dizer?: (t: string) => void;
  /** o PC faz a foto que não sai aqui */
  pedirFoto?: (b: { mid?: number; texto: string }, titulo: string) => Promise<unknown>;
};

type AbrirNota = (nota: string, episodio: string, modo: ModoFolha) => void;

function Nota({ nota, lembranca: l, abrir }: { nota: string; lembranca: Lembranca; abrir: AbrirNota }) {
  const acao = (rotulo: string, modo: ModoFolha, tipo: "texto" | "texto-perigo" = "texto") => (
    <Btn
      rotulo={rotulo}
      tipo={tipo}
      style={{ paddingHorizontal: 8 }}
      onPress={() => abrir(nota, l.episodio_id, modo)}
    />
  );
  if (l.origem) return <NotaDoArquivo l={l} o={l.origem} esquecer={() => abrir(nota, l.episodio_id, "esquecer")} />;
  return (
    <View style={estilos.nota}>
      <T style={estilos.quando}>{`Você contou em ${dia(l.ocorreu_em)}`}</T>
      <T style={estilos.resumo}>{resumir(lembrancaLimpa(l.texto))}</T>
      <View style={{ flexDirection: "row", marginLeft: -8 }}>
        {acao("Ver", "ver")}
        {acao("Corrigir", "corrigir")}
        {acao("Esquecer", "esquecer", "texto-perigo")}
      </View>
    </View>
  );
}

/** A lembrança que ela tirou de um arquivo ou de uma pasta: diz de qual, e abre na página certa. */
function NotaDoArquivo({ l, o, esquecer }: { l: Lembranca; o: OrigemLembranca; esquecer: () => void }) {
  const { abrir } = useArquivos();
  const a = o.tipo === "arquivo" ? o.arquivo : null;
  const acoes = useAcoesDoArquivo({ id: a?.id ?? "", nome: a?.nome ?? "", tamanho: 0 });
  const existe = a?.estado === "pronto" && !a.sumiu;
  const link = (rotulo: string, aoTocar: () => void, perigo = false) => (
    <Pressable key={rotulo} accessibilityRole="button" onPress={aoTocar} style={estilos.linkBtn}>
      <T style={[estilos.link, perigo && { color: cor.apagar }]}>{rotulo}</T>
    </Pressable>
  );
  return (
    <View style={estilos.nota}>
      <T style={estilos.quando}>{notaDaOrigem(o, new Date()).quando}</T>
      <T style={estilos.resumo}>{resumir(lembrancaLimpa(l.texto))}</T>
      {a && !existe && <T style={estilos.quando}>Este arquivo não está mais na conversa.</T>}
      {acoes.situacao?.tipo === "sem_pc" && <T style={estilos.quando}>Abre quando o PC ligar</T>}
      {o.tipo === "pasta" && o.lidos.map((f) => link(soNome(f), () => abrir({ pasta: o.pasta.id, nome: f })))}
      <View style={{ flexDirection: "row", gap: 18 }}>
        {o.tipo === "arquivo" && existe && link("Abrir o arquivo", () => acoes.abrir({ pagina: o.pagina }))}
        {link("Esquecer isto", esquecer, true)}
      </View>
    </View>
  );
}

function BlocoErro({ mensagem, arquivo, tentar }: { mensagem: string; arquivo?: string; tentar?: () => void }) {
  const e = classificarErro(mensagem);
  const [forte, resto] = arquivo
    ? [`Não consegui ler ${arquivo} agora. `, "O arquivo está guardado no PC, é só tentar de novo."]
    : e.tipo === "sem-claude"
      ? ["Não encontrei o Claude no computador. ", "Rode claude no terminal do PC e entre na sua conta."]
      : e.tipo === "limite"
        ? [
            "A Alice não conseguiu responder. ",
            "O limite do seu plano do Claude acabou por agora. Sua mensagem ficou guardada.",
          ]
        : [
            "A Alice não conseguiu responder. ",
            `Sua mensagem ficou guardada. ${e.detalhe ? `Detalhe: ${e.detalhe}` : ""}`,
          ];
  return (
    <View style={estilos.erro} accessibilityRole="alert">
      <T style={{ lineHeight: 24 }}>
        <T style={{ fontFamily: fonte.sansForte }}>{forte}</T>
        {resto}
      </T>
      {tentar && <Botao rotulo="Tentar de novo" onPress={tentar} style={{ alignSelf: "flex-start", marginTop: 12 }} />}
    </View>
  );
}

const estilos = StyleSheet.create({
  anotado: { fontFamily: fonte.serif, fontSize: 18, lineHeight: 28.8 },
  falta: { fontSize: 15, lineHeight: 23, color: cor.apoio },
  fio: { paddingHorizontal: 16, paddingVertical: 18, gap: 18 },
  felipe: {
    alignSelf: "flex-end",
    maxWidth: 320,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 4,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  comAnexos: { alignItems: "flex-end", gap: 8 },
  apagada: { backgroundColor: "transparent", borderStyle: "dashed", borderColor: cor.linhaForte },
  felipeTexto: { fontSize: 16, lineHeight: 24 },
  chip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 18,
    paddingHorizontal: 14,
    minHeight: 36,
  },
  parada: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  paradaTexto: { fontSize: 14, color: cor.nevoa },
  chipMarca: { width: 10, height: 10, borderRadius: 3, backgroundColor: cor.marca },
  chipTexto: { fontSize: 14, fontFamily: fonte.sansMedia },
  nota: { borderLeftWidth: 3, borderLeftColor: cor.marca, paddingLeft: 12, paddingVertical: 2 },
  quando: { fontSize: 13, color: cor.nevoa },
  resumo: { fontSize: 14, lineHeight: 21, marginTop: 2 },
  linkBtn: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  link: { fontSize: 15, fontFamily: fonte.sansMedia, color: cor.ultramar, textDecorationLine: "underline" },
  fonte: {
    marginTop: 4,
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderRadius: 8,
    padding: 12,
  },
  erro: {
    backgroundColor: cor.branco,
    borderWidth: 1,
    borderColor: cor.linha,
    borderLeftWidth: 4,
    borderLeftColor: cor.apagar,
    borderRadius: 10,
    padding: 16,
  },
  rodape: {
    paddingTop: 10,
    paddingHorizontal: 12,
    backgroundColor: cor.papel,
    borderTopWidth: 1,
    borderTopColor: cor.linha,
  },
});
