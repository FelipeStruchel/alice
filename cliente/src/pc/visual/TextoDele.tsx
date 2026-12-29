/** O que ele escreve: fica como digitou. Só as crases ganham forma, e uma mensagem enorme encolhe. */
import { useState } from "react";
import { type FotoDaMensagem, fraseDaFoto, partesDaMensagem } from "../../nucleo";
import { Ic } from "../pecas";
import { CaixaDeCodigo } from "./Codigo";
import { useEstiloVisual } from "./contexto";

const LINHAS = 12;
const LETRAS_POR_LINHA = 62;
const comprida = (t: string) =>
  t.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / LETRAS_POR_LINHA)), 0) > LINHAS;

export const temForma = (t: string) => t.includes("`") || comprida(t);

export function TextoDele({ texto }: { texto: string }) {
  useEstiloVisual();
  return (
    <>
      {partesDaMensagem(texto).map((p, i) =>
        p.t === "codigo" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: partes na ordem da mensagem
          <div key={i} className="vs">
            <CaixaDeCodigo b={p} soCopiar />
          </div>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: partes na ordem da mensagem
          <Balao key={i} fios={p.c} longo={comprida(p.texto)} />
        ),
      )}
    </>
  );
}

function Balao({ fios, longo }: { fios: { cod: boolean; v: string }[]; longo: boolean }) {
  const [aberto, setAberto] = useState(false);
  const miolo = fios.map((f, i) =>
    f.cod ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
      <code key={i} className="vs-cod">
        {f.v}
      </code>
    ) : (
      f.v
    ),
  );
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
