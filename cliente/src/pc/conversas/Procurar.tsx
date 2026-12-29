/** "Procurar conversa": a caixa que abre com o botão da barra ou com Ctrl K, de qualquer tela. */
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type BuscaDeConversas, useBuscaDeConversas } from "../../comum/useConversas";
import { type Conversa, FRASES_CONVERSAS, nomeDaConversa, quantasConversas } from "../../nucleo";
import { useEstiloFrentes } from "../frentes/comum";
import { useEstiloLembretes } from "../lembretes/comum";
import { Ic } from "../pecas";
import { hashDaConversa, hashDoSabe } from "../rotas";
import { Achado } from "./Achado";
import { fraseDaEspera, hashDoTrecho, useDasConversas, useEstiloConversas } from "./contexto";

const ULTIMAS = 5;
const ABERTAS = "alice.abertas";

/** Quando ele abriu cada conversa pela última vez, neste computador. */
function abertas(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(ABERTAS) ?? "{}");
  } catch {
    return {};
  }
}
export function lembrarQueAbriu(id: string) {
  try {
    const novas = Object.entries({ ...abertas(), [id]: new Date().toISOString() })
      .sort(([, a], [, b]) => b.localeCompare(a))
      .slice(0, 50);
    localStorage.setItem(ABERTAS, JSON.stringify(Object.fromEntries(novas)));
  } catch {
    /* sem onde guardar: vale a ordem da lista */
  }
}
export function ultimasAbertas(cs: Conversa[], n = ULTIMAS): Conversa[] {
  const a = abertas();
  const quando = (c: Conversa) => Math.max(Date.parse(c.atualizada_em), Date.parse(a[c.id] ?? "") || 0);
  return [...cs].sort((x, y) => quando(y) - quando(x)).slice(0, n);
}

/** O campo, com a lista que ele comanda. Sem `aoEscolher`, o Enter fica para o diálogo em que o campo está. */
export function CampoDaBusca({
  texto,
  mudar,
  itens,
  sel,
  setSel,
  lista,
  aoEscolher,
  menor,
}: {
  texto: string;
  mudar: (t: string) => void;
  itens: Conversa[];
  sel: number;
  setSel: (n: number) => void;
  lista: string;
  aoEscolher?: (c: Conversa) => void;
  menor?: boolean;
}) {
  const campo = useRef<HTMLInputElement>(null);
  return (
    <div className={menor ? "cv-campo menor" : "cv-campo"}>
      <Ic n="search" t={22} e="2" />
      <input
        ref={campo}
        type="text"
        role="combobox"
        aria-label="Procurar conversa"
        aria-expanded={itens.length > 0}
        aria-controls={lista}
        aria-activedescendant={itens[sel] ? `${lista}-${sel}` : undefined}
        placeholder="Procurar conversa"
        autoComplete="off"
        spellCheck={false}
        maxLength={200}
        value={texto}
        onChange={(e) => mudar(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown") setSel(Math.min(sel + 1, itens.length - 1));
          else if (e.key === "ArrowUp") setSel(Math.max(sel - 1, 0));
          else if (e.key === "Enter" && aoEscolher) itens[sel] && aoEscolher(itens[sel]);
          else return;
          e.preventDefault();
        }}
      />
      {texto && (
        <button
          type="button"
          aria-label="Limpar"
          onClick={() => {
            mudar("");
            campo.current?.focus();
          }}
        >
          <Ic n="x" t={18} e="2" />
        </button>
      )}
    </div>
  );
}

/** Rola a lista para a escolhida continuar à vista. */
export function useAVista(lista: string, sel: number) {
  useEffect(() => {
    document.getElementById(`${lista}-${sel}`)?.scrollIntoView?.({ block: "nearest" });
  }, [lista, sel]);
}

export function Procurando() {
  return (
    <div aria-busy="true" role="status" aria-label="Procurando" className="cv-ossos">
      {[
        [42, 82],
        [34, 74],
        [48, 66],
      ].map(([a, b]) => (
        <span key={a}>
          <i style={{ width: `${a}%`, height: 15 }} />
          <i style={{ width: `${b}%` }} />
        </span>
      ))}
    </div>
  );
}

export function NaoProcurou({ tentar }: { tentar: BuscaDeConversas["tentar"] }) {
  return (
    <div className="cv-ruim" role="alert">
      <Ic n="alert" t={20} e="2" />
      <div>
        <strong>{FRASES_CONVERSAS.naoProcurou}</strong> {FRASES_CONVERSAS.guardadas}
        <p>
          <button type="button" className="lb-btn sec" onClick={tentar}>
            Tentar de novo
          </button>
        </p>
      </div>
    </div>
  );
}

