/** Os mesmos desenhos do frontend antigo, atributo por atributo. */

export function Logo() {
  return (
    <svg width="34" height="22" viewBox="0 0 34 22" aria-hidden="true">
      <path
        d="M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8"
        fill="none"
        stroke="#A9ADFF"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="29" cy="7" r="4" fill="#FBE38E" />
    </svg>
  );
}

export function Cadeado() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

type Tracado = { tamanho: number; espessura?: string; children: React.ReactNode };

function Tracado({ tamanho, espessura = "1.8", children }: Tracado) {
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

export function Celular({ tamanho = 18 }: { tamanho?: number }) {
  return (
    <Tracado tamanho={tamanho}>
      <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
      <path d="M11 18.5h2" />
    </Tracado>
  );
}

export function Computador({ tamanho = 24 }: { tamanho?: number }) {
  return (
    <Tracado tamanho={tamanho}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </Tracado>
  );
}

export function IconeQr() {
  return (
    <Tracado tamanho={20} espessura="2">
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <path d="M14 14h2v2M20 14v6h-6M17 17h3" />
    </Tracado>
  );
}

export function Voltar() {
  return (
    <Tracado tamanho={20} espessura="2">
      <path d="M15 5l-7 7 7 7" />
    </Tracado>
  );
}

export function Tomada({ tamanho = 18 }: { tamanho?: number }) {
  return (
    <Tracado tamanho={tamanho}>
      <path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" />
    </Tracado>
  );
}

export function Calendario({ tamanho = 24 }: { tamanho?: number }) {
  return (
    <Tracado tamanho={tamanho}>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </Tracado>
  );
}

export function IconeGoogle() {
  return (
    <Tracado tamanho={18} espessura="2">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 12h7.5M16.5 6.5A7 7 0 1 0 19 13" />
    </Tracado>
  );
}

export function Confere() {
  return (
    <Tracado tamanho={22} espessura="2">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Tracado>
  );
}

export function Olho() {
  return (
    <Tracado tamanho={22} espessura="2">
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </Tracado>
  );
}

export function Pessoas() {
  return (
    <Tracado tamanho={22} espessura="2">
      <circle cx="9" cy="9" r="3.2" />
      <path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" />
      <path d="M15.5 6.2a3 3 0 0 1 0 5.6M17 14.8c1.8.5 3 1.9 3.5 4.2" />
    </Tracado>
  );
}

export function Escudo() {
  return (
    <Tracado tamanho={20}>
      <path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z" />
      <path d="M8.8 12l2.2 2.2 4.2-4.4" />
    </Tracado>
  );
}

export function Info() {
  return (
    <Tracado tamanho={18}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 8v.5" />
    </Tracado>
  );
}

/** A onda da Alice (o logo), se mexendo enquanto ela pensa. Parada com menos movimento no sistema. */
export function Onda() {
  return (
    <svg className="onda" width="34" height="22" viewBox="0 0 34 22" aria-hidden="true">
      <path
        d="M2 16 C 9 2, 15 2, 17 11 S 25 20, 29 8"
        fill="none"
        stroke="#3438D1"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="29" cy="7" r="4" fill="#F2C94C" />
    </svg>
  );
}
