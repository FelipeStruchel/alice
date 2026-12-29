/**
 * O que qualquer tela do celular faz com um arquivo: abrir a prévia, compartilhar, salvar e apagar. O que ele já abriu
 * fica guardado no celular e continua abrindo com o PC desligado.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Alert, AppState } from "react-native";
import {
  type AlvoPrevia,
  type ApiAlice,
  type Arquivo,
  FilaDeAnexos,
  fraseTambemAprendi,
  LIMITE_CELULAR,
  type Previa,
  perguntaApagar,
  trazerArquivo,
} from "../../nucleo";
import { useConexao } from "../conexao";
import {
  cabe,
  compartilhar,
  esquecerCopia,
  guardado,
  guardarPrevia,
  previaGuardada,
  receber,
  salvar,
} from "./aparelho";
import { PreviaCelular } from "./Previa";

export type FotosDaMensagem = Arquivo[];
export type PedidoDePrevia = { pagina?: number; lado?: number; resumo?: boolean };

type Valor = {
  api: ApiAlice;
  pcLigado: boolean;
  /** `conhecido`: o que a tela já sabe dele; `fotos`: as da mesma mensagem, para passar de uma para outra */
  abrir: (alvo: AlvoPrevia, o?: { conhecido?: Arquivo; fotos?: FotosDaMensagem }) => void;
  /** a prévia, do celular se já veio uma vez, ou do PC */
  previa: (alvo: AlvoPrevia, versao: string, o: PedidoDePrevia) => Promise<Previa>;
  apagar: (a: Pick<Arquivo, "id" | "nome">) => void;
  ouvirMudanca: (f: () => void) => () => void;
  avisarQueMudou: () => void;
  /** a fila de envio, que continua valendo se a tela trocar no meio */
  novaFila: (conversa: () => Promise<string>) => FilaDeAnexos;
};

const Contexto = createContext<Valor | null>(null);
export function useArquivos(): Valor {
  const v = useContext(Contexto);
  if (!v) throw new Error("useArquivos fora do ProvedorDeArquivos");
  return v;
}

export function useAoMudarArquivos(f: () => void) {
  const { ouvirMudanca } = useArquivos();
  const atual = useRef(f);
  atual.current = f;
  useEffect(() => ouvirMudanca(() => atual.current()), [ouvirMudanca]);
}

export const versaoDo = (a: { mudado_em?: string | null }) => a.mudado_em ?? "original";
const chaveDaPrevia = (versao: string, o: PedidoDePrevia) => `${versao}-${o.pagina ?? 1}-${o.lado ?? 0}`;

