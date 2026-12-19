import Svg, { Circle, Path, Rect } from "react-native-svg";
import { cor } from "../tema";

type P = { tamanho?: number; cor?: string; espessura?: number };

function Base({ tamanho = 24, cor: c = cor.tinta, espessura = 1.8, children }: P & { children: React.ReactNode }) {
  return (
    <Svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke={c}
      strokeWidth={espessura}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </Svg>
  );
}

export const Menu = (p: P) => (
  <Base {...p}>
    <Path d="M5 7h14M5 12h14M5 17h9" />
  </Base>
);
export const Voltar = (p: P) => (
  <Base {...p}>
    <Path d="M15 5l-7 7 7 7" />
  </Base>
);
export const Seta = (p: P) => (
  <Base {...p}>
    <Path d="M9 5l7 7-7 7" />
  </Base>
);
export const Mais = (p: P) => (
  <Base {...p}>
    <Path d="M12 5v14M5 12h14" />
  </Base>
);
export const Balao = (p: P) => (
  <Base {...p}>
    <Path d="M4 5h16v11H9l-5 4z" />
  </Base>
);
export const Pontos = (p: P) => (
  <Base {...p}>
    <Circle cx="5.5" cy="12" r="1.4" fill={p.cor ?? cor.tinta} />
    <Circle cx="12" cy="12" r="1.4" fill={p.cor ?? cor.tinta} />
    <Circle cx="18.5" cy="12" r="1.4" fill={p.cor ?? cor.tinta} />
  </Base>
);
export const Cadeado = (p: P) => (
  <Base {...p}>
    <Rect x="4" y="10" width="16" height="11" rx="2" />
    <Path d="M8 10V7a4 4 0 0 1 8 0v3" />
  </Base>
);
export const Escudo = (p: P) => (
  <Base {...p}>
    <Path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z" />
    <Path d="M8.8 12l2.2 2.2 4.2-4.4" />
  </Base>
);
export const Monitor = (p: P) => (
  <Base {...p}>
    <Rect x="3" y="4" width="18" height="12" rx="2" />
    <Path d="M8 20h8M12 16v4" />
  </Base>
);
export const Qr = (p: P) => (
  <Base {...p}>
    <Rect x="4" y="4" width="6" height="6" rx="1" />
    <Rect x="14" y="4" width="6" height="6" rx="1" />
    <Rect x="4" y="14" width="6" height="6" rx="1" />
    <Path d="M14 14h2v2M20 14v6h-6M17 17h3" />
  </Base>
);
export const Digital = (p: P) => (
  <Base {...p}>
    <Path d="M7.5 18.5c1-1.8 1.5-3.8 1.5-6.5a3 3 0 0 1 6 0c0 1.5-.1 2.9-.4 4.2" />
    <Path d="M5 15.5c.6-1.2 1-2.4 1-3.8a6 6 0 0 1 11.4-2.6M18 13c0 2.6-.4 4.8-1.3 6.8" />
    <Path d="M12 12c0 3.2-.6 5.8-2 8" />
  </Base>
);
export const Fechar = (p: P) => (
  <Base {...p}>
    <Path d="M6 6l12 12M18 6L6 18" />
  </Base>
);
export const Servidor = (p: P) => (
  <Base {...p}>
    <Circle cx="12" cy="12" r="8" />
    <Path d="M12 7.5V12l3 2" />
  </Base>
);

export function Logo({ largura = 40 }: { largura?: number }) {
  return (
    <Svg width={largura} height={(largura * 22) / 34} viewBox="0 0 34 22">
      <Path
        d="M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8"
        fill="none"
        stroke={cor.ultramar}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <Circle cx="29" cy="7" r="4" fill={cor.marca} />
    </Svg>
  );
}

export const Camadas = (p: P) => (
  <Base {...p}>
    <Path d="M12 4l8 4-8 4-8-4z" />
    <Path d="M4 12l8 4 8-4M4 16l8 4 8-4" />
  </Base>
);
export const Sino = (p: P) => (
  <Base {...p}>
    <Path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z" />
    <Path d="M10 21h4" />
  </Base>
);
export const Abaixo = (p: P) => (
  <Base {...p}>
    <Path d="M19 9l-7 7-7-7" />
  </Base>
);
export const Enviar = (p: P) => (
  <Base {...p}>
    <Path d="M4 12l16-8-6 16-2.5-6.5z" />
  </Base>
);
export const Responder = (p: P) => (
  <Base {...p}>
    <Path d="M10 8L4 13l6 5" />
    <Path d="M4 13h10a6 6 0 0 1 6 6" />
  </Base>
);
export const Brilho = (p: P) => (
  <Base {...p}>
    <Path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18" />
  </Base>
);
export const Certo = (p: P) => (
  <Base {...p}>
    <Path d="M5 12.5l4.5 4.5L19 7.5" />
  </Base>
);
export const Tomada = (p: P) => (
  <Base {...p}>
    <Path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" />
  </Base>
);
export const Calendario = (p: P) => (
  <Base {...p}>
    <Rect x="4" y="5" width="16" height="15" rx="2" />
    <Path d="M4 10h16M9 3v4M15 3v4" />
  </Base>
);
export const Agenda = (p: P) => (
  <Base {...p}>
    <Rect x={4} y={5} width={16} height={15} rx={2} />
    <Path d="M4 10h16M9 3v4M15 3v4" />
  </Base>
);
export const Feito = (p: P) => (
  <Base {...p}>
    <Path d="M5 12.5l4.5 4.5L19 7.5" />
  </Base>
);
