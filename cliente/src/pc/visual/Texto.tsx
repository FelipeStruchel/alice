/** A resposta da Alice formatada: a mesma letra de sempre, com os sinais de formatação virando forma. */
import { memo, useContext, useMemo, useState } from "react";
import {
  type Bloco,
  type Fio,
  type ItemDeLista,
  ler,
  linksQueEnganam,
  nomeDaTabela,
  plano,
  respostaParaCopiar,
  temMarca,
} from "../../nucleo";
import { Ic } from "../pecas";
import { CaixaDeCodigo } from "./Codigo";
import { Achando, copiar, useEstiloVisual, useMensagem } from "./contexto";
import { DesenhoLivre } from "./Desenho";
import { PecaDaResposta } from "./Pecas";
import { TabelaDaResposta } from "./Tabela";

const Cursor = () => <span className="cursor" aria-hidden="true" />;

export function Fios({ c, cursor }: { c: Fio[]; cursor?: boolean }) {
  return (
    <>
      {c.map((f, i) => {
        const k = i;
        if (f.t === "texto") return f.v;
        if (f.t === "quebra") return <br key={k} />;
        if (f.t === "cod")
          return (
            <code key={k} className="vs-cod">
              {f.c ? <Fios c={f.c} /> : f.v}
            </code>
          );
        if (f.t === "acha") return <Acha key={k} n={f.n} v={f.v} />;
        if (f.t === "link") return <Link key={k} f={f} />;
        if (f.t === "mem")
          return (
            <span key={k} className="mem">
              <Fios c={f.c} />
            </span>
          );
        const Tag = f.t === "forte" ? "strong" : "em";
        return (
          <Tag key={k}>
            <Fios c={f.c} />
          </Tag>
        );
      })}
      {cursor && <Cursor />}
    </>
  );
}

/** O que a busca achou: lavanda, e azul o trecho em que ele está. */
export function Acha({ n, v }: { n: number; v: string }) {
  return (
    <mark className={useContext(Achando) === n ? "cv-acha agora" : "cv-acha"} data-acha={n}>
      {v}
    </mark>
  );
}

/** Uma caixa (código, cartão, desenho) com o que ele procurou dentro ganha um contorno. */
export function CaixaAchada({ n, children }: { n?: number; children: React.ReactNode }) {
  const atual = useContext(Achando);
  if (n === undefined) return children;
  return (
    <div className={atual === n ? "cv-caixa agora" : "cv-caixa"} data-acha={n}>
      {children}
    </div>
  );
}

/** Abre no navegador do computador. O que diz um site e leva a outro não vira link. */
function Link({ f }: { f: Extract<Fio, { t: "link" }> }) {
  if (f.engana) return <Fios c={f.c} />;
  return (
    <>
      <a className="vs-link" href={f.href} target="_blank" rel="noopener noreferrer">
        <Fios c={f.c} />
      </a>
      {!f.cru && (
        <>
          {" "}
          <span className="vs-site">{`(${f.site})`}</span>
        </>
      )}
    </>
  );
}

export function Enganosos({ c }: { c: Fio[] }) {
  return (
    <>
      {linksQueEnganam(c).map((l) => (
        <p key={`${l.diz} ${l.site}`} role="alert" className="vs-aviso">
          <Ic n="alert" t={18} e="2" />
          <span>
            {`Esse link não leva a ${l.diz}. Ele abre `}
            <strong>{l.site}</strong>
            {", então deixei sem clique."}
          </span>
        </p>
      ))}
    </>
  );
}

export function Blocos({ bs, cursor }: { bs: Bloco[]; cursor?: boolean }) {
  return (
    <>
      {bs.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do texto, que só cresce
        <UmBloco key={i} b={b} nome={nomeDaTabela(bs, i)} cursor={cursor && i === bs.length - 1} />
      ))}
      {cursor && !bs.length && (
        <p className="vs-p">
          <Cursor />
        </p>
      )}
    </>
  );
}

function UmBloco({ b, cursor, nome }: { b: Bloco; cursor?: boolean; nome?: string }) {
  if (b.t === "p")
    return (
      <>
        <p className="vs-p">
          <Fios c={b.c} cursor={cursor} />
        </p>
        <Enganosos c={b.c} />
      </>
    );
  if (b.t === "titulo") {
    const Tag = `h${b.n + 1}` as "h2" | "h3" | "h4";
    return (
      <Tag className="vs-t">
        <Fios c={b.c} cursor={cursor} />
      </Tag>
    );
  }
  if (b.t === "citacao")
    return (
      <blockquote className="vs-cita">
        <Blocos bs={b.blocos} cursor={cursor} />
      </blockquote>
    );
  if (b.t === "lista") return <Lista b={b} cursor={cursor} />;
  if (b.t === "codigo")
    return (
      <CaixaAchada n={b.acha}>
        <CaixaDeCodigo b={b} vivo={cursor && !b.fechado} />
      </CaixaAchada>
    );
  if (b.t === "tabela") return <TabelaDaResposta t={b.tabela} titulo={nome} chegando={!!cursor && !b.fechado} />;
  return <CaixaAchada n={b.acha}>{b.t === "desenho" ? <DesenhoLivre b={b} /> : <PecaDaResposta b={b} />}</CaixaAchada>;
}

