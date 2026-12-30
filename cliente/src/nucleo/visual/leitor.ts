/**
 * O texto da Alice chega em markdown, com as marcas [[ ]] da memória e com blocos de peças (cartão, gráfico, desenho).
 * Aqui ele vira uma árvore de dados, sem HTML: o PC e o celular desenham a mesma árvore. Com `chegando`, o que ainda
 * está pela metade no fim do texto fica guardado, para nunca aparecer asterisco, crase ou barra de tabela solta.
 */
import { lerTabela, type Tabela } from "./tabela";

export type Fio =
  | { t: "texto"; v: string }
  | { t: "forte" | "italico" | "mem"; c: Fio[] }
  /** `c`: o mesmo texto com o que a busca achou separado */
  | { t: "cod"; v: string; c?: Fio[] }
  /** o que a busca achou, numerado na conversa inteira (ver `../achar`) */
  | { t: "acha"; v: string; n: number }
  /** `cru`: o texto do link é o próprio endereço. `engana`: o texto diz um site e o link abre outro. */
  | { t: "link"; c: Fio[]; href: string; site: string; cru?: boolean; engana?: string }
  | { t: "quebra" };

export type ItemDeLista = { c: Fio[]; feito?: boolean; blocos: Bloco[] };
export type TipoPeca = "cartao" | "grafico" | "lado" | "tempo";

/** `acha`: a busca achou algo dentro desta caixa. */
type Caixa = { acha?: number };

export type Bloco =
  | { t: "p"; c: Fio[] }
  | { t: "titulo"; n: 1 | 2 | 3; c: Fio[] }
  | { t: "lista"; ordenada: boolean; inicio: number; itens: ItemDeLista[] }
  | { t: "citacao"; blocos: Bloco[] }
  | ({ t: "codigo"; lang: string; nome: string; codigo: string; fechado: boolean } & Caixa)
  | { t: "tabela"; tabela: Tabela; fechado: boolean }
  /** `bruto` é o JSON que ela mandou; quem confere e faz as contas é `lerPeca`. */
  | ({ t: "peca"; tipo: TipoPeca; titulo: string; bruto: string; fechado: boolean } & Caixa)
  | ({
      t: "desenho";
      titulo: string;
      palavras: string;
      largura: number;
      altura: number;
      codigo: string;
      fechado: boolean;
    } & Caixa);

const PECAS: Record<string, TipoPeca | "desenho"> = {
  cartao: "cartao",
  resumo: "cartao",
  grafico: "grafico",
  comparacao: "lado",
  "lado-a-lado": "lado",
  lado: "lado",
  "linha-do-tempo": "tempo",
  tempo: "tempo",
  desenho: "desenho",
};
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const CERCA = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)[ \t]*(.*)$/;
const TITULO = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/;
const REGRA = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const ITEM = /^([ \t]*)([-*+•]|\d{1,3}[.)])[ \t]+(.*)$/;
const CITA = /^ {0,3}>[ \t]?(.*)$/;
const SEPARA = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

export function ler(texto: string, chegando = false): Bloco[] {
  const linhas = marcasPorLinha(texto.replace(/\r\n?/g, "\n"), chegando).split("\n");
  if (chegando) guardarOFim(linhas);
  return blocos(linhas, chegando);
}

