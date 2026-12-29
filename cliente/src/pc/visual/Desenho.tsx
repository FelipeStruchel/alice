/** O desenho livre da Alice. Ele aparece como imagem: não roda programa, não usa a internet e não enxerga a conversa. */
import { useEffect, useMemo, useState } from "react";
import { type DesenhoLimpo, limparDesenho, linhasDe, nomeDaVersao, nomeDeArquivo, quandoFoi } from "../../nucleo";
import { Menu } from "../Menu";
import { Ic } from "../pecas";
import { Codigo } from "./Codigo";
import { type BlocoDesenho, copiar, salvarConteudo, useMensagem } from "./contexto";
import { FaixaDeFoto, type Foto, useFoto } from "./foto";
import { ALTURA_A_MOSTRA, type Imagem, imagemDoDesenho } from "./imagem";
import { Duas, Maior } from "./Maior";
import { Vem } from "./Pecas";

type Estado = { limpo: DesenhoLimpo | null; img: Imagem | null; erro: boolean };

export function useDesenho(b: Pick<BlocoDesenho, "codigo" | "largura" | "altura">, ler = true): Estado {
  const limpo = useMemo(() => (ler ? limparDesenho(b.codigo) : null), [b.codigo, ler]);
  const [img, setImg] = useState<Imagem | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    if (!ler) return;
    if (!limpo) return setErro(true);
    let vivo = true;
    setErro(false);
    imagemDoDesenho(limpo, b.largura, b.altura).then(
      (i) => vivo && setImg(i),
      () => vivo && setErro(true),
    );
    return () => {
      vivo = false;
    };
  }, [ler, limpo, b.largura, b.altura]);
  return { limpo, img, erro };
}

export function DesenhoLivre({ b }: { b: BlocoDesenho }) {
  const { chegando, versoes } = useMensagem();
  const vindo = !b.fechado && !!chegando;
  const d = useDesenho(b, !vindo);
  const todas = useMemo(() => (vindo ? [b] : (versoes?.(b) ?? [b])), [vindo, versoes, b]);
  if (vindo) return <Desenhando titulo={b.titulo} />;
  const titulo = nomeDaVersao(b.titulo || "Desenho", todas.length);
  if (d.erro) return <ComErro b={b} titulo={titulo} />;
  return (
    <Pronto
      b={b}
      d={d}
      titulo={titulo}
      antes={todas.length > 1 ? todas[todas.length - 2] : undefined}
      n={todas.length}
    />
  );
}

const Desenhando = ({ titulo }: { titulo: string }) => (
  <div className="vs-desenhando">
    <Vem texto={titulo ? `Desenhando: ${titulo}` : "Desenhando"} />
  </div>
);