export function ProvedorDeArquivos({ children }: { children: React.ReactNode }) {
  const conexao = useConexao();
  if (conexao.fase !== "pareado") throw new Error("sem pareamento");
  const { api, estado } = conexao;
  const pcLigado = estado.tipo === "pronto" && estado.pcLigado;
  const agora = useRef(estado);
  agora.current = estado;
  const [aberta, setAberta] = useState<{
    alvo: AlvoPrevia;
    conhecido?: Arquivo;
    fotos?: FotosDaMensagem;
    n: number;
  } | null>(null);
  const contador = useRef(0);
  const ouvintes = useRef(new Set<() => void>());

  const abrir = useCallback<Valor["abrir"]>((alvo, o) => {
    contador.current += 1;
    setAberta({ alvo, ...o, n: contador.current });
  }, []);
  const ouvirMudanca = useCallback((f: () => void) => {
    ouvintes.current.add(f);
    return () => {
      ouvintes.current.delete(f);
    };
  }, []);
  const mudou = useCallback(() => {
    for (const f of ouvintes.current) f();
  }, []);

  const previa = useCallback(
    async (alvo: AlvoPrevia, versao: string, o: PedidoDePrevia): Promise<Previa> => {
      if ("pasta" in alvo) return api.previaDaPasta(alvo.pasta, alvo.nome, o);
      const chave = chaveDaPrevia(versao, o);
      const aqui = await previaGuardada(alvo.arquivo, chave);
      if (aqui) return aqui;
      const p = await api.previaDoArquivo(alvo.arquivo, o);
      guardarPrevia(alvo.arquivo, chave, p);
      return p;
    },
    [api],
  );

  const apagar = useCallback(
    async (a: Pick<Arquivo, "id" | "nome">) => {
      try {
        const p = await api.antesDeApagarArquivo(a.id);
        const { titulo, texto } = perguntaApagar(p, true);
        const ir = (esquecer: boolean) => () =>
          api.apagarArquivo(a.id, esquecer).then(
            () => {
              esquecerCopia(a.id);
              AccessibilityInfo.announceForAccessibility("Arquivo apagado.");
              setAberta(null);
              mudou();
            },
            (e: Error) => Alert.alert(`Não consegui apagar ${a.nome}`, e.message),
          );
        const manter = { text: "Manter", style: "cancel" as const };
        Alert.alert(
          titulo,
          [texto, fraseTambemAprendi(p)].filter(Boolean).join(" "),
          p.lembrancas
            ? [
                manter,
                { text: "Apagar só o arquivo", style: "destructive", onPress: ir(false) },
                { text: "Apagar e esquecer", style: "destructive", onPress: ir(true) },
              ]
            : [manter, { text: "Apagar", style: "destructive", onPress: ir(true) }],
        );
      } catch (e) {
        Alert.alert(`Não consegui apagar ${a.nome}`, (e as Error).message);
      }
    },
    [api, mudou],
  );

  const novaFila = useCallback(
    (conversa: () => Promise<string>) =>
      new FilaDeAnexos(api, conversa, {
        pcLigado: () => agora.current.tipo === "pronto" && agora.current.pcLigado,
        online: () => agora.current.tipo === "pronto",
      }),
    [api],
  );

  // Voltou para a Alice: o arquivo pode ter mudado ou sido apagado no PC.
  useEffect(() => {
    const s = AppState.addEventListener("change", (x) => x === "active" && mudou());
    return () => s.remove();
  }, [mudou]);

  const valor = useMemo<Valor>(
    () => ({ api, pcLigado, abrir, previa, apagar, ouvirMudanca, avisarQueMudou: mudou, novaFila }),
    [api, pcLigado, abrir, previa, apagar, ouvirMudanca, mudou, novaFila],
  );
  return (
    <Contexto.Provider value={valor}>
      {children}
      {aberta && (
        <PreviaCelular
          key={aberta.n}
          alvo={aberta.alvo}
          conhecido={aberta.conhecido}
          fotos={aberta.fotos}
          aoFechar={() => setAberta(null)}
        />
      )}
    </Contexto.Provider>
  );
}

/** A fila continua na hora em que a conexão volta ou ele volta para o app. */
export function useRetomar(fila: FilaDeAnexos | undefined) {
  const { pcLigado } = useArquivos();
  useEffect(() => {
    if (pcLigado) fila?.retomar();
  }, [pcLigado, fila]);
  useEffect(() => {
    let fora = false;
    const s = AppState.addEventListener("change", (x) => {
      if (x === "background") fora = true;
      else if (x === "active" && fora) {
        fora = false;
        fila?.retomar(true);
      }
    });
    return () => s.remove();
  }, [fila]);
}

// ------------------------------------------------------------------ trazer do PC, compartilhar e salvar

export type Situacao =
  | { tipo: "trazendo"; veio: number; de: number }
  /** o arquivo está no PC, que está desligado */
  | { tipo: "sem_pc" }
  | { tipo: "nao_veio"; tentar: () => void }
  | { tipo: "salvo"; onde: string }
  | { tipo: "sem_espaco" };

export type ParaAcoes = Pick<Arquivo, "id" | "nome" | "tamanho"> & { mudado_em?: string | null };

/** Só mostra "Trazendo do PC" se demorar. */
const DEMORA_MS = 800;

