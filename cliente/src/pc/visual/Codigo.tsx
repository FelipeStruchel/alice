/** A caixinha de código: copiar, salvar, quebrar linhas e abrir o que é comprido. A Alice nunca roda o que está aqui. */
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  type Bloco,
  CORES_DO_CODIGO,
  colorir,
  ehTerminal,
  nomeDaLinguagem,
  nomeParaSalvar,
  type PedacoDeCodigo,
  porLinha,
} from "../../nucleo";
import { Ic } from "../pecas";
import { copiar, type Salvo, salvarConteudo, useMensagem } from "./contexto";

export const LINHAS_A_MOSTRA = 20;
const QUEBRA = "alice.quebrarLinhas";
const quebrando = () => {
  try {
    return localStorage.getItem(QUEBRA) === "1";
  } catch {
    return false;
  }
};

const Pedacos = ({ ps }: { ps: PedacoDeCodigo[] }) =>
  ps.map((p, i) =>
    p.t ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do código
      <span key={i} style={{ color: CORES_DO_CODIGO[p.t] }}>
        {p.v}
      </span>
    ) : (
      p.v
    ),
  );

/** O código com as cores; com `numeros`, os números não vão na cópia. */
export const Codigo = memo(function Codigo({
  codigo,
  lang,
  numeros,
}: {
  codigo: string;
  lang: string;
  numeros?: boolean;
}) {
  const ps = useMemo(() => colorir(codigo, lang), [codigo, lang]);
  if (!numeros) return <Pedacos ps={ps} />;
  return porLinha(ps).map((l, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: linhas na ordem do arquivo
    <span key={i}>
      <span className="vs-num-linha" aria-hidden="true">
        {i + 1}
      </span>
      <Pedacos ps={l} />
      {"\n"}
    </span>
  ));
});

export function CaixaDeCodigo({
  b,
  vivo,
  soCopiar,
}: {
  b: Extract<Bloco, { t: "codigo" }>;
  vivo?: boolean;
  /** o código que ele mesmo mandou */
  soCopiar?: boolean;
}) {
  const { parada } = useMensagem();
  const pre = useRef<HTMLPreElement>(null);
  const [quebra, setQuebra] = useState(quebrando);
  const [larga, setLarga] = useState(false);
  const [noFim, setNoFim] = useState(false);
  const [aberta, setAberta] = useState(false);
  const [copiou, setCopiou] = useState<"" | "sim" | "nao">("");
  const [salvo, setSalvo] = useState<Salvo>(null);
  const linhas = b.codigo.split("\n").length;
  const comprida = !vivo && linhas > LINHAS_A_MOSTRA && !aberta;
  const nome = b.nome || nomeDaLinguagem(b.lang);
  const incompleta = parada && !b.fechado;

  // biome-ignore lint/correctness/useExhaustiveDependencies: mede de novo quando o código ou o jeito muda
  useLayoutEffect(() => {
    const p = pre.current;
    if (!p) return;
    const ver = () => {
      if (!quebra) setLarga(p.scrollWidth > p.clientWidth + 1);
      setNoFim(p.scrollLeft + p.clientWidth >= p.scrollWidth - 2);
    };
    ver();
    if (typeof ResizeObserver !== "function") return;
    const o = new ResizeObserver(ver);
    o.observe(p);
    return () => o.disconnect();
  }, [b.codigo, quebra, aberta]);

  const levar = async () => {
    try {
      await copiar(b.codigo);
      setCopiou("sim");
      setTimeout(() => setCopiou(""), 2000);
    } catch {
      setCopiou("nao");
      const s = getSelection();
      if (pre.current && s) {
        s.removeAllRanges();
        const r = document.createRange();
        r.selectNodeContents(pre.current);
        s.addRange(r);
      }
    }
  };
  const salvar = async () => {
    const r = await salvarConteudo(
      nomeParaSalvar(b.nome, b.lang),
      new Blob([`${b.codigo}\n`], { type: "text/plain" }),
      "documentos",
    );
    if (r) setSalvo(r);
  };
  const pe = incompleta ? (
    <span>O código parou aqui e está incompleto.</span>
  ) : copiou === "nao" ? (
    <span role="alert">
      {`Não consegui copiar. Selecionei o código, é só apertar ${/Mac/.test(navigator.platform) ? "Command" : "Ctrl"}+C.`}
    </span>
  ) : salvo === "nao_salvou" ? (
    <>
      <span role="alert">Não consegui salvar nessa pasta.</span>
      <button type="button" onClick={salvar}>
        Escolher outra pasta
      </button>
    </>
  ) : salvo === "baixando" ? (
    <span role="status">O navegador está baixando a cópia.</span>
  ) : salvo ? (
    <>
      <span role="status" className="ok">
        <Ic n="check" t={16} e="2.4" />
        {`Salvo em ${salvo.onde}, como ${salvo.nome}`}
      </span>
      {salvo.mostrar && (
        <button type="button" onClick={salvo.mostrar}>
          Mostrar na pasta
        </button>
      )}
    </>
  ) : null;
  return (
    <figure className="vs-caixa" aria-label={nome ? `Código: ${nome}` : "Código"}>
      <figcaption>
        <span>{nome}</span>
        {!vivo && nome && (larga || quebra) && !incompleta && (
          <button
            type="button"
            onClick={() => {
              try {
                localStorage.setItem(QUEBRA, quebra ? "0" : "1");
              } catch {
                /* sem onde guardar: vale só nesta caixa */
              }
              setQuebra(!quebra);
            }}
          >
            {quebra ? "Voltar a uma linha" : "Quebrar linhas"}
          </button>
        )}
        {!vivo && (
          <button type="button" className={copiou === "sim" ? "ok" : undefined} onClick={levar}>
            <Ic n={copiou === "sim" ? "check" : "copiar"} t={16} e="2" />
            <span role={copiou === "sim" ? "status" : undefined}>{copiou === "sim" ? "Copiado" : "Copiar"}</span>
          </button>
        )}
        {!vivo && !incompleta && !soCopiar && nome && !ehTerminal(b.lang) && (
          <button type="button" onClick={salvar}>
            <Ic n="baixar" t={16} e="2" />
            Salvar
          </button>
        )}
      </figcaption>
      <div className={`vs-miolo${larga && !quebra ? " mais-largo" : ""}${noFim ? " no-fim" : ""}`}>
        <pre
          ref={pre}
          className={`vs-pre${quebra || !nome ? " quebra" : ""}${comprida ? " corta" : ""}`}
          tabIndex={larga && !quebra ? 0 : undefined}
          onScroll={(e) => {
            const p = e.currentTarget;
            setNoFim(p.scrollLeft + p.clientWidth >= p.scrollWidth - 2);
          }}
        >
          <Codigo codigo={b.codigo} lang={b.lang} />
          {vivo && <span className="cursor" aria-hidden="true" />}
        </pre>
        {comprida && <div className="vs-some" aria-hidden="true" />}
      </div>
      {(comprida || pe) && (
        <div className="vs-caixa-pe">
          {comprida && (
            <button type="button" onClick={() => setAberta(true)}>
              <Ic n="down" t={16} e="2" />
              {`Mostrar as ${linhas} linhas`}
            </button>
          )}
          {pe}
        </div>
      )}
    </figure>
  );
}
