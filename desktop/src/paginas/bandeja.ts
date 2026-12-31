import type { ModeloMenu } from "../main/menu";
import { esc, ic } from "./icones";
import { pagina } from "./pagina";

const raiz = document.getElementById("menu") as HTMLDivElement;

function desenhar(m: ModeloMenu): void {
  raiz.className = `menu tom-${m.tom}`;
  const cab = `<div class="cab"><div class="linha"><span class="ponto" aria-hidden="true"></span><span class="titulo">${esc(m.titulo)}</span></div><span class="texto">${esc(m.texto)}</span>${
    m.progresso === undefined ? "" : `<div class="barra"><div></div></div>`
  }${m.faixa ? `<span class="faixa">${esc(m.faixa)}</span>` : ""}</div>`;
  const grupos = m.grupos
    .map((g) =>
      g
        .map(
          (i) =>
            `<button type="button" role="menuitem" class="item${i.principal ? " principal" : ""}" data-acao="${esc(i.acao)}"${
              i.desligado ? ' aria-disabled="true"' : ""
            }><span class="ic">${ic(i.icone)}</span><span>${esc(i.rotulo)}</span>${i.atalho ? `<span class="atalho">${esc(i.atalho)}</span>` : ""}</button>`,
        )
        .join(""),
    )
    .join("<hr>");
  raiz.innerHTML = `${cab}<hr>${grupos}`;
  // A CSP das páginas não deixa estilo inline no HTML; a largura vai pelo CSSOM.
  const barra = raiz.querySelector<HTMLDivElement>(".barra > div");
  if (barra && m.progresso !== undefined) barra.style.width = `${Math.round(m.progresso * 100)}%`;
  void pagina.tamanho(raiz.getBoundingClientRect().height + 20);
  (raiz.querySelector(".item:not([aria-disabled])") as HTMLButtonElement | null)?.focus();
}

raiz.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button.item") as HTMLButtonElement | null;
  if (!b || b.getAttribute("aria-disabled") === "true") return;
  void pagina.acao(b.dataset.acao ?? "");
});

raiz.addEventListener("keydown", (e) => {
  const itens = [...raiz.querySelectorAll<HTMLButtonElement>(".item:not([aria-disabled])")];
  const i = itens.indexOf(document.activeElement as HTMLButtonElement);
  if (e.key === "ArrowDown") itens[(i + 1) % itens.length]?.focus();
  else if (e.key === "ArrowUp") itens[(i - 1 + itens.length) % itens.length]?.focus();
  else if (e.key === "Escape") void pagina.acao("fechar");
  else return;
  e.preventDefault();
});

pagina.no("menu", desenhar);
