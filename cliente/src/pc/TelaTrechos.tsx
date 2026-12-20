/**
 * "Ver trechos" (#/whatsapp/conversas/<id>/frentes/<frente>): as mensagens de uma conversa do WhatsApp que entram
 * numa frente (desenho aprovado em 20/12, canvas "Alice: frentes", seção "Ver trechos"). Tirar desta frente é ele
 * mesmo agindo, então vai direto, com Desfazer; um trecho novo continua passando por Aprovações.
 */
import { useCallback, useEffect, useState } from "react";
import type { ApiAlice, ConversaZap, TrechosDaConversa, TrechoZap } from "../nucleo";
import { cap, dataCurta, Elo, hora, Inicial, mensagem, plural, SeloStatus, useEstiloFrentes } from "./frentes/comum";
import { hashDosTrechos } from "./rotas";

type Props = { api: ApiAlice; conversa: string; frente: string; anunciar: (t: string) => void };

/** Quantos trechos a tela pede de cada vez. */
export const PAGINA = 30;

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const PRAZOS: Record<number, string> = { 365: "1 ano", 90: "90 dias", 30: "30 dias" };

function diasAtras(d: Date, agora: Date): number {
  const a = new Date(agora);
  a.setHours(0, 0, 0, 0);
  const b = new Date(d);
  b.setHours(0, 0, 0, 0);
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

/** O título de cada dia, como no desenho: "Hoje, 20/12", "Ontem, 19/12", "Terça, 16/12" ou "02/12". */
export function diaDoTrecho(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const n = diasAtras(d, agora);
  const data = dataCurta(iso, agora);
  if (n === 0) return `Hoje, ${data}`;
  if (n === 1) return `Ontem, ${data}`;
  if (n > 1 && n < 7) return `${DIAS[d.getDay()]}, ${data}`;
  return data;
}

const semPonto = (s: string) => s.trim().replace(/[.\s]+$/, "");

/** O cabeçalho que a tela já sabe enquanto busca os trechos: o nome da conversa e a frente, da lista de conversas. */
type Cabecalho = { conversa: string; frente: TrechosDaConversa["frentes"][number] };

function doCabecalho(lista: ConversaZap[], conversa: string, frente: string): Cabecalho | null {
  const c = lista.find((x) => x.id === conversa);
  const f = c?.frentes.find((x) => x.id === frente);
  return c && f ? { conversa: c.nome, frente: f } : null;
}

export function TelaTrechos({ api, conversa, frente, anunciar }: Props) {
  useEstiloFrentes();
  const [dados, setDados] = useState<TrechosDaConversa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [cab, setCab] = useState<Cabecalho | null>(null);
  const [limite, setLimite] = useState(PAGINA);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [tirado, setTirado] = useState<{ trecho: TrechoZap; erro?: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = useCallback(
    (n: number) =>
      api.trechosDaConversa(conversa, frente, n).then(
        (d) => {
          setDados(d);
          setErro(null);
        },
        (e) => setErro(mensagem(e)),
      ),
    [api, conversa, frente],
  );
  useEffect(() => {
    carregar(PAGINA);
    api.conversasZap().then(
      (l) => setCab(doCabecalho(l, conversa, frente)),
      () => {},
    );
  }, [api, carregar, conversa, frente]);

  async function tirar(t: TrechoZap) {
    if (!dados) return;
    setOcupado(t.id);
    try {
      await api.tirarTrecho(conversa, frente, t.id);
      setErros(({ [t.id]: _, ...resto }) => resto);
      setDados((d) =>
        d
          ? {
              ...d,
              total: d.total - 1,
              trechos: d.trechos.filter((x) => x.id !== t.id),
              frentes: d.frentes.map((f) => (f.id === frente ? { ...f, trechos: Math.max(0, f.trechos - 1) } : f)),
            }
          : d,
      );
      setTirado({ trecho: t });
      anunciar(`Trecho tirado de ${dados.frente.nome}.`);
    } catch (e) {
      setErros((x) => ({
        ...x,
        [t.id]: `Não consegui tirar este trecho: ${semPonto(mensagem(e))}. Ele continua em ${dados.frente.nome}. Tente de novo daqui a pouco.`,
      }));
    } finally {
      setOcupado(null);
    }
  }

  async function desfazer() {
    if (!tirado || !dados) return;
    const t = tirado.trecho;
    try {
      await api.religarTrecho(conversa, frente, t.id);
      setTirado(null);
      anunciar(`O trecho voltou para ${dados.frente.nome}.`);
      await carregar(limite);
    } catch (e) {
      setTirado({ trecho: t, erro: `Não consegui desfazer: ${semPonto(mensagem(e))}. Tente de novo daqui a pouco.` });
    }
  }

  function mostrarMais() {
    const n = limite + PAGINA;
    setLimite(n);
    carregar(n);
  }

  const nomeConversa = dados?.conversa.nome ?? cab?.conversa;
  const f = dados?.frente ?? (cab ? { ...cab.frente, status: cab.frente.status ?? "ativa" } : null);
  const abas = dados?.frentes ?? [];
  const finalizada = dados?.frente.status === "finalizada";

  return (
    <div className="pagina">
      <div className="fr-miolo estreito vt-pagina">
        <nav aria-label="Caminho" className="fr-migalha">
          <a href="#/conectores">Conectores</a>
          <span aria-hidden="true">/</span>
          <a href="#/whatsapp">WhatsApp</a>
          <span aria-hidden="true">/</span>
          <a href={`#/whatsapp/conversas/${encodeURIComponent(conversa)}`}>Conversas</a>
          {nomeConversa && (
            <>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{nomeConversa}</span>
            </>
          )}
        </nav>
        <div className="vt-cab">
          {f?.cor && f.inicial && <Inicial cor={f.cor} letra={f.inicial} tamanho={40} />}
          <h1>{nomeConversa && f ? `${nomeConversa} em ${f.nome}` : "Trechos desta conversa"}</h1>
          {f && f.status !== "ativa" && <SeloStatus status={f.status} />}
          <a className="fr-btn sec vt-abrir" href={`#/frentes/${encodeURIComponent(frente)}`}>
            Abrir a frente
          </a>
        </div>
        {dados && (
          <p className="fr-lide">
            {`A Alice usa só estes trechos da conversa com ${dados.conversa.nome} quando trabalha em ${dados.frente.nome}. O resto da conversa continua guardado, fora desta frente.`}
            {!finalizada && " Se um trecho não tem a ver, tire: ela para de usá-lo aqui na hora."}
          </p>
        )}
        {abas.length > 1 && (
          <nav aria-label="Frentes desta conversa" className="vt-abas">
            {abas.map((a) => (
              <a
                key={a.id}
                className="vt-aba"
                href={hashDosTrechos(conversa, a.id)}
                aria-current={a.id === frente ? "page" : undefined}
              >
                {a.nome}
                <span>{a.trechos}</span>
              </a>
            ))}
          </nav>
        )}
        {dados?.frente.status === "pausada" && (
          <div role="note" className="fr-aviso fr-aviso-pausa">
            <span className="fr-aviso-icone">
              <IconePausa />
            </span>
            <div>
              <strong>{`${dados.frente.nome} está pausada.`}</strong> A Alice não trabalha nesta frente agora, mas os
              trechos continuam ligados e você ainda pode tirar algum.
            </div>
          </div>
        )}
        {dados && finalizada && (
          <div role="note" className="fr-aviso fr-aviso-final">
            <span className="fr-aviso-icone">
              <IconeArquivo />
            </span>
            <div>
              <strong>
                {dados.frente.finalizada_em
                  ? `${dados.frente.nome} foi finalizada em ${dataCurta(dados.frente.finalizada_em)}.`
                  : `${dados.frente.nome} foi finalizada.`}
              </strong>{" "}
              Os trechos ficam aqui como estavam, para consulta. Para tirar ou ligar trechos, reative a frente.
            </div>
          </div>
        )}
        {!dados && !erro && <Carregando />}
        {!dados && erro && (
          <>
            <div role="alert" className="fr-aviso vt-aviso-erro">
              <span className="fr-aviso-icone">
                <IconeAlerta />
              </span>
              <div>
                <strong>Não deu para mostrar os trechos.</strong>{" "}
                {`${cap(semPonto(erro))}. Os trechos continuam ligados à frente; só não consegui buscá-los agora.`}
              </div>
            </div>
            <div className="vt-botoes">
              <button type="button" className="fr-btn sec" onClick={() => carregar(limite)}>
                <IconeDeNovo />
                Tentar de novo
              </button>
            </div>
          </>
        )}
        {dados && dados.total === 0 && (
          <section className="vt-vazio">
            <h2>{`Nenhum trecho desta conversa está em ${dados.frente.nome}`}</h2>
            <p>
              {`Quando chegar uma mensagem de ${dados.conversa.nome} sobre ${dados.frente.nome}, a Alice pede em Aprovações para ligar o trecho. Nada entra na frente sem o seu sim.`}
            </p>
            <div className="vt-botoes">
              <a className="fr-btn sec" href={`#/whatsapp/conversas/${encodeURIComponent(conversa)}`}>
                Voltar para a conversa
              </a>
              <a className="fr-btn sec" href={`#/frentes/${encodeURIComponent(frente)}`}>
                Abrir a frente
              </a>
            </div>
          </section>
        )}
        {dados && dados.total > 0 && (
          <section className="vt-secao" aria-labelledby="vt-titulo">
            <div className="fr-cab-secao">
              <h2 id="vt-titulo">{`${plural(dados.total, "trecho", "trechos")} em ${dados.frente.nome}`}</h2>
              <span className="fr-conta">
                {dados.trechos.length < dados.total
                  ? `Mostrando ${dados.trechos.length} de ${dados.total}, dos mais novos para os mais antigos`
                  : "Dos mais novos para os mais antigos"}
              </span>
            </div>
            {dados.trechos.map((t, i) => {
              const dia = diaDoTrecho(t.em);
              const novoDia = i === 0 || diaDoTrecho(dados.trechos[i - 1].em) !== dia;
              return (
                <div key={t.id}>
                  {novoDia && <h3 className="vt-dia">{dia}</h3>}
                  <Trecho
                    t={t}
                    nomeFrente={dados.frente.nome}
                    podeTirar={!finalizada}
                    ocupado={ocupado === t.id}
                    erro={erros[t.id]}
                    aoTirar={() => tirar(t)}
                  />
                </div>
              );
            })}
            {dados.trechos.length < dados.total && (
              <div className="vt-mais">
                <button type="button" className="fr-btn sec" onClick={mostrarMais}>
                  {`Mostrar mais ${plural(dados.total - dados.trechos.length, "trecho", "trechos")}`}
                </button>
              </div>
            )}
          </section>
        )}
        {finalizada && (
          <div className="vt-botoes">
            <a className="fr-btn sec" href={`#/frentes/${encodeURIComponent(frente)}`}>
              Abrir a frente para reativar
            </a>
          </div>
        )}
        {dados && (
          <p className="vt-nota">
            <IconeInfo />
            <span>
              {notaDoPrazo(dados.conversa.nome, dados.conversa.retencao_dias)}{" "}
              <a href={`#/whatsapp/conversas/${encodeURIComponent(conversa)}`}>Mudar o prazo</a>
            </span>
          </p>
        )}
        {tirado && dados && (
          <div role="status" className="vt-tirado">
            <span>
              {tirado.erro ??
                `Trecho tirado de ${dados.frente.nome}. A Alice para de usá-lo nesta frente; a mensagem continua guardada.`}
            </span>
            <button type="button" onClick={desfazer}>
              <IconeDesfazer />
              Desfazer
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function notaDoPrazo(nome: string, dias: number): string {
  if (!PRAZOS[dias])
    return `A conversa com ${nome} guarda as mensagens sem prazo. Quando você esquece a conversa, os trechos saem da frente junto.`;
  return `A conversa com ${nome} guarda as mensagens por ${PRAZOS[dias]}. Quando uma mensagem passa desse prazo, ou quando você esquece a conversa, o trecho sai da frente junto.`;
}

function Trecho({
  t,
  nomeFrente,
  podeTirar,
  ocupado,
  erro,
  aoTirar,
}: {
  t: TrechoZap;
  nomeFrente: string;
  podeTirar: boolean;
  ocupado: boolean;
  erro?: string;
  aoTirar: () => void;
}) {
  const quem = t.de_mim ? "Você" : t.autor;
  return (
    <article className="vt-trecho">
      <span aria-hidden="true" className={`vt-av${t.de_mim ? " eu" : ""}`}>
        {quem.charAt(0).toUpperCase()}
      </span>
      <div className="vt-corpo">
        <div className="vt-quem">
          <strong>{quem}</strong>
          <span className="vt-hora">{hora(t.em)}</span>
          {t.outras.map((o) => (
            <span key={o.id} className="vt-tambem">
              <Elo />
              {`Também em ${o.nome}`}
            </span>
          ))}
        </div>
        <p className="vt-texto">{t.texto}</p>
        {erro && (
          <p className="vt-erro" role="alert">
            {erro}
          </p>
        )}
      </div>
      {podeTirar && (
        <button
          type="button"
          className="fr-btn sec vt-tirar"
          disabled={ocupado}
          aria-label={`Tirar de ${nomeFrente} o trecho de ${quem} das ${hora(t.em)}`}
          onClick={aoTirar}
        >
          <IconeMenos />
          Tirar desta frente
        </button>
      )}
    </article>
  );
}

function Carregando() {
  return (
    <div className="vt-carregando" aria-busy="true">
      {[82, 64, 74].map((w) => (
        <div key={w} className="vt-esq-linha">
          <span className="vt-esq vt-esq-av" />
          <span className="vt-esq-col">
            <span className="vt-esq" style={{ width: 120 }} />
            <span className="vt-esq" style={{ width: `${w}%` }} />
          </span>
        </div>
      ))}
      <p className="vt-buscando">Buscando os trechos no PC…</p>
    </div>
  );
}

type Svg = { d: React.ReactNode; t?: number };
function Ic({ d, t = 18 }: Svg) {
  return (
    <svg
      width={t}
      height={t}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {d}
    </svg>
  );
}
const IconeMenos = () => <Ic t={16} d={<path d="M6 12h12" />} />;
const IconeDeNovo = () => (
  <Ic
    t={16}
    d={
      <>
        <path d="M20 12a8 8 0 1 1-2.3-5.6" />
        <path d="M20 4v4h-4" />
      </>
    }
  />
);
const IconeDesfazer = () => (
  <Ic
    d={
      <>
        <path d="M9 14l-5-5 5-5" />
        <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
      </>
    }
  />
);
const IconeInfo = () => (
  <Ic
    d={
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 11v5M12 8v.5" />
      </>
    }
  />
);
const IconeAlerta = () => (
  <Ic
    t={20}
    d={
      <>
        <path d="M12 4l9 16H3z" />
        <path d="M12 10v4M12 17v.5" />
      </>
    }
  />
);
const IconePausa = () => <Ic t={20} d={<path d="M9 6v12M15 6v12" />} />;
const IconeArquivo = () => (
  <Ic
    t={20}
    d={
      <>
        <rect x="3" y="4" width="18" height="4" rx="1" />
        <path d="M5 8v11h14V8M10 12h4" />
      </>
    }
  />
);
