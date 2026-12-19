import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  type ApiAlice,
  type Conversa,
  classificarErro,
  dia,
  diaDaSemana,
  type EventoResposta,
  type Lembranca,
  type Mensagem,
  pedacos,
  resumir,
  SUGESTOES,
  saudacao,
  temMarca,
} from "../nucleo";
import { useConfirmar } from "./dialogo";
import { hashDaConversa } from "./rotas";

type Bloco =
  | { tipo: "felipe"; chave: number; texto: string }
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
        ? { tipo: "felipe", chave: chave(), texto: m.texto }
        : { tipo: "alice", chave: chave(), texto: m.texto, lembrancas: m.lembrancas ?? null, cursor: false },
    ),
  );
  const [vazio, setVazio] = useState(!mensagens.length);
  const [enviando, setEnviando] = useState(false);
  const [esquecidos, setEsquecidos] = useState<ReadonlySet<string>>(new Set());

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

  return (
    <>
      <header className="cab-conversa" hidden={vazio}>
        <h1>{titulo}</h1>
        <span>{hoje}</span>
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
          {blocos.map((b) =>
            b.tipo === "felipe" ? (
              <BlocoFelipe key={b.chave} texto={b.texto} />
            ) : b.tipo === "alice" ? (
              <BlocoAlice key={b.chave} bloco={b} esquecidos={esquecidos} esquecer={esquecer} />
            ) : (
              <BlocoErro key={b.chave} mensagem={b.mensagem} tentar={b.tentar ? tentarDeNovo : undefined} />
            ),
          )}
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
          Enter envia, Shift+Enter quebra a linha. Tudo que você escreve fica guardado; senhas e chaves vão no cofre.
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
}: {
  bloco: Extract<Bloco, { tipo: "alice" }>;
  esquecidos: ReadonlySet<string>;
  esquecer: (l: Lembranca, aoFalhar: (msg: string) => void) => void;
}) {
  const { texto, lembrancas, cursor } = bloco;
  // Como no antigo: as notas aparecem se havia lembranças e o texto tem marca.
  const comNotas = !!lembrancas?.length && temMarca(texto);
  return (
    <div className="alice">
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
