// Compara duas versões das telas do PC no Chromium de verdade: pixels, download e tempos.
//
//   node medicao/medir.mjs --antigo http://127.0.0.1:8801 --novo http://127.0.0.1:8802 --saida medicao/saida
//
// Cada URL é uma alice-api de medição (medicao/servidor.py) servindo uma versão. As duas têm os mesmos
// dados e o relógio da página fica parado no mesmo instante, então qualquer pixel diferente é das telas.
// Sai com código 1 se algum pixel for diferente.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import pixelmatch from "pixelmatch";
import { chromium } from "playwright";
import { PNG } from "pngjs";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(" ")
    .split("--")
    .filter(Boolean)
    .map((p) => p.trim().split(/\s+/)),
);
const VERSOES = { antigo: args.antigo, novo: args.novo };
const SAIDA = args.saida ?? "medicao/saida";
const REPETICOES = Number(args.repeticoes ?? 20);
const AGORA = new Date("2026-12-19T14:30:00-03:00");
// Diferença de cor (0 a 255) que conta como ruído de suavização: 2 de 255 não se vê.
const LIMITE_RUIDO = 2;

const TAMANHOS = [
  { nome: "1440x900", width: 1440, height: 900 },
  { nome: "1280x800", width: 1280, height: 800 },
  { nome: "1024x768", width: 1024, height: 768 },
  { nome: "820x1180", width: 820, height: 1180 },
  { nome: "390x844", width: 390, height: 844 },
];

// ---------- cenários: os mesmos passos nas duas versões ----------
async function idDaConversa(page, base, comeco) {
  const r = await page.request.get(`${base}/api/conversas`);
  const c = (await r.json()).find((x) => x.titulo.startsWith(comeco));
  return c.id;
}
const pronto = (page) => page.waitForFunction(() => document.fonts.status === "loaded");
const anuncio = (page, texto) =>
  page.waitForFunction((t) => document.getElementById("anuncio")?.textContent === t, texto);

async function enviar(page, texto) {
  await page.fill("#msg", texto);
  await page.press("#msg", "Enter");
}

const CENARIOS = {
  inicio: async () => {},
  sugestao: async (page) =>
    page.getByRole("button", { name: "Minha irmã Marina faz aniversário em 14 de março.", exact: true }).click(),
  conversa: async (page, base) => {
    await page.goto(`${base}/#/c/${await idDaConversa(page, base, "Quando é a vacina")}`);
    await page.waitForSelector(".alice-texto");
  },
  // A nota aberta e o esquecer saíram da comparação: o design "Alice: o que a Alice sabe" (aprovado em 28/12) mudou
  // os dois de propósito. As fotos deles ficam em telas-novas/. Fechada, a nota continua igual (cenário "conversa").
  "conversa-longa": async (page, base) => {
    await page.goto(`${base}/#/c/${await idDaConversa(page, base, "Pergunta número 1")}`);
    await page.waitForSelector(".fio-miolo > :nth-child(300)");
  },
  // "respondendo" saiu da comparação: o design "Alice: pensando antes da resposta" (aprovado em 19/12) mudou a
  // resposta em curso de propósito (linha viva com a onda, Parar no lugar do Enviar). O fim continua igual.
  respondida: async (page) => {
    await enviar(page, "Quando é a vacina do Thor?");
    await anuncio(page, "Resposta pronta.");
  },
  erro: async (page) => {
    await enviar(page, "isto FALHA agora");
    await anuncio(page, "A Alice não conseguiu responder.");
  },
  cofre: async (page, base) => {
    await page.goto(`${base}/#/cofre`);
    await page.waitForSelector(".segredos .nome");
  },
  "cofre-trocar": async (page, base) => {
    await CENARIOS.cofre(page, base);
    await page.locator(".segredos li").first().getByRole("button", { name: "Trocar valor", exact: true }).click();
    await page.waitForSelector("dialog[open]");
  },
  "cofre-repetido": async (page, base) => {
    await CENARIOS.cofre(page, base);
    await page.fill("#nome", "openai");
    await page.fill("#valor", "x");
    await page.getByRole("button", { name: "Guardar no cofre", exact: true }).click();
    await page.waitForSelector(".msg-form.ruim");
  },
};

