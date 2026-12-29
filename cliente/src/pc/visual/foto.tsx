/** Salvar como foto e copiar a imagem de um cartão, tabela, gráfico ou desenho. É feito aqui, sem custo e sem internet. */
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Bloco, ler, limparDesenho, nomeDeArquivo } from "../../nucleo";
import { Ic } from "../pecas";
import { copiarImagem, type DaMensagem, MensagemVisual, salvarConteudo, useMensagem } from "./contexto";
import { emPng, fotoDoElemento, imagemDoDesenho, letras } from "./imagem";
import { Blocos } from "./Texto";

/** A foto de um bloco da resposta: branca, sem botões, sem o nome do arquivo e sem o amarelo da memória. */
export async function fotografar(b: Bloco, m: DaMensagem = {}): Promise<Blob> {
  if (b.t === "desenho") {
    const d = limparDesenho(b.codigo);
    if (!d) throw new Error("sem desenho");
    const i = await imagemDoDesenho(d, b.largura, b.altura);
    return emPng(i.src, i.largura, i.altura);
  }
  await folhaPronta();
  const fora = document.createElement("div");
  fora.style.cssText = "position:fixed;left:-10000px;top:0;width:640px";
  fora.setAttribute("aria-hidden", "true");
  document.body.append(fora);
  const raiz = createRoot(fora);
  try {
    raiz.render(
      <MensagemVisual.Provider value={{ em: m.em, foto: true }}>
        <div className="vs foto">
          <Blocos bs={[b]} />
        </div>
      </MensagemVisual.Provider>,
    );
    await letras();
    await document.fonts?.ready;
    await new Promise((ok) => setTimeout(ok, 30)); // o React desenhou e as letras entraram
    const el = fora.firstElementChild as HTMLElement | null;
    if (!el) throw new Error("vazio");
    return await fotoDoElemento(el);
  } finally {
    raiz.unmount();
    fora.remove();
  }
}

/** Num pedido que chega sem nenhuma resposta aberta, o visual.css ainda não carregou. */
function folhaPronta(): Promise<void> {
  const ja = document.querySelector<HTMLLinkElement>('link[data-estilo="visual"]');
  if (ja?.sheet) return Promise.resolve();
  const l = ja ?? document.createElement("link");
  const carregou = new Promise<void>((ok) => {
    l.addEventListener("load", () => ok(), { once: true });
    l.addEventListener("error", () => ok(), { once: true });
  });
  if (!ja) {
    l.rel = "stylesheet";
    l.href = "visual.css";
    l.dataset.estilo = "visual";
    document.head.append(l);
  }
  return carregou;
}

/** O bloco com este título dentro de uma resposta ("manda esse gráfico para a Marina"). */
export function blocoDoTitulo(texto: string, titulo: string): Bloco | null {
  const bs = ler(texto).filter((b) => b.t === "peca" || b.t === "desenho" || b.t === "tabela");
  const igual = (s: string) => s.trim().toLowerCase() === titulo.trim().toLowerCase();
  return bs.find((b) => "titulo" in b && igual(b.titulo)) ?? bs[bs.length - 1] ?? null;
}

type RecadoDaFoto =
  | { t: "preparando" | "copiada" | "baixando" | "nao_salvou" | "nao_deu" | "nao_copiou" }
  | { t: "salva"; onde: string; mostrar?: () => void }
  | { t: "dito"; texto: string; ruim?: boolean };

export type Foto = {
  recado: RecadoDaFoto | null;
  salvar: (outro?: Bloco) => void;
  copiar: () => void;
  dizer: (texto: string, ruim?: boolean) => void;
};

export function useFoto(bloco: Bloco, titulo: string): Foto {
  const m = useMensagem();
  const [recado, setRecado] = useState<RecadoDaFoto | null>(null);
  const ultimo = useRef<{ b: Bloco; png: Blob } | null>(null);
  const passageiro = (r: RecadoDaFoto) => {
    setRecado(r);
    setTimeout(() => setRecado((x) => (x === r ? null : x)), 2500);
  };
  const fazer = async (b: Bloco) => {
    if (ultimo.current?.b === b) return ultimo.current.png;
    const t = setTimeout(() => setRecado({ t: "preparando" }), 1000);
    try {
      const png = await fotografar(b, m);
      ultimo.current = { b, png };
      return png;
    } finally {
      clearTimeout(t);
    }
  };
  return {
    recado,
    dizer: (texto, ruim) => passageiro({ t: "dito", texto, ruim }),
    async salvar(outro) {
      try {
        const png = await fazer(outro ?? ultimo.current?.b ?? bloco);
        const r = await salvarConteudo(`${nomeDeArquivo(titulo)}.png`, png, "imagens");
        if (r === null) setRecado(null);
        else if (r === "baixando") passageiro({ t: "baixando" });
        else setRecado(r === "nao_salvou" ? { t: r } : { t: "salva", onde: r.onde, mostrar: r.mostrar });
      } catch {
        setRecado({ t: "nao_deu" });
      }
    },
    async copiar() {
      try {
        await copiarImagem(await fazer(bloco));
        passageiro({ t: "copiada" });
      } catch {
        setRecado({ t: "nao_copiou" });
      }
    },
  };
}

const Ok = ({ children }: { children: React.ReactNode }) => (
  <span role="status" className="vs-ok">
    <Ic n="check" t={16} e="2.4" />
    {children}
  </span>
);
const Ruim = ({ children }: { children: React.ReactNode }) => (
  <span role="alert" className="vs-ruim">
    <Ic n="alert" t={18} e="2" />
    {children}
  </span>
);

/** O que aconteceu com a foto, no pé de quem foi fotografado. */
export function FaixaDeFoto({ f }: { f: Foto }) {
  const r = f.recado;
  if (!r) return null;
  if (r.t === "dito") return r.ruim ? <Ruim>{r.texto}</Ruim> : <Ok>{r.texto}</Ok>;
  if (r.t === "preparando") return <span role="status">Preparando a foto</span>;
  if (r.t === "copiada") return <Ok>Imagem copiada</Ok>;
  if (r.t === "baixando") return <Ok>O navegador está baixando a foto.</Ok>;
  if (r.t === "salva")
    return (
      <>
        <Ok>{r.onde ? `Foto salva em ${r.onde}.` : "Foto salva."}</Ok>
        {r.mostrar && (
          <button type="button" className="vs-bt" onClick={r.mostrar}>
            Mostrar na pasta
          </button>
        )}
      </>
    );
  if (r.t === "nao_salvou")
    return (
      <>
        <Ruim>Não consegui salvar nessa pasta.</Ruim>
        <button type="button" className="vs-bt" onClick={() => f.salvar()}>
          Escolher outra pasta
        </button>
      </>
    );
  return (
    <Ruim>
      {r.t === "nao_copiou"
        ? "Não consegui copiar a imagem agora. Tente de novo."
        : "Não consegui fazer a foto agora. Tente de novo."}
    </Ruim>
  );
}
