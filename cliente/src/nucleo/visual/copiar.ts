/** O que vai para a área de transferência: com formatação (Word, e-mail) e em texto, nunca com o amarelo da memória. */
import type { Bloco, Fio } from "./leitor";
import { ler, plano } from "./leitor";
import { lerPeca, pecaEmTabela } from "./pecas";
import { emTextos, type Tabela } from "./tabela";

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

function fiosEmHtml(c: Fio[]): string {
  return c
    .map((f) => {
      if (f.t === "texto" || f.t === "acha") return esc(f.v);
      if (f.t === "quebra") return "<br>";
      if (f.t === "cod") return `<code>${esc(f.v)}</code>`;
      if (f.t === "link") return f.engana ? fiosEmHtml(f.c) : `<a href="${esc(f.href)}">${fiosEmHtml(f.c)}</a>`;
      const d = fiosEmHtml(f.c);
      return f.t === "forte" ? `<strong>${d}</strong>` : f.t === "italico" ? `<em>${d}</em>` : d;
    })
    .join("");
}

export function tabelaEmHtml(t: Tabela): string {
  const cel = (tag: string, c: Fio[], i: number) =>
    `<${tag}${t.numeros[i] ? ' style="text-align:right"' : ""}>${fiosEmHtml(c)}</${tag}>`;
  const linha = (l: Fio[][], tag = "td") => `<tr>${l.map((c, i) => cel(tag, c, i)).join("")}</tr>`;
  return `<table><thead>${linha(t.cab, "th")}</thead><tbody>${t.linhas.map((l) => linha(l)).join("")}${t.total ? linha(t.total, "th") : ""}</tbody></table>`;
}
/** Colunas separadas por tab: cola certo no Excel e no Google Planilhas. */
export const tabelaEmTsv = (t: Tabela) =>
  emTextos(t)
    .map((l) => l.map((c) => c.replace(/[\t\n]+/g, " ")).join("\t"))
    .join("\n");

export function blocosEmHtml(bs: Bloco[]): string {
  return bs
    .map((b) => {
      if (b.t === "p") return `<p>${fiosEmHtml(b.c)}</p>`;
      if (b.t === "titulo") return `<h${b.n + 1}>${fiosEmHtml(b.c)}</h${b.n + 1}>`;
      if (b.t === "citacao") return `<blockquote>${blocosEmHtml(b.blocos)}</blockquote>`;
      if (b.t === "codigo") return `<pre><code>${esc(b.codigo)}</code></pre>`;
      if (b.t === "tabela") return tabelaEmHtml(b.tabela);
      if (b.t === "lista") {
        const tag = b.ordenada ? "ol" : "ul";
        const li = b.itens.map(
          (x) =>
            `<li>${x.feito === undefined ? "" : x.feito ? "☑ " : "☐ "}${fiosEmHtml(x.c)}${blocosEmHtml(x.blocos)}</li>`,
        );
        return `<${tag}${b.ordenada && b.inicio !== 1 ? ` start="${b.inicio}"` : ""}>${li.join("")}</${tag}>`;
      }
      if (b.t === "desenho") return `<p>${esc(b.palavras || b.titulo)}</p>`;
      const p = lerPeca(b);
      const t = p.ok ? pecaEmTabela(p.peca) : p.tabela;
      return `${b.titulo ? `<p><strong>${esc(b.titulo)}</strong></p>` : ""}${t ? tabelaEmHtml(t) : ""}`;
    })
    .join("");
}

export function blocosEmTexto(bs: Bloco[], recuo = ""): string {
  return bs
    .map((b): string => {
      if (b.t === "p" || b.t === "titulo") return comLinks(b.c);
      if (b.t === "citacao") return blocosEmTexto(b.blocos);
      if (b.t === "codigo") return b.codigo;
      if (b.t === "tabela") return tabelaEmTsv(b.tabela);
      if (b.t === "lista")
        return b.itens
          .map((x, i) => {
            const sinal = b.ordenada ? `${b.inicio + i}.` : x.feito === undefined ? "•" : x.feito ? "☑" : "☐";
            const resto = blocosEmTexto(x.blocos, `${recuo}  `);
            return `${recuo}${sinal} ${comLinks(x.c)}${resto ? `\n${resto}` : ""}`;
          })
          .join("\n");
      if (b.t === "desenho") return b.palavras || b.titulo;
      const p = lerPeca(b);
      const t = p.ok ? pecaEmTabela(p.peca) : p.tabela;
      return [b.titulo, t ? tabelaEmTsv(t) : ""].filter(Boolean).join("\n");
    })
    .join(recuo ? "\n" : "\n\n");
}

function comLinks(c: Fio[]): string {
  return c
    .map((f) =>
      f.t === "link" && !f.cru
        ? f.engana
          ? plano(f.c)
          : `${plano(f.c)} (${f.href})`
        : f.t === "link"
          ? f.href.replace(/^mailto:/, "")
          : f.t === "texto" || f.t === "cod" || f.t === "acha"
            ? f.v
            : f.t === "quebra"
              ? "\n"
              : comLinks(f.c),
    )
    .join("");
}

export function respostaParaCopiar(texto: string): { html: string; texto: string } {
  const bs = ler(texto);
  return { html: blocosEmHtml(bs), texto: blocosEmTexto(bs) };
}
