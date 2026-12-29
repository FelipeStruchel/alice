// A resposta na caixa do atalho (quadro 20 de 28/12/2026): negrito, lista, código, tabela, cartão e gráfico menor. O que
// ela escreveu vira texto escapado; daqui só saem as etiquetas desta página, sem estilo embutido (a CSP não deixa).
import {
  type Cartao,
  corDaSerie,
  desenharColunas,
  desenharLinha,
  type Forma,
  type Grafico,
  partesDe,
  valorDe,
} from "../../../cliente/src/nucleo/visual";
import { type Bloco, type Fio, ler } from "../../../cliente/src/nucleo/visual/leitor";
import { lerPeca, pecaEmTabela } from "../../../cliente/src/nucleo/visual/pecas";
import type { Tabela } from "../../../cliente/src/nucleo/visual/tabela";
import { esc, ic, onda } from "./icones";

const W = 556;
const MONTANDO = {
  cartao: "Montando o cartão",
  grafico: "Montando o gráfico",
  lado: "Montando a comparação",
  tempo: "Montando a linha do tempo",
  desenho: "Desenhando",
} as const;
const ICONE: Record<Cartao["dados"][number]["icone"], string> = {
  data: "agenda",
  hora: "relogio",
  lugar: "lugar",
  pessoa: "pessoa",
  levar: "mochila",
  dinheiro: "dinheiro",
  telefone: "telefone",
  nota: "info",
};

/** `chegando`: o texto ainda está vindo, e o que está pela metade espera. */
export function formatada(texto: string, chegando: boolean): string {
  return ler(texto, chegando)
    .map((b) => bloco(b, chegando))
    .join("");
}

function fios(c: Fio[]): string {
  return c
    .map((f) => {
      // "acha" é a marca da busca, que só a conversa tem: aqui é texto comum
      if (f.t === "texto" || f.t === "acha") return esc(f.v);
      if (f.t === "quebra") return "<br>";
      if (f.t === "cod") return `<code>${esc(f.v)}</code>`;
      if (f.t === "link")
        return f.engana
          ? `${fios(f.c)} (${esc(f.site)})`
          : `<a href="${esc(f.href)}" target="_blank" rel="noreferrer">${fios(f.c)}</a>`;
      const dentro = fios(f.c);
      // a caixa não tem margem com as lembranças: a marca da memória sai
      return f.t === "mem" ? dentro : f.t === "forte" ? `<strong>${dentro}</strong>` : `<em>${dentro}</em>`;
    })
    .join("");
}

function bloco(b: Bloco, chegando: boolean): string {
  const dentro = (bs: Bloco[]) => bs.map((x) => bloco(x, chegando)).join("");
  switch (b.t) {
    case "p":
      return `<p class="texto">${fios(b.c)}</p>`;
    case "titulo":
      return `<h3>${fios(b.c)}</h3>`;
    case "lista": {
      const itens = b.itens.map((i) => {
        const marca = i.feito === undefined ? "" : i.feito ? ' class="feito"' : ' class="fazer"';
        const lido = i.feito === undefined ? "" : `<span class="so-leitor">${i.feito ? "Feito: " : "Falta: "}</span>`;
        return `<li${marca}>${lido}${fios(i.c)}${dentro(i.blocos)}</li>`;
      });
      return b.ordenada ? `<ol start="${b.inicio}">${itens.join("")}</ol>` : `<ul>${itens.join("")}</ul>`;
    }
    case "citacao":
      return `<blockquote>${dentro(b.blocos)}</blockquote>`;
    case "codigo":
      return `<pre tabindex="0"><code>${esc(b.codigo)}</code></pre>`;
    case "tabela":
      return tabela(b.tabela);
    case "desenho":
      return !b.fechado && chegando
        ? montando("desenho")
        : `<p class="trilha">${ic("foto", 15, 2)}<span>${esc(b.titulo ? `Fiz um desenho: ${b.titulo}. Ele abre na janela.` : "Fiz um desenho. Ele abre na janela.")}</span></p>`;
    case "peca": {
      if (!b.fechado && chegando) return montando(b.tipo);
      const lida = lerPeca(b);
      if (!lida.ok) return lida.tabela ? tabela(lida.tabela, lida.titulo) : `<p class="nota">${esc(lida.porque)}</p>`;
      const p = lida.peca;
      if (p.tipo === "cartao") return cartao(p);
      if (p.tipo === "lado" || p.tipo === "tempo") return tabela(pecaEmTabela(p), p.titulo);
      return grafico(p);
    }
  }
}

const montando = (tipo: keyof typeof MONTANDO) =>
  `<div class="montando" role="status">${onda("#3438D1", "#F2C94C", 34, 22, 2.2, "onda")}<span>${MONTANDO[tipo]}</span></div>`;

const comTitulo = (t: string) => (t ? `<h4>${esc(t)}</h4>` : "");

function tabela(t: Tabela, titulo = ""): string {
  const cel = (tag: string, l: Fio[][]) =>
    l.map((c, i) => `<${tag}${t.numeros[i] ? ' class="n"' : ""}>${fios(c)}</${tag}>`).join("");
  return `${comTitulo(titulo)}<div class="tabela" tabindex="0"><table><thead><tr>${cel("th", t.cab)}</tr></thead><tbody>${t.linhas
    .map((l) => `<tr>${cel("td", l)}</tr>`)
    .join("")}${t.total ? `<tr class="total">${cel("td", t.total)}</tr>` : ""}</tbody></table></div>`;
}

