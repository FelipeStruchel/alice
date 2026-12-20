/**
 * Peças comuns das telas de frentes do PC (lista, uma frente, relatório): CSS próprio (frentes.css), inicial
 * colorida, selos, ícones do design, datas em pt-BR e um diálogo simples para as ações sem design próprio.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { type CorFrente, pedacos, type StatusFrente } from "../../nucleo";

/** Carrega frentes.css uma vez (o app.css aprovado não muda). */
export function useEstiloFrentes(ativo = true) {
  useLayoutEffect(() => {
    if (!ativo || document.querySelector('link[data-estilo="frentes"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "frentes.css";
    l.dataset.estilo = "frentes";
    document.head.append(l);
  }, [ativo]);
}

// ---------------------------------------------------------------- datas

const dd = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date) => `${dd(d.getHours())}:${dd(d.getMinutes())}`;

function diasAtras(d: Date, agora: Date): number {
  const a = new Date(agora);
  a.setHours(0, 0, 0, 0);
  const b = new Date(d);
  b.setHours(0, 0, 0, 0);
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

/** "17/12" (com o ano quando não é o deste ano: "17/12/2025"). */
export function dataCurta(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const base = `${dd(d.getDate())}/${dd(d.getMonth() + 1)}`;
  return d.getFullYear() === agora.getFullYear() ? base : `${base}/${d.getFullYear()}`;
}

/** "hoje 10:40", "ontem 22:05" ou "em 17/12". */
export function quando(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const n = diasAtras(d, agora);
  if (n === 0) return `hoje ${hhmm(d)}`;
  if (n === 1) return `ontem ${hhmm(d)}`;
  return `em ${dataCurta(iso, agora)}`;
}

/** Para listas: "hoje 07:31", "ontem 19:00" ou "15/12". */
export function quandoCurto(iso: string, agora = new Date()): string {
  const q = quando(iso, agora);
  return q.startsWith("em ") ? q.slice(3) : q;
}

/** "hoje, 10h40", "ontem, 19h00" ou "em 15/12". */
export function quandoH(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const n = diasAtras(d, agora);
  const h = `${dd(d.getHours())}h${dd(d.getMinutes())}`;
  if (n === 0) return `hoje, ${h}`;
  if (n === 1) return `ontem, ${h}`;
  return `em ${dataCurta(iso, agora)}`;
}

/** "às 10:00", "ontem às 10:00" ou "em 17/12". */
export function quandoAs(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const n = diasAtras(d, agora);
  if (n === 0) return `às ${hhmm(d)}`;
  if (n === 1) return `ontem às ${hhmm(d)}`;
  return `em ${dataCurta(iso, agora)}`;
}

export const hora = (iso: string) => hhmm(new Date(iso));
export const mesmoDia = (a: string, b: string) => diasAtras(new Date(a), new Date(b)) === 0;

/** "38 minutos", "1 minuto", "2 h 05 min". */
export function duracao(s: number): string {
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return min === 1 ? "1 minuto" : `${min} minutos`;
  const h = Math.floor(min / 60);
  const resto = min % 60;
  return resto ? `${h} h ${dd(resto)} min` : `${h} h`;
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "1 chat ligado" / "4 chats ligados". */
export const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

// ---------------------------------------------------------------- peças

/** Quadradinho com a inicial na cor da frente. `cinza`: pausada e finalizada na lista. */
export function Inicial({
  cor,
  letra,
  tamanho,
  cinza = false,
}: {
  cor: CorFrente;
  letra: string;
  tamanho: 20 | 32 | 40 | 56;
  cinza?: boolean;
}) {
  const duas = letra.length > 1 ? " duas" : "";
  return (
    <span aria-hidden="true" className={`fr-inicial fr-i${tamanho}${duas} ${cinza ? "fr-cinza" : `fr-cor-${cor}`}`}>
      {letra}
    </span>
  );
}

/** Texto com o que veio da memória ([[ ]]) marcado. */
export function Marcado({ texto }: { texto: string }) {
  return (
    <>
      {pedacos(texto).map((p, i) =>
        p.marcado ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços de um texto fixo, na ordem
          <span key={i} className="mem">
            {p.texto}
          </span>
        ) : (
          p.texto
        ),
      )}
    </>
  );
}

export function SeloStatus({ status }: { status: StatusFrente }) {
  if (status === "pausada")
    return (
      <span className="fr-selo fr-selo-pausada">
        <Pausa tamanho={14} />
        Pausada
      </span>
    );
  if (status === "finalizada")
    return (
      <span className="fr-selo fr-selo-finalizada">
        <Arquivo tamanho={14} />
        Finalizada
      </span>
    );
  return <span className="fr-selo fr-selo-ativa">Ativa</span>;
}

/** Cabeçalho de seção: título, contagem e, à direita, um link opcional. */
export function CabSecao({ titulo, n, children }: { titulo: string; n: number | string; children?: React.ReactNode }) {
  return (
    <div className="fr-cab-secao">
      <h2>{titulo}</h2>
      <span className="fr-conta">{n}</span>
      <span className="fr-cab-secao-fim">{children}</span>
    </div>
  );
}

// ---------------------------------------------------------------- ícones (os traços do design)

type Tracado = { tamanho?: number; espessura?: string; children: React.ReactNode };

function Svg({ tamanho = 18, espessura = "2", children }: Tracado) {
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={espessura}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

type T = { tamanho?: number };

export const Camadas = () => (
  <Svg espessura="1.8">
    <path d="M12 4l8 4-8 4-8-4z" />
    <path d="M4 12l8 4 8-4M4 16l8 4 8-4" />
  </Svg>
);
export const Mais = () => (
  <Svg>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
export const Brilho = () => (
  <Svg tamanho={14}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18" />
  </Svg>
);
export const Progresso = () => (
  <Svg tamanho={16}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 4a8 8 0 0 1 8 8" />
  </Svg>
);
export const Sino = ({ tamanho = 16 }: T) => (
  <Svg tamanho={tamanho}>
    <path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" />
    <path d="M10 21h4" />
  </Svg>
);
export const Relogio = ({ tamanho = 16 }: T) => (
  <Svg tamanho={tamanho}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);
export const Documento = ({ tamanho = 16, espessura = "2" }: T & { espessura?: string }) => (
  <Svg tamanho={tamanho} espessura={espessura}>
    <path d="M7 3h7l4 4v14H7z" />
    <path d="M14 3v4h4M10 12h5M10 16h5" />
  </Svg>
);
export const Pausa = ({ tamanho = 16 }: T) => (
  <Svg tamanho={tamanho}>
    <path d="M9 6v12M15 6v12" />
  </Svg>
);
export const Arquivo = ({ tamanho = 20, espessura = "2" }: T & { espessura?: string }) => (
  <Svg tamanho={tamanho} espessura={espessura}>
    <rect x="3" y="4" width="18" height="4" rx="1" />
    <path d="M5 8v11h14V8M10 12h4" />
  </Svg>
);
export const Whatsapp = ({ tamanho = 18 }: T) => (
  <Svg tamanho={tamanho}>
    <path d="M5 19l1.3-3.8A7.5 7.5 0 1 1 9 18.2z" />
  </Svg>
);
export const Grupo = ({ tamanho = 18 }: T) => (
  <Svg tamanho={tamanho}>
    <circle cx="9" cy="9" r="3.2" />
    <path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" />
    <path d="M15.5 6.2a3 3 0 0 1 0 5.6M17 14.8c1.8.5 3 1.9 3.5 4.2" />
  </Svg>
);
export const Balao = ({ tamanho = 18 }: T) => (
  <Svg tamanho={tamanho}>
    <path d="M4 5h16v11H9l-5 4z" />
  </Svg>
);
export const Elo = () => (
  <Svg tamanho={16}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Svg>
);
export const Cerebro = () => (
  <Svg tamanho={16}>
    <path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1z" />
    <path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1" />
  </Svg>
);
export const Enviar = () => (
  <Svg espessura="1.8">
    <path d="M4 12l16-8-6 16-2.5-6.5z" />
  </Svg>
);
export const Ajuste = () => (
  <Svg espessura="1.8">
    <path d="M10 8L4 13l6 5" />
    <path d="M4 13h10a6 6 0 0 1 6 6" />
  </Svg>
);
export const Certo = () => (
  <Svg tamanho={14}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);
export const Escudo = () => (
  <Svg tamanho={20}>
    <path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z" />
    <path d="M8.8 12l2.2 2.2 4.2-4.4" />
  </Svg>
);
export const Chave = () => (
  <Svg tamanho={18}>
    <rect x="4" y="10" width="16" height="11" rx="2" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
  </Svg>
);

// ---------------------------------------------------------------- diálogo simples (sem design próprio)

/**
 * Um <dialog> modal no mesmo padrão de ../dialogo.tsx (mesmo CSS do app.css), mas com o conteúdo livre:
 * serve às ações que o design não detalha (editar, ligar chat, agendar, ver a memória).
 * `aoConfirmar` devolve true para fechar; `erro` aparece dentro do diálogo.
 */
export function DialogoFrente({
  titulo,
  children,
  rotuloSim,
  rotuloNao = "Cancelar",
  aoConfirmar,
  aoFechar,
  erro,
}: {
  titulo: string;
  children: React.ReactNode;
  rotuloSim?: string;
  rotuloNao?: string;
  aoConfirmar?: () => Promise<boolean> | boolean;
  aoFechar: () => void;
  erro?: string | null;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: abre uma vez só, como ../dialogo.tsx
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    const antes = document.activeElement as HTMLElement | null;
    const fechou = () => {
      aoFechar();
      if (antes?.isConnected) antes.focus();
    };
    d.addEventListener("close", fechou);
    d.showModal();
    (d.querySelector("input,textarea,select") as HTMLElement | null)?.focus();
    return () => d.removeEventListener("close", fechou);
  }, []);
  return createPortal(
    <dialog ref={dlg} aria-labelledby="fr-dlg-t" className="fr-dialogo">
      <form
        method="dialog"
        onSubmit={async (e) => {
          e.preventDefault();
          if (aoConfirmar && (await aoConfirmar())) dlg.current?.close();
        }}
      >
        <h2 id="fr-dlg-t">{titulo}</h2>
        {children}
        {erro && (
          <p className="msg-form ruim fr-dlg-erro" role="status">
            {erro}
          </p>
        )}
        <div className="acoes">
          <button className="btn sec" type="button" onClick={() => dlg.current?.close()}>
            {rotuloNao}
          </button>
          {rotuloSim && (
            <button className="btn" type="submit">
              {rotuloSim}
            </button>
          )}
        </div>
      </form>
    </dialog>,
    document.body,
  );
}

export const mensagem = (e: unknown) => (e as Error).message;
