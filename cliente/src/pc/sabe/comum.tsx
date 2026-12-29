/** Peças da tela "O que a Alice sabe" no PC: o estilo, a procura, os filtros, a origem e o texto realçado. */
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type CampoFiltro,
  desdeQuando,
  escolhaDoFiltro,
  type FiltrosSabe,
  type FrenteSabe,
  ICONE_DA_ORIGEM,
  type LembrancaSabe,
  lembrancaLimpa,
  type OpcoesSabe,
  opcoesDoFiltro,
  origemSabe,
  ROTULO_FILTRO,
  realcar,
  SEM_FILTROS,
  temFiltro,
  valorDoQuando,
} from "../../nucleo";
import { Inicial } from "../frentes/comum";
import { useEstiloLembretes } from "../lembretes/comum";
import { Ic, Selo, useEstiloAprovacoes } from "../pecas";

/** O CSS desta tela fica à parte e só carrega quando ela abre (o app.css aprovado não muda). */
export function useEstiloSabe() {
  useEstiloLembretes(); // botões, menu e a barra do pé da janela
  useEstiloAprovacoes(); // caixas de aviso e selos
  useLayoutEffect(() => {
    if (document.querySelector('link[data-estilo="sabe"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "sabe.css";
    l.dataset.estilo = "sabe";
    document.head.append(l);
  }, []);
}

export function Procurar({
  valor,
  aoMudar,
  rotulo = "Procurar no que eu sei",
  pequena,
}: {
  valor: string;
  aoMudar: (v: string) => void;
  rotulo?: string;
  pequena?: boolean;
}) {
  const campo = useRef<HTMLInputElement>(null);
  return (
    <div className={pequena ? "sb-procura pequena" : "sb-procura"}>
      <Ic n="search" t={20} e="2" />
      <input
        ref={campo}
        type="search"
        aria-label={rotulo}
        placeholder={rotulo}
        autoComplete="off"
        maxLength={300}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
      />
      {valor && (
        <button
          type="button"
          aria-label="Limpar a busca"
          onClick={() => {
            aoMudar("");
            campo.current?.focus();
          }}
        >
          <Ic n="x" t={18} e="2" />
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ filtros

type PropsFiltros = {
  filtros: FiltrosSabe;
  opcoes: OpcoesSabe | null;
  /** com uma busca ligada os números não valem */
  semNumeros: boolean;
  aoFiltrar: (f: FiltrosSabe) => void;
  children?: React.ReactNode;
};
const CAMPOS: CampoFiltro[] = ["de", "quem", "frente", "quando"];

export function Filtros({ filtros, opcoes, semNumeros, aoFiltrar, children }: PropsFiltros) {
  const [aberto, setAberto] = useState<CampoFiltro | null>(null);
  const agora = new Date();
  return (
    <div className="sb-filtros">
      {CAMPOS.map((c) => {
        const escolha = escolhaDoFiltro(c, filtros, opcoes, agora);
        return (
          <div key={c} className="sb-filtro">
            <button
              type="button"
              className={escolha ? "ligado" : undefined}
              aria-haspopup="listbox"
              aria-expanded={aberto === c}
              aria-label={escolha ? `${ROTULO_FILTRO[c]}: ${escolha}` : undefined}
              onClick={() => setAberto(aberto === c ? null : c)}
            >
              <span>{escolha || ROTULO_FILTRO[c]}</span>
              <Ic n={aberto === c ? "up" : "down"} t={16} e="2.2" />
            </button>
            {aberto === c && (
              <Escolhas
                campo={c}
                filtros={filtros}
                opcoes={opcoes}
                semNumeros={semNumeros}
                aoFechar={() => setAberto(null)}
                aoFiltrar={aoFiltrar}
              />
            )}
          </div>
        );
      })}
      {temFiltro(filtros) && (
        <button type="button" className="sb-limpar" onClick={() => aoFiltrar(SEM_FILTROS)}>
          Limpar filtros
        </button>
      )}
      {children}
    </div>
  );
}

function Escolhas({
  campo,
  filtros,
  opcoes,
  semNumeros,
  aoFechar,
  aoFiltrar,
}: Omit<PropsFiltros, "children"> & { campo: CampoFiltro; aoFechar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  const agora = new Date();
  const valor = campo === "quando" ? valorDoQuando(filtros, agora) : filtros[campo];
  const [nome, setNome] = useState("");
  const [datas, setDatas] = useState(valor === "datas");
  const todas = opcoesDoFiltro(campo, opcoes);
  const comBusca = campo === "quem" && todas.length > 7;
  const q = nome.trim().toLowerCase();
  const itens = q ? todas.filter((x) => x.nome.toLowerCase().includes(q)) : todas;

  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    const p = ref.current;
    (p?.querySelector<HTMLElement>("input") ?? p?.querySelector<HTMLElement>('[aria-selected="true"]'))?.focus();
    const fora = (e: MouseEvent) => {
      if (!p?.parentElement?.contains(e.target as Node)) fechar.current();
    };
    document.addEventListener("mousedown", fora);
    return () => {
      document.removeEventListener("mousedown", fora);
      if (antes?.isConnected) antes.focus();
    };
  }, []);

  function escolher(v: string) {
    if (v === "datas") return setDatas(true);
    aoFiltrar(
      campo === "quando" ? { ...filtros, desde: desdeQuando(v, new Date()), ate: "" } : { ...filtros, [campo]: v },
    );
    aoFechar();
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: as teclas valem para as opções de dentro
    <div
      ref={ref}
      className="sb-escolhas"
      onKeyDown={(e) => {
        if (e.key === "Escape") return aoFechar();
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        const botoes = [...(ref.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
        const i = botoes.indexOf(document.activeElement as HTMLElement);
        botoes[(i + (e.key === "ArrowDown" ? 1 : -1) + botoes.length) % botoes.length]?.focus();
        e.preventDefault();
      }}
    >
      {comBusca && <Procurar pequena rotulo="Procurar um nome" valor={nome} aoMudar={setNome} />}
      <div role="listbox" aria-label={ROTULO_FILTRO[campo]}>
        {itens.map((x) => {
          const on = datas ? x.valor === "datas" : x.valor === valor;
          return (
            <button
              key={x.valor}
              type="button"
              role="option"
              aria-selected={on}
              className={x.recuo ? "recuo" : undefined}
              onClick={() => escolher(x.valor)}
            >
              <span>{x.nome}</span>
              {x.n !== undefined && !semNumeros && <small>{x.n.toLocaleString("pt-BR")}</small>}
              {on && <Ic n="check" t={16} e="2.4" />}
            </button>
          );
        })}
      </div>
      {datas && (
        <Datas
          filtros={filtros}
          aoUsar={(desde, ate) => {
            aoFiltrar({ ...filtros, desde, ate });
            aoFechar();
          }}
        />
      )}
    </div>
  );
}

function Datas({ filtros, aoUsar }: { filtros: FiltrosSabe; aoUsar: (desde: string, ate: string) => void }) {
  const [desde, setDesde] = useState(filtros.desde);
  const [ate, setAte] = useState(filtros.ate);
  const trocadas = !!desde && !!ate && desde > ate;
  return (
    <form
      className="sb-datas"
      onSubmit={(e) => {
        e.preventDefault();
        aoUsar(desde, ate);
      }}
    >
      <label>
        De
        <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
      </label>
      <label>
        Até
        <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
      </label>
      {trocadas && (
        <p className="lb-nao-entendi" role="alert">
          <Ic n="alert" t={16} e="2" />
          <span>A primeira data precisa vir antes da segunda.</span>
        </p>
      )}
      <button className="lb-btn" type="submit" disabled={(!desde && !ate) || trocadas}>
        Usar estas datas
      </button>
    </form>
  );
}

// ------------------------------------------------------------------ uma lembrança

/** O texto dela, com as palavras da busca acesas. */
export function Texto({ texto, termo }: { texto: string; termo?: string }) {
  const t = lembrancaLimpa(texto);
  if (!termo) return <>{t}</>;
  return (
    <>
      {realcar(t, termo).map((p, i) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: pedaços de um texto fixo, na ordem
        p.marcado ? <mark key={i}>{p.texto}</mark> : <Fragment key={i}>{p.texto}</Fragment>,
      )}
    </>
  );
}

export function DeOnde({ l, hora }: { l: LembrancaSabe; hora: string }) {
  const o = origemSabe(l);
  return (
    <span className="sb-fonte">
      <Ic n={ICONE_DA_ORIGEM[l.de]} t={16} e="1.9" />
      <span>
        {o.antes}
        {o.nome && <a href={o.href}>{o.nome}</a>}
      </span>
      <span aria-hidden="true">·</span>
      <span className="sb-num">{hora}</span>
    </span>
  );
}

export function FrentesDa({ frentes }: { frentes: FrenteSabe[] }) {
  return (
    <>
      {frentes.map((f) => (
        <Fragment key={f.id}>
          <span className="sb-ponto" aria-hidden="true">
            ·
          </span>
          <a className="lb-frente sb-frente" href={`#/frentes/${encodeURIComponent(f.id)}`}>
            <Inicial cor={f.cor} letra={f.inicial} tamanho={20} cinza={f.status !== "ativa"} />
            {f.nome}
          </a>
        </Fragment>
      ))}
    </>
  );
}

export const Corrigida = ({ dia }: { dia: string }) => (
  <Selo tom="blue" icone="pen">{`Corrigida por você ${/^\d/.test(dia) ? `em ${dia}` : dia}`}</Selo>
);
