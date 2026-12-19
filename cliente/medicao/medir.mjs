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
// Controle: o antigo capturado duas vezes mostra o ruído do próprio Chromium (contorno de cantos arredondados).
const CAPTURAS = { ...VERSOES, controle: args.antigo };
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
  "nota-aberta": async (page, base) => {
    await CENARIOS.conversa(page, base);
    await page.getByRole("button", { name: "Ver o que você disse", exact: true }).first().click();
  },
  "dialogo-esquecer": async (page, base) => {
    await CENARIOS["nota-aberta"](page, base);
    await page.getByRole("button", { name: "Esquecer isto", exact: true }).click();
    await page.waitForSelector("dialog[open]");
  },
  esquecida: async (page, base) => {
    await CENARIOS["dialogo-esquecer"](page, base);
    await page.locator("dialog").getByRole("button", { name: "Esquecer", exact: true }).click();
    await anuncio(page, "Lembrança esquecida.");
  },
  "conversa-longa": async (page, base) => {
    await page.goto(`${base}/#/c/${await idDaConversa(page, base, "Pergunta número 1")}`);
    await page.waitForSelector(".fio-miolo > :nth-child(300)");
  },
  respondendo: async (page, base) => {
    await enviar(page, "PAUSA quando é a vacina do Thor?");
    // O cofre segura o fim do texto (máscara de segredos), então só o começo aparece antes da pausa.
    await page.waitForFunction(() => document.querySelector(".alice-texto")?.textContent.includes("Anotado"));
    return async () => {
      await page.request.get(`${base}/teste/soltar`);
    };
  },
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

async function novaPagina(browser, tamanho) {
  const ctx = await browser.newContext({
    viewport: tamanho,
    deviceScaleFactor: 1,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
  });
  await ctx.clock.setFixedTime(AGORA);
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

async function capturar(browser) {
  const linhas = [];
  for (const tamanho of TAMANHOS) {
    for (const [cenario, passos] of Object.entries(CENARIOS)) {
      const arquivos = {};
      const estado = {};
      let falha = null;
      for (const [versao, base] of Object.entries(CAPTURAS)) {
        const { ctx, page } = await novaPagina(browser, tamanho);
        try {
          await page.request.get(`${base}/teste/reiniciar`);
          await page.goto(`${base}/#/`);
          await page.waitForSelector(".vazio h1");
          await pronto(page);
          const depois = await passos(page, base);
          await page.waitForTimeout(150);
          const dir = join(SAIDA, versao, tamanho.nome);
          mkdirSync(dir, { recursive: true });
          arquivos[versao] = join(dir, `${cenario}.png`);
          await page.screenshot({ path: arquivos[versao], animations: "disabled", caret: "hide" });
          estado[versao] = await page.evaluate(() => {
            const f = document.getElementById("fio");
            return {
              fio: f ? [f.scrollTop, f.scrollHeight, f.clientHeight] : null,
              foco: document.activeElement?.id || document.activeElement?.tagName,
            };
          });
          if (depois) await depois();
        } catch (e) {
          falha = `${versao}: ${e.message.split("\n")[0]}`;
        }
        await ctx.close();
      }
      if (falha) {
        linhas.push({ tamanho: tamanho.nome, cenario, diferentes: Number.NaN, falha });
        console.log(`${tamanho.nome} ${cenario}: FALHOU (${falha})`);
        continue;
      }
      const r = diferenca(arquivos.antigo, arquivos.novo, join(SAIDA, "diferencas", tamanho.nome, `${cenario}.png`));
      const ruido = diferenca(arquivos.antigo, arquivos.controle);
      if (r.diferentes) {
        console.log(`  região ${r.regiao}; estado`, JSON.stringify(estado));
        console.log(`  pixels (antigo x novo): ${r.amostra.join(" | ")}`);
      }
      const diferentes = r.diferentes;
      linhas.push({
        tamanho: tamanho.nome,
        cenario,
        diferentes,
        delta: r.delta,
        ruido: ruido.diferentes,
        ruidoDelta: ruido.delta,
      });
      console.log(
        `${tamanho.nome} ${cenario}: ${diferentes} pixels diferentes (máx. ${r.delta} de 255 por cor); controle antigo x antigo: ${ruido.diferentes} (máx. ${ruido.delta})`,
      );
    }
  }
  return linhas;
}

// ---------- desempenho ----------
const ESPIAO = () => {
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
  await page.waitForFunction(() => window.__pronto !== undefined);
  await pronto(page);
  const m = await page.evaluate(() => {
    const t = performance.timing;
    const pintura = performance.getEntriesByName("first-contentful-paint")[0];
    return {
      pintura: pintura?.startTime ?? null,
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
  const iguais = pixels.filter((p) => p.diferentes === 0).length;
  const l = [];
  l.push("# Comparação: PC antigo x PC no Expo", "");
  l.push(
    `**Telas:** ${iguais} de ${pixels.length} capturas idênticas, pixel a pixel (Chromium, ${TAMANHOS.length} tamanhos de janela).`,
    "",
  );
  const dif = pixels.filter((p) => p.diferentes !== 0);
  if (dif.length) {
    l.push("| Tamanho | Cenário | Pixels diferentes |", "| --- | --- | --- |");
    for (const p of dif) l.push(`| ${p.tamanho} | ${p.cenario} | ${p.falha ? `falhou: ${p.falha}` : p.diferentes} |`);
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
  args: ["--force-color-profile=srgb", "--disable-lcd-text", "--disable-gpu", "--font-render-hinting=none"],
});
mkdirSync(SAIDA, { recursive: true });
const pixels = await capturar(browser);
const d = await desempenho(browser);
await browser.close();
const md = relatorio(pixels, d);
writeFileSync(join(SAIDA, "relatorio.md"), md);
writeFileSync(join(SAIDA, "relatorio.json"), JSON.stringify({ pixels, desempenho: d }, null, 2));
console.log(md);
if (pixels.some((p) => p.falha || p.delta > LIMITE_RUIDO)) process.exit(1);
