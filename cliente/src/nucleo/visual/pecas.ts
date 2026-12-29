/**
 * Confere os dados que a Alice mandou para um cartão, gráfico, comparação ou linha do tempo, e faz as contas. O que não
 * dá para desenhar vira tabela, para a resposta não se perder.
 */
import { capitalizar } from "../formatos";
import { type Bloco, type Fio, fios, type TipoPeca } from "./leitor";
import { br, comSinal, escrever, lerNumero, maisCasas } from "./numeros";
import { montarTabela, type Tabela } from "./tabela";

export type Rodape = {
  /** nome do arquivo de onde saíram os números */
  fonte: string;
  /** veio do que a pessoa contou */
  memoria: boolean;
  /** valor que muda (preço, horário, estoque): true, ou onde foi visto */
  visto: boolean | string;
};
export type NumeroDoCartao = { rotulo: string; valor: string; nota: string };
export type ICONES_DO_CARTAO = "data" | "hora" | "lugar" | "pessoa" | "levar" | "dinheiro" | "telefone" | "nota";
export type Barra = { nome: string; v: number; texto: string };
export type Meta = { tem: string; alvo: string; parte: number; frase: Fio[] };
export type Cartao = {
  tipo: "cartao";
  titulo: string;
  numeros: NumeroDoCartao[];
  dados: { icone: ICONES_DO_CARTAO; c: Fio[]; naoSei: boolean }[];
  meta?: Meta;
  barras: Barra[];
} & Rodape;

export type Serie = { nome: string; valores: (number | null)[] };
export type Grafico = {
  tipo: "barras" | "colunas" | "linha" | "partes";
  titulo: string;
  unidade: string;
  casas: number;
  rotulos: string[];
  series: Serie[];
  destaque: number | null;
  media: number | null;
  /** posições que são estimativa dela */
  estimativa: number[];
  frase: string;
} & Rodape;

export type Celula = boolean | Fio[];
export type Lado = {
  tipo: "lado";
  titulo: string;
  opcoes: { nome: string; sub: string }[];
  linhas: { rotulo: string; valores: Celula[] }[];
  escolha: number | null;
} & Rodape;

export type EstadoData = "feito" | "hoje" | "futuro" | "incerto";
export type Tempo = {
  tipo: "tempo";
  titulo: string;
  datas: { quando: string; titulo: string; detalhe: string; estado: EstadoData }[];
  /** quantas do começo e do fim ficam guardadas atrás de "Mostrar N antes destas" */
  antes: number;
  depois: number;
} & Rodape;

export type Peca = Cartao | Grafico | Lado | Tempo;
/** `quebrada`: não deu para desenhar. `tabela` traz o que se salvou dos números. */
export type PecaLida = { ok: true; peca: Peca } | { ok: false; titulo: string; tabela: Tabela | null; porque: string };

type J = Record<string, unknown>;

export function lerPeca(b: Extract<Bloco, { t: "peca" }>, hoje = new Date()): PecaLida {
  const porque = `Não consegui montar ${NOME[b.tipo]}, então mandei os números.`;
  const j = lerJson(b.bruto);
  const quebrada = (tabela: Tabela | null): PecaLida => ({ ok: false, titulo: b.titulo, tabela, porque });
  if (!j) return quebrada(salvar(b.bruto));
  try {
    const peca =
      b.tipo === "cartao"
        ? cartao(j)
        : b.tipo === "grafico"
          ? grafico(j)
          : b.tipo === "lado"
            ? lado(j)
            : tempo(j, hoje);
    if (peca) return { ok: true, peca };
    if (b.tipo === "lado" && lista(j.opcoes).length > 3)
      return { ok: false, titulo: b.titulo, tabela: tabelaCrua(j), porque: "" };
  } catch {
    /* dado torto: vira tabela, logo abaixo */
  }
  return quebrada(tabelaCrua(j) ?? salvar(b.bruto));
}
export const NOME: Record<TipoPeca, string> = {
  cartao: "o cartão",
  grafico: "o gráfico",
  lado: "a comparação",
  tempo: "a linha do tempo",
};

// ------------------------------------------------------------------ JSON do modelo

