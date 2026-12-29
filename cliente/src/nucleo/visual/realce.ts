/** Colore o código em pedaços, sem HTML: quem desenha escolhe a cor de cada tipo. */
export type TipoPedaco = "k" | "s" | "c" | "n" | "f" | "";
export type PedacoDeCodigo = { t: TipoPedaco; v: string };

export const CORES_DO_CODIGO: Record<TipoPedaco, string> = {
  k: "#B4B7FF",
  s: "#F4D58A",
  c: "#A9ADCF",
  n: "#8FE0B4",
  f: "#93CCFF",
  "": "#F1F2FB",
};

type Familia = "py" | "js" | "sh" | "json" | "html" | "css" | "md" | "sql" | "yaml" | "";
/** [nome que aparece, família das cores, extensão ao salvar] */
const LINGUAGENS: Record<string, [string, Familia, string]> = {
  python: ["Python", "py", "py"],
  py: ["Python", "py", "py"],
  javascript: ["JavaScript", "js", "js"],
  js: ["JavaScript", "js", "js"],
  jsx: ["JavaScript", "js", "jsx"],
  typescript: ["TypeScript", "js", "ts"],
  ts: ["TypeScript", "js", "ts"],
  tsx: ["TypeScript", "js", "tsx"],
  bash: ["Terminal", "sh", "sh"],
  sh: ["Terminal", "sh", "sh"],
  shell: ["Terminal", "sh", "sh"],
  zsh: ["Terminal", "sh", "sh"],
  console: ["Terminal", "sh", "sh"],
  terminal: ["Terminal", "sh", "sh"],
  powershell: ["Terminal", "sh", "ps1"],
  ps1: ["Terminal", "sh", "ps1"],
  cmd: ["Terminal", "sh", "bat"],
  bat: ["Terminal", "sh", "bat"],
  json: ["JSON", "json", "json"],
  html: ["HTML", "html", "html"],
  xml: ["XML", "html", "xml"],
  svg: ["SVG", "html", "svg"],
  css: ["CSS", "css", "css"],
  sql: ["SQL", "sql", "sql"],
  yaml: ["YAML", "yaml", "yaml"],
  yml: ["YAML", "yaml", "yml"],
  toml: ["TOML", "yaml", "toml"],
  ini: ["INI", "yaml", "ini"],
  markdown: ["Markdown", "md", "md"],
  md: ["Markdown", "md", "md"],
  java: ["Java", "js", "java"],
  kotlin: ["Kotlin", "js", "kt"],
  c: ["C", "js", "c"],
  cpp: ["C++", "js", "cpp"],
  "c++": ["C++", "js", "cpp"],
  csharp: ["C#", "js", "cs"],
  cs: ["C#", "js", "cs"],
  go: ["Go", "js", "go"],
  rust: ["Rust", "js", "rs"],
  php: ["PHP", "js", "php"],
  ruby: ["Ruby", "py", "rb"],
  rb: ["Ruby", "py", "rb"],
  lua: ["Lua", "py", "lua"],
  r: ["R", "py", "r"],
  csv: ["CSV", "", "csv"],
};

/** "" quando não há linguagem (mensagem de erro, bilhete). */
export function nomeDaLinguagem(lang: string): string {
  if (!lang || /^(text|texto|txt|plain|plaintext|log)$/i.test(lang)) return "";
  return LINGUAGENS[lang.toLowerCase()]?.[0] ?? lang;
}
export const extensaoDe = (lang: string) => LINGUAGENS[lang.toLowerCase()]?.[2] ?? "txt";
export const ehTerminal = (lang: string) => LINGUAGENS[lang.toLowerCase()]?.[1] === "sh";
export const nomeParaSalvar = (nome: string, lang: string) => nome || `codigo.${extensaoDe(lang)}`;

const PALAVRAS: Partial<Record<Familia, Set<string>>> = {
  py: new Set(
    "from import for in if not as def return with else elif None True False and or while class try except finally raise lambda yield pass break continue is global nonlocal del assert async await end do then local function nil require".split(
      " ",
    ),
  ),
  js: new Set(
    "const let var function return if else for of in new import from export default async await class extends this null true false undefined try catch finally throw typeof switch case break continue while do type interface enum public private protected static void int string bool func package struct fn mut impl use pub match nil".split(
      " ",
    ),
  ),
  json: new Set(["true", "false", "null"]),
  yaml: new Set(["true", "false", "null", "yes", "no"]),
  sql: new Set(
    "select from where and or not insert into values update set delete join left right inner outer on group by order limit having as distinct create table drop alter null is in like between union all case when then else end desc asc count sum avg max min".split(
      " ",
    ),
  ),
};
const COMENTARIO: Partial<Record<Familia, string>> = {
  py: "#[^\\n]*",
  sh: "(?:^|(?<=\\s))#[^\\n]*",
  js: "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)",
  css: "\\/\\*[\\s\\S]*?(?:\\*\\/|$)",
  sql: "--[^\\n]*",
  yaml: "#[^\\n]*",
};

