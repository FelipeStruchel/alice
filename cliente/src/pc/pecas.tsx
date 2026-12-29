/** Peças das telas de Aprovações e WhatsApp do PC (etapa 5), no HTML do design aprovado. */
import { createElement, Fragment, useLayoutEffect } from "react";
import { DESENHOS, type NomeDesenho, type PedacoDoWhatsapp, pedacosDoWhatsapp } from "../nucleo";

/** O CSS destas telas fica à parte e só carrega quando uma delas abre (o app.css aprovado não muda). */
export function useEstiloAprovacoes(carregar = true) {
  useLayoutEffect(() => {
    if (!carregar || document.querySelector('link[data-estilo="aprovacoes"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "aprovacoes.css";
    l.dataset.estilo = "aprovacoes";
    document.head.append(l);
  }, [carregar]);
}

const ATRIBUTOS: Record<string, string> = { "stroke-width": "strokeWidth" };

export function Ic({ n, t = 22, e = "1.8" }: { n: NomeDesenho; t?: number; e?: string }) {
  return (
    <svg
      width={t}
      height={t}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={e}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {DESENHOS[n].map(([tag, atr], i) =>
        createElement(tag, {
          key: i,
          ...Object.fromEntries(Object.entries(atr).map(([k, v]) => [ATRIBUTOS[k] ?? k, v])),
        }),
      )}
    </svg>
  );
}

export function Etiqueta({ icone, rotulo, meta }: { icone: NomeDesenho; rotulo: string; meta: string }) {
  return (
    <div className="etiqueta">
      <span className="tipo">
        <Ic n={icone} t={14} e="2" />
        {rotulo}
      </span>
      <span className="meta">{meta}</span>
    </div>
  );
}

export function Origem({ icone = "info", children }: { icone?: NomeDesenho; children: React.ReactNode }) {
  return (
    <p className="origem">
      <Ic n={icone} t={16} e="2" />
      <span>{children}</span>
    </p>
  );
}

export type TomCaixa = "warn" | "bad" | "info" | "ok";

export function Caixa({
  tom = "warn",
  icone,
  children,
}: {
  tom?: TomCaixa;
  icone?: NomeDesenho;
  children: React.ReactNode;
}) {
  return (
    <div role="note" className={`caixa ${tom}`}>
      <Ic n={icone ?? (tom === "info" ? "info" : "alert")} t={20} e="2" />
      <div>{children}</div>
    </div>
  );
}

export function Selo({
  tom,
  icone,
  children,
}: {
  tom?: "ok" | "warn" | "bad" | "blue";
  icone?: NomeDesenho;
  children: React.ReactNode;
}) {
  return (
    <span className={`selo${tom ? ` ${tom}` : ""}`}>
      {icone && <Ic n={icone} t={14} e="2" />}
      {children}
    </span>
  );
}

/** Uma mensagem de WhatsApp como vai chegar: o negrito aparece, e o que veio da memória fica em amarelo. */
export function Marcado({ texto }: { texto: string }) {
  return (
    <>
      {pedacosDoWhatsapp(texto).map((p, i) =>
        p.marcado ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <span key={i} className="mem">
            {miolo(p)}
          </span>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <Fragment key={i}>{miolo(p)}</Fragment>
        ),
      )}
    </>
  );
}

const miolo = (p: PedacoDoWhatsapp) =>
  p.forte ? <strong>{p.texto}</strong> : p.italico ? <em>{p.texto}</em> : p.texto;

/** Desenha o QR já em módulos, como a tela de parear celular. */
export function QrDeModulos({ modulos, tamanho, rotulo }: { modulos: string[]; tamanho: number; rotulo: string }) {
  const n = modulos.length;
  let d = "";
  modulos.forEach((linha, y) => {
    for (let x = 0; x < linha.length; x++) if (linha[x] === "1") d += `M${x} ${y}h1v1h-1z`;
  });
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox={`0 0 ${n} ${n}`}
      role="img"
      aria-label={rotulo}
      shapeRendering="crispEdges"
    >
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill="#1B1F3B" />
    </svg>
  );
}
