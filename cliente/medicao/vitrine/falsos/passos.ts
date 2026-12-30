// ?passos=Aprovações|Recusadas: toca, em ordem, no primeiro botão, aba ou link com cada um desses nomes,
// para a vitrine abrir direto numa tela ou estado (o celular não tem rotas na URL).
const ALVOS = 'button, a, [role="button"], [role="tab"], [role="link"], [role="radio"], [role="menuitem"]';

function achar(raiz: ParentNode, nome: string): HTMLElement | null {
  const todos = [...raiz.querySelectorAll<HTMLElement>(ALVOS)].map((el) => ({
    el,
    rotulo: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim(),
  }));
  // primeiro o nome exato (ou "Aprovações, 3 pendentes"), depois o que começa por ele
  const exato = todos.find((t) => t.rotulo === nome || t.rotulo.startsWith(`${nome},`));
  return (exato ?? todos.find((t) => t.rotulo.startsWith(nome)))?.el ?? null;
}

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export const seguirPassos = () => tocar(new URLSearchParams(location.search).get("passos"));

/** Toca em cada nome de `passos` ("Mais|WhatsApp"), só dentro de `raiz`. */
export async function tocar(passos: string | null, raiz: ParentNode = document) {
  if (!passos) return;
  for (const nome of passos.split("|")) {
    let el: HTMLElement | null = null;
    for (let i = 0; i < 50 && !el; i++) {
      el = achar(raiz, nome);
      if (!el) await esperar(100);
    }
    if (!el) return;
    el.click();
    await esperar(350);
  }
}