function Lista({ b, cursor }: { b: Extract<Bloco, { t: "lista" }>; cursor?: boolean }) {
  const Tag = b.ordenada ? "ol" : "ul";
  return (
    <Tag className={b.ordenada ? "vs-lista num" : "vs-lista"} start={b.ordenada ? b.inicio : undefined}>
      {b.itens.map((x, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: itens na ordem da lista
        <li key={i}>
          <Sinal x={x} n={b.ordenada ? b.inicio + i : 0} />
          <div>
            <span>
              <Fios c={x.c} cursor={cursor && i === b.itens.length - 1 && !x.blocos.length} />
            </span>
            <Enganosos c={x.c} />
            {x.blocos.length > 0 && <Blocos bs={x.blocos} cursor={cursor && i === b.itens.length - 1} />}
          </div>
        </li>
      ))}
    </Tag>
  );
}

function Sinal({ x, n }: { x: ItemDeLista; n: number }) {
  if (x.feito !== undefined)
    return (
      <span
        className={x.feito ? "vs-caixinha feita" : "vs-caixinha"}
        role="img"
        aria-label={x.feito ? "Feito" : "Falta fazer"}
      >
        {x.feito && <Ic n="check" t={14} e="3" />}
      </span>
    );
  if (n) return <span className="vs-num">{`${n}.`}</span>;
  return <span className="vs-bola" aria-hidden="true" />;
}

/** Só uma frase, no máximo com o amarelo da memória: fica no parágrafo de sempre. */
export const ehSoFrase = (bs: Bloco[]) =>
  bs.length <= 1 &&
  bs.every((b) => b.t === "p" && b.c.every((f) => f.t === "texto" || f.t === "quebra" || f.t === "mem"));

/** A resposta inteira. `copiavel`: na conversa, "Copiar resposta" aparece ao passar o mouse. */
export const Resposta = memo(function Resposta({
  bs: todos,
  texto,
  cursor,
  copiavel,
}: {
  bs: Bloco[];
  texto: string;
  cursor?: boolean;
  copiavel?: boolean;
}) {
  useEstiloVisual();
  const { parada } = useMensagem();
  const u = todos[todos.length - 1];
  // parou no meio de um cartão: um pedaço dele não aparece
  const bs = parada && u && (u.t === "peca" || u.t === "desenho") && !u.fechado ? todos.slice(0, -1) : todos;
  return (
    <div className="vs" onCopy={copiarTrecho}>
      <Blocos bs={bs} cursor={cursor} />
      {copiavel && !cursor && texto && <CopiarResposta texto={texto} />}
    </div>
  );
});

export function CopiarResposta({ texto }: { texto: string }) {
  const [fez, setFez] = useState<"" | "sim" | "nao">("");
  return (
    <span className="vs-copiar" data-sem-copia>
      <button
        type="button"
        className={fez === "sim" ? "ok" : undefined}
        onClick={async () => {
          const r = respostaParaCopiar(texto);
          await copiar(r.texto, r.html).then(
            () => setFez("sim"),
            () => setFez("nao"),
          );
          setTimeout(() => setFez(""), 2000);
        }}
      >
        <Ic n={fez === "sim" ? "check" : "copiar"} t={16} e="2" />
        <span role={fez ? "status" : undefined}>
          {fez === "sim" ? "Resposta copiada" : fez === "nao" ? "Não consegui copiar" : "Copiar resposta"}
        </span>
      </button>
    </span>
  );
}

/** Selecionou um trecho e copiou: leva o negrito, a lista e a tabela, sem o amarelo e sem os botões. */
export function copiarTrecho(e: React.ClipboardEvent) {
  const s = getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return;
  const alvo = e.target as HTMLElement;
  if (alvo.closest?.("pre, textarea, input")) return; // código vai como está
  const caixa = document.createElement("div");
  caixa.append(s.getRangeAt(0).cloneContents());
  for (const x of caixa.querySelectorAll("button, svg, .so-leitor, [data-sem-copia], [aria-hidden=true]")) x.remove();
  for (const m of caixa.querySelectorAll(".mem, mark")) m.replaceWith(...m.childNodes);
  for (const x of caixa.querySelectorAll("*")) for (const a of ["class", "style"]) x.removeAttribute(a);
  e.clipboardData.setData("text/html", caixa.innerHTML);
  e.clipboardData.setData("text/plain", s.toString());
  e.preventDefault();
}

/** Um texto curto dela fora da conversa (relatório, frente, o que ela sabe), com a mesma leitura. */
export function Formatado({ texto }: { texto: string }) {
  useEstiloVisual();
  const bs = useMemo(() => ler(texto), [texto]);
  return (
    <div className="vs">
      <Blocos bs={bs} />
    </div>
  );
}

/** Dentro de uma frase que já tem o próprio parágrafo: negrito, código, link e memória, sem blocos. */
export function EmLinha({ texto }: { texto: string }) {
  const bs = useMemo(() => ler(texto), [texto]);
  useEstiloVisual(!ehSoFrase(bs) || temMarca(texto));
  return (
    <>
      {bs.map((b, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocos na ordem do texto
        <span key={i}>
          {i > 0 && " "}
          {b.t === "p" || b.t === "titulo" ? (
            <Fios c={b.c} />
          ) : b.t === "lista" ? (
            b.itens.map((x) => plano(x.c)).join(", ")
          ) : null}
        </span>
      ))}
    </>
  );
}
