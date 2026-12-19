/**
 * Peças comuns das telas de revisar (sugestão de frente, nova frente, finalizar) e das partes de frentes
 * na conversa: cores, inicial colorida, selo de status, ícones e o CSS próprio (frentes-revisar.css).
 */
import { useLayoutEffect } from "react";
import { type CorFrente, pedacos, type StatusDemanda } from "../../nucleo";

/** Ordem das bolinhas na escolha de cor, como no design. */
export const ORDEM_CORES: CorFrente[] = ["azul", "verde", "laranja", "rosa", "indigo"];
export const NOME_DA_COR: Record<CorFrente, string> = {
  azul: "azul",
  verde: "verde",
  laranja: "laranja",
  rosa: "rosa",
  indigo: "lilás",
};

/** Carrega frentes-revisar.css uma vez (só quando alguma parte de frentes aparece). */
export function useEstiloRevisar(ativo = true) {
  useLayoutEffect(() => {
    if (!ativo || document.querySelector('link[data-estilo="frentes-revisar"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = "frentes-revisar.css";
    l.dataset.estilo = "frentes-revisar";
    document.head.append(l);
  }, [ativo]);
}

/** Quadradinho com a inicial na cor da frente. Tamanhos do design: 20, 24, 32, 44 (botão) e 56. */
export function InicialRv({ cor, letra, tamanho }: { cor: CorFrente; letra: string; tamanho: 20 | 24 | 32 | 56 }) {
  return (
    <span aria-hidden="true" className={`rv-inicial rv-i${tamanho} rv-cor-${cor}`}>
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
          // biome-ignore lint/suspicious/noArrayIndexKey: pedaços na ordem do texto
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

const SELOS: Record<StatusDemanda, [string, string]> = {
  proposta: ["Proposta da Alice", "proposta"],
  na_fila: ["Na fila", "fila"],
  em_andamento: ["Em andamento", "andamento"],
  pergunta: ["Esperando você", "proposta"],
  concluida: ["Concluída", "concluida"],
  parada: ["Parada", "fila"],
  recusada: ["Recusada", "fila"],
};

export function SeloStatus({ status }: { status: StatusDemanda }) {
  const [texto, tipo] = SELOS[status] ?? ["Na fila", "fila"];
  return (
    <span className={`rv-selo rv-selo-${tipo}`}>
      <span className="rv-ponto" aria-hidden="true" />
      {texto}
    </span>
  );
}

const dois = (n: number) => String(n).padStart(2, "0");
/** "16/12 08:12" */
export function diaHoraCurto(iso: string): string {
  const d = new Date(iso);
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}
/** "hoje 10:02", "ontem 20:30" ou "16/12 08:12" */
export function quandoRelativo(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const h = `${dois(d.getHours())}:${dois(d.getMinutes())}`;
  const a = new Date(agora);
  a.setHours(0, 0, 0, 0);
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const n = Math.round((a.getTime() - x.getTime()) / 86400000);
  return n === 0 ? `hoje ${h}` : n === 1 ? `ontem ${h}` : diaHoraCurto(iso);
}

/** "1 trecho", "8 trechos" */
export const contar = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

// ---------------------------------------------------------------- ícones (traços do design)

function Tracado({
  tamanho = 18,
  espessura = "2",
  children,
}: {
  tamanho?: number;
  espessura?: string;
  children: React.ReactNode;
}) {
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

export const IconeFaisca = () => (
  <Tracado tamanho={14}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18" />
  </Tracado>
);
export const IconeWhatsapp = () => (
  <Tracado>
    <path d="M5 19l1.3-3.8A7.5 7.5 0 1 1 9 18.2z" />
  </Tracado>
);
export const IconeConversa = () => (
  <Tracado>
    <path d="M4 5h16v11H9l-5 4z" />
  </Tracado>
);
export const IconeGrupo = () => (
  <Tracado>
    <circle cx="9" cy="9" r="3.2" />
    <path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" />
    <path d="M15.5 6.2a3 3 0 0 1 0 5.6M17 14.8c1.8.5 3 1.9 3.5 4.2" />
  </Tracado>
);
export const IconeRelogio = () => (
  <Tracado tamanho={20}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 7.5V12l3 2" />
  </Tracado>
);
export const IconePausa = ({ espessura = "2" }: { espessura?: string }) => (
  <Tracado espessura={espessura}>
    <path d="M9 6v12M15 6v12" />
  </Tracado>
);
export const IconeCadeado = () => (
  <Tracado>
    <rect x="4" y="10" width="16" height="11" rx="2" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
  </Tracado>
);
export const IconeMemoria = () => (
  <Tracado>
    <path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1z" />
    <path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1" />
  </Tracado>
);
export const IconeReabrir = () => (
  <Tracado>
    <path d="M9 14l-5-5 5-5" />
    <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
  </Tracado>
);
export const IconeArquivar = () => (
  <Tracado espessura="1.8">
    <rect x="3" y="4" width="18" height="4" rx="1" />
    <path d="M5 8v11h14V8M10 12h4" />
  </Tracado>
);
export const IconeMais = () => (
  <Tracado>
    <path d="M12 5v14M5 12h14" />
  </Tracado>
);

/** Ícone e rótulo do lugar de onde veio um chat. */
export function origemDoChat(origem?: string): { icone: React.ReactNode; rotulo: string } {
  if (origem === "whatsapp-grupo") return { icone: <IconeGrupo />, rotulo: "Grupo do WhatsApp" };
  if (origem === "whatsapp") return { icone: <IconeWhatsapp />, rotulo: "WhatsApp" };
  return { icone: <IconeConversa />, rotulo: "Conversa com a Alice" };
}

/** "Frentes / <frente> / <atual>" no alto das telas. */
export function Caminho({ atual, meio }: { atual: string; meio?: { nome: string; href: string } }) {
  return (
    <nav aria-label="Caminho" className="rv-caminho">
      <a href="#/frentes">Frentes</a>
      <span aria-hidden="true">/</span>
      {meio && (
        <>
          <a href={meio.href}>{meio.nome}</a>
          <span aria-hidden="true">/</span>
        </>
      )}
      <span aria-current="page">{atual}</span>
    </nav>
  );
}
