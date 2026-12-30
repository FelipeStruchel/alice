/** Buscar, renomear e fixar conversas no PC: o que a barra lateral, o alto da conversa e a busca dividem. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ListaDeConversas } from "../../comum/useConversas";
import { type Mudancas, useMudancas } from "../../comum/useMudancas";
import type { ApiAlice } from "../../nucleo";
import { hashDaConversa } from "../rotas";
import { Procurar } from "./Procurar";

/** Carrega conversas.css uma vez (o app.css aprovado não muda). */
export function useEstiloConversas(ativo = true) {
  useLayoutEffect(() => {
    if (!ativo || document.querySelector('link[data-estilo="conversas"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "conversas.css";
    l.dataset.estilo = "conversas";
    document.head.append(l);
  }, [ativo]);
}

/** Para onde ir quando a resposta em curso terminar. */
export type Espera = { hash: string; nome: string };

export type Conversas = ListaDeConversas &
  Mudancas & {
    api: ApiAlice;
    /** a conversa com o campo do nome aberto na barra */
    renomeando: string | null;
    editarNaBarra: (id: string | null) => void;
    procurar: (q?: string) => void;
    /** Vai na hora ou, se ela está respondendo, assim que terminar. */
    abrir: (hash: string, nome: string) => void;
    espera: Espera | null;
    pararEAbrir: () => void;
  };

const Contexto = createContext<Conversas | null>(null);
export function useDasConversas(): Conversas {
  const c = useContext(Contexto);
  if (!c) throw new Error("useDasConversas fora do ProvedorDeConversas");
  return c;
}
/** Nas telas que também são desenhadas sozinhas nos testes. */
export const useConversasOuNada = () => useContext(Contexto);

type Props = {
  api: ApiAlice;
  /** a conversa em que ela está respondendo agora */
  respondendo: string | null;
  anunciar: (t: string) => void;
  irPara: (hash: string) => void;
  /** quem guarda a lista fora daqui (a casca do PC) */
  lista: ListaDeConversas;
  controle: React.RefObject<Conversas | null>;
  children: React.ReactNode;
};
export function ProvedorDeConversas({ api, respondendo, anunciar, irPara, lista, controle, children }: Props) {
  useEstiloConversas();
  const [renomeando, editarNaBarra] = useState<string | null>(null);
  const [busca, setBusca] = useState<{ q: string; n: number } | null>(null);
  const [espera, setEspera] = useState<Espera | null>(null);

  const mudancas = useMudancas(lista, anunciar, (nome) => `Agora ela se chama ${nome}.`);
  const { barra } = mudancas;

  const vez = useRef(0);
  const procurar = useCallback((q = "") => setBusca({ q, n: ++vez.current }), []);
  const abrir = useCallback(
    (hash: string, nome: string) => {
      if (respondendo) return setEspera({ hash, nome });
      setBusca(null);
      irPara(hash);
    },
    [respondendo, irPara],
  );
  // a resposta terminou: vai para onde ele pediu
  useEffect(() => {
    if (respondendo || !espera) return;
    setEspera(null);
    setBusca(null);
    irPara(espera.hash);
  }, [respondendo, espera, irPara]);
  const pararEAbrir = useCallback(() => {
    if (respondendo) api.parar(respondendo).catch(() => {}); // já terminou: abre do mesmo jeito
  }, [api, respondendo]);

  const valor = useMemo<Conversas>(
    () => ({
      ...lista,
      ...mudancas,
      api,
      renomeando,
      editarNaBarra,
      procurar,
      abrir,
      espera,
      pararEAbrir,
    }),
    [lista, mudancas, api, renomeando, procurar, abrir, espera, pararEAbrir],
  );
  controle.current = valor;

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      e.preventDefault();
      procurar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [procurar]);

  return (
    <Contexto.Provider value={valor}>
      {children}
      {busca && <Procurar key={busca.n} inicial={busca.q} aoFechar={() => setBusca(null)} />}
      {espera && !busca ? (
        <div className="cv-desfazer" role="status">
          <span>{fraseDaEspera(espera)}</span>
          <button type="button" onClick={pararEAbrir}>
            Parar e abrir agora
          </button>
        </div>
      ) : (
        barra && (
          <div className="cv-desfazer" role={barra.acao === "Desfazer" ? "status" : "alert"}>
            <span>{barra.texto}</span>
            <button type="button" onClick={barra.fazer}>
              {barra.acao}
            </button>
          </div>
        )
      )}
    </Contexto.Provider>
  );
}

export const fraseDaEspera = (e: Espera) => `Abro ${e.nome} assim que eu terminar esta resposta.`;

/** Ctrl K no Windows e no Linux, ⌘ K no Mac. */
export const atalho = (tecla: string) => (/Mac/.test(navigator.platform) ? `⌘ ${tecla}` : `Ctrl ${tecla}`);

export const hashDoTrecho = (id: string, mensagem: number, q: string) =>
  `${hashDaConversa(encodeURIComponent(id))}/m/${mensagem}?achar=${encodeURIComponent(q)}`;
