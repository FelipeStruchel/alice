import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type ApiAlice,
  type CartaoAlice,
  type CartaoEntendi,
  type Conversa,
  classificarErro,
  comApagadas,
  dia,
  diaDaSemana,
  type EventoResposta,
  type Frente,
  type FrentesDaConversa,
  type Lembranca,
  type LembrancaSabe,
  type Mensagem,
  pedacos,
  RespostaAoVivo,
  ROTULO_INICIAL,
  resumir,
  SUGESTOES,
  type SugestaoMover,
  saudacao,
  temMarca,
  textoSabe,
} from "../nucleo";
import { EtiquetasAlimenta, ExtrasDaResposta, type FrentesDoBloco, SugestaoDeMover } from "./frentes/conversa-frentes";
import { useEstiloRevisar } from "./frentes/revisar-comum";
import { Calendario } from "./icones";
import { CartoesDaResposta } from "./lembretes/CartaoDaAlice";
import { OQueEuEntendi } from "./OQueEuEntendi";
import { PrimeirosPassos, useEstiloPrimeirosPassos } from "./PrimeirosPassos";
import { hashDaConversa, hashDeCorrigir } from "./rotas";
import { useEstiloSabe } from "./sabe/comum";
import { EsquecerUma } from "./sabe/Esquecer";

type Bloco =
  /** mid: id da mensagem no núcleo (as marcas de frentes usam); as novas ganham depois da resposta */
  | { tipo: "felipe"; chave: number; texto: string; mid?: number; apagada?: boolean }
  | {
      tipo: "alice";
      chave: number;
      mid?: number;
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
    }
  | { tipo: "erro"; chave: number; mensagem: string; tentar: boolean };