// A barra das conversas e o alto da conversa também saíram: o design "Alice: buscar, renomear e fixar conversas"
// (aprovado em 28/12) mudou os dois de propósito, com a busca na janela estreita. Somem das duas versões, e o resto
// tem que continuar igual. As fotos deles estão em sem-design/ (conversas-pc-*).
const SEM_O_QUE_MUDOU = `
  .cab-conversa { display: none !important; }
  .lista, .cv-barra { visibility: hidden !important; }
  .cv-estreito { display: none !important; }
  .btn-nova { margin-left: auto !important; }
`;
const tirarOQueMudou = (page) =>
  page.evaluate((css) => {
    const folha = new CSSStyleSheet(); // a CSP da alice-api não deixa pôr <style>
    folha.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, folha];
  }, SEM_O_QUE_MUDOU);

async function novaPagina(browser, tamanho, { relogio = true } = {}) {
  const ctx = await browser.newContext({
    viewport: tamanho,
    deviceScaleFactor: 1,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
  });
  if (relogio) await ctx.clock.setFixedTime(AGORA);
  return { ctx, page: await ctx.newPage() };
}

/** Pixels diferentes entre duas capturas, a maior diferença de cor (0 a 255) e onde ficam. */
function diferenca(arqA, arqB, saidaDiff) {
  const a = PNG.sync.read(readFileSync(arqA));
  const b = PNG.sync.read(readFileSync(arqB));
  if (a.width !== b.width || a.height !== b.height)
    return { diferentes: Number.POSITIVE_INFINITY, delta: 255, regiao: "tamanhos diferentes", amostra: [] };
  const diff = new PNG({ width: a.width, height: a.height });
  const diferentes = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0, includeAA: true });
  let [x0, y0, x1, y1, delta] = [a.width, a.height, -1, -1, 0];
  const amostra = [];
  if (diferentes) {
    for (let y = 0; y < a.height; y++)
      for (let x = 0; x < a.width; x++) {
        const i = (y * a.width + x) * 4;
        const d = Math.max(...[0, 1, 2, 3].map((k) => Math.abs(a.data[i + k] - b.data[i + k])));
        if (!d) continue;
        delta = Math.max(delta, d);
        if (amostra.length < 12)
          amostra.push(`${x},${y} ${[...a.data.slice(i, i + 3)].join("/")} x ${[...b.data.slice(i, i + 3)].join("/")}`);
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    if (saidaDiff) {
      mkdirSync(dirname(saidaDiff), { recursive: true });
      writeFileSync(saidaDiff, PNG.sync.write(diff));
    }
  }
  return { diferentes, delta, regiao: `${x0},${y0} a ${x1},${y1}`, amostra };
}

async function capturarUma(browser, tamanho, passos, versao, base, nome) {
  const { ctx, page } = await novaPagina(browser, tamanho);
  try {
    await page.request.get(`${base}/teste/reiniciar`);
    await page.goto(`${base}/#/`);
    await page.waitForSelector(".vazio h1");
    await pronto(page);
    await tirarOQueMudou(page);
    const depois = await passos(page, base);
    await page.waitForTimeout(150);
    const dir = join(SAIDA, versao, tamanho.nome);
    mkdirSync(dir, { recursive: true });
    const arquivo = join(dir, `${nome}.png`);
    await page.screenshot({ path: arquivo, animations: "disabled", caret: "hide" });
    if (depois) await depois();
    return arquivo;
  } finally {
    await ctx.close();
  }
}