export function useAcoesDoArquivo(a: ParaAcoes) {
  const { api, pcLigado, abrir, apagar } = useArquivos();
  const [situacao, setSituacao] = useState<Situacao | null>(null);
  const vez = useRef(0);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
      vez.current += 1;
    };
  }, []);
  // o PC ligou: o que esperava por ele pode ser tocado de novo
  useEffect(() => {
    if (pcLigado) setSituacao((s) => (s?.tipo === "sem_pc" ? null : s));
  }, [pcLigado]);
  const mime = useRef("application/octet-stream");

  /** O caminho da cópia neste celular. null: não veio (a tela já diz por quê) ou ele cancelou. */
  async function trazer(depois: () => void): Promise<string | null> {
    const versao = versaoDo(a);
    const aqui = guardado(a.id, versao, a.nome);
    if (aqui) return aqui;
    if (!pcLigado) {
      setSituacao({ tipo: "sem_pc" });
      return null;
    }
    if (!cabe(a.tamanho)) {
      setSituacao({ tipo: "sem_espaco" });
      return null;
    }
    vez.current += 1;
    const minha = vez.current;
    const comecou = Date.now();
    let destino: ReturnType<typeof receber> | null = null;
    try {
      destino = receber(a.id, versao, a.nome);
      setSituacao(null);
      const t = setTimeout(
        () => vez.current === minha && setSituacao({ tipo: "trazendo", veio: 0, de: a.tamanho }),
        DEMORA_MS,
      );
      try {
        for await (const p of trazerArquivo(api, a.id)) {
          if (vez.current !== minha) {
            destino.largar();
            return null;
          }
          mime.current = p.mime;
          await destino.por(p.dados, p.recomecou);
          if (Date.now() - comecou > DEMORA_MS) setSituacao({ tipo: "trazendo", veio: p.veio, de: p.tamanho });
        }
      } finally {
        clearTimeout(t);
      }
      setSituacao(null);
      return destino.pronto();
    } catch {
      destino?.largar();
      if (vivo.current && vez.current === minha)
        setSituacao(cabe(a.tamanho) ? { tipo: "nao_veio", tentar: depois } : { tipo: "sem_espaco" });
      return null;
    }
  }

  async function mandarParaFora() {
    const uri = await trazer(mandarParaFora);
    if (uri) await compartilhar(uri, mime.current, a.nome).catch(() => {}); // ele fechou a lista de apps
  }
  async function guardarNoCelular() {
    const uri = await trazer(guardarNoCelular);
    if (!uri) return;
    try {
      const onde = await salvar(uri, a.nome, mime.current);
      if (!onde) return;
      setSituacao({ tipo: "salvo", onde });
      AccessibilityInfo.announceForAccessibility(`Salvo em ${onde}.`);
    } catch {
      setSituacao(cabe(a.tamanho) ? { tipo: "nao_veio", tentar: guardarNoCelular } : { tipo: "sem_espaco" });
    }
  }
  return {
    situacao,
    /** acima disto o celular não abre; o cartão já diz */
    grande: a.tamanho > LIMITE_CELULAR,
    async abrir(o?: { conhecido?: Arquivo; fotos?: FotosDaMensagem; pagina?: number | null; mudou?: boolean }) {
      if (!pcLigado && !(await temPrevia(a))) return setSituacao({ tipo: "sem_pc" });
      setSituacao((s) => (s?.tipo === "sem_pc" ? null : s));
      abrir({ arquivo: a.id, pagina: o?.pagina, mudou: o?.mudou }, o);
    },
    /** a cópia inteira neste celular, para copiar o texto todo */
    async caminho(): Promise<string> {
      const uri = await trazer(() => {});
      if (!uri) throw new Error("não veio");
      return uri;
    },
    compartilhar: mandarParaFora,
    salvar: guardarNoCelular,
    cancelar() {
      vez.current += 1;
      setSituacao(null);
    },
    apagar: () => apagar(a),
  };
}
export type AcoesDoArquivo = ReturnType<typeof useAcoesDoArquivo>;

/** O tamanho em que a prévia chega: dá para ler no celular e cabe num envelope do relay. */
export const LADO_DA_PREVIA = 1400;
const temPrevia = async (a: ParaAcoes) =>
  !!(await previaGuardada(a.id, chaveDaPrevia(versaoDo(a), { pagina: 1, lado: LADO_DA_PREVIA })));