function lerJson(s: string): J | null {
  for (const t of [s, consertar(s)]) {
    try {
      const j = JSON.parse(t);
      if (j && typeof j === "object" && !Array.isArray(j)) return j;
    } catch {
      /* tenta o próximo */
    }
  }
  return null;
}
const consertar = (s: string) =>
  s
    .trim()
    .replace(/^[^{]*/, "")
    .replace(/[^}]*$/, "")
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/\u201c|\u201d/g, '"');

const lista = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const obj = (x: unknown): J => (x && typeof x === "object" && !Array.isArray(x) ? (x as J) : {});
const txt = (x: unknown): string =>
  typeof x === "string" ? x.trim() : typeof x === "number" ? br(x, maisCasas([x])) : "";
/** O primeiro campo que existir, com ou sem acento no nome. */
const campo = (j: J, ...nomes: string[]) => nomes.map((n) => j[n]).find((x) => x !== undefined && x !== null);

const rodape = (j: J): Rodape => {
  const v = campo(j, "visto");
  return {
    fonte: txt(campo(j, "fonte")),
    memoria: campo(j, "memoria", "memória") === true,
    visto: v === true || txt(v),
  };
};
const titulo = (j: J) => txt(campo(j, "titulo", "título"));
/** Quem escreve o texto é ela: dentro das peças ele aceita negrito, código e memória. */
const rico = (x: unknown): Fio[] => fios(txt(x));

function numero(x: unknown): number | null {
  return lerNumero(x)?.v ?? null;
}

// ------------------------------------------------------------------ cartão

const ICONES: Record<string, ICONES_DO_CARTAO> = {
  data: "data",
  dia: "data",
  hora: "hora",
  lugar: "lugar",
  endereco: "lugar",
  endereço: "lugar",
  pessoa: "pessoa",
  levar: "levar",
  dinheiro: "dinheiro",
  preco: "dinheiro",
  preço: "dinheiro",
  telefone: "telefone",
};

function cartao(j: J): Cartao | null {
  const un = txt(campo(j, "unidade"));
  const numeros = lista(campo(j, "numeros", "números")).map((x) => numeroDoCartao(obj(x), un));
  if (numeros.some((n) => !n) || numeros.length > 4) return null;
  const dados = lista(j.dados).map((x) => {
    const d = obj(x);
    const c = rico(campo(d, "texto"));
    return {
      icone: ICONES[txt(d.icone).toLowerCase()] ?? "nota",
      c,
      naoSei: /^não sei\b/i.test(txt(campo(d, "texto"))),
    };
  });
  const barras = lerBarras(campo(j, "barras"), un);
  if (!barras) return null;
  const m = j.meta === undefined ? undefined : meta(obj(j.meta), un);
  if (m === null) return null;
  if (!numeros.length && !dados.length && !barras.length && !m) return null;
  return {
    tipo: "cartao",
    titulo: titulo(j),
    numeros: numeros as NumeroDoCartao[],
    dados: dados.filter((d) => d.c.length),
    ...(m ? { meta: m } : {}),
    barras,
    ...rodape(j),
  };
}

/** Soma e diferença são contas do app: ela manda as parcelas. */
function numeroDoCartao(d: J, unGeral: string): NumeroDoCartao | null {
  const rotulo = txt(campo(d, "rotulo", "rótulo"));
  const nota = txt(campo(d, "nota"));
  const un = txt(campo(d, "unidade")) || unGeral;
  const conta = (xs: unknown[], f: (vs: number[]) => number, sinal: boolean): NumeroDoCartao | null => {
    const ns = xs.map(lerNumero);
    if (!ns.length || ns.some((n) => !n)) return null;
    const vs = ns.map((n) => n?.v ?? 0);
    const u = un || ns.find((n) => n?.antes)?.antes || ns.find((n) => n?.depois)?.depois || "";
    const casas = Math.max(...ns.map((n) => n?.casas ?? 0));
    const v = f(vs);
    return { rotulo, valor: sinal ? comSinal(v, u, casas) : escrever(v, u, casas), nota };
  };
  if (Array.isArray(d.soma)) return conta(d.soma, (vs) => vs.reduce((a, b) => a + b, 0), false);
  const dif = campo(d, "diferenca", "diferença");
  if (Array.isArray(dif)) return dif.length === 2 ? conta(dif, ([antes, agora]) => agora - antes, true) : null;
  const v = campo(d, "valor");
  const valor = typeof v === "number" ? escrever(v, un, maisCasas([v])) : txt(v);
  return valor ? { rotulo, valor, nota } : null;
}