// ---------- telas novas (Celulares, Parear, Frentes, Aprovações e WhatsApp): não há versão antiga, só foto e checagem ----------
async function fotografarCelulares(browser, base) {
  const ids = await (await fetch(`${base}/teste/frentes`)).json();
  const telas = [
    { nome: "celulares", hash: "#/celulares", espera: "text=Celulares pareados" },
    { nome: "parear", hash: "#/celulares/parear", espera: "text=Confira o código de segurança" },
    // Frentes (design aprovado em 19/12): sem versão antiga, só foto e checagem de erros.
    { nome: "frentes", hash: "#/frentes", espera: "text=Natal 2026" },
    { nome: "frente", hash: `#/frentes/${ids.natal}`, espera: "text=Como está" },
    { nome: "relatorio", hash: `#/frentes/relatorios/${ids.relatorio}`, espera: "text=Como a Alice chegou nisso" },
    { nome: "sugestao", hash: `#/frentes/sugestoes/${ids.sugestao}`, espera: "text=Criar a frente Carro" },
    { nome: "nova-frente", hash: "#/frentes/nova", espera: "text=Nova frente" },
    { nome: "finalizar", hash: `#/frentes/${ids.internet}/finalizar`, espera: "text=Finalizar Troca da internet" },
    // Tarefas agendadas de todas as frentes (canvas "Alice: frentes", aprovado em 20/12)
    { nome: "tarefas", hash: "#/tarefas", espera: "text=Próximas execuções" },
    // Lembretes (canvas "Alice: lembretes e Avisos", aprovado em 28/12)
    { nome: "avisos", hash: "#/avisos", espera: "text=Atrasados" },
    // O que a Alice sabe (canvas de mesmo nome, aprovado em 28/12): os estados estão em sem-design.mjs
    { nome: "sabe", hash: "#/sabe", espera: "text=O que você me contou e o que li" },
    { nome: "cartoes", hash: `#/c/${ids.cartoes}`, espera: "text=Agendar tarefa" },
    // etapa 5: Aprovações e WhatsApp
    { nome: "aprovacoes", hash: "#/aprovacoes", espera: "text=Aprovar e enviar" },
    { nome: "aprovadas", hash: "#/aprovacoes/aprovadas", espera: "text=Tentar enviar agora" },
    { nome: "recusadas", hash: "#/aprovacoes/recusadas", espera: "text=Reabrir como rascunho" },
    { nome: "proposta", hash: "#/aprovacoes/p/p-marina", espera: "text=Rascunho da Alice · ainda não enviado" },
    { nome: "whatsapp", hash: "#/whatsapp", espera: "text=Escolher conversas ligadas" },
    { nome: "conversas-whatsapp", hash: "#/whatsapp/conversas", espera: "text=Frentes que esta conversa alimenta" },
    // Conectores com o WhatsApp em Ligados (canvas "Alice: conectores")
    { nome: "conectores", hash: "#/conectores", espera: "text=Seu número" },
  ];
  const tamanhos = [{ nome: "1360x1000", width: 1360, height: 1000 }, TAMANHOS[4]];
  const res = [];
  for (const tamanho of tamanhos)
    for (const t of telas) {
      const { ctx, page } = await novaPagina(browser, tamanho, { relogio: false });
      const erros = [];
      page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
      page.on("pageerror", (e) => erros.push(String(e)));
      page.on("requestfailed", (r) => erros.push(`falhou: ${r.url()}`));
      try {
        await page.goto(`${base}/${t.hash}`);
        await page.waitForSelector(t.espera, { timeout: 15000 });
        if (t.nome === "parear") await page.getByRole("img", { name: "QR de pareamento" }).waitFor();
        await page.waitForFunction(() => document.fonts.status === "loaded");
        await page.waitForTimeout(200);
        const dir = join(SAIDA, "telas-novas", tamanho.nome);
        mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: join(dir, `${t.nome}.png`), fullPage: true, animations: "disabled" });
      } catch (e) {
        erros.push(String(e));
      } finally {
        await ctx.close();
      }
      console.log(`telas novas ${tamanho.nome} ${t.nome}: ${erros.length ? erros.join("; ") : "ok"}`);
      res.push({ tamanho: tamanho.nome, tela: t.nome, erros: [...erros] });
    }
  return res;
}

