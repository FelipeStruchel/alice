/**
 * O que qualquer tela do PC faz com um arquivo: ver a prévia, abrir no programa do computador, salvar uma cópia, mostrar
 * na pasta e apagar. Abrir, salvar e mostrar saem daqui para o app de PC; num navegador comum, a cópia é baixada.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  type AlvoPrevia,
  type ApiAlice,
  type Arquivo,
  podeEditarFora,
  semPrograma,
  type TipoArquivo,
  trazerArquivo,
} from "../../nucleo";
import { type PonteApp, ponte } from "../appPc";
import { Apagar } from "./Apagar";
import { PreviaDialogo } from "./Previa";

/** O que um arquivo pode ser para o app de PC: um id da conversa, ou um nome dentro de uma pasta liberada. */
export type AlvoArquivo = { id: string } | { pasta: string; nome: string };
export type FotosDaMensagem = Pick<Arquivo, "id" | "nome" | "autor" | "criado_em">[];

type Valor = {
  api: ApiAlice;
  app: PonteApp | null;
  anunciar: (t: string) => void;
  /** `fotos`: as da mesma mensagem, para as setas passarem de uma para outra. */
  abrir: (alvo: AlvoPrevia, fotos?: FotosDaMensagem) => void;
  apagar: (a: Pick<Arquivo, "id" | "nome">) => void;
  /** Algum arquivo ou pasta mudou: a conversa aberta busca de novo. */
  ouvirMudanca: (f: () => void) => () => void;
  mudou: () => void;
};

const Contexto = createContext<Valor | null>(null);
export function useArquivos(): Valor {
  const v = useContext(Contexto);
  if (!v) throw new Error("useArquivos fora do ProvedorDeArquivos");
  return v;
}

/** Para o que também aparece fora do app (a foto que se desenha à parte): sem arquivos, sem as ações deles. */
export const useArquivosOuNada = () => useContext(Contexto);

export function useAoMudarArquivos(f: () => void) {
  const { ouvirMudanca } = useArquivos();
  const atual = useRef(f);
  atual.current = f;
  useEffect(() => ouvirMudanca(() => atual.current()), [ouvirMudanca]);
}