function lerBarras(x: unknown, un: string): Barra[] | null {
  const bs = lista(x).map((b) => {
    const [n, v] = Array.isArray(b) ? b : [campo(obj(b), "nome", "rotulo"), campo(obj(b), "valor")];
    return { nome: txt(n), n: lerNumero(v) };
  });
  if (bs.some((b) => !b.nome || !b.n || b.n.v < 0)) return null;
  const casas = Math.max(0, ...bs.map((b) => b.n?.casas ?? 0));
  return bs
    .map((b) => {
      const v = b.n?.v ?? 0;
      return { nome: b.nome, v, texto: escrever(v, un || b.n?.antes || b.n?.depois || "", casas) };
    })
    .sort((a, b) => b.v - a.v);
}

function meta(m: J, unGeral: string): Meta | null {
  const tem = lerNumero(campo(m, "tem"));
  const alvo = lerNumero(campo(m, "alvo", "meta"));
  if (!tem || !alvo || alvo.v <= 0) return null;
  const un = txt(m.unidade) || unGeral || alvo.antes || alvo.depois;
  const casas = Math.max(tem.casas, alvo.casas);
  const falta = alvo.v - tem.v;
  const mes = numero(campo(m, "por_mes", "por_mês"));
  let frase = falta > 0 ? `Faltam ${escrever(falta, un, casas)}.` : "Você já chegou lá.";
  if (falta > 0 && mes && mes > 0) {
    const n = Math.ceil(falta / mes - 1e-9);
    frase += ` Guardando ${escrever(mes, un, maisCasas([mes]))} por mês, dá em **${n} ${n === 1 ? "mês" : "meses"}**.`;
  }
  return {
    tem: escrever(tem.v, un, casas),
    alvo: `de ${escrever(alvo.v, un, casas)}`,
    parte: Math.max(0, Math.min(1, tem.v / alvo.v)),
    frase: fios(frase),
  };
}

// ------------------------------------------------------------------ gráfico

const TIPOS: Record<string, Grafico["tipo"]> = {
  barras: "barras",
  colunas: "colunas",
  linha: "linha",
  linhas: "linha",
  partes: "partes",
  pizza: "partes",
};

function grafico(j: J): Grafico | null {
  const tipo = TIPOS[txt(j.tipo).toLowerCase()];
  if (!tipo) return null;
  const rotulos = lista(campo(j, "rotulos", "rótulos")).map(txt);
  const cruas = Array.isArray(campo(j, "series", "séries"))
    ? lista(campo(j, "series", "séries")).map((s) => ({ nome: txt(obj(s).nome), vs: lista(obj(s).valores) }))
    : [{ nome: "", vs: lista(j.valores) }];
  if (!rotulos.length || !cruas.length || cruas.some((s) => s.vs.length !== rotulos.length)) return null;
  const lidos = cruas.map((s) => ({
    nome: s.nome,
    ns: s.vs.map((v) =>
      v === null || (typeof v === "string" && /^(não sei|sem dado)?$/i.test(v.trim())) ? null : lerNumero(v),
    ),
    vs: s.vs,
  }));
  // valor que não é número: nada de chutar
  if (
    lidos.some((s) =>
      s.ns.some((n, i) => n === null && typeof s.vs[i] === "string" && !/^(não sei|sem dado)?$/i.test(txt(s.vs[i]))),
    )
  )
    return null;
  const todos = lidos.flatMap((s) => s.ns.filter((n) => n !== null));
  if (!todos.length) return null;
  const maxSeries = tipo === "barras" || tipo === "partes" ? 1 : 3;
  if (cruas.length > maxSeries) return null;
  if ((tipo === "barras" || tipo === "partes") && todos.some((n) => n.v < 0)) return null;
  if (tipo === "partes" && (rotulos.length > 5 || !todos.some((n) => n.v > 0))) return null;
  if (tipo === "linha" && rotulos.length < 2) return null;
  const unidade =
    txt(campo(j, "unidade")) || todos.find((n) => n.antes)?.antes || todos.find((n) => n.depois)?.depois || "";
  let series: Serie[] = lidos.map((s) => ({ nome: s.nome, valores: s.ns.map((n) => n?.v ?? null) }));
  let nomes = rotulos;
  if (tipo === "barras" || tipo === "partes") {
    const vs = series[0].valores;
    const ordem = rotulos.map((_, i) => i).sort((a, b) => (vs[b] ?? -1) - (vs[a] ?? -1));
    // "O resto" fica sempre por último nas partes
    if (tipo === "partes") ordem.sort((a, b) => Number(RESTO.test(rotulos[a])) - Number(RESTO.test(rotulos[b])));
    series = [{ nome: series[0].nome, valores: ordem.map((i) => vs[i]) }];
    nomes = ordem.map((i) => rotulos[i]);
  }
  const onde = (x: unknown) => {
    const n = nomes.findIndex((r) => r.toLowerCase() === txt(x).toLowerCase());
    return n < 0 ? null : n;
  };
  const conhecidos = series[0].valores.filter((v) => v !== null);
  const comMedia = j.media === true || campo(j, "média") === true;
  const g: Grafico = {
    tipo,
    titulo: titulo(j),
    unidade,
    casas: Math.min(2, Math.max(0, ...todos.map((n) => n.casas))),
    rotulos: nomes,
    series,
    destaque: onde(campo(j, "destaque")),
    media:
      comMedia && series.length === 1 && tipo === "colunas"
        ? conhecidos.reduce((a, b) => a + b, 0) / conhecidos.length
        : null,
    estimativa: lista(j.estimativa).flatMap((x) => onde(x) ?? []),
    frase: "",
    ...rodape(j),
  };
  g.frase = fraseDoGrafico(g);
  return g;
}
const RESTO = /^(o resto|resto|outros|outras)$/i;