/** Uma marca de memória que atravessa linhas fecha e abre de novo em cada uma, depois do sinal de lista ou título. */
function marcasPorLinha(t: string, chegando: boolean): string {
  if (!t.includes("[[")) return t;
  let aberta = false;
  let cerca = "";
  return t
    .split("\n")
    .map((l, i, todas) => {
      const f = CERCA.exec(l);
      if (f && (!cerca || (l.trim() === f[1] && f[1].startsWith(cerca)))) {
        cerca = cerca ? "" : f[1];
        aberta = false;
        return l;
      }
      if (cerca) return l;
      if (aberta && l.trim()) {
        const pre = /^[ \t]*(?:(?:[-*+•]|\d{1,3}[.)]|#{1,6}|>)[ \t]+)?(?:\[[ xX]\][ \t]+)?/.exec(l)?.[0] ?? "";
        l = `${pre}[[${l.slice(pre.length)}`;
        aberta = false;
      }
      const abre = l.lastIndexOf("[[");
      if (abre >= 0 && !l.includes("]]", abre)) {
        aberta = true;
        return chegando && i === todas.length - 1 ? l : `${l}]]`;
      }
      return l;
    })
    .join("\n");
}

/** Tira do fim o que ainda não dá para saber o que é. */
function guardarOFim(linhas: string[]) {
  let cerca = "";
  for (const l of linhas) {
    const f = CERCA.exec(l);
    if (!f) continue;
    if (!cerca) cerca = f[1];
    else if (l.trim().startsWith(cerca) && !l.trim().slice(cerca.length).replace(/[`~]/g, "")) cerca = "";
  }
  const n = linhas.length - 1;
  const fim = linhas[n];
  if (cerca) {
    // dentro da caixa só o começo de um fecho espera; a linha que abriu a caixa também espera ficar inteira
    if (/^ {0,3}[`~]{1,}$/.test(fim)) linhas.pop();
    else if (CERCA.test(fim) && fim.trim().startsWith(cerca)) linhas.pop();
    return;
  }
  if (/^[ \t]*(#{1,6}|[-*+•_]{1,3}|\d{1,3}[.)]|>|[`~]{1,3})?[ \t]*$/.test(fim) && fim.trim()) linhas.pop();
  else if (/^[ \t]*([-*+•]|\d{1,3}[.)])[ \t]+\[[ xX]?\]?[ \t]*$/.test(fim)) linhas.pop();
  else if (/^\d{1,3}$/.test(fim.trim()) && n > 0 && /^[ \t]*\d{1,3}[.)][ \t]/.test(linhas[n - 1])) linhas.pop();
  // tabela: o cabeçalho espera a linha de traços, e cada linha entra inteira
  if (linhas.length === n + 1 && /^[ \t]*\|/.test(fim)) linhas.pop();
  const ult = linhas.length - (linhas[linhas.length - 1] === "" ? 2 : 1);
  if (ult >= 0 && /^[ \t]*\|/.test(linhas[ult])) {
    let i = ult;
    while (i > 0 && /^[ \t]*\|/.test(linhas[i - 1])) i--;
    if (i === ult || !SEPARA.test(linhas[i + 1])) linhas.length = i;
  }
}

function blocos(linhas: string[], chegando: boolean): Bloco[] {
  const saida: Bloco[] = [];
  let i = 0;
  const ultimo = () => i >= linhas.length;
  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) {
      i++;
      continue;
    }
    const cerca = CERCA.exec(l);
    if (cerca) {
      const dentro: string[] = [];
      let fechado = false;
      for (i++; i < linhas.length; i++) {
        const x = linhas[i].trim();
        if (x.startsWith(cerca[1]) && !x.split(cerca[1][0]).join("")) {
          fechado = true;
          i++;
          break;
        }
        dentro.push(linhas[i]);
      }
      saida.push(caixa(cerca[2], cerca[3], dentro.join("\n"), fechado));
      continue;
    }
    if (REGRA.test(l)) {
      i++;
      continue;
    }
    const tit = TITULO.exec(l);
    if (tit) {
      i++;
      if (tit[2])
        saida.push({ t: "titulo", n: Math.min(tit[1].length, 3) as 1 | 2 | 3, c: fios(tit[2], chegando && ultimo()) });
      continue;
    }
    if (CITA.test(l)) {
      const dentro: string[] = [];
      for (; i < linhas.length; i++) {
        const c = CITA.exec(linhas[i]);
        if (!c) break;
        dentro.push(c[1]);
      }
      saida.push({ t: "citacao", blocos: blocos(dentro, chegando && ultimo()) });
      continue;
    }
    if (l.includes("|") && i + 1 < linhas.length && linhas[i + 1].includes("-") && SEPARA.test(linhas[i + 1])) {
      const inicio = i;
      for (i += 2; i < linhas.length && linhas[i].includes("|") && linhas[i].trim(); i++);
      const tabela = lerTabela(linhas.slice(inicio, i), (s) => fios(s, false));
      if (tabela) saida.push({ t: "tabela", tabela, fechado: !(chegando && ultimo()) });
      else saida.push({ t: "p", c: fios(linhas.slice(inicio, i).join("\n"), false) });
      continue;
    }
    if (ITEM.test(l)) {
      const [lista, fim] = lerLista(linhas, i, chegando);
      saida.push(lista);
      i = fim;
      continue;
    }
    const p: string[] = [];
    for (; i < linhas.length; i++) {
      const x = linhas[i];
      if (!x.trim() || (p.length && comecaOutro(x, linhas[i + 1]))) break;
      p.push(x.trim());
    }
    const c = fios(p.join("\n"), chegando && ultimo());
    if (c.length) saida.push({ t: "p", c });
  }
  return saida;
}

