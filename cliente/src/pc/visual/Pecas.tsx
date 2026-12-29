/** Cartão de resumo, lado a lado, linha do tempo e gráfico: a Alice manda os dados, o app faz a conta e o desenho. */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Bloco,
  type Cartao,
  dia,
  emTextos,
  type Lado,
  lembrancaLimpa,
  lerPeca,
  type NomeDesenho,
  type Peca,
  pecaEmTabela,
  resumir,
  rodapeDaPeca,
  type Tempo,
  tabelaEmHtml,
  tabelaEmTsv,
} from "../../nucleo";
import { Onda } from "../icones";
import { Menu } from "../Menu";
import { Ic } from "../pecas";
import { copiar, semMovimento, useMensagem } from "./contexto";
import { FaixaDeFoto, useFoto } from "./foto";
import { Barras, DesenhoDoGrafico } from "./Grafico";
import { Maior } from "./Maior";
import { TabelaCrua, TabelaDaResposta } from "./Tabela";
import { Fios } from "./Texto";

type BlocoPeca = Extract<Bloco, { t: "peca" }>;
const MONTANDO = {
  cartao: "Montando o cartão",
  grafico: "Montando o gráfico",
  lado: "Montando a comparação",
  tempo: "Montando a linha do tempo",
} as const;

export function PecaDaResposta({ b }: { b: BlocoPeca }) {
  const { chegando } = useMensagem();
  if (!b.fechado && chegando) return <ACaminho b={b} />;
  return <Pronta b={b} />;
}

/** O lugar já fica reservado, para o texto não pular. */
function ACaminho({ b }: { b: BlocoPeca }) {
  return (
    <section className="vs-peca" aria-label={b.titulo || undefined} aria-busy="true">
      {b.titulo && (
        <header>
          <h3>{b.titulo}</h3>
        </header>
      )}
      {!semMovimento() && (
        <div className="vs-ossos" aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: doze barras iguais
            <i key={i} />
          ))}
        </div>
      )}
      <Vem texto={MONTANDO[b.tipo]} />
    </section>
  );
}
export const Vem = ({ texto }: { texto: string }) => (
  <div role="status" className="vs-vem">
    <Onda />
    <span>{texto}</span>
  </div>
);

function Pronta({ b }: { b: BlocoPeca }) {
  const { foto } = useMensagem();
  const lida = useMemo(() => lerPeca(b), [b]);
  if (lida.ok) return foto ? <Limpa p={lida.peca} /> : <Inteira b={b} p={lida.peca} />;
  // os dados vieram quebrados: a resposta não se perde
  return (
    <>
      {lida.tabela && <TabelaDaResposta t={lida.tabela} titulo={lida.titulo || undefined} />}
      {lida.porque && (
        <p className="vs-olho">{lida.tabela ? lida.porque : lida.porque.replace(/, então.*/, " desta vez.")}</p>
      )}
    </>
  );
}

/** Para a foto: o título, o desenho e nada do que é só da tela. */
function Limpa({ p }: { p: Peca }) {
  return (
    <section className="vs-peca">
      {p.titulo && (
        <header>
          <h3>{p.titulo}</h3>
        </header>
      )}
      <Corpo p={p} />
    </section>
  );
}

export function Corpo({ p, maior }: { p: Peca; maior?: boolean }) {
  if (p.tipo === "cartao") return <Resumo c={p} />;
  if (p.tipo === "lado") return <LadoALado l={p} />;
  if (p.tipo === "tempo") return <LinhaDoTempo t={p} tudo={maior} />;
  return maior ? <DesenhoDoGrafico g={p} w={1000} h={460} /> : <DesenhoDoGrafico g={p} />;
}

