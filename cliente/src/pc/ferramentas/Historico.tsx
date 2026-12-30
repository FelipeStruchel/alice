/** Conectores › Tudo o que a Alice fez: cada ação, quem pediu e quem deixou, com busca, filtros e Desfazer. */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type AcaoDela,
  type ApiAlice,
  type BuscaHistorico,
  diaDoMes,
  FILTROS_HISTORICO,
  type FiltroHistorico,
  type Historico,
  horaSemZero,
  iconeDaAcao,
  porBaixoDaAcao,
  porDia,
  SELOS_ACAO,
} from "../../nucleo";
import { Ic, Selo } from "../pecas";
import { Abrindo, Cab, Escolha, erroDe, Nota, Pagina, Resumo } from "./pecas";

const PERIODOS = [
  { valor: "7", texto: "Últimos 7 dias" },
  { valor: "30", texto: "Últimos 30 dias" },
  { valor: "90", texto: "Últimos 90 dias" },
];

type Props = { api: ApiAlice; anunciar: (t: string) => void; conector?: string; filtro?: FiltroHistorico };

export function TelaHistorico({ api, anunciar, conector: deQual = "", filtro: qual = "tudo" }: Props) {
  const [digitado, setDigitado] = useState("");
  const [b, setB] = useState<Required<Omit<BuscaHistorico, "antes">>>({
    q: "",
    conector: deQual,
    dias: 30,
    filtro: qual,
  });
  const [h, setH] = useState<Historico | null>(null);
  const [erro, setErro] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  const [buscando, setBuscando] = useState(false);
  const vez = useRef(0);

  // a palavra vale um instante depois da última tecla
  useEffect(() => {
    const t = setTimeout(() => setB((x) => (x.q === digitado.trim() ? x : { ...x, q: digitado.trim() })), 250);
    return () => clearTimeout(t);
  }, [digitado]);

  const carregar = useCallback(async () => {
    const n = ++vez.current;
    try {
      const d = await api.historicoDela(b);
      if (n !== vez.current) return;
      setH(d);
      setErro(false);
    } catch {
      if (n === vez.current) setErro(true);
    }
  }, [api, b]);
  useEffect(() => {
    carregar();
  }, [carregar]);
  // enquanto algo anda, a linha se atualiza sozinha
  const andando = h?.itens.some((a) => a.estado === "fazendo");
  useEffect(() => {
    if (!andando) return;
    const t = setInterval(carregar, 1500);
    return () => clearInterval(t);
  }, [andando, carregar]);

  async function mais() {
    if (!h?.mais) return;
    setBuscando(true);
    try {
      const d = await api.historicoDela({ ...b, antes: h.mais });
      setH({ ...d, itens: [...h.itens, ...d.itens] });
    } catch (e) {
      anunciar(`Não consegui mostrar mais: ${erroDe(e)}`);
    } finally {
      setBuscando(false);
    }
  }
  async function desfazer(a: AcaoDela) {
    try {
      await api.desfazerAcao(a.id);
      anunciar("Desfeito.");
    } catch (e) {
      anunciar(`Não consegui desfazer: ${erroDe(e)}`);
    }
    await carregar();
  }

  const filtrando = !!b.q || !!b.conector || b.filtro !== "tudo";
  return (
    <Pagina
      titulo="Tudo o que a Alice fez"
      lide="Cada vez que ela usou uma ferramenta, com quem pediu e quem deixou. Senhas e chaves nunca aparecem aqui."
    >
      {erro ? (
        <div style={{ marginTop: 26 }}>
          <Nota
            tom="bad"
            acoes={
              <button type="button" className="fe-btn sec" onClick={carregar}>
                Tentar de novo
              </button>
            }
          >
            <strong>Não consegui abrir o histórico.</strong> Ele continua guardado neste computador.
          </Nota>
        </div>
      ) : !h ? (
        <Abrindo />
      ) : h.vazio ? (
        <div className="fe-vazio" style={{ marginTop: 14 }}>
          <h3>Nada por aqui ainda</h3>
          <p className="fe-p">Quando a Alice usar uma ferramenta, a ação aparece aqui com quem pediu e quem deixou.</p>
        </div>
      ) : (
        <>
          <div className="fe-filtros">
            <div className="fe-busca">
              <Ic n="search" t={18} e="2" />
              <input
                type="search"
                aria-label="Procurar no histórico"
                placeholder="Procurar no histórico"
                value={digitado}
                onChange={(e) => setDigitado(e.target.value)}
              />
            </div>
            <Escolha
              rotulo="Conector"
              largura={210}
              valor={b.conector}
              opcoes={[
                { valor: "", texto: "Todos os conectores" },
                ...h.conectores.map((c) => ({ valor: c.id, texto: c.titulo })),
              ]}
              aoMudar={(v) => setB({ ...b, conector: v })}
            />
            <Escolha
              rotulo="Período"
              largura={180}
              valor={String(b.dias)}
              opcoes={PERIODOS}
              aoMudar={(v) => setB({ ...b, dias: Number(v) })}
            />
          </div>
          <div className="fe-fichas">
            {FILTROS_HISTORICO.map((f) => (
              <button
                key={f.chave}
                type="button"
                aria-pressed={b.filtro === f.chave}
                onClick={() => setB({ ...b, filtro: f.chave })}
              >
                {f.pc}
              </button>
            ))}
          </div>
          {h.itens.length === 0 && (
            <div className="fe-vazio" style={{ marginTop: 14 }}>
              <h3>{b.q ? `Nada com “${b.q}” nos últimos ${b.dias} dias` : `Nada nos últimos ${b.dias} dias`}</h3>
              <p className="fe-p">
                {b.dias < 90 && filtrando
                  ? "Dá para olhar mais para trás ou procurar por outra palavra."
                  : "Dá para procurar por outra palavra."}
              </p>
              {b.dias < 90 && (
                <button type="button" className="fe-btn sec" onClick={() => setB({ ...b, dias: 90 })}>
                  Procurar nos 90 dias
                </button>
              )}
            </div>
          )}
          {porDia(h.itens, h.por_dia).map((d, i) => (
            <section key={d.chave} aria-label={d.titulo}>
              <Cab titulo={d.titulo} conta={d.n === 1 ? "1 ação" : `${d.n} ações`} perto={i === 0} />
              <ul className="fe-lista">
                {d.itens.map((a) => (
                  <Linha
                    key={a.id}
                    a={a}
                    aberta={aberta === a.id}
                    aoAbrir={() => setAberta(aberta === a.id ? null : a.id)}
                    desfazer={() => desfazer(a)}
                  />
                ))}
              </ul>
            </section>
          ))}
          <div className="fe-mais">
            {h.mais && (
              <button type="button" className="fe-btn sec" disabled={buscando} onClick={mais}>
                Mostrar mais
              </button>
            )}
            <span>O histórico fica 90 dias neste computador.</span>
          </div>
        </>
      )}
    </Pagina>
  );
}

