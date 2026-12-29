/** "Abrir maior": a mesma peça ocupando a janela. Fecha com Esc, no X ou clicando fora. */
import { createPortal } from "react-dom";
import { useDialogo } from "../arquivos/Apagar";
import { Ic } from "../pecas";
import { useEstiloVisual } from "./contexto";
import { FaixaDeFoto, type Foto } from "./foto";

export function Maior({
  titulo,
  sub,
  acoes,
  classe = "",
  tamanho = "",
  foto,
  aoFechar,
  children,
}: {
  titulo: string;
  sub?: string;
  acoes?: React.ReactNode;
  classe?: string;
  tamanho?: "" | "media";
  foto?: Foto;
  aoFechar: () => void;
  children: React.ReactNode;
}) {
  useEstiloVisual();
  const dlg = useDialogo(aoFechar);
  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc já fecha o dialog; isto é o clique no fundo
    <dialog
      ref={dlg}
      className={`vs-maior ${tamanho}`}
      aria-label={titulo}
      onClick={(e) => e.target === dlg.current && dlg.current?.close()}
    >
      <div className="vs-janela">
        <header>
          <div>
            <h2>{titulo}</h2>
            {sub && <span className="sub">{sub}</span>}
          </div>
          {acoes}
          <button className="vs-fecha" type="button" aria-label="Fechar" onClick={() => dlg.current?.close()}>
            <Ic n="x" t={22} e="2" />
          </button>
        </header>
        {foto?.recado && (
          <div className="vs-recado">
            <FaixaDeFoto f={foto} />
          </div>
        )}
        <div className={`vs-corpo ${classe}`}>
          <div className="vs">{children}</div>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

/** O par Desenho e Código, Página e Código, Formatado e Texto original. */
export function Duas({ nomes, on, mudar }: { nomes: [string, string]; on: 0 | 1; mudar: (n: 0 | 1) => void }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: dois botões que se alternam, sem formulário
    <span className="vs-duas" role="group" aria-label="Como mostrar">
      {nomes.map((n, i) => (
        <button key={n} type="button" aria-pressed={on === i} onClick={() => mudar(i as 0 | 1)}>
          {n}
        </button>
      ))}
    </span>
  );
}