function relatorioCelulares(telas) {
  if (!telas.length) return "";
  const ok = telas.filter((t) => !t.erros.length).length;
  return `\n\n**Telas novas (Celulares, Parear um celular, Frentes, Tarefas agendadas, Avisos, O que a Alice sabe, Aprovações, WhatsApp e Conectores):** ${ok} de ${telas.length} abriram sem erro no navegador, com a CSP da alice-api. Fotos em telas-novas/.\n`;
}

// Até 3 tentativas: o ruído de suavização muda de uma captura para outra; uma diferença de verdade não muda.
const TENTATIVAS = 3;

async function capturar(browser) {
  const linhas = [];
  for (const tamanho of TAMANHOS) {
    for (const [cenario, passos] of Object.entries(CENARIOS)) {
      const linha = { tamanho: tamanho.nome, cenario, tentativas: 0 };
      try {
        const a1 = await capturarUma(browser, tamanho, passos, "antigo", VERSOES.antigo, cenario);
        const a2 = await capturarUma(browser, tamanho, passos, "controle", VERSOES.antigo, cenario);
        const ruido = diferenca(a1, a2);
        Object.assign(linha, { ruido: ruido.diferentes, ruidoDelta: ruido.delta });
        let r = null;
        for (let t = 1; t <= TENTATIVAS; t++) {
          const antigo =
            t === 1 ? a1 : await capturarUma(browser, tamanho, passos, "antigo", VERSOES.antigo, `${cenario}-${t}`);
          const novo = await capturarUma(
            browser,
            tamanho,
            passos,
            "novo",
            VERSOES.novo,
            t === 1 ? cenario : `${cenario}-${t}`,
          );
          r = diferenca(antigo, novo, join(SAIDA, "diferencas", tamanho.nome, `${cenario}-${t}.png`));
          linha.tentativas = t;
          if (r.delta <= LIMITE_RUIDO) break;
          console.log(
            `  tentativa ${t}: ${r.diferentes} pixels, máx. ${r.delta}, região ${r.regiao}: ${r.amostra.slice(0, 4).join(" | ")}`,
          );
        }
        Object.assign(linha, { diferentes: r.diferentes, delta: r.delta });
      } catch (e) {
        linha.falha = e.message.split("\n")[0];
      }
      linhas.push(linha);
      console.log(
        linha.falha
          ? `${tamanho.nome} ${cenario}: FALHOU (${linha.falha})`
          : `${tamanho.nome} ${cenario}: ${linha.diferentes} pixels diferentes (máx. ${linha.delta}/255, ${linha.tentativas} tentativa(s)); antigo x antigo: ${linha.ruido} (máx. ${linha.ruidoDelta})`,
      );
    }
  }
  return linhas;
}

// ---------- desempenho ----------
const ESPIAO = () => {
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) if (e.name === "first-contentful-paint") window.__pintura = e.startTime;
  }).observe({ type: "paint", buffered: true });
  // Marca o instante em que a primeira tela fica pronta (título do primeiro uso na tela).
  const marcar = () => {
    const h = document.querySelector(".vazio h1");
    if (h?.offsetParent && window.__pronto === undefined) window.__pronto = performance.now();
  };
  new MutationObserver(marcar).observe(document, { childList: true, subtree: true, attributes: true });
};