const comecaOutro = (l: string, depois?: string) =>
  CERCA.test(l) ||
  TITULO.test(l) ||
  CITA.test(l) ||
  REGRA.test(l) ||
  ITEM.test(l) ||
  (l.includes("|") && !!depois?.includes("-") && !!depois.includes("|") && SEPARA.test(depois));

const recuo = (s: string) => s.replace(/\t/g, "    ").length;

function lerLista(linhas: string[], inicio: number, chegando: boolean): [Bloco, number] {
  const m0 = ITEM.exec(linhas[inicio]) as RegExpExecArray;
  const base = recuo(m0[1]);
  const ordenada = /\d/.test(m0[2]);
  const itens: ItemDeLista[] = [];
  let i = inicio;
  while (i < linhas.length) {
    const m = ITEM.exec(linhas[i]);
    if (!m || recuo(m[1]) !== base || /\d/.test(m[2]) !== ordenada) break;
    const dentro = [m[3]];
    let vazias = 0;
    for (i++; i < linhas.length; i++) {
      const x = linhas[i];
      if (!x.trim()) {
        vazias++;
        continue;
      }
      const dele = recuo(/^[ \t]*/.exec(x)?.[0] ?? "") > base;
      const sub = ITEM.exec(x);
      if (!dele && (sub || vazias || comecaOutro(x, linhas[i + 1]))) break;
      for (; vazias; vazias--) dentro.push("");
      dentro.push(dele ? semRecuo(x, base + 2) : x);
    }
    const aberto = chegando && i >= linhas.length;
    const marca = /^\[([ xX])\][ \t]+/.exec(dentro[0]);
    if (marca) dentro[0] = dentro[0].slice(marca[0].length);
    const bs = blocos(dentro, aberto);
    const primeiro = bs[0]?.t === "p" ? bs.shift() : undefined;
    itens.push({
      c: primeiro?.t === "p" ? primeiro.c : [],
      ...(marca ? { feito: marca[1] !== " " } : {}),
      blocos: bs,
    });
  }
  return [{ t: "lista", ordenada, inicio: ordenada ? Number.parseInt(m0[2], 10) : 1, itens }, i];
}

function semRecuo(l: string, n: number): string {
  const s = l.replace(/^[ \t]*/, (r) => r.replace(/\t/g, "    "));
  return s.slice(Math.min(n, s.length - s.trimStart().length));
}

