/** A tabela da resposta: números à direita, total do app, rolagem por dentro e copiar, planilha e foto no pé. */
import { useContext, useLayoutEffect, useRef, useState } from "react";
import { emTextos, type Fio, naoSei, type Tabela, tabelaEmHtml, tabelaEmTsv, textoDaCelula } from "../../nucleo";
import { useArquivosOuNada } from "../arquivos/contexto";
import { Ic } from "../pecas";
import { Achando, copiar, salvarConteudo, useMensagem } from "./contexto";
import { FaixaDeFoto, useFoto } from "./foto";
import { Maior } from "./Maior";
import { Fios } from "./Texto";

export const LINHAS_A_MOSTRA = 10;
export const LINHAS_NA_FOTO = 60;

export function CelulaDaTabela({ c }: { c: Fio[] }) {
  return naoSei(textoDaCelula(c)) ? <span className="vs-naosei">não sei</span> : <Fios c={c} />;
}

export function TabelaCrua({ t, linhas, chegando }: { t: Tabela; linhas?: number; chegando?: boolean }) {
  const cls = (i: number) => (t.numeros[i] ? "num" : undefined);
  const ver = linhas === undefined ? t.linhas : t.linhas.slice(0, linhas);
  const linha = (l: Fio[][], k: number) => (
    <tr key={k}>
      {l.map((c, i) =>
        i === 0 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem da tabela
          <th key={i} scope="row" className={cls(i)}>
            <CelulaDaTabela c={c} />
          </th>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem da tabela
          <td key={i} className={cls(i)}>
            <CelulaDaTabela c={c} />
          </td>
        ),
      )}
    </tr>
  );
  return (
    <table className="vs-tb">
      <thead>
        <tr>
          {t.cab.map((c, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem da tabela
            <th key={i} scope="col" className={cls(i)}>
              <Fios c={c} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ver.map(linha)}
        {chegando && (
          <tr>
            <th scope="row">
              <span className="cursor" aria-hidden="true" />
            </th>
            {t.cab.slice(1).map((_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: colunas na ordem da tabela
              <td key={i} />
            ))}
          </tr>
        )}
      </tbody>
      {t.total && !chegando && <tfoot>{linha(t.total, 0)}</tfoot>}
    </table>
  );
}

export function TabelaDaResposta({
  t,
  chegando,
  titulo = "Tabela",
}: {
  t: Tabela;
  chegando?: boolean;
  titulo?: string;
}) {
  const { foto } = useMensagem();
  const arquivos = useArquivosOuNada();
  const [aberta, setAberta] = useState(false);
  const [maior, setMaior] = useState(false);
  const [aviso, setAviso] = useState<React.ReactNode>(null);
  const [grande, setGrande] = useState(false);
  const rola = useRef<HTMLDivElement>(null);
  const [larga, setLarga] = useState(false);
  const [fora, setFora] = useState(0);
  // procurando, a tabela abre: a linha pode estar no fim dela
  const achando = (useContext(Achando) ?? -1) >= 0;
  const comprida = !chegando && !foto && !aberta && !achando && t.linhas.length > LINHAS_A_MOSTRA;
  const bloco = { t: "tabela" as const, tabela: t, fechado: true };
  const f = useFoto(bloco, titulo);

  // biome-ignore lint/correctness/useExhaustiveDependencies: mede de novo quando as linhas mudam
  useLayoutEffect(() => {
    const r = rola.current;
    if (!r || foto) return;
    const ver = () => {
      const passa = r.scrollWidth > r.clientWidth + 1;
      if (passa) setLarga(true);
      const fim = r.getBoundingClientRect().right;
      const cols = r.querySelectorAll("thead th");
      setFora(passa ? [...cols].filter((c) => c.getBoundingClientRect().right > fim + 2).length : 0);
    };
    ver();
    r.addEventListener("scroll", ver, { passive: true });
    const o = typeof ResizeObserver === "function" ? new ResizeObserver(ver) : null;
    o?.observe(r);
    return () => {
      r.removeEventListener("scroll", ver);
      o?.disconnect();
    };
  }, [t.linhas.length, larga, foto]);

  if (foto)
    return (
      <div className="vs-tabela">
        <TabelaCrua t={t} />
      </div>
    );
  const dizer = (x: React.ReactNode, some = true) => {
    setAviso(x);
    if (some) setTimeout(() => setAviso((a) => (a === x ? null : a)), 2500);
  };
  const levar = () =>
    copiar(tabelaEmTsv(t), tabelaEmHtml(t)).then(
      () => dizer(<Feito>Tabela copiada</Feito>),
      () => dizer(<span role="alert">Não consegui copiar a tabela.</span>),
    );
  const planilha = async () => {
    if (!arquivos) return;
    try {
      const { nome, dados } = await arquivos.api.planilhaDaTabela(titulo, emTextos(t), !!t.total);
      const bytes = Uint8Array.from(atob(dados), (c) => c.charCodeAt(0));
      const r = await salvarConteudo(nome, new Blob([bytes]), "documentos");
      if (r === "nao_salvou") dizer(<span role="alert">Não consegui salvar nessa pasta.</span>, false);
      else if (r === "baixando") dizer(<span role="status">O navegador está baixando a cópia.</span>);
      else if (r)
        dizer(
          <>
            <Feito>{`Salva em ${r.onde}.`}</Feito>
            {r.mostrar && (
              <button type="button" className="vs-bt" onClick={r.mostrar}>
                Mostrar na pasta
              </button>
            )}
          </>,
          false,
        );
      setGrande(false);
    } catch {
      dizer(<span role="alert">Não consegui fazer a planilha agora. Tente de novo.</span>, false);
    }
  };
  const salvarFoto = () => (t.linhas.length > LINHAS_NA_FOTO ? setGrande(true) : f.salvar());
  const botoes = !chegando && (
    <>
      {comprida ? (
        <button type="button" className="vs-bt" onClick={() => setAberta(true)}>
          <Ic n="down" t={16} e="2" />
          {`Mostrar as ${t.linhas.length} linhas`}
        </button>
      ) : (
        <button type="button" className="vs-bt" onClick={levar}>
          <Ic n="copiar" t={16} e="2" />
          Copiar
        </button>
      )}
      {arquivos && (
        <button type="button" className="vs-bt" onClick={planilha}>
          <Ic n="baixar" t={16} e="2" />
          Salvar como planilha
        </button>
      )}
      {!comprida && (
        <button type="button" className="vs-bt" onClick={salvarFoto}>
          <Ic n="foto" t={16} e="2" />
          Salvar como foto
        </button>
      )}
    </>
  );
  return (
    <div className={`vs-tabela${larga ? " larga" : ""}${fora ? " falta" : ""}`} data-sem-copia-fora>
      <div className="vs-rola" ref={rola} tabIndex={larga ? 0 : undefined}>
        <TabelaCrua t={t} linhas={comprida ? LINHAS_A_MOSTRA : undefined} chegando={chegando} />
      </div>
      {grande ? (
        <div className="vs-grande" role="alert">
          {`São ${t.linhas.length} linhas, e numa foto não daria para ler.`}
          <span>
            <button type="button" className="lb-btn" onClick={planilha}>
              Salvar como planilha
            </button>
            <button
              type="button"
              className="lb-btn sec"
              onClick={() => {
                setGrande(false);
                f.salvar({ ...bloco, tabela: { ...t, linhas: t.linhas.slice(0, 10), total: undefined } });
              }}
            >
              Foto só das 10 primeiras
            </button>
          </span>
        </div>
      ) : (
        !chegando && (
          <div className="vs-tabela-pe" data-sem-copia>
            {aviso ??
              (f.recado ? <FaixaDeFoto f={f} /> : null) ??
              (larga ? (
                <>
                  {fora > 0 && `Role para o lado para ver mais ${fora} ${fora === 1 ? "coluna" : "colunas"}.`}
                  <button type="button" className="vs-bt" onClick={() => setMaior(true)}>
                    <Ic n="tela" t={16} e="2" />
                    Abrir maior
                  </button>
                </>
              ) : (
                botoes
              ))}
          </div>
        )
      )}
      {maior && (
        <Maior
          titulo={titulo}
          sub={`Tabela, ${t.linhas.length} linhas`}
          classe="tabela"
          foto={f}
          aoFechar={() => setMaior(false)}
          acoes={
            <>
              <button type="button" className="lb-btn sec" onClick={levar}>
                <Ic n="copiar" t={16} e="2" />
                Copiar
              </button>
              {arquivos && (
                <button type="button" className="lb-btn sec" onClick={planilha}>
                  Salvar como planilha
                </button>
              )}
              <button type="button" className="lb-btn sec" onClick={salvarFoto}>
                Salvar como foto
              </button>
            </>
          }
        >
          <TabelaCrua t={t} />
        </Maior>
      )}
    </div>
  );
}

export const Feito = ({ children }: { children: React.ReactNode }) => (
  <span role="status" className="vs-ok">
    <Ic n="check" t={16} e="2.4" />
    {children}
  </span>
);