function Pronto({
  b,
  d,
  titulo,
  antes,
  n,
}: {
  b: BlocoDesenho;
  d: Estado;
  titulo: string;
  antes?: BlocoDesenho;
  n: number;
}) {
  const { escrever, temLink } = useMensagem();
  const [aberto, setAberto] = useState<0 | 1 | null>(null);
  const [verAntes, setVerAntes] = useState(false);
  const [menu, setMenu] = useState(false);
  const f = useFoto(b, titulo);
  const cortado = !!d.img && d.img.altura > ALTURA_A_MOSTRA + 120;
  const fora = d.limpo?.fotosFora ?? 0;
  return (
    <>
      <figure className="vs-desenho" aria-label={titulo}>
        <div
          className={cortado ? "cortado" : undefined}
          style={{ background: cortado ? d.img?.fundo : undefined, ["--fundo-do-desenho" as string]: d.img?.fundo }}
        >
          {d.img ? (
            <img src={d.img.src} width={d.img.largura} height={d.img.altura} alt={b.palavras || titulo} />
          ) : (
            <span style={{ width: "100%", aspectRatio: `${b.largura} / ${Math.min(b.altura, ALTURA_A_MOSTRA)}` }} />
          )}
        </div>
        <div className="vs-desenho-pe" data-sem-copia>
          {f.recado ? (
            <FaixaDeFoto f={f} />
          ) : (
            <>
              <button type="button" className="vs-bt" onClick={() => setAberto(0)}>
                <Ic n="tela" t={16} e="2" />
                Abrir maior
              </button>
              <button type="button" className="vs-bt" disabled={!d.img} onClick={() => f.salvar()}>
                <Ic n="foto" t={16} e="2" />
                Salvar como foto
              </button>
              {antes ? (
                <button type="button" className="vs-bt" onClick={() => setVerAntes(true)}>
                  {`Ver a versão ${n - 1}`}
                </button>
              ) : (
                <button type="button" className="vs-bt" onClick={() => setAberto(1)}>
                  <Ic n="codigo" t={16} e="2" />
                  Ver o código
                </button>
              )}
            </>
          )}
          <Tres titulo={titulo} aberto={menu} mudar={setMenu}>
            {d.limpo && <ItensDoDesenho f={f} d={d} titulo={titulo} escrever={escrever} />}
          </Tres>
        </div>
      </figure>
      {fora > 0 && (
        <p className="vs-olho">
          {`${fora === 1 ? "A foto da internet ficou de fora." : "As fotos da internet ficaram de fora."}${temLink ? ` O link ${fora === 1 ? "dela" : "delas"} está na resposta.` : ""}`}
        </p>
      )}
      {aberto !== null && <DesenhoMaior b={b} titulo={titulo} comeca={aberto} f={f} aoFechar={() => setAberto(null)} />}
      {verAntes && antes && (
        <VersaoAntiga
          b={antes}
          titulo={nomeDaVersao(antes.titulo, n - 1)}
          n={n - 1}
          aoFechar={() => setVerAntes(false)}
        />
      )}
    </>
  );
}

function VersaoAntiga({
  b,
  titulo,
  n,
  aoFechar,
}: {
  b: BlocoDesenho;
  titulo: string;
  n: number;
  aoFechar: () => void;
}) {
  const f = useFoto(b, titulo);
  return <DesenhoMaior b={b} titulo={titulo} sub={`Versão ${n}`} comeca={0} f={f} aoFechar={aoFechar} />;
}

function Tres({
  titulo,
  aberto,
  mudar,
  children,
}: {
  titulo: string;
  aberto: boolean;
  mudar: (f: (x: boolean) => boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <span className="vs-mais">
      <button
        type="button"
        aria-label={`Mais ações: ${titulo}`}
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={() => mudar((x) => !x)}
      >
        <Ic n="mais" t={20} e="2" />
      </button>
      {aberto && (
        <Menu rotulo={`Ações: ${titulo}`} aoFechar={() => mudar(() => false)}>
          {children}
        </Menu>
      )}
    </span>
  );
}

function ItensDoDesenho({
  f,
  d,
  titulo,
  escrever,
  aoEscrever,
}: {
  f: Foto;
  d: Estado;
  titulo: string;
  escrever?: (t: string) => void;
  aoEscrever?: () => void;
}) {
  const emSvg = async () => {
    if (!d.img) return;
    const r = await salvarConteudo(
      `${nomeDeArquivo(titulo)}.svg`,
      new Blob([d.img.svg], { type: "image/svg+xml" }),
      "imagens",
    );
    if (r === "nao_salvou") f.dizer("Não consegui salvar nessa pasta.", true);
    else if (r) f.dizer(r === "baixando" ? "O navegador está baixando o desenho." : `Desenho salvo em ${r.onde}.`);
  };
  return (
    <>
      <button type="button" role="menuitem" onClick={f.copiar}>
        <Ic n="copiar" t={18} e="1.9" />
        Copiar a imagem
      </button>
      <button type="button" role="menuitem" onClick={emSvg}>
        <Ic n="baixar" t={18} e="1.9" />
        Salvar em SVG
      </button>
      {escrever && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            aoEscrever?.();
            setTimeout(() => escrever(`No desenho "${titulo.replace(/, versão \d+$/, "")}", `), 0);
          }}
        >
          <Ic n="pen" t={18} e="1.9" />
          Pedir uma mudança
        </button>
      )}
    </>
  );
}