function caixa(info: string, resto: string, corpo: string, fechado: boolean): Bloco {
  const tipo = PECAS[semAcento(info.toLowerCase())];
  if (tipo === "desenho") {
    const a = atributos(resto);
    return {
      t: "desenho",
      titulo: a.titulo || "Desenho",
      palavras: a.palavras ?? "",
      largura: medida(a.largura, 640),
      altura: medida(a.altura, 430),
      codigo: corpo,
      fechado,
    };
  }
  if (tipo) return { t: "peca", tipo, titulo: tituloNoJson(corpo), bruto: corpo, fechado };
  const nome = /^[\w.\- ()À-ÿ]+\.\w{1,8}$/.test(resto.trim()) ? resto.trim() : "";
  // ```convite.html também vale: o nome no lugar da linguagem
  if (!nome && /^[\w\-À-ÿ]+\.\w{1,8}$/.test(info))
    return { t: "codigo", lang: info.split(".").pop() ?? "", nome: info, codigo: corpo, fechado };
  return { t: "codigo", lang: info.toLowerCase(), nome, codigo: corpo, fechado };
}

function atributos(s: string): Record<string, string> {
  const r: Record<string, string> = {};
  for (const m of s.matchAll(/([a-zà-ú_]+)\s*=\s*(?:"([^"]*)"|(\S+))/gi))
    r[semAcento(m[1].toLowerCase())] = m[2] ?? m[3];
  return r;
}
const medida = (v: string | undefined, padrao: number) => {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) && n >= 80 ? Math.min(n, 4000) : padrao;
};

/** O título já serve antes de o resto chegar. */
function tituloNoJson(s: string): string {
  const m = /"t[ií]tulo"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(s);
  if (!m) return "";
  try {
    return JSON.parse(m[1]);
  } catch {
    return "";
  }
}

// ------------------------------------------------------------------ dentro da linha

const PONTUACAO = /[!-/:-@[-`{-~]/;

export function fios(s: string, chegando = false): Fio[] {
  const saida: Fio[] = [];
  let texto = "";
  const solta = () => {
    if (texto) saida.push({ t: "texto", v: texto });
    texto = "";
  };
  const por = (f: Fio) => {
    solta();
    saida.push(f);
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    const resto = s.slice(i);
    if (c === "\n") {
      por({ t: "quebra" });
      i++;
      continue;
    }
    if (c === "\\" && i + 1 < s.length && PONTUACAO.test(s[i + 1])) {
      texto += s[i + 1];
      i += 2;
      continue;
    }
    if (c === "`") {
      const marca = /^`+/.exec(resto)?.[0] ?? "`";
      const fim = s.indexOf(marca, i + marca.length);
      if (fim > 0) por({ t: "cod", v: umEspaco(s.slice(i + marca.length, fim)) });
      else if (chegando) {
        const v = s.slice(i + marca.length);
        if (v) por({ t: "cod", v });
        i = s.length;
        break;
      } else texto += marca;
      i = fim > 0 ? fim + marca.length : i + marca.length;
      continue;
    }
    if (resto.startsWith("[[")) {
      const fim = s.indexOf("]]", i + 2);
      const dentro = fios(fim < 0 ? s.slice(i + 2) : s.slice(i + 2, fim), chegando && fim < 0);
      if (dentro.length) por({ t: "mem", c: dentro });
      i = fim < 0 ? s.length : fim + 2;
      continue;
    }
    if (resto.startsWith("]]")) {
      i += 2; // sobra de uma marca: nunca aparece
      continue;
    }
    const link = c === "[" || resto.startsWith("![") ? lerLink(resto, chegando) : null;
    if (link) {
      if (link.f) por(link.f);
      else texto += link.texto;
      i += link.n;
      continue;
    }
    const cru = /^<?(https?:\/\/[^\s<>[\]"'`]+)>?/i.exec(resto);
    if (cru && !/[\w/]/.test(s[i - 1] ?? " ")) {
      const href = cru[1].replace(/[.,;:!?)*_]+$/, (p) => (p.startsWith(")") && cru[1].includes("(") ? ")" : ""));
      const f = fazerLink([{ t: "texto", v: encurtar(href) }], href);
      if (f) {
        por({ ...f, cru: true });
        i += cru[0].startsWith("<") ? cru[0].length : href.length;
        continue;
      }
    }
    const marca =
      resto.startsWith("**") || resto.startsWith("__") ? resto.slice(0, 2) : c === "*" || c === "_" ? c : "";
    if (marca) {
      const depois = s[i + marca.length];
      const antes = s[i - 1] ?? " ";
      const abre = depois !== undefined && !/\s/.test(depois) && !(marca[0] === "_" && /\w/.test(antes));
      if (abre) {
        const fim = fecho(s, i + marca.length, marca);
        if (fim > 0) {
          por({ t: marca.length === 2 ? "forte" : "italico", c: fios(s.slice(i + marca.length, fim), false) });
          i = fim + marca.length;
          continue;
        }
        if (chegando && !s.slice(i).includes("\n")) {
          const dentro = fios(s.slice(i + marca.length).replace(/\*+$/, ""), true);
          if (dentro.length) por({ t: marca.length === 2 ? "forte" : "italico", c: dentro });
          i = s.length;
          break;
        }
      } else if (chegando && depois === undefined) {
        i = s.length; // o texto parou no asterisco: espera o que vem
        break;
      }
      texto += marca;
      i += marca.length;
      continue;
    }
    if (resto.startsWith("~~")) {
      i += 2;
      continue;
    }
    texto += c;
    i++;
  }
  solta();
  return saida;
}

