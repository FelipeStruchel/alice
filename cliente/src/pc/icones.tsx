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

export function Computador() {
  return (
    <Tracado tamanho={24}>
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