function DesenhoMaior({
  b,
  titulo,
  sub,
  comeca,
  f,
  aoFechar,
}: {
  b: BlocoDesenho;
  titulo: string;
  sub?: string;
  comeca: 0 | 1;
  f: Foto;
  aoFechar: () => void;
}) {
  const { em, escrever } = useMensagem();
  const [on, setOn] = useState<0 | 1>(comeca);
  const [menu, setMenu] = useState(false);
  const d = useDesenho(b);
  const formato = d.limpo?.formato === "html" ? "HTML" : "SVG";
  const quando = quandoFoi(em);
  return (
    <Maior
      titulo={titulo}
      sub={on ? `${formato}, ${linhasDe(b.codigo)}` : (sub ?? `Feito ${quando}`)}
      classe={on ? "escuro" : "desenho"}
      foto={f}
      aoFechar={aoFechar}
      acoes={
        <>
          <Duas nomes={["Desenho", "Código"]} on={on} mudar={setOn} />
          <button
            type="button"
            className="lb-btn sec"
            onClick={() => (on ? copiar(b.codigo).then(() => f.dizer("Código copiado")) : f.copiar())}
          >
            <Ic n="copiar" t={16} e="2" />
            {on ? "Copiar o código" : "Copiar a imagem"}
          </button>
          <button type="button" className="lb-btn" onClick={() => f.salvar()}>
            <Ic n="foto" t={16} e="2" />
            Salvar como foto
          </button>
          <Tres titulo={titulo} aberto={menu} mudar={setMenu}>
            <ItensDoDesenho f={f} d={d} titulo={titulo} escrever={escrever} aoEscrever={aoFechar} />
          </Tres>
        </>
      }
    >
      {on ? (
        <pre className="vs-pre">
          <Codigo codigo={b.codigo} lang={formato.toLowerCase()} />
        </pre>
      ) : (
        d.img && (
          <img
            src={d.img.src}
            alt={b.palavras || titulo}
            // o desenho largo usa a janela; o comprido (um convite) fica no tamanho dele e rola
            style={{
              width:
                d.img.largura >= d.img.altura
                  ? `min(100%, 1040px, calc((100vh - 220px) * ${(d.img.largura / d.img.altura).toFixed(3)}))`
                  : undefined,
            }}
          />
        )
      )}
    </Maior>
  );
}

function ComErro({ b, titulo }: { b: BlocoDesenho; titulo: string }) {
  const { dizer } = useMensagem();
  const [codigo, setCodigo] = useState(false);
  return (
    <div className="vs-erro" role="alert">
      <p>
        <Ic n="alert" t={20} e="2" />
        <span>
          <strong>Este desenho saiu com erro e não abriu.</strong>
          {b.palavras && ` Em palavras: ${b.palavras}${/[.!?]$/.test(b.palavras) ? "" : "."}`}
        </span>
      </p>
      <span>
        {dizer && (
          <button
            type="button"
            className="lb-btn"
            onClick={() => dizer(`Desenhe de novo: ${b.titulo || "o último desenho"}`)}
          >
            Desenhar de novo
          </button>
        )}
        <button type="button" className="lb-btn sec" onClick={() => setCodigo(true)}>
          Ver o código
        </button>
      </span>
      {codigo && (
        <Maior
          titulo={titulo}
          sub={linhasDe(b.codigo)}
          classe="escuro"
          aoFechar={() => setCodigo(false)}
          acoes={
            <button type="button" className="lb-btn sec" onClick={() => copiar(b.codigo)}>
              <Ic n="copiar" t={16} e="2" />
              Copiar o código
            </button>
          }
        >
          <pre className="vs-pre">
            <Codigo codigo={b.codigo} lang="html" />
          </pre>
        </Maior>
      )}
    </div>
  );
}
