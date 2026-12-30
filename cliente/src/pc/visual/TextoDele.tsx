/** O que ele escreve: fica como digitou. Só as crases ganham forma, e uma mensagem enorme encolhe. */
import { useContext, useMemo, useState } from "react";
import {
  type FotoDaMensagem,
  fraseDaFoto,
  type Marcacao,
  marcarDele,
  type ParteDele,
  partesDaMensagem,
  pedacosEscondidos,
} from "../../nucleo";
import { Ic } from "../pecas";
import { CaixaDeCodigo } from "./Codigo";
import { Achando, useEstiloVisual } from "./contexto";
import { Acha, CaixaAchada } from "./Texto";

const LINHAS = 12;
const LETRAS_POR_LINHA = 62;
const comprida = (t: string) =>
  t.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / LETRAS_POR_LINHA)), 0) > LINHAS;

export const temForma = (t: string) => t.includes("`") || t.includes("[REDIGIDO:") || comprida(t);

type Pedacos = Extract<ParteDele, { t: "texto" }>["c"];

function usePartes(texto: string, achou?: Marcacao) {
  return useMemo(() => {
    const ps = partesDaMensagem(texto);
    return achou ? marcarDele(ps, achou) : ps;
  }, [texto, achou]);
}

/** Uma mensagem curta dele, com o que a busca achou. */
export function SoFrase({ texto, achou }: { texto: string; achou: Marcacao }) {
  return usePartes(texto, achou).map((p) => (p.t === "texto" ? <Miolo key="frase" fios={p.c} /> : null));
}

export function TextoDele({ texto, achou }: { texto: string; achou?: Marcacao }) {
  useEstiloVisual();
  return (
    <>
      {usePartes(texto, achou).map((p, i) =>
        p.t === "codigo" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: partes na ordem da mensagem
          <div key={i} className="vs">
            <CaixaAchada n={p.acha}>
              <CaixaDeCodigo b={p} soCopiar />
            </CaixaAchada>
          </div>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: partes na ordem da mensagem
          <Balao key={i} fios={p.c} longo={comprida(p.texto)} />
        ),
      )}
    </>
  );
}

function Miolo({ fios }: { fios: Pedacos }) {
  // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
  return fios.map((f, i) => <Pedaco key={i} f={f} />);
}

function Pedaco({ f }: { f: Pedacos[number] }) {
  if (f.acha === undefined && f.v.includes("[REDIGIDO:"))
    return pedacosEscondidos(f.v).map((p, i) =>
      p.escondido ? (
        // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
        <span key={i} className="vs-escondido">
          {p.texto}
        </span>
      ) : (
        p.texto
      ),
    );
  const v = f.acha === undefined ? f.v : <Acha n={f.acha} v={f.v} />;
  return f.cod ? <code className="vs-cod">{v}</code> : v;
}

function Balao({ fios, longo }: { fios: Pedacos; longo: boolean }) {
  const [abriu, setAberto] = useState(false);
  // procurando, a mensagem comprida abre: o trecho pode estar no fim dela
  const achando = useContext(Achando) !== null && fios.some((f) => f.acha !== undefined);
  const aberto = abriu || achando;
  const miolo = <Miolo fios={fios} />;
  if (!longo) return <p>{miolo}</p>;
  return (
    <div className="vs-comprida">
      <p className={aberto ? undefined : "corta"}>{miolo}</p>
      <button type="button" className="vs-bt" aria-expanded={aberto} onClick={() => setAberto((x) => !x)}>
        <Ic n={aberto ? "up" : "down"} t={16} e="2" />
        {aberto ? "Mostrar menos" : "Mostrar tudo"}
      </button>
    </div>
  );
}

/** "Deixei em Aprovações: Gastos da casa para Marina, pelo WhatsApp." */
export function LinhaDaFoto({ f }: { f: FotoDaMensagem }) {
  useEstiloVisual();
  return (
    <div className="vs-feita" role="status">
      <Ic n={f.estado === "pronta" ? "check" : f.estado === "falhou" ? "alert" : "foto"} t={20} e="2" />
      <span>
        {fraseDaFoto(f)}
        {f.estado === "pronta" && (
          <>
            {" "}
            <a className="vs-link" href="#/aprovacoes">
              Ver em Aprovações
            </a>
          </>
        )}
      </span>
    </div>
  );
}