const umEspaco = (v: string) => (/^ .*[^ ].* $/.test(v) ? v.slice(1, -1) : v);

/** Onde fecha um ** ou * aberto antes de `de`, sem entrar em código. */
function fecho(s: string, de: number, marca: string): number {
  for (let j = de; j < s.length; j++) {
    if (s[j] === "\n" && s[j + 1] === "\n") return -1;
    if (s[j] === "\\") {
      j++;
      continue;
    }
    if (s[j] === "`") {
      const m = /^`+/.exec(s.slice(j))?.[0] ?? "`";
      const f = s.indexOf(m, j + m.length);
      if (f > 0) j = f + m.length - 1;
      continue;
    }
    if (!s.startsWith(marca, j) || j === de) continue;
    if (marca.length === 1) {
      if (s[j + 1] === marca) {
        j++; // é um ** dentro do *
        continue;
      }
      if (s[j - 1] === marca) continue;
    }
    if (/\s/.test(s[j - 1])) continue;
    if (marca[0] === "_" && /\w/.test(s[j + marca.length] ?? " ")) continue;
    return j;
  }
  return -1;
}

function lerLink(s: string, chegando: boolean): { f?: Fio; texto?: string; n: number } | null {
  const m =
    /^(!?)\[((?:[^[\]\\\n]|\\.|\[\[[^\]\n]*\]\])*)\]\(\s*<?([^\s()<>]*(?:\([^\s()]*\)[^\s()<>]*)*)>?(?:\s+"[^"]*")?\s*\)/.exec(
      s,
    );
  if (m) {
    const nome = m[2].trim() || (m[1] ? "foto" : m[3]);
    const dentro = fios(nome, false);
    const f = fazerLink(dentro, m[3]);
    // foto de um site nunca carrega sozinha: vira link
    return f ? { f, n: m[0].length } : { texto: plano(dentro), n: m[0].length };
  }
  if (!chegando) return null;
  const p = /^!?\[([^[\]\n]*)(?:\](?:\([^)\n]*)?)?$/.exec(s);
  return p ? { texto: p[1], n: s.length } : null;
}

const DOMINIO = /(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}/i;
const FIM_DE_ARQUIVO = /\.(md|txt|py|js|ts|json|csv|html?|css|pdf|xlsx?|docx?|png|jpe?g|svg|sh|bat|ps1|log|zip)$/i;