const MESES: Record<string, string> = {
  jan: "janeiro",
  fev: "fevereiro",
  mar: "março",
  abr: "abril",
  mai: "maio",
  jun: "junho",
  jul: "julho",
  ago: "agosto",
  set: "setembro",
  out: "outubro",
  nov: "novembro",
  dez: "dezembro",
};
const emMeses = (rs: string[]) => rs.every((r) => MESES[r.toLowerCase()]);
/** "jun" vira "Junho" quando o gráfico fala de um valor só. */
export const rotuloInteiro = (r: string) => capitalizar(MESES[r.toLowerCase().replace(/\.$/, "")] ?? r);

export const valorDe = (g: Pick<Grafico, "unidade" | "casas">, v: number | null) =>
  v === null ? "sem dado" : escrever(v, g.unidade, g.casas);

/** O que o leitor de tela fala no lugar do desenho. */
function fraseDoGrafico(g: Grafico): string {
  const p: string[] = [g.titulo ? `${g.titulo}.` : "Gráfico."];
  for (const s of g.series) {
    const vs = s.valores.flatMap((v, i) => (v === null ? [] : [{ v, i }]));
    if (!vs.length) continue;
    const de = s.nome ? `${s.nome}: ` : "";
    if (g.tipo === "partes") {
      const soma = vs.reduce((a, x) => a + x.v, 0);
      p.push(`${vs.map((x) => `${g.rotulos[x.i]}, ${Math.round((x.v / soma) * 100)}%`).join("; ")}.`);
      continue;
    }
    if (g.tipo === "linha") {
      const [a, b] = [vs[0], vs[vs.length - 1]];
      p.push(
        `${de}de ${valorDe(g, a.v)} em ${rotuloInteiro(g.rotulos[a.i])} a ${valorDe(g, b.v)} em ${rotuloInteiro(g.rotulos[b.i])}.`,
      );
      continue;
    }
    const maior = vs.reduce((a, x) => (x.v > a.v ? x : a));
    p.push(`${de}${rotuloInteiro(g.rotulos[maior.i])} foi o maior, ${valorDe(g, maior.v)}.`);
    const faltam = s.valores.flatMap((v, i) => (v === null ? [rotuloInteiro(g.rotulos[i])] : []));
    if (faltam.length) p.push(`Sem dado: ${faltam.join(", ")}.`);
  }
  if (g.media !== null) p.push(`A média foi ${valorDe({ ...g, casas: 0 }, g.media)}.`);
  if (g.estimativa.length) p.push(`Estimativa: ${g.estimativa.map((i) => rotuloInteiro(g.rotulos[i])).join(", ")}.`);
  return p.join(" ");
}

// ------------------------------------------------------------------ lado a lado

const celula = (x: unknown): Celula => {
  if (typeof x === "boolean") return x;
  const t = txt(x);
  return /^(sim|✓|✔)$/i.test(t) ? true : /^(não|✗|×|x)$/i.test(t) ? false : fios(t);
};

