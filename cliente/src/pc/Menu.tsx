import { useLayoutEffect, useRef, useState } from "react";

/** Menu preso ao botão (estilo em lembretes.css): setas andam, Esc e clique fora fecham, e ele abre para cima perto do pé da janela. */
export function Menu({
  rotulo,
  largo,
  aoFechar,
  children,
}: {
  rotulo: string;
  largo?: boolean;
  aoFechar: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [acima, setAcima] = useState(false);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const antes = document.activeElement as HTMLElement | null;
    const pe = m.closest(".fio")?.getBoundingClientRect().bottom || window.innerHeight; // na conversa, a caixa cobre o pé
    setAcima(m.getBoundingClientRect().bottom > pe - 8);
    (m.querySelector('[role="menuitem"]') as HTMLElement | null)?.focus();
    const fora = (e: MouseEvent) => {
      if (!m.parentElement?.contains(e.target as Node)) fechar.current();
    };
    document.addEventListener("mousedown", fora);
    return () => {
      document.removeEventListener("mousedown", fora);
      if (antes?.isConnected) antes.focus();
    };
  }, []);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={rotulo}
      className={["av-menu", largo && "largo", acima && "acima"].filter(Boolean).join(" ")}
      onClick={aoFechar}
      onKeyDown={(e) => {
        const itens = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
        const i = itens.indexOf(document.activeElement as HTMLElement);
        if (e.key === "Escape") aoFechar();
        else if (e.key === "ArrowDown") itens[(i + 1) % itens.length]?.focus();
        else if (e.key === "ArrowUp") itens[(i - 1 + itens.length) % itens.length]?.focus();
        else return;
        e.preventDefault();
      }}
    >
      {children}
    </div>
  );
}