async function carregar(browser, base) {
  // Sem relógio falso aqui: ele troca o performance da página e as medidas somem.
  const { ctx, page } = await novaPagina(browser, TAMANHOS[0], { relogio: false });
  await page.addInitScript(ESPIAO);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Performance.enable");
  // Bytes pelo próprio Playwright (corpo de cada resposta, como veio pela rede).
  const pedidos = [];
  page.on("requestfinished", (r) => pedidos.push(r));
  await page.goto(`${base}/#/`, { waitUntil: "load" });
  await page.waitForFunction(() => window.__pronto !== undefined && performance.timing.loadEventEnd > 0);
  await pronto(page);
  const m = await page.evaluate(() => {
    const t = performance.timing;
    return {
      pintura: window.__pintura ?? null,
      domPronto: t.domContentLoadedEventEnd - t.navigationStart,
      load: t.loadEventEnd - t.navigationStart,
      pronto: window.__pronto,
    };
  });
  m.porTipo = {};
  for (const r of pedidos) {
    const u = r.url();
    if (u.includes("/api/")) continue;
    const tipo = u.endsWith(".js")
      ? "js"
      : u.endsWith(".css")
        ? "css"
        : u.endsWith(".woff2")
          ? "fontes"
          : u.endsWith(".svg")
            ? "outros"
            : "html";
    m.porTipo[tipo] = (m.porTipo[tipo] ?? 0) + (await r.sizes()).responseBodySize;
  }
  m.bytes = Object.values(m.porTipo).reduce((a, b) => a + b, 0);
  const { metrics } = await cdp.send("Performance.getMetrics");
  m.heap = metrics.find((x) => x.name === "JSHeapUsedSize").value;

  // Tempo da resposta, do Enter até "Resposta pronta." (o servidor responde na hora: é o custo das telas).
  m.resposta = await page.evaluate(
    () =>
      new Promise((ok) => {
        const ta = document.getElementById("msg");
        ta.value = "Quando é a vacina do Thor?";
        const t0 = performance.now();
        const a = document.getElementById("anuncio");
        new MutationObserver(() => {
          if (a.textContent === "Resposta pronta.") ok(performance.now() - t0);
        }).observe(a, { childList: true, characterData: true, subtree: true });
        ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      }),
  );

  // Abrir a conversa de 300 mensagens: da troca de endereço até a última mensagem na tela.
  const longa = (await (await page.request.get(`${base}/api/conversas`)).json()).find((x) =>
    x.titulo.startsWith("Pergunta número 1"),
  ).id;
  m.conversaLonga = await page.evaluate(
    (id) =>
      new Promise((ok) => {
        const t0 = performance.now();
        const ver = () => {
          if (document.querySelector(".fio-miolo > :nth-child(300)")) {
            requestAnimationFrame(() => ok(performance.now() - t0));
            return true;
          }
          return false;
        };
        const obs = new MutationObserver(() => ver() && obs.disconnect());
        obs.observe(document, { childList: true, subtree: true });
        location.hash = `#/c/${id}`;
      }),
    longa,
  );
  await ctx.close();
  return m;
}

const mediana = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

async function desempenho(browser) {
  const amostras = { antigo: [], novo: [] };
  for (let i = 0; i < REPETICOES; i++) {
    // alternado, para o ruído da máquina cair igual nas duas
    for (const [versao, base] of Object.entries(VERSOES)) amostras[versao].push(await carregar(browser, base));
  }
  const res = {};
  for (const [versao, lista] of Object.entries(amostras)) {
    res[versao] = {
      bytes: lista[0].bytes,
      porTipo: lista[0].porTipo,
      heap: mediana(lista.map((x) => x.heap)),
      pintura: mediana(lista.map((x) => x.pintura)),
      domPronto: mediana(lista.map((x) => x.domPronto)),
      load: mediana(lista.map((x) => x.load)),
      pronto: mediana(lista.map((x) => x.pronto)),
      resposta: mediana(lista.map((x) => x.resposta)),
      conversaLonga: mediana(lista.map((x) => x.conversaLonga)),
    };
  }
  return res;
}

// ---------- relatório ----------
const kb = (b) => `${(b / 1024).toFixed(1)} KB`;
const ms = (x) => (x == null ? "?" : `${x.toFixed(0)} ms`);