type Props = {
  api: ApiAlice;
  id: string | null;
  /** quem veio de "Abrir a conversa": ela abre nesta mensagem, e não no fim */
  mensagem?: number;
  mensagens: Mensagem[];
  conversas: Conversa[];
  anunciar: (t: string) => void;
  /** a conversa nova ganhou id no primeiro envio */
  aoCriar: (id: string) => void;
  /** true enquanto a Alice responde: a casca não troca de tela no meio */
  aoEnviar: (enviando: boolean) => void;
  aoResponder: () => void;
};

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
  const [titulo, setTitulo] = useState(() => {
    if (!id || !mensagens.length) return "Nova conversa";
    const c = conversas.find((x) => x.id === id);
    return c?.titulo || mensagens[0].texto.slice(0, 60);
  });
  const [blocos, setBlocos] = useState<Bloco[]>(() =>
    mensagens.map((m) =>
      m.papel === "felipe"
        ? { tipo: "felipe", chave: chave(), texto: m.texto, mid: m.id, apagada: m.apagada }
        : {
            tipo: "alice",
            chave: chave(),
            mid: m.id,
            texto: m.texto,
            lembrancas: m.lembrancas ?? null,
            cursor: false,
            trilha: m.trilha ?? [],
            cartoes: m.cartoes,
          },
    ),
  );
  const [vazio, setVazio] = useState(!mensagens.length);
  // Primeiros passos no topo de toda conversa nova; a primeira de todas abre com a pergunta do primeiro dia.
  const [nova] = useState(id === null && !mensagens.length);
  const [primeira] = useState(id === null && !mensagens.length && conversas.length === 0);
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

  const noFim = () => {
    const f = fio.current;
    if (f) f.scrollTop = f.scrollHeight;
  };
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
        const ids = (await api.mensagens(conversa)).filter((m) => m.papel === "felipe").map((m) => m.id);
        // Casa de trás para frente: as últimas mensagens dele são as que acabaram de ir.
        setBlocos((bs) => {
          let i = ids.length;
          const r2 = [...bs];
          for (let k = r2.length - 1; k >= 0; k--) {
            const b = r2[k];
            if (b.tipo !== "felipe") continue;
            i -= 1;
            if (i < 0) break;
            if (b.mid !== ids[i]) r2[k] = { ...b, mid: ids[i] };
          }
          return r2;
        });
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
      if (alvo) alvo.scrollIntoView?.({ block: "center" });
      else noFim();
      ta.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  function atualizarUltimaAlice(f: (b: Extract<Bloco, { tipo: "alice" }>) => Partial<Bloco>, k: number) {
    flushSync(() =>
      setBlocos((bs) => bs.map((b) => (b.chave === k && b.tipo === "alice" ? ({ ...b, ...f(b) } as Bloco) : b))),
    );
  }

  async function enviarMensagem(texto: string, reenviar = false) {
    if (envio.current) return;
    if (!cid.current) {
      try {
        cid.current = (await api.novaConversa()).id;
      } catch (e) {
        const b: Bloco = { tipo: "erro", chave: chave(), mensagem: (e as Error).message, tentar: false };
        setBlocos((bs) => [...bs, b]);
        return;
      }
      history.replaceState(null, "", hashDaConversa(cid.current));
      props.aoCriar(cid.current);
    }
    const conversa = cid.current;
    const k = chave();
    const novos: Bloco[] = reenviar ? [] : [{ tipo: "felipe", chave: chave(), texto }];
    novos.push({ tipo: "alice", chave: k, texto: "", lembrancas: null, cursor: true, etapa: ROTULO_INICIAL });
    flushSync(() => {
      setVazio(false);
      setBlocos((bs) => [...bs, ...novos]);
      if (!reenviar) setTitulo((t) => (t === "Nova conversa" ? texto.slice(0, 60) : t));
      setEnviando(true);
    });
    noFim();
    anunciar("A Alice está pensando.");
    envio.current = true;
    props.aoEnviar(true);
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
    let parou = false;
    try {
      const fluxo: AsyncIterable<EventoResposta> = reenviar ? api.reenviar(conversa) : api.responder(conversa, texto);
      for await (const ev of fluxo) {
        if (ev.tipo === "lembrancas") atualizarUltimaAlice(() => ({ lembrancas: ev.itens }), k);
        else if (ev.tipo === "cartoes") atualizarUltimaAlice(() => ({ cartoes: ev.itens }), k);
        else if (ev.tipo === "erro") erro = ev.mensagem;
        else if (ev.tipo === "parada") parou = true;
        const frase = ao.evento(ev, performance.now());
        if (frase) anunciar(frase);
      }
    } catch (e) {
      erro = erro || (e as Error).message;
    }
    ao.evento({ tipo: "fim" }, performance.now());
    cancelAnimationFrame(quadro);
    envio.current = false;
    props.aoEnviar(false);
    const final = ao.completo;
    const trilha = [...ao.trilha];
    const blocoErro: Bloco | null =
      erro !== null && !parou ? { tipo: "erro", chave: chave(), mensagem: erro, tentar: true } : null;
    flushSync(() => {
      setEnviando(false);
      setBlocos((bs) => {
        let r = bs.map((b) =>
          b.chave === k && b.tipo === "alice"
            ? { ...b, texto: final, cursor: false, etapa: null, demorando: false, trilha, parada: parou }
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
    const c = (await api.conversas().catch(() => [])).find((x) => x.id === cid.current);
    if (c) setTitulo(c.titulo || "Conversa");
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

  let ultimaDele: number | undefined;
  return (
    <>
      <header className={comEtiquetas ? "cab-conversa rv-com-frentes" : "cab-conversa"} hidden={vazio && !primeira}>
        <h1>{titulo}</h1>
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
              return <BlocoFelipe key={b.chave} texto={b.texto} apagada={b.apagada} />;
            }
            if (b.tipo !== "alice")
              return <BlocoErro key={b.chave} mensagem={b.mensagem} tentar={b.tentar ? tentarDeNovo : undefined} />;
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
          className="compositor"
          onSubmit={(e) => {
            e.preventDefault();
            const t = ta.current?.value.trim() ?? "";
            if (!t || envio.current || !ta.current) return;
            ta.current.value = "";
            ajustar();
            enviarMensagem(t);
          }}
        >
          <textarea
            ref={ta}
            id="msg"
            rows={1}
            placeholder="Escreva para a Alice"
            aria-label="Mensagem para a Alice"
            disabled={enviando}
            onInput={ajustar}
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
            <button className="btn" type="submit">
              Enviar
            </button>
          )}
        </form>
        <p className="dica">
          {ativas.length > 0
            ? "Peça “deixa uma demanda em…” para ela trabalhar sozinha numa frente. Cada trecho vai para a frente certa; você troca quando quiser."
            : "Enter envia, Shift+Enter quebra a linha. Tudo que você escreve fica guardado; senhas e chaves vão no cofre."}
        </p>
      </div>
      {paraEsquecer && (
        <EsquecerUma api={api} l={paraEsquecer} esquecer={esquecer} aoFechar={() => setParaEsquecer(null)} />
      )}
    </>
  );
}

const BlocoFelipe = memo(function BlocoFelipe({ texto, apagada }: { texto: string; apagada?: boolean }) {
  return <div className="msg-felipe">{apagada ? <Apagada /> : <p>{texto}</p>}</div>;
});

const BlocoAlice = memo(function BlocoAlice({
  bloco,
  esquecidos,
  esquecer,
  abaixo,
  tentar,
}: {
  bloco: Extract<Bloco, { tipo: "alice" }>;
  esquecidos: ReadonlySet<string>;
  esquecer: (l: Lembranca, aoFalhar: (msg: string) => void) => void;
  /** frentes: marca do trecho e cartão de demanda, sob o texto (só existe quando há frentes) */
  abaixo?: React.ReactNode;
  /** resposta parada: "Tentar de novo" */
  tentar?: () => void;
}) {
  const { texto, lembrancas, cursor, etapa, trilha, demorando, parada } = bloco;
  // Como no antigo: as notas aparecem se havia lembranças e o texto tem marca.
  const comNotas = !!lembrancas?.length && temMarca(texto);
  const paragrafo = (
    <p className="alice-texto">
      {pedacos(texto).map((p, i) =>
        p.marcado ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <span key={i} className="mem">
            {p.texto}
          </span>
        ) : (
          p.texto
        ),
      )}
      {cursor && <span className="cursor" aria-hidden="true" />}
    </p>
  );
  const viva = !!etapa && !texto;
  const extras = viva || !!trilha?.length || !!parada;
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
    <div className="alice-col">
      {!!trilha?.length && <Trilha itens={trilha} />}
      {corpo}
      {parada && (
        <div className="parada">
          <span>Você parou a resposta aqui.</span>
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
    <div className="alice">
      {coluna ??
        (abaixo ? (
          <div className="rv-coluna">
            {paragrafo}
            {abaixo}
          </div>
        ) : (
          paragrafo
        ))}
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

/** A onda da Alice (o logo), se mexendo enquanto ela pensa. Parada com menos movimento no sistema. */
function Onda() {
  return (
    <svg className="onda" width="34" height="22" viewBox="0 0 34 22" aria-hidden="true">
      <path
        d="M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8"
        fill="none"
        stroke="#3438D1"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="29" cy="7" r="4" fill="#F2C94C" />
    </svg>
  );
}

/** O que ela usou para responder, no passado, discreto sobre o texto. */
function Trilha({ itens }: { itens: string[] }) {
  return (
    <div className="trilha">
      {itens.map((t) => (
        <p key={t}>
          {/agenda/i.test(t) ? <Calendario tamanho={15} /> : <Ferramenta />}
          <span>{t}</span>
        </p>
      ))}
    </div>
  );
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

function Nota({
  lembranca: l,
  esquecer,
}: {
  lembranca: Lembranca;
  esquecer: (l: Lembranca, aoFalhar: (msg: string) => void) => void;
}) {
  const [aberta, setAberta] = useState(false);
  const [falhas, setFalhas] = useState<string[]>([]);
  return (
    <section className="nota" data-ep={l.episodio_id}>
      <div className="quando">{`Você contou em ${dia(l.ocorreu_em)}`}</div>
      <p className="resumo">{resumir(textoSabe(l.texto))}</p>
      <div>
        {aberta ? (
          <NotaAberta
            l={l}
            aoFechar={() => setAberta(false)}
            aoEsquecer={() => esquecer(l, (m) => setFalhas((f) => [...f, m]))}
          />
        ) : (
          <button className="link-btn" type="button" aria-expanded="false" onClick={() => setAberta(true)}>
            Ver o que você disse
          </button>
        )}
      </div>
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

const BlocoErro = memo(function BlocoErro({ mensagem, tentar }: { mensagem: string; tentar?: () => void }) {
  const e = classificarErro(mensagem);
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
