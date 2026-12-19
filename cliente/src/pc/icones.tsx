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