function lado(j: J): Lado | null {
  const opcoes = lista(campo(j, "opcoes", "opções")).map((o) =>
    typeof o === "string"
      ? { nome: o, sub: "" }
      : { nome: txt(obj(o).nome), sub: txt(campo(obj(o), "sub", "detalhe")) },
  );
  const linhas = lista(j.linhas).map((l) => {
    const [rotulo, valores] = Array.isArray(l)
      ? [l[0], l.slice(1)]
      : [campo(obj(l), "rotulo", "rótulo"), lista(obj(l).valores)];
    return { rotulo: txt(rotulo), valores: valores.map(celula) };
  });
  if (opcoes.length < 2 || opcoes.length > 3 || opcoes.some((o) => !o.nome) || !linhas.length) return null;
  if (linhas.some((l) => l.valores.length !== opcoes.length)) return null;
  const e = opcoes.findIndex((o) => o.nome.toLowerCase() === txt(j.escolha).toLowerCase());
  return { tipo: "lado", titulo: titulo(j), opcoes, linhas, escolha: e < 0 ? null : e, ...rodape(j) };
}

// ------------------------------------------------------------------ linha do tempo

const MES3 = Object.keys(MESES);

function tempo(j: J, hoje: Date): Tempo | null {
  const itens = lista(j.datas).map((x) => {
    const d = obj(x);
    return {
      quando: txt(campo(d, "quando", "dia", "hora")),
      titulo: txt(campo(d, "titulo", "título")),
      detalhe: txt(campo(d, "detalhe")),
      incerto: d.incerto === true,
    };
  });
  if (!itens.length || itens.some((d) => !d.quando || !d.titulo)) return null;
  const iso = itens.map((d) => /^(\d{4})-(\d\d)-(\d\d)/.exec(d.quando));
  const anos = new Set([hoje.getFullYear(), ...iso.flatMap((m) => (m ? [Number(m[1])] : []))]);
  const agora = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  const posHoje = itens.findIndex((d, i) => /^hoje$/i.test(d.quando) || iso[i]?.[0] === agora);
  const datas = itens.map((d, i) => {
    const m = iso[i];
    const ehHoje = i === posHoje;
    let estado: EstadoData = "futuro";
    if (d.incerto) estado = "incerto";
    else if (ehHoje) estado = "hoje";
    else if (m ? m[0] < agora : posHoje > i) estado = "feito";
    const quando = ehHoje
      ? "hoje"
      : m
        ? `${Number(m[3])} ${MES3[Number(m[2]) - 1] ?? ""}${anos.size > 1 ? ` ${m[1]}` : ""}`
        : d.quando.replace(/^0(\d[:h])/, "$1");
    return { quando, titulo: d.titulo, detalhe: d.detalhe, estado };
  });
  // muitas datas: ficam à vista as que estão perto de hoje
  const passadas = datas.filter((d) => d.estado === "feito").length;
  const muitas = datas.length > 8;
  const antes = muitas ? Math.max(0, passadas - 2) : 0;
  const depois = muitas ? Math.max(0, datas.length - antes - 8) : 0;
  return { tipo: "tempo", titulo: titulo(j), datas, antes, depois, ...rodape(j) };
}

// ------------------------------------------------------------------ a mesma peça em tabela

const t1 = (v: string): Fio[] => (v ? [{ t: "texto", v }] : []);

