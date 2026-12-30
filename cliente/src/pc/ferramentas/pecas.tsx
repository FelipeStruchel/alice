/** Peças das telas de ferramentas do PC (canvas "Alice: ferramentas, cofre e mexer no PC", aprovado em 30/12/2026). */
import { Fragment, useEffect, useLayoutEffect, useState } from "react";
import { type NomeDesenho, pedacosDoResumo } from "../../nucleo";
import { Ic } from "../pecas";

/** O CSS destas telas fica à parte e só carrega quando uma delas abre (o app.css aprovado não muda). */
export function useEstiloFerramentas() {
  useLayoutEffect(() => {
    if (document.querySelector('link[data-estilo="ferramentas"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "ferramentas.css";
    l.dataset.estilo = "ferramentas";
    document.head.append(l);
  }, []);
}

export const erroDe = (e: unknown) => (e as Error).message || "Algo deu errado. Tente de novo.";

/** O resumo de uma ação: **forte** e ~~riscado~~. O resto é só texto, venha de onde vier. */
export function Resumo({ texto }: { texto: string }) {
  return (
    <>
      {pedacosDoResumo(texto).map((p, i) =>
        p.jeito === "forte" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <strong key={i}>{p.texto}</strong>
        ) : p.jeito === "riscado" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <del key={i}>{p.texto}</del>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
          <Fragment key={i}>{p.texto}</Fragment>
        ),
      )}
    </>
  );
}

const ICONE_CAIXA = { warn: "alert", bad: "alert", info: "info", ok: "check" } as const;
export function Nota({
  tom = "warn",
  icone,
  acoes,
  children,
}: {
  tom?: "warn" | "bad" | "info" | "ok";
  icone?: NomeDesenho;
  acoes?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div role={tom === "bad" ? "alert" : "note"} className={`fe-caixa ${tom}`}>
      <Ic n={icone ?? ICONE_CAIXA[tom]} t={20} e="2" />
      <div>
        {children}
        {acoes && <div className="fe-acoes">{acoes}</div>}
      </div>
    </div>
  );
}

export function Cab({ titulo, conta, perto }: { titulo: string; conta?: React.ReactNode; perto?: boolean }) {
  return (
    <div className={`fe-cab${perto ? " perto" : ""}`}>
      <h2>{titulo}</h2>
      {conta !== undefined && <span>{conta}</span>}
    </div>
  );
}

export function Escolha<T extends string>({
  rotulo,
  valor,
  opcoes,
  largura,
  aoMudar,
}: {
  rotulo: string;
  valor: T;
  opcoes: { valor: T; texto: string }[];
  largura: number;
  aoMudar: (v: T) => void;
}) {
  return (
    <span className="fe-escolha" style={{ width: largura }}>
      <select aria-label={rotulo} value={valor} onChange={(e) => aoMudar(e.target.value as T)}>
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
      <Ic n="down" t={17} e="2" />
    </span>
  );
}

/** A tarja escura "Ela volta a perguntar…", com Desfazer. Some sozinha. */
export function TarjaDesfazer({
  texto,
  aoDesfazer,
  aoSumir,
}: {
  texto: string;
  aoDesfazer: () => void;
  aoSumir: () => void;
}) {
  const [parada, setParada] = useState(false);
  useEffect(() => {
    if (parada) return;
    const t = setTimeout(aoSumir, 12_000);
    return () => clearTimeout(t);
  }, [aoSumir, parada]);
  return (
    <div
      className="fe-desfazer"
      role="status"
      onMouseEnter={() => setParada(true)}
      onMouseLeave={() => setParada(false)}
      onFocus={() => setParada(true)}
      onBlur={() => setParada(false)}
    >
      <span>{texto}</span>
      <button type="button" onClick={aoDesfazer}>
        Desfazer
      </button>
    </div>
  );
}

export function Abrindo() {
  return (
    <div className="fe-abrindo" role="status" aria-label="Abrindo">
      {[42, 88, 64, 92, 58].map((l) => (
        <i key={l} style={{ width: `${l}%` }} />
      ))}
    </div>
  );
}

export function VoltarAosConectores() {
  return (
    <a className="fe-voltar" href="#/conectores">
      <Ic n="back" t={20} e="2" />
      Conectores
    </a>
  );
}

export function Pagina({ titulo, lide, children }: { titulo: string; lide?: string; children: React.ReactNode }) {
  useEstiloFerramentas();
  return (
    <div className="pagina fe">
      <div className="fe-miolo">
        <VoltarAosConectores />
        <h1>{titulo}</h1>
        {lide && <p className="fe-lide">{lide}</p>}
        {children}
      </div>
    </div>
  );
}