export function ProvedorDeArquivos({
  api,
  anunciar,
  children,
}: {
  api: ApiAlice;
  anunciar: (t: string) => void;
  children: React.ReactNode;
}) {
  const [previa, setPrevia] = useState<{ alvo: AlvoPrevia; fotos?: FotosDaMensagem; n: number } | null>(null);
  const [paraApagar, setParaApagar] = useState<Pick<Arquivo, "id" | "nome"> | null>(null);
  const ouvintes = useRef(new Set<() => void>());
  const contador = useRef(0);
  const abrir = useCallback((alvo: AlvoPrevia, fotos?: FotosDaMensagem) => {
    contador.current += 1;
    setPrevia({ alvo, fotos, n: contador.current });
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
  const valor = useMemo<Valor>(
    () => ({ api, app: ponte(), anunciar, abrir, apagar: setParaApagar, ouvirMudanca, mudou }),
    [api, anunciar, abrir, ouvirMudanca, mudou],
  );
  // Ele mexeu no arquivo em outro programa e voltou para a Alice: o cartão confere.
  useEffect(() => {
    window.addEventListener("focus", mudou);
    return () => window.removeEventListener("focus", mudou);
  }, [mudou]);
  // Perguntar à Alice > Abrir: a prévia aparece nesta janela.
  useEffect(() => valor.app?.aoAbrirArquivo?.((id) => abrir({ arquivo: id })), [valor, abrir]);
  return (
    <Contexto.Provider value={valor}>
      {children}
      {previa &&
        createPortal(
          <PreviaDialogo key={previa.n} alvo={previa.alvo} fotos={previa.fotos} aoFechar={() => setPrevia(null)} />,
          document.body,
        )}
      {paraApagar &&
        createPortal(
          <Apagar
            key={paraApagar.id}
            arquivo={paraApagar}
            aoFechar={(apagou) => {
              setParaApagar(null);
              if (!apagou) return;
              anunciar("Arquivo apagado.");
              mudou();
            }}
          />,
          document.body,
        )}
    </Contexto.Provider>
  );
}

// ------------------------------------------------------------------ abrir, salvar, mostrar e copiar

export type Recado =
  | { tipo: "salva"; onde: string; mostrar?: () => void }
  | { tipo: "baixando" }
  | { tipo: "nao_salvou" }
  | { tipo: "sem_programa"; texto: string }
  | { tipo: "outro"; texto: string };

/** As ações de um arquivo e o recado que fica no lugar em que ele clicou. */
export function useAcoesDoArquivo(alvo: AlvoArquivo, tipo: TipoArquivo, nome: string) {
  const { api, app, anunciar } = useArquivos();
  const [recado, setRecado] = useState<Recado | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const dizer = (r: Recado | null) => {
    setRecado(r);
    if (r?.tipo === "salva") anunciar(`Cópia salva em ${r.onde}.`);
  };

  async function abrirFora() {
    const r = await app?.arquivoAbrir?.(alvo).catch(() => ({ erro: "nao_abriu" as const }));
    if (r?.erro === "sem_programa") dizer({ tipo: "sem_programa", texto: semPrograma(tipo) });
    else if (r?.erro === "sumiu") dizer({ tipo: "outro", texto: "Este arquivo não está mais na pasta da Alice." });
    else if (r?.erro) dizer({ tipo: "outro", texto: "Não consegui abrir este arquivo agora. Tente de novo." });
    else dizer(null);
  }
  async function salvar() {
    setOcupado(true);
    try {
      if (app?.arquivoSalvar) {
        const r = await app.arquivoSalvar(alvo);
        if (!r) return; // desistiu de escolher onde
        const salvo = r.salvo;
        dizer(
          salvo
            ? { tipo: "salva", onde: r.onde ?? "", mostrar: () => app.mostrarSalvo?.(salvo) }
            : { tipo: "nao_salvou" },
        );
      } else if ("id" in alvo) {
        await baixar(api, alvo.id, nome);
        dizer({ tipo: "baixando" });
      }
    } catch {
      dizer({ tipo: "nao_salvou" });
    } finally {
      setOcupado(false);
    }
  }
  const mostrar = async () => {
    const r = await app?.arquivoMostrar?.(alvo).catch(() => ({ erro: "sumiu" as const }));
    if (r?.erro) dizer({ tipo: "outro", texto: "Este arquivo não está mais na pasta da Alice." });
  };
  async function copiarImagem() {
    try {
      if (app?.arquivoCopiar) {
        const r = await app.arquivoCopiar(alvo);
        if (r.erro) throw new Error(r.erro);
      } else if ("id" in alvo) await copiarNoNavegador(api, alvo.id);
      anunciar("Imagem copiada.");
    } catch {
      dizer({ tipo: "outro", texto: "Não consegui copiar a imagem agora. Tente de novo." });
    }
  }
  return {
    recado,
    ocupado,
    salvar,
    copiarImagem,
    /** só no app de PC */
    abrirFora: app?.arquivoAbrir && podeEditarFora(tipo, nome) ? abrirFora : null,
    mostrar: app?.arquivoMostrar ? mostrar : null,
    /** um arquivo que está numa pasta dele não precisa de cópia no navegador */
    podeSalvar: !!app?.arquivoSalvar || "id" in alvo,
  };
}
export type AcoesDoArquivo = ReturnType<typeof useAcoesDoArquivo>;

function emBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

export async function trazerTudo(api: ApiAlice, id: string): Promise<Blob> {
  let partes: Uint8Array<ArrayBuffer>[] = [];
  let mime = "";
  for await (const p of trazerArquivo(api, id)) {
    if (p.recomecou) partes = [];
    partes.push(emBytes(p.dados));
    mime = p.mime;
  }
  return new Blob(partes, { type: mime });
}

async function baixar(api: ApiAlice, id: string, nome: string) {
  const url = URL.createObjectURL(await trazerTudo(api, id));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function copiarNoNavegador(api: ApiAlice, id: string) {
  const foto = await createImageBitmap(await trazerTudo(api, id));
  const c = document.createElement("canvas");
  c.width = foto.width;
  c.height = foto.height;
  c.getContext("2d")?.drawImage(foto, 0, 0);
  const png = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
  if (!png) throw new Error("png");
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}
