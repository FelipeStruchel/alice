import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Pedido de confirmação. Com `campo`, o diálogo pede um valor (senha, por padrão) e devolve o texto digitado.
 * `campo.texto`: campo de texto comum; `campo.opcional`: pode confirmar vazio (devolve ""); `campo.ajuda`: uma linha
 * embaixo do campo.
 */
export type Campo = { rotulo: string; texto?: boolean; opcional?: boolean; dica?: string; ajuda?: string };

export type PedidoConfirmacao = {
  titulo: string;
  trecho?: string;
  texto?: string;
  rotuloSim: string;
  rotuloNao?: string;
  perigo?: boolean;
  campo?: Campo;
};

type Confirmar = {
  (p: PedidoConfirmacao & { campo: Campo }): Promise<string | false>;
  (p: PedidoConfirmacao): Promise<boolean>;
};

const Contexto = createContext<Confirmar | null>(null);

export function useConfirmar(): Confirmar {
  const c = useContext(Contexto);
  if (!c) throw new Error("useConfirmar fora do ProvedorDeDialogo");
  return c;
}

type Aberto = PedidoConfirmacao & { resolver: (v: string | boolean) => void; n: number };

export function ProvedorDeDialogo({ children }: { children: React.ReactNode }) {
  const [abertos, setAbertos] = useState<Aberto[]>([]);
  const contador = useRef(0);
  const confirmar = useCallback(
    (p: PedidoConfirmacao) =>
      new Promise<string | boolean>((resolver) => {
        contador.current += 1;
        const n = contador.current;
        setAbertos((a) => [...a, { ...p, resolver, n }]);
      }),
    [],
  ) as Confirmar;
  const fechar = useCallback((n: number) => setAbertos((a) => a.filter((d) => d.n !== n)), []);
  return (
    <Contexto.Provider value={confirmar}>
      {children}
      {abertos.map((d) => createPortal(<Dialogo key={d.n} pedido={d} aoFechar={() => fechar(d.n)} />, document.body))}
    </Contexto.Provider>
  );
}

function Dialogo({ pedido, aoFechar }: { pedido: Aberto; aoFechar: () => void }) {
  const { titulo, trecho, texto, rotuloSim, rotuloNao = "Manter", perigo = true, campo, resolver } = pedido;
  const dlg = useRef<HTMLDialogElement>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const manter = useRef<HTMLButtonElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: abre uma vez só, como o diálogo antigo
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    const antes = document.activeElement as HTMLElement | null;
    const fechou = () => {
      const sim = d.returnValue === "sim";
      const valor = entrada.current ? entrada.current.value : undefined;
      if (entrada.current) entrada.current.value = "";
      aoFechar();
      if (antes?.isConnected) antes.focus();
      resolver(sim ? (campo ? (valor as string) : true) : false);
    };
    d.addEventListener("close", fechou);
    d.showModal();
    (entrada.current ?? manter.current)?.focus();
    return () => d.removeEventListener("close", fechou);
  }, []);

  return (
    <dialog ref={dlg} aria-labelledby="dlg-t">
      <h2 id="dlg-t">{titulo}</h2>
      {trecho && <p className="trecho">{trecho}</p>}
      {texto && <p className="texto">{texto}</p>}
      {campo && (
        <div className="campo dentro-dialogo">
          <label htmlFor="dlg-campo">{campo.rotulo}</label>
          <input
            ref={entrada}
            id="dlg-campo"
            type={campo.texto ? "text" : "password"}
            autoComplete="off"
            required={!campo.opcional}
            placeholder={campo.dica}
            maxLength={campo.texto ? 500 : undefined}
            aria-describedby={campo.ajuda ? "dlg-ajuda" : undefined}
          />
          {campo.ajuda && (
            <span id="dlg-ajuda" className="dlg-ajuda">
              {campo.ajuda}
            </span>
          )}
        </div>
      )}
      <div className="acoes">
        <button ref={manter} className="btn sec" type="button" onClick={() => dlg.current?.close("nao")}>
          {rotuloNao}
        </button>
        <button
          className={`btn${perigo ? " perigo" : ""}`}
          type="button"
          onClick={() => {
            if (entrada.current && !entrada.current.value && !campo?.opcional) {
              entrada.current.focus();
              return;
            }
            dlg.current?.close("sim");
          }}
        >
          {rotuloSim}
        </button>
      </div>
    </dialog>
  );
}