function selo(a: AcaoDela) {
  if (a.segredo && a.estado === "feito") return { texto: "Usou segredo", tom: "blue" as const, icone: "lock" as const };
  if (!a.mudou && a.estado === "feito") return null; // só leu
  return { ...SELOS_ACAO[a.estado], icone: undefined };
}

function Linha({
  a,
  aberta,
  aoAbrir,
  desfazer,
}: {
  a: AcaoDela;
  aberta: boolean;
  aoAbrir: () => void;
  desfazer: () => void;
}) {
  const s = selo(a);
  const [desfazendo, setDesfazendo] = useState(false);
  return (
    <li className="fe-acao">
      <button type="button" aria-expanded={aberta} onClick={aoAbrir}>
        <span className="hora">{horaSemZero(a.em)}</span>
        <span className="ic">
          <Ic n={iconeDaAcao(a)} t={20} />
        </span>
        <span className="txt">
          <span className="t">{a.texto}</span>
          <span className="s">{`${a.titulo} · ${porBaixoDaAcao(a)}`}</span>
        </span>
        {s && (
          <Selo tom={s.tom} icone={s.icone}>
            {s.texto}
          </Selo>
        )}
        <span className="seta">
          <Ic n={aberta ? "up" : "down"} t={18} e="2" />
        </span>
      </button>
      {aberta && (
        <div className="fe-detalhe">
          <dl className="fe-dl">
            <div>
              <dt>Quem pediu</dt>
              <dd>
                {a.tarefa ? (
                  <>
                    A tarefa agendada <strong>{a.tarefa}</strong>
                  </>
                ) : a.conversa_titulo ? (
                  <>
                    Você, na conversa <strong>{a.conversa_titulo}</strong>
                  </>
                ) : (
                  "Você"
                )}
              </dd>
            </div>
            <div>
              <dt>Quem deixou</dt>
              <dd>{quemDeixou(a)}</dd>
            </div>
            <div>
              <dt>{a.estado === "nao_deu" || a.estado === "barrado" ? "O que aconteceu" : "O que ela fez"}</dt>
              <dd>
                <Resumo texto={a.fez || a.texto} />
                {(a.estado === "nao_deu" || a.estado === "barrado") && a.sub ? `: ${a.sub}` : ""}
              </dd>
            </div>
            {a.onde && (
              <div>
                <dt>Onde</dt>
                <dd>{a.onde}</dd>
              </div>
            )}
          </dl>
          {(a.pode_desfazer || a.conversa) && (
            <div className="fe-acoes">
              {a.pode_desfazer && (
                <button
                  type="button"
                  className="fe-btn sec"
                  disabled={desfazendo}
                  onClick={() => {
                    setDesfazendo(true);
                    desfazer();
                  }}
                >
                  Desfazer
                </button>
              )}
              {a.conversa && (
                <a className="fe-link" href={`#/c/${encodeURIComponent(a.conversa)}`}>
                  Ver a conversa
                </a>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function quemDeixou(a: AcaoDela): string {
  switch (a.deixou) {
    case "sim":
      return a.aprovado_onde === "celular" ? "Você, em Aprovações, pelo celular" : "Você, em Aprovações";
    case "regra":
      return a.regra
        ? `Você liberou ${a.regra.texto.charAt(0).toLowerCase()}${a.regra.texto.slice(1)} sem perguntar, em ${diaDoMes(a.regra.desde)}`
        : "Você tinha liberado sem perguntar";
    case "padrao":
      return "Já vem assim. Dá para mudar em O que ela faz sem perguntar";
    case "tarefa":
      return "Ninguém precisou: numa tarefa agendada, ela só lê";
    case "desfez":
      return "Você pediu para desfazer";
    default:
      return a.estado === "barrado" ? "Ninguém. Por isso foi barrado" : "Você, quando pediu. Ler não muda nada";
  }
}
