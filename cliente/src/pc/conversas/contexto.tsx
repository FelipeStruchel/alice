/** Buscar, renomear e fixar conversas no PC: o que a barra lateral, o alto da conversa e a busca dividem. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ListaDeConversas } from "../../comum/useConversas";
import { type ApiAlice, type Conversa, fraseVoltou, nomeDaConversa } from "../../nucleo";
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

const BARRA_MS = 10_000;
type Barra = { texto: string; acao: string; fazer: () => void };
/** Para onde ir quando a resposta em curso terminar. */
export type Espera = { hash: string; nome: string };

export type Conversas = ListaDeConversas & {
  api: ApiAlice;
  /** a conversa com o campo do nome aberto na barra */
  renomeando: string | null;
  editarNaBarra: (id: string | null) => void;
  /** Levanta o erro: o campo continua aberto. */
  darNome: (c: Conversa, titulo: string) => Promise<void>;
  porNoAlto: (c: Conversa, posicao?: number) => void;
  tirarDoAlto: (c: Conversa) => void;
  mover: (c: Conversa, posicao: number) => void;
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
  const [barra, setBarra] = useState<Barra | null>(null);
  const [busca, setBusca] = useState<{ q: string; n: number } | null>(null);
  const [espera, setEspera] = useState<Espera | null>(null);
  const { renomear, fixar } = lista;

  const mostrar = useCallback(
    (texto: string, acao: string, fazer: () => void) => {
      setBarra({ texto, acao, fazer });
      anunciar(texto);
    },
    [anunciar],
  );
  useEffect(() => {
    if (!barra) return;
    const t = setTimeout(() => setBarra(null), BARRA_MS);
    return () => clearTimeout(t);
  }, [barra]);

  const darNome = useCallback(
    async (c: Conversa, titulo: string) => {
      await renomear(c.id, titulo);
      const devolver = () => {
        setBarra(null);
        renomear(c.id, c.titulo, c.nome_de).catch(() =>
          mostrar("Não consegui desfazer agora.", "Tentar de novo", devolver),
        );
      };
      mostrar(`Agora ela se chama ${titulo}.`, "Desfazer", devolver);
    },
    [renomear, mostrar],
  );

  const ordem = useRef<Conversa[]>([]);
  ordem.current = lista.lista ?? [];
  const mudarFixada = useCallback(
    (c: Conversa, sim: boolean, posicao: number | undefined, frase: string | null) => {
      const era = ordem.current.filter((x) => x.fixada).findIndex((x) => x.id === c.id);
      const tentar = () => {
        setBarra(null);
        fixar(c.id, sim, posicao).then(
          () => {
            if (!frase) return;
            const devolver = () => {
              setBarra(null);
              fixar(c.id, !sim, sim ? undefined : era).catch(() =>
                mostrar("Não consegui desfazer agora.", "Tentar de novo", devolver),
              );
            };
            mostrar(frase, "Desfazer", devolver);
          },
          () => mostrar(sim ? "Não consegui fixar agora." : "Não consegui tirar agora.", "Tentar de novo", tentar),
        );
      };
      tentar();
    },
    [fixar, mostrar],
  );
  const porNoAlto = useCallback(
    (c: Conversa, posicao?: number) => mudarFixada(c, true, posicao, `Fixei ${nomeDaConversa(c)}.`),
    [mudarFixada],
  );
  const tirarDoAlto = useCallback((c: Conversa) => mudarFixada(c, false, undefined, fraseVoltou(c)), [mudarFixada]);
  const mover = useCallback((c: Conversa, posicao: number) => mudarFixada(c, true, posicao, null), [mudarFixada]);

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
      api,
      renomeando,
      editarNaBarra,
      darNome,
      porNoAlto,
      tirarDoAlto,
      mover,
      procurar,
      abrir,
      espera,
      pararEAbrir,
    }),
    [lista, api, renomeando, darNome, porNoAlto, tirarDoAlto, mover, procurar, abrir, espera, pararEAbrir],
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