function cartao(c: Cartao): string {
  const numeros = c.numeros
    .map(
      (n) =>
        `<div><dt>${esc(n.rotulo)}</dt><dd>${esc(n.valor)}</dd>${n.nota ? `<dd class="nota">${esc(n.nota)}</dd>` : ""}</div>`,
    )
    .join("");
  const dados = c.dados.map((d) => `<li>${ic(ICONE[d.icone], 18)}<span>${fios(d.c)}</span></li>`).join("");
  return [
    comTitulo(c.titulo),
    numeros && `<dl class="numeros">${numeros}</dl>`,
    c.meta && `<p class="texto"><strong>${esc(c.meta.tem)}</strong> ${esc(c.meta.alvo)}. ${fios(c.meta.frase)}</p>`,
    dados && `<ul class="dados">${dados}</ul>`,
    c.barras.length && barras(c.barras, c.titulo),
  ]
    .filter(Boolean)
    .join("");
}

function grafico(g: Grafico): string {
  if (g.tipo === "barras")
    return (
      comTitulo(g.titulo) +
      barras(
        g.rotulos.map((nome, i) => {
          const v = g.series[0].valores[i];
          return { nome, v: v ?? 0, texto: v === null ? "sem dado" : valorDe(g, v) };
        }),
        g.frase,
      )
    );
  if (g.tipo === "partes") {
    const ps = partesDe(g);
    let x = 0;
    const fatias = ps.map((p) => {
      const r = `<rect x="${x.toFixed(1)}" y="0" width="${Math.max(1, p.parte * W - 2).toFixed(1)}" height="28" fill="${p.fundo}"/>`;
      x += p.parte * W;
      return r;
    });
    return `${comTitulo(g.titulo)}${svg(28, g.frase, fatias.join(""))}${legenda(ps.map((p) => [`${p.nome}, ${p.texto}`, p.fundo]))}`;
  }
  const d = (g.tipo === "colunas" ? desenharColunas : desenharLinha)(g, { w: W, h: 140 });
  const varias = g.series.length > 1 && g.tipo === "colunas";
  return `${comTitulo(g.titulo)}${varias ? legenda(g.series.map((s, i) => [s.nome, corDaSerie(g, i)])) : ""}${svg(140, g.frase, d.formas.map(forma).join(""))}`;
}

const svg = (h: number, diz: string, miolo: string) =>
  `<svg class="graf" role="img" aria-label="${esc(diz)}" viewBox="0 0 ${W} ${h}">${miolo}</svg>`;

const legenda = (itens: [string, string][]) =>
  `<p class="legenda">${itens
    .map(
      ([t, cor]) =>
        `<span><svg width="10" height="10" aria-hidden="true"><rect width="10" height="10" rx="3" fill="${cor}"/></svg>${esc(t)}</span>`,
    )
    .join("")}</p>`;

function barras(itens: { nome: string; v: number; texto: string }[], diz: string): string {
  const max = Math.max(...itens.map((b) => b.v)) || 1;
  const nome = Math.min(170, Math.max(...itens.map((b) => b.nome.length)) * 8 + 14);
  const valor = Math.max(...itens.map((b) => b.texto.length)) * 8.4 + 12;
  const cabe = Math.floor((nome - 14) / 7.4);
  return svg(
    itens.length * 30,
    diz,
    itens
      .map((b, i) => {
        const l = Math.max(3, (b.v / max) * (W - nome - valor));
        const n = b.nome.length > cabe ? `${b.nome.slice(0, cabe - 1).trimEnd()}…` : b.nome;
        return `<text x="0" y="${i * 30 + 20}" font-size="14" fill="#3A3F63">${esc(n)}</text><rect x="${nome}" y="${i * 30 + 6}" width="${l.toFixed(1)}" height="18" rx="4" fill="#3438D1"/><text x="${(nome + l + 8).toFixed(1)}" y="${i * 30 + 20}" font-size="14" font-weight="600" fill="#1B1F3B">${esc(b.texto)}</text>`;
      })
      .join(""),
  );
}

function forma(f: Forma): string {
  if (f.k === "bola")
    return `<circle cx="${f.x}" cy="${f.y}" r="${f.r}" fill="${f.cor}" stroke="#fff" stroke-width="2"/>`;
  if (f.k === "texto")
    return `<text x="${f.x}" y="${f.y}" font-size="${f.t}" font-weight="${f.peso}" fill="${f.cor}" text-anchor="${f.lado}">${esc(f.v)}</text>`;
  return `<path d="${f.d}" fill="${f.cor ?? "none"}"${f.traco ? ` stroke="${f.traco}" stroke-width="${f.grossura ?? 1}" stroke-linejoin="round" stroke-linecap="${f.tracejado ? "butt" : "round"}"` : ""}${f.tracejado ? ` stroke-dasharray="${f.tracejado}"` : ""}${f.opaco === undefined ? "" : ` opacity="${f.opaco}"`}/>`;
}