export function colorir(codigo: string, lang: string): PedacoDeCodigo[] {
  const familia = LINGUAGENS[lang.toLowerCase()]?.[1] ?? "";
  if (!familia || codigo.length > 60_000) return [{ t: "", v: codigo }];
  if (familia === "html")
    return passar(codigo, /<!--[\s\S]*?(?:-->|$)|(<\/?)([\w:-]+)|"[^"\n]*"/g, (m) =>
      m[0].startsWith("<!--")
        ? [["c", m[0]]]
        : m[2]
          ? [
              ["", m[1]],
              ["f", m[2]],
            ]
          : [["s", m[0]]],
    );
  if (familia === "md") return colorirMarkdown(codigo);
  if (familia === "css")
    return passar(
      codigo,
      /(\/\*[\s\S]*?(?:\*\/|$))|("[^"\n]*"|'[^'\n]*')|(#[0-9a-f]{3,8}\b|-?\b\d[\d.]*(?:px|rem|em|%|s|ms|vh|vw|deg)?)|([\w-]+)(?=\s*:)|([.#]?[a-z_][\w-]*)(?=[^{}:;]*\{)/gi,
      (m) => [[m[1] ? "c" : m[2] ? "s" : m[3] ? "n" : m[4] ? "k" : "f", m[0]]],
    );
  const com = COMENTARIO[familia] ?? "(?!x)x";
  const rx = new RegExp(
    `(${com})|([fbr]?"""[\\s\\S]*?(?:"""|$)|[fbr]?"(?:[^"\\\\\\n]|\\\\.)*"|[fbr]?'(?:[^'\\\\\\n]|\\\\.)*'|\`[^\`]*\`)|(\\b\\d[\\d.]*\\b)|(\\b[a-zA-Z_]\\w*(?=\\())|(\\b[a-zA-Z_]\\w*\\b)`,
    "gm",
  );
  const chaves = PALAVRAS[familia];
  const inicio = /^\w/;
  return passar(codigo, rx, (m) => {
    if (m[1]) return [["c", m[0]]];
    if (m[2])
      return [[familia === "json" && /^\s*:/.test(codigo.slice((m.index ?? 0) + m[0].length)) ? "f" : "s", m[0]]];
    if (familia === "sh") {
      const comeco = (m.index === 0 || codigo[(m.index ?? 0) - 1] === "\n") && inicio.test(m[0]);
      return [[comeco ? "f" : "", m[0]]];
    }
    if (m[3]) return [["n", m[0]]];
    const chave = chaves?.has(familia === "sql" ? m[0].toLowerCase() : m[0]);
    if (chave) return [["k", m[0]]];
    if (familia === "yaml" && /^\s*[:=]/.test(codigo.slice((m.index ?? 0) + m[0].length))) return [["f", m[0]]];
    return [[m[4] ? "f" : "", m[0]]];
  });
}

/** O texto original de um .md: títulos, negrito e sinais de lista em cor. */
function colorirMarkdown(t: string): PedacoDeCodigo[] {
  return passar(t, /^(#{1,6} .*)$|(\*\*[^*\n]+\*\*)|(`[^`\n]+`)|^([ \t]*(?:[-*+]|\d+\.|>)(?= ))/gm, (m) => [
    [m[1] ? "f" : m[2] ? "s" : m[3] ? "n" : "k", m[0]],
  ]);
}

function passar(s: string, rx: RegExp, ver: (m: RegExpMatchArray) => [TipoPedaco, string][]): PedacoDeCodigo[] {
  const r: PedacoDeCodigo[] = [];
  const por = (t: TipoPedaco, v: string) => {
    if (!v) return;
    const u = r[r.length - 1];
    if (u && u.t === t) u.v += v;
    else r.push({ t, v });
  };
  let i = 0;
  for (const m of s.matchAll(rx)) {
    por("", s.slice(i, m.index));
    for (const [t, v] of ver(m)) por(t, v);
    i = (m.index ?? 0) + m[0].length;
  }
  por("", s.slice(i));
  return r;
}

/** Os pedaços separados por linha, para numerar sem que copiar leve os números. */
export function porLinha(ps: PedacoDeCodigo[]): PedacoDeCodigo[][] {
  const linhas: PedacoDeCodigo[][] = [[]];
  for (const p of ps)
    p.v.split("\n").forEach((v, i) => {
      if (i) linhas.push([]);
      if (v) linhas[linhas.length - 1].push({ t: p.t, v });
    });
  return linhas;
}

/** "46 linhas" */
export const linhasDe = (codigo: string) => {
  const n = codigo.replace(/\n+$/, "").split("\n").length;
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? "linha" : "linhas"}`;
};