const LINHAS_NA_PECA = 6;
function Inteira({ b, p }: { b: BlocoPeca; p: Peca }) {
  const { em, lembrancas } = useMensagem();
  const [emTabela, setEmTabela] = useState(false);
  const [toda, setToda] = useState(false);
  const [maior, setMaior] = useState(false);
  const [quais, setQuais] = useState(false);
  const [menu, setMenu] = useState(false);
  const titulo = p.titulo || "Cartão";
  const f = useFoto(b, titulo);
  const tabela = useMemo(() => pecaEmTabela(p), [p]);
  const linhas = rodapeDaPeca(p, em);
  const levar = () =>
    copiar(tabelaEmTsv(tabela), tabelaEmHtml(tabela)).then(
      () => f.dizer("Números copiados"),
      () => f.dizer("Não consegui copiar agora. Tente de novo.", true),
    );
  const ehGrafico = p.tipo !== "cartao" && p.tipo !== "lado" && p.tipo !== "tempo";
  const n = tabela.linhas.length;
  const itens: [NomeDesenho, string, () => void][] = [
    ["tela", "Abrir maior", () => setMaior(true)],
    [
      "tabela",
      emTabela ? VOLTAR[ehGrafico ? "grafico" : (p.tipo as "cartao")] : "Ver em tabela",
      () => setEmTabela((x) => !x),
    ],
    ["copiar", p.tipo === "tempo" || p.tipo === "lado" ? "Copiar como tabela" : "Copiar os números", levar],
    ["copiar", "Copiar a imagem", f.copiar],
    ["foto", "Salvar como foto", () => f.salvar()],
  ];
  const memorias = lembrancas ?? [];
  return (
    <section className="vs-peca" aria-label={titulo}>
      <header>
        <h3>{p.titulo}</h3>
        <span className="vs-mais" data-sem-copia>
          <button
            type="button"
            aria-label={`Mais ações: ${titulo}`}
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu((x) => !x)}
          >
            <Ic n="mais" t={20} e="2" />
          </button>
          {menu && (
            <Menu rotulo={`Ações: ${titulo}`} aoFechar={() => setMenu(false)}>
              {itens.map(([ic, t, fazer]) => (
                <button key={t} type="button" role="menuitem" onClick={fazer}>
                  <Ic n={ic} t={18} e="1.9" />
                  {t}
                </button>
              ))}
            </Menu>
          )}
        </span>
      </header>
      {emTabela ? (
        <div className="vs-tb-dentro">
          <TabelaCrua t={tabela} linhas={toda || n <= LINHAS_NA_PECA + 2 ? undefined : LINHAS_NA_PECA} />
        </div>
      ) : (
        <>
          <Corpo p={p} />
          {ehGrafico && (
            <div className="so-leitor">
              <TabelaCrua t={tabela} />
            </div>
          )}
        </>
      )}
      {(emTabela || f.recado || linhas.length > 0 || (ehGrafico && !!p.fonte)) && (
        <footer data-sem-copia>
          {f.recado ? (
            <FaixaDeFoto f={f} />
          ) : emTabela ? (
            <>
              {!toda && n > LINHAS_NA_PECA + 2 && (
                <button type="button" className="vs-bt" onClick={() => setToda(true)}>
                  <Ic n="down" t={16} e="2" />
                  {`Mostrar ${n === 12 && textoDoCabecalho(tabela) === "Mês" ? "os 12 meses" : `as ${n} linhas`}`}
                </button>
              )}
              <button type="button" className="vs-bt" onClick={() => setEmTabela(false)}>
                <Ic n="foto" t={16} e="2" />
                {VOLTAR[ehGrafico ? "grafico" : (p.tipo as "cartao")]}
              </button>
            </>
          ) : (
            <>
              {linhas.map((l) =>
                l.tipo === "memoria" ? (
                  <span key={l.tipo} className="vs-memoria">
                    <i aria-hidden="true" />
                    {l.texto}
                  </span>
                ) : (
                  <span key={l.tipo}>{l.texto}</span>
                ),
              )}
              {p.memoria && memorias.length > 0 && (
                <button type="button" className="vs-bt" aria-expanded={quais} onClick={() => setQuais((x) => !x)}>
                  {quais ? "Fechar" : "Ver quais"}
                </button>
              )}
              {ehGrafico && p.fonte && (
                <button type="button" className="vs-bt" onClick={() => setEmTabela(true)}>
                  <Ic n="tabela" t={16} e="2" />
                  Ver em tabela
                </button>
              )}
              {quais && (
                <ul className="vs-quais">
                  {memorias.map((l) => (
                    <li key={l.episodio_id}>
                      {resumir(lembrancaLimpa(l.texto))}
                      <small>{`Você contou em ${dia(l.ocorreu_em)}`}</small>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </footer>
      )}
      {maior && (
        <Maior
          titulo={titulo}
          sub={linhas.map((l) => l.texto).join(" · ") || undefined}
          foto={f}
          tamanho={ehGrafico ? "" : "media"}
          aoFechar={() => setMaior(false)}
          acoes={
            <button type="button" className="lb-btn sec" onClick={() => f.salvar()}>
              Salvar como foto
            </button>
          }
        >
          <Corpo p={p} maior />
        </Maior>
      )}
    </section>
  );
}
const VOLTAR = {
  grafico: "Ver o gráfico",
  cartao: "Ver o cartão",
  lado: "Ver lado a lado",
  tempo: "Ver a linha do tempo",
};
const textoDoCabecalho = (t: ReturnType<typeof pecaEmTabela>) => emTextos(t)[0][0];

// ------------------------------------------------------------------ cartão de resumo

export const ICONE_DO_CARTAO: Record<Cartao["dados"][number]["icone"], NomeDesenho> = {
  data: "cal",
  hora: "clock",
  lugar: "lugar",
  pessoa: "pessoa",
  levar: "mochila",
  dinheiro: "dinheiro",
  telefone: "telefone",
  nota: "info",
};

function Resumo({ c }: { c: Cartao }) {
  const colunas = c.numeros.length === 4 ? 2 : c.numeros.length;
  return (
    <>
      {c.numeros.length > 0 && (
        <dl className="vs-nums" style={{ gridTemplateColumns: `repeat(${colunas},minmax(0,1fr))` }}>
          {c.numeros.map((n, i) => (
            <div key={n.rotulo} className={i % colunas === 0 ? "primeira" : undefined}>
              <dt>{n.rotulo}</dt>
              <dd>{n.valor}</dd>
              {n.nota && <dd>{n.nota}</dd>}
            </div>
          ))}
        </dl>
      )}
      {c.meta && (
        <div className="vs-meta">
          <div>
            <strong className="vs-tem">{c.meta.tem}</strong>
            <span>{c.meta.alvo}</span>
          </div>
          <span className="vs-trilho" role="img" aria-label={`${Math.round(c.meta.parte * 100)}% da meta`}>
            <i style={{ width: `${(c.meta.parte * 100).toFixed(1)}%` }} />
          </span>
          <p>
            <Fios c={c.meta.frase} />
          </p>
        </div>
      )}
      {c.dados.length > 0 && (
        <ul className="vs-ficha">
          {c.dados.map((d, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: dados na ordem do cartão
            <li key={i}>
              <Ic n={ICONE_DO_CARTAO[d.icone]} t={20} />
              <span className={d.naoSei ? "vs-naosei" : undefined}>
                <Fios c={d.c} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {c.barras.length > 0 && <Barras itens={c.barras} />}
    </>
  );
}

// ------------------------------------------------------------------ lado a lado

function LadoALado({ l }: { l: Lado }) {
  const rotulo = l.opcoes.length > 2 ? 22 : 26;
  const meu = (i: number) => (i === l.escolha ? "meu" : undefined);
  return (
    <table className="vs-lado">
      <thead>
        <tr>
          <td style={{ width: `${rotulo}%` }} />
          {l.opcoes.map((o, i) => (
            <th key={o.nome} scope="col" className={meu(i)}>
              {i === l.escolha && <em>Eu ficaria com este</em>}
              <strong className="vs-op">{o.nome}</strong>
              {o.sub && <small>{o.sub}</small>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {l.linhas.map((x) => (
          <tr key={x.rotulo}>
            <th scope="row">{x.rotulo}</th>
            {x.valores.map((v, i) => (
              <td key={l.opcoes[i].nome} className={meu(i)}>
                {typeof v === "boolean" ? (
                  <span className={v ? "vs-sim" : "vs-nao"} role="img" aria-label={v ? "Sim" : "Não"}>
                    <Ic n={v ? "check" : "x"} t={v ? 18 : 16} e={v ? "2.4" : "2.2"} />
                  </span>
                ) : (
                  <Fios c={v} />
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ------------------------------------------------------------------ linha do tempo

function LinhaDoTempo({ t, tudo }: { t: Tempo; tudo?: boolean }) {
  const { foto } = useMensagem();
  const [antes, setAntes] = useState(false);
  const [depois, setDepois] = useState(false);
  const de = tudo || antes ? 0 : t.antes;
  const ate = tudo || depois ? t.datas.length : t.datas.length - t.depois;
  const lista = useRef<HTMLOListElement>(null);
  const abriu = useRef(false);
  useEffect(() => {
    if (abriu.current && (antes || depois)) lista.current?.focus();
  }, [antes, depois]);
  const abrir = (f: (x: boolean) => void) => () => {
    abriu.current = true;
    f(true);
  };
  return (
    <div className="vs-tempo-caixa">
      {de > 0 && !foto && (
        <button type="button" className="vs-bt" onClick={abrir(setAntes)}>
          <Ic n="down" t={16} e="2" />
          {`Mostrar ${de} antes ${de === 1 ? "desta" : "destas"}`}
        </button>
      )}
      <ol className="vs-tempo" ref={lista} tabIndex={-1}>
        {t.datas.slice(de, ate).map((d, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: datas em ordem
          <li key={i} className={d.estado}>
            <time>{d.quando}</time>
            <span className="ponto" aria-hidden="true">
              <i />
            </span>
            <span className="oque">
              {d.titulo}
              {d.detalhe && <small>{d.detalhe}</small>}
            </span>
          </li>
        ))}
      </ol>
      {ate < t.datas.length && !foto && (
        <button type="button" className="vs-bt" onClick={abrir(setDepois)}>
          <Ic n="down" t={16} e="2" />
          {`Mostrar ${t.datas.length - ate} depois destas`}
        </button>
      )}
    </div>
  );
}