export function Procurar({ inicial, aoFechar }: { inicial: string; aoFechar: () => void }) {
  useEstiloConversas();
  useEstiloLembretes();
  useEstiloFrentes();
  const { api, lista: conversas, abrir, espera, pararEAbrir } = useDasConversas();
  const [texto, setTexto] = useState(inicial);
  const [sel, setSel] = useState(0);
  const busca = useBuscaDeConversas(api, texto);
  const dlg = useRef<HTMLDialogElement>(null);
  const lista = useId();
  const q = texto.trim();
  const [ultimas] = useState(() => ultimasAbertas(conversas ?? []));
  const { achadas, demorando, erro } = busca;
  const itens = q ? (erro ? [] : (achadas?.itens ?? [])) : ultimas;
  useAVista(lista, sel);

  // biome-ignore lint/correctness/useExhaustiveDependencies: abre uma vez só, como ../dialogo.tsx
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    const antes = document.activeElement as HTMLElement | null;
    const fechou = () => {
      aoFechar();
      if (antes?.isConnected) antes.focus();
    };
    d.addEventListener("close", fechou);
    d.showModal();
    const campo = d.querySelector("input");
    campo?.focus();
    campo?.select();
    return () => d.removeEventListener("close", fechou);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: resultado novo: a primeira volta a ser a escolhida
  useEffect(() => setSel(0), [achadas]);

  const escolher = (c: Conversa) => {
    const trecho = q ? achadas?.itens.find((x) => x.id === c.id)?.trecho : null;
    abrir(trecho ? hashDoTrecho(c.id, trecho.mensagem_id, q) : hashDaConversa(c.id), nomeDaConversa(c));
  };
  const nenhuma = !!q && !!achadas && !achadas.itens.length && !erro && !demorando;
  const cheia = !!q && !!achadas && achadas.total > achadas.itens.length;
  let miolo: React.ReactNode = null;
  if (q && erro) miolo = <NaoProcurou tentar={busca.tentar} />;
  else if (q && demorando && !achadas?.itens.length) miolo = <Procurando />;
  else if (nenhuma)
    miolo = (
      <div className="cv-nenhuma">
        <h2>{`Nenhuma conversa tem "${achadas.q}"`}</h2>
        <p>
          Aqui eu procuro pelas palavras que você e eu escrevemos. Tente outra, ou deixe que eu procure pelo sentido em
          tudo o que eu sei, incluindo o WhatsApp.
        </p>
        <a className="lb-btn" href={hashDoSabe({}, achadas.q)} onClick={() => dlg.current?.close()}>
          Procurar no que a Alice sabe
        </a>
      </div>
    );
  else if (itens.length)
    miolo = (
      <>
        <h2 className="cv-rotulo" aria-live="polite">
          {q ? quantasConversas(achadas?.total ?? 0) : "Abertas por último"}
        </h2>
        <div id={lista} role="listbox" tabIndex={-1} aria-label="Conversas" className="cv-achados">
          {itens.map((c, i) => (
            <Achado
              key={c.id}
              id={`${lista}-${i}`}
              c={c}
              q={q ? (achadas?.q ?? "") : ""}
              escolhida={i === sel}
              aoPassar={() => setSel(i)}
              aoEscolher={() => {
                setSel(i);
                escolher(c);
              }}
            />
          ))}
        </div>
      </>
    );
  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: clique fora fecha; no teclado é o Esc
    <dialog
      ref={dlg}
      className="cv-busca"
      aria-label="Procurar conversa"
      onClick={(e) => e.target === dlg.current && dlg.current?.close()}
    >
      <div className="cv-busca-miolo">
        <CampoDaBusca
          texto={texto}
          mudar={(t) => {
            setTexto(t);
            setSel(0);
          }}
          itens={itens}
          sel={sel}
          setSel={setSel}
          lista={lista}
          aoEscolher={escolher}
        />
        {miolo && <div className="cv-resultado">{miolo}</div>}
        {espera ? (
          <div className="cv-espera" role="status">
            <span>{fraseDaEspera(espera)}</span>
            <button type="button" className="lb-link menor" onClick={pararEAbrir}>
              Parar e abrir agora
            </button>
          </div>
        ) : cheia ? (
          <p className="cv-pe">
            {`Mostrei as ${achadas.itens.length} primeiras. Escreva mais uma palavra para chegar mais perto.`}
          </p>
        ) : (
          itens.length > 0 && (
            <p className="cv-pe">
              <strong>↑ ↓</strong> para escolher, <strong>Enter</strong> para abrir, <strong>Esc</strong> para fechar
            </p>
          )
        )}
      </div>
    </dialog>,
    document.body,
  );
}
