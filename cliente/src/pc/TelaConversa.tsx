import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type ApiAlice,
  type Conversa,
  classificarErro,
  dia,
  diaDaSemana,
  type EventoResposta,
  type Frente,
  type FrentesDaConversa,
  type Lembranca,
  type Mensagem,
  pedacos,
  resumir,
  SUGESTOES,
  type SugestaoMover,
  saudacao,
  temMarca,
} from "../nucleo";
import { useConfirmar } from "./dialogo";
import { EtiquetasAlimenta, ExtrasDaResposta, type FrentesDoBloco, SugestaoDeMover } from "./frentes/conversa-frentes";
import { useEstiloRevisar } from "./frentes/revisar-comum";
import { hashDaConversa } from "./rotas";

type Bloco =
  /** mid: id da mensagem no núcleo (as marcas de frentes usam); as novas ganham depois da resposta */
  | { tipo: "felipe"; chave: number; texto: string; mid?: number }
  | { tipo: "alice"; chave: number; texto: string; lembrancas: Lembranca[] | null; cursor: boolean }
  | { tipo: "erro"; chave: number; mensagem: string; tentar: boolean };

type Props = {
  api: ApiAlice;
  id: string | null;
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

export function TelaConversa(props: Props) {
  const { api, id, mensagens, conversas, anunciar } = props;
  const confirmar = useConfirmar();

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
        ? { tipo: "felipe", chave: chave(), texto: m.texto, mid: m.id }
        : { tipo: "alice", chave: chave(), texto: m.texto, lembrancas: m.lembrancas ?? null, cursor: false },
    ),
  );
  const [vazio, setVazio] = useState(!mensagens.length);
  const [enviando, setEnviando] = useState(false);
  const [esquecidos, setEsquecidos] = useState<ReadonlySet<string>>(new Set());
  // Frentes: null enquanto não carregou ou quando a alice-api não tem frentes (aí nada muda na tela).
  const [frentes, setFrentes] = useState<Frente[] | null>(null);
  const [fc, setFc] = useState<FrentesDaConversa | null>(null);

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
    if (cid.current) carregarFrentes(cid.current);
    return () => {
      vivo = false;
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: só ao montar, como o antigo
  useLayoutEffect(() => {
    const raf = requestAnimationFrame(() => {
      noFim();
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
    novos.push({ tipo: "alice", chave: k, texto: "", lembrancas: null, cursor: true });
    flushSync(() => {
      setVazio(false);
      setBlocos((bs) => [...bs, ...novos]);
      if (!reenviar) setTitulo((t) => (t === "Nova conversa" ? texto.slice(0, 60) : t));
      setEnviando(true);
    });
    noFim();
    anunciar("A Alice está respondendo.");
    envio.current = true;
    props.aoEnviar(true);
    let acumulado = "";
    let erro: string | null = null;
    try {
      const fluxo: AsyncIterable<EventoResposta> = reenviar ? api.reenviar(conversa) : api.responder(conversa, texto);
      for await (const ev of fluxo) {
        if (ev.tipo === "lembrancas") atualizarUltimaAlice(() => ({ lembrancas: ev.itens }), k);
        else if (ev.tipo === "texto") {
          const colar = perto();
          acumulado += ev.texto;
          const t = acumulado;
          atualizarUltimaAlice(() => ({ texto: t }), k);
          if (colar) noFim();
        } else if (ev.tipo === "erro") erro = ev.mensagem;
      }
    } catch (e) {
      erro = erro || (e as Error).message;
    }
    envio.current = false;
    props.aoEnviar(false);
    const final = acumulado;
    const blocoErro: Bloco | null =
      erro !== null ? { tipo: "erro", chave: chave(), mensagem: erro, tentar: true } : null;
    flushSync(() => {
      setEnviando(false);
      setBlocos((bs) => {
        let r = bs.map((b) => (b.chave === k && b.tipo === "alice" ? { ...b, texto: final, cursor: false } : b));
        if (blocoErro) {
          if (!final) r = r.filter((b) => b.chave !== k);
          r = [...r, blocoErro];
        }
        return r;
      });
    });
    anunciar(erro !== null ? "A Alice não conseguiu responder." : "Resposta pronta.");
    noFim();
    ta.current?.focus();
    props.aoResponder();
    carregarFrentes(conversa, true);
  }

  // Funções estáveis: os blocos que não mudaram não são desenhados de novo a cada pedaço da resposta.
  const enviarRef = useRef(enviarMensagem);
  enviarRef.current = enviarMensagem;
  const tentarDeNovo = useCallback(() => {
    setBlocos((bs) => bs.slice(0, -1));
    enviarRef.current("", true);
  }, []);

  const esquecer = useCallback(
    async (l: Lembranca, aoFalhar: (msg: string) => void) => {
      const sim = await confirmar({
        titulo: "Esquecer esta lembrança?",
        trecho: `“${l.texto}”`,
        texto: "Apago o trecho da memória e não guardo de novo, mesmo que você repita. Não dá para desfazer.",
        rotuloSim: "Esquecer",
        rotuloNao: "Manter",
      });
      if (!sim) return;
      try {
        await api.esquecer(l.episodio_id);
        setEsquecidos((s) => new Set(s).add(l.episodio_id));
        anunciar("Lembrança esquecida.");
      } catch (e) {
        aoFalhar((e as Error).message);
      }
    },
    [api, anunciar, confirmar],
  );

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
  function abaixoDa(mid: number | undefined) {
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

  let ultimaDele: number | undefined;
  return (
    <>
      <header className={comEtiquetas ? "cab-conversa rv-com-frentes" : "cab-conversa"} hidden={vazio}>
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
      <div className="vazio" hidden={!vazio}>
        <div className="vazio-miolo">
          <h1>{`${saud}, Felipe.`}</h1>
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
      <div className="fio" id="fio" ref={fio} hidden={vazio}>
        <div className="fio-miolo" aria-busy={enviando ? "true" : undefined}>
          {blocos.map((b) => {
            if (b.tipo === "felipe") {
              ultimaDele = b.mid;
              return <BlocoFelipe key={b.chave} texto={b.texto} />;
            }
            if (b.tipo !== "alice")
              return <BlocoErro key={b.chave} mensagem={b.mensagem} tentar={b.tentar ? tentarDeNovo : undefined} />;
            const sugestoes = ultimaDele === undefined ? undefined : sugestoesPorMensagem.get(ultimaDele);
            const alice = (
              <BlocoAlice
                key={b.chave}
                bloco={b}
                esquecidos={esquecidos}
                esquecer={esquecer}
                abaixo={b.cursor ? undefined : abaixoDa(ultimaDele)}
              />
            );
            if (!sugestoes?.length || b.cursor) return alice;
            return (
              <Fragment key={b.chave}>
                {alice}
                {sugestoes.map((s) => (
                  <SugestaoDeMover key={s.id} s={s} api={api} anunciar={anunciar} aoMudar={recarregarFrentes} />
                ))}
              </Fragment>
            );
          })}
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
          <button className="btn" type="submit" disabled={enviando}>
            Enviar
          </button>
        </form>
        <p className="dica">
          {ativas.length > 0
            ? "Peça “deixa uma demanda em…” para ela trabalhar sozinha numa frente. Cada trecho vai para a frente certa; você troca quando quiser."
            : "Enter envia, Shift+Enter quebra a linha. Tudo que você escreve fica guardado; senhas e chaves vão no cofre."}
        </p>
      </div>
    </>
  );
}

const BlocoFelipe = memo(function BlocoFelipe({ texto }: { texto: string }) {
  return (
    <div className="msg-felipe">
      <p>{texto}</p>
    </div>
  );
});

const BlocoAlice = memo(function BlocoAlice({
  bloco,
  esquecidos,
  esquecer,
  abaixo,
}: {
  bloco: Extract<Bloco, { tipo: "alice" }>;
  esquecidos: ReadonlySet<string>;
  esquecer: (l: Lembranca, aoFalhar: (msg: string) => void) => void;
  /** frentes: marca do trecho e cartão de demanda, sob o texto (só existe quando há frentes) */
  abaixo?: React.ReactNode;
}) {
  const { texto, lembrancas, cursor } = bloco;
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
  return (
    <div className="alice">
      {abaixo ? (
        <div className="rv-coluna">
          {paragrafo}
          {abaixo}
        </div>
      ) : (
        paragrafo
      )}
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
      <p className="resumo">{resumir(l.texto)}</p>
      <div>
        <button className="link-btn" type="button" aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
          {aberta ? "Fechar" : "Ver o que você disse"}
        </button>
        {aberta && (
          <div className="fonte">
            <p>{`“${l.texto}”`}</p>
            <button
              className="link-btn perigo"
              type="button"
              onClick={() => esquecer(l, (m) => setFalhas((f) => [...f, m]))}
            >
              Esquecer isto
            </button>
          </div>
        )}
      </div>
      {falhas.map((m, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: avisos só crescem
        <p key={i} className="msg-form ruim" role="alert">
          {`Não consegui esquecer: ${m}`}
        </p>
      ))}
    </section>
  );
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