/** "Ver em tabela", e o que o leitor de tela lê depois da frase. */
export function pecaEmTabela(p: Peca): Tabela {
  if (p.tipo === "lado")
    return montarTabela(
      [[], ...p.opcoes.map((o) => t1(o.nome))],
      p.linhas.map((l) => [
        t1(l.rotulo),
        ...l.valores.map((v) => (typeof v === "boolean" ? t1(v ? "Sim" : "Não") : v)),
      ]),
    );
  if (p.tipo === "tempo")
    return montarTabela(
      [t1("Quando"), t1("O quê"), ...(p.datas.some((d) => d.detalhe) ? [t1("Detalhe")] : [])],
      p.datas.map((d) => [t1(d.quando), t1(d.titulo), ...(p.datas.some((x) => x.detalhe) ? [t1(d.detalhe)] : [])]),
    );
  if (p.tipo === "cartao") {
    const linhas = [
      ...p.numeros.map((n) => [t1(n.rotulo), t1(n.valor), t1(n.nota)]),
      ...(p.meta ? [[t1("Meta"), t1(p.meta.tem), t1(p.meta.alvo)]] : []),
      ...p.dados.map((d) => [t1(ROTULO_DO_ICONE[d.icone]), d.c, []]),
      ...p.barras.map((b) => [t1(b.nome), t1(b.texto), []]),
    ];
    const comNota = linhas.some((l) => l[2].length);
    return montarTabela(
      [t1("Item"), t1("Valor"), ...(comNota ? [t1("Detalhe")] : [])],
      linhas.map((l) => (comNota ? l : l.slice(0, 2))),
    );
  }
  const nomes = p.series.map((s) => s.nome || "Valor");

  return montarTabela(
    [t1(emMeses(p.rotulos) ? "Mês" : ""), ...nomes.map(t1)],
    p.rotulos.map((r, i) => [
      t1(rotuloInteiro(r)),
      ...p.series.map((s) => t1(s.valores[i] === null ? "não sei" : valorDe(p, s.valores[i]))),
    ]),
  );
}
const ROTULO_DO_ICONE: Record<ICONES_DO_CARTAO, string> = {
  data: "Quando",
  hora: "Hora",
  lugar: "Onde",
  pessoa: "Quem",
  levar: "Levar",
  dinheiro: "Valor",
  telefone: "Telefone",
  nota: "Nota",
};

/** Os dados tortos de uma peça, sem conta nenhuma. */
function tabelaCrua(j: J): Tabela | null {
  const rot = lista(campo(j, "rotulos", "rótulos")).map(txt);
  if (rot.length) {
    const ss = Array.isArray(j.series) ? j.series.map(obj) : [{ nome: "", valores: j.valores }];
    return montarTabela(
      [t1(emMeses(rot) ? "Mês" : ""), ...ss.map((s) => t1(txt(s.nome) || "Valor"))],
      rot.map((r, i) => [t1(rotuloInteiro(r)), ...ss.map((s) => t1(txt(lista(s.valores)[i]) || "não sei"))]),
    );
  }
  const ops = lista(campo(j, "opcoes", "opções")).map((o) => (typeof o === "string" ? o : txt(obj(o).nome)));
  const ls = lista(j.linhas).filter(Array.isArray) as unknown[][];
  if (ops.length && ls.length) {
    // quatro ou mais opções: cada uma vira uma linha, que aguenta mais
    const dizer = (x: unknown) => (typeof x === "boolean" ? (x ? "Sim" : "Não") : txt(x));
    return montarTabela(
      [t1("Opção"), ...ls.map((l) => t1(txt(l[0])))],
      ops.map((o, i) => [t1(o), ...ls.map((l) => t1(dizer(l[i + 1])))]),
    );
  }
  const itens = [...lista(campo(j, "numeros", "números")), ...lista(j.barras), ...lista(j.dados), ...lista(j.datas)];
  const linhas = itens
    .map((x) => (Array.isArray(x) ? x.map(txt) : Object.values(obj(x)).map(txt)).filter(Boolean))
    .filter((l) => l.length);
  if (!linhas.length) return null;
  const n = Math.max(...linhas.map((l) => l.length));
  return montarTabela(
    Array.from({ length: n }, (_, i) => t1(i === 0 ? "Item" : i === 1 ? "Valor" : "Detalhe")),
    linhas.map((l) => Array.from({ length: n }, (_, i) => t1(l[i] ?? ""))),
  );
}

/** Nem o JSON fechou: pega as duas listas pelo que dá para ler. */
function salvar(bruto: string): Tabela | null {
  const pega = (nome: string) => {
    const m = new RegExp(`"${nome}"\\s*:\\s*\\[([^\\]]*)`).exec(bruto);
    return m
      ? [...m[1].matchAll(/"((?:[^"\\]|\\.)*)"|(-?\d[\d.]*)/g)].map(
          (x) => x[1] ?? br(Number(x[2]), maisCasas([Number(x[2])])),
        )
      : [];
  };
  const [r, v] = [pega("r[oó]tulos"), pega("valores")];
  if (!r.length || !v.length) return null;
  return montarTabela(
    [t1(emMeses(r) ? "Mês" : ""), t1("Valor")],
    r.slice(0, v.length).map((x, i) => [t1(rotuloInteiro(x)), t1(v[i])]),
  );
}
