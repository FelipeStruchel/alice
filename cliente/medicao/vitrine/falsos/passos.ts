// ?passos=Aprovações|Recusadas: toca, em ordem, no primeiro botão, aba ou link com cada um desses nomes,
// para a vitrine abrir direto numa tela ou estado (o celular não tem rotas na URL).
const ALVOS = 'button, a, [role="button"], [role="tab"], [role="link"]';

function achar(nome: string): HTMLElement | null {
  const todos = [...document.querySelectorAll<HTMLElement>(ALVOS)].map((el) => ({
    el,
    rotulo: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim(),
  }));
  // primeiro o nome exato (ou "Aprovações, 3 pendentes"), depois o que começa por ele
  const exato = todos.find((t) => t.rotulo === nome || t.rotulo.startsWith(`${nome},`));
  return (exato ?? todos.find((t) => t.rotulo.startsWith(nome)))?.el ?? null;
}

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export async function seguirPassos() {
  const passos = new URLSearchParams(location.search).get("passos");
  if (!passos) return;
  for (const nome of passos.split("|")) {
    let el: HTMLElement | null = null;
    for (let i = 0; i < 50 && !el; i++) {
      el = achar(nome);
      if (!el) await esperar(100);
    }
    if (!el) return;
    el.click();
    await esperar(350);
  }
}