function relatorio(pixels, d) {
  const total = pixels.length;
  const iguais = pixels.filter((p) => p.diferentes === 0).length;
  const quase = pixels.filter((p) => p.diferentes > 0 && p.delta <= LIMITE_RUIDO).length;
  const retentadas = pixels.filter((p) => p.tentativas > 1 && p.delta <= LIMITE_RUIDO).length;
  const comRuido = pixels.filter((p) => p.ruido > 0).length;
  const maxRuido = Math.max(0, ...pixels.map((p) => p.ruidoDelta ?? 0));
  const ruins = pixels.filter((p) => p.falha || p.delta > LIMITE_RUIDO);
  const l = ["# Comparação: PC antigo x PC no Expo", ""];
  l.push(
    `**Telas:** ${total} capturas (${Object.keys(CENARIOS).length} cenários x ${TAMANHOS.length} tamanhos de janela, Chromium). ` +
      `${iguais} idênticas pixel a pixel e ${quase} com no máximo ${LIMITE_RUIDO}/255 de diferença de cor em poucos pixels de contorno. ` +
      `${retentadas} precisaram de nova captura. ${ruins.length ? `**${ruins.length} com diferença de verdade.**` : "Nenhuma diferença de verdade."}`,
    "",
  );
  l.push(
    `**Controle:** o antigo capturado duas vezes também muda em ${comRuido} de ${total} capturas (até ${maxRuido}/255, nos contornos de cantos arredondados): é o ruído do Chromium ao suavizar bordas.`,
    "",
  );
  if (ruins.length) {
    l.push("| Tamanho | Cenário | Pixels | Maior diferença |", "| --- | --- | --- | --- |");
    for (const p of ruins)
      l.push(`| ${p.tamanho} | ${p.cenario} | ${p.falha ? `falhou: ${p.falha}` : p.diferentes} | ${p.delta ?? "?"} |`);
    l.push("");
  }
  l.push(`**Desempenho** (mediana de ${REPETICOES} aberturas sem cache, janela 1440x900):`, "");
  l.push("| Medida | Antigo | Expo |", "| --- | --- | --- |");
  const a = d.antigo;
  const n = d.novo;
  l.push(`| Download total | ${kb(a.bytes)} | ${kb(n.bytes)} |`);
  for (const t of ["html", "js", "css", "fontes"])
    l.push(`| ↳ ${t} | ${kb(a.porTipo[t] ?? 0)} | ${kb(n.porTipo[t] ?? 0)} |`);
  l.push(`| Primeira pintura | ${ms(a.pintura)} | ${ms(n.pintura)} |`);
  l.push(`| Tela pronta (título do primeiro uso) | ${ms(a.pronto)} | ${ms(n.pronto)} |`);
  l.push(`| Página carregada (load) | ${ms(a.load)} | ${ms(n.load)} |`);
  l.push(`| Resposta completa na tela | ${ms(a.resposta)} | ${ms(n.resposta)} |`);
  l.push(`| Abrir conversa de 300 mensagens | ${ms(a.conversaLonga)} | ${ms(n.conversaLonga)} |`);
  l.push(`| Memória JS | ${kb(a.heap)} | ${kb(n.heap)} |`);
  return l.join("\n");
}

// Rasterização sem GPU e sem texto LCD: menos variação entre duas capturas da mesma tela.
const browser = await chromium.launch({
  args: [
    "--force-color-profile=srgb",
    "--disable-lcd-text",
    "--disable-gpu",
    "--font-render-hinting=none",
    "--num-raster-threads=1",
    "--disable-partial-raster",
    "--disable-skia-runtime-opts",
  ],
});
mkdirSync(SAIDA, { recursive: true });
const telasNovas = args.celulares ? await fotografarCelulares(browser, args.celulares) : [];
const pixels = await capturar(browser);
const d = await desempenho(browser);
await browser.close();
const md = relatorio(pixels, d) + relatorioCelulares(telasNovas);
writeFileSync(join(SAIDA, "relatorio.md"), md);
writeFileSync(join(SAIDA, "relatorio.json"), JSON.stringify({ pixels, desempenho: d }, null, 2));
console.log(md);
if (pixels.some((p) => p.falha || p.delta > LIMITE_RUIDO)) process.exit(1);
if (telasNovas.some((t) => t.erros.length)) process.exit(1);
