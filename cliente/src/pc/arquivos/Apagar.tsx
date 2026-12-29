/** Apagar um arquivo da conversa: diz o que sai e, se ela aprendeu algo com ele, pergunta se esquece junto. */
import { useEffect, useRef, useState } from "react";
import { type AntesDeApagar, type Arquivo, ErroDaApi, perguntaApagar } from "../../nucleo";
import { useArquivos } from "./contexto";
import { useEstiloArquivos } from "./pecas";

export function useDialogo(aoFechar: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const antes = document.activeElement as HTMLElement | null;
    const fechou = () => {
      fechar.current();
      if (antes?.isConnected) antes.focus();
    };
    d.addEventListener("close", fechou);
    d.showModal();
    return () => d.removeEventListener("close", fechou);
  }, []);
  return ref;
}

export function Apagar({
  arquivo,
  aoFechar,
}: {
  arquivo: Pick<Arquivo, "id" | "nome">;
  aoFechar: (apagou: boolean) => void;
}) {
  const { api } = useArquivos();
  useEstiloArquivos();
  const apagou = useRef(false);
  const dlg = useDialogo(() => aoFechar(apagou.current));
  const [antes, setAntes] = useState<AntesDeApagar | null>(null);
  const [esquecer, setEsquecer] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api.antesDeApagarArquivo(arquivo.id).then(setAntes, (e: Error) => setErro(e.message));
  }, [api, arquivo.id]);

  async function apagar() {
    setOcupado(true);
    try {
      await api.apagarArquivo(arquivo.id, !!antes?.lembrancas && esquecer);
      apagou.current = true;
      dlg.current?.close();
    } catch (e) {
      setErro(e instanceof ErroDaApi && e.codigo ? e.message : "Alguma coisa deu errado aqui. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }
  const p = antes && perguntaApagar(antes);
  return (
    <dialog ref={dlg} className="aq-apagar" aria-label={erro ? "Não consegui apagar" : `Apagar ${arquivo.nome}?`}>
      <div>
        {erro !== null ? (
          <>
            <h2>Não consegui apagar</h2>
            <p role="alert">{erro}</p>
            <div className="aq-botoes">
              <button className="lb-btn sec" type="button" onClick={() => dlg.current?.close()}>
                Deixar para depois
              </button>
              <button className="lb-btn" type="button" disabled={ocupado} onClick={apagar}>
                Tentar de novo
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>{`Apagar ${arquivo.nome}?`}</h2>
            {p && <p>{p.texto}</p>}
            {p?.aprendi && (
              <>
                <label>
                  <input type="checkbox" checked={esquecer} onChange={(e) => setEsquecer(e.target.checked)} />
                  Esquecer também o que aprendi com ele
                </label>
                <p className="aq-aprendi">{p.aprendi}</p>
              </>
            )}
            <div className="aq-botoes">
              <button className="lb-btn sec" type="button" onClick={() => dlg.current?.close()}>
                Manter
              </button>
              <button className="lb-btn perigo" type="button" disabled={!p || ocupado} onClick={apagar}>
                Apagar
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