/** O site de um endereço, lido do próprio endereço (o que vem antes de um @ não conta). */
export function siteDe(href: string): string {
  const m = /^https?:\/\/(?:[^/?#@]*@)?([^/?#:@]+)/i.exec(href);
  return (m?.[1] ?? "").toLowerCase().replace(/^www\./, "");
}

function fazerLink(c: Fio[], href: string): Extract<Fio, { t: "link" }> | null {
  if (/^mailto:[^\s]+@[^\s]+$/i.test(href)) return { t: "link", c, href, site: "", cru: true };
  const site = /^https?:\/\//i.test(href) ? siteDe(href) : "";
  if (!site) return null;
  const dito = DOMINIO.exec(plano(c))?.[0]
    ?.toLowerCase()
    .replace(/^www\./, "");
  const outro =
    dito && !FIM_DE_ARQUIVO.test(dito) && dito !== site && !site.endsWith(`.${dito}`) && !dito.endsWith(`.${site}`);
  return { t: "link", c, href, site, ...(outro ? { engana: dito } : {}) };
}

const encurtar = (href: string) => {
  const s = href.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  return s.length > 48 ? `${s.slice(0, 47)}…` : s;
};

// ------------------------------------------------------------------ de volta a texto

/** Só as palavras, sem nenhuma marca. */
export function plano(c: Fio[]): string {
  return c.map((f) => (f.t === "quebra" ? "\n" : "v" in f ? f.v : plano(f.c))).join("");
}

/** Os links que dizem um site e abrem outro, para o aviso logo abaixo do parágrafo. */
export function linksQueEnganam(c: Fio[]): { diz: string; site: string }[] {
  return c.flatMap((f) =>
    f.t === "link"
      ? f.engana
        ? [{ diz: f.engana, site: f.site }]
        : []
      : f.t === "forte" || f.t === "italico" || f.t === "mem"
        ? linksQueEnganam(f.c)
        : [],
  );
}

/** Uma linha de texto sem formatação, para prévia de conversa, aviso e título. */
export function soTexto(texto: string): string {
  if (!/[*_`[\]#>|~-]/.test(texto)) return texto;
  return ler(texto).map(emLinha).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

function emLinha(b: Bloco): string {
  if (b.t === "p" || b.t === "titulo") return plano(b.c);
  if (b.t === "lista") return b.itens.map((x) => [plano(x.c), ...x.blocos.map(emLinha)].join(" ")).join(", ");
  if (b.t === "citacao") return b.blocos.map(emLinha).join(" ");
  if (b.t === "tabela") return b.tabela.linhas.map((l) => l.map(plano).join(" ")).join(", ");
  if (b.t === "codigo") return b.codigo;
  return b.titulo;
}

export type ParteDele =
  { t: "texto"; texto: string; c: { cod: boolean; v: string; acha?: number }[] } | Extract<Bloco, { t: "codigo" }>;
/** A mensagem dele: os blocos de três crases saem do balão, uma crase vira código, e o resto fica como ele digitou. */
export function partesDaMensagem(t: string): ParteDele[] {
  const r: ParteDele[] = [];
  const porTexto = (v: string) => {
    const texto = v.replace(/^\n+|\n+$/g, "");
    if (!texto.trim()) return;
    const c = texto
      .split(/(`[^`\n]+`)/)
      .filter(Boolean)
      .map((p) => (/^`[^`\n]+`$/.test(p) ? { cod: true, v: p.slice(1, -1) } : { cod: false, v: p }));
    r.push({ t: "texto", texto, c });
  };
  let fim = 0;
  for (const m of t.matchAll(/^[ \t]*```[ \t]*([^\s`]*)[ \t]*([^\n`]*)\n([\s\S]*?)\n?^[ \t]*```[ \t]*$/gm)) {
    porTexto(t.slice(fim, m.index));
    r.push({ t: "codigo", lang: m[1], nome: m[2].trim(), codigo: m[3], fechado: true });
    fim = (m.index ?? 0) + m[0].length;
  }
  porTexto(t.slice(fim));
  return r;
}
