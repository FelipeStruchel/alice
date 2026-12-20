// Só para o CI, quando o QR não aparece: abre o WhatsApp Web com o mesmo Chrome e o mesmo jeito do worker e conta
// o que a página mostra. Roda de dentro da pasta do pacote aberto (node ferramentas/diagnostico.mjs <pasta>).
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const pasta = process.argv[2];
const exigir = createRequire(join(pasta, "index.js"));
const puppeteer = exigir("puppeteer");
const { chromeDaPeca } = await import(pathToFileURL(join(pasta, "chrome.js")).href);
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/101.0.4951.67 Safari/537.36";
const nav = await puppeteer.launch({
  headless: true,
  executablePath: chromeDaPeca({ pasta }) ?? undefined,
  args: ["--no-sandbox", "--disable-dev-shm-usage", `--user-agent=${UA}`, "--disable-blink-features=AutomationControlled"],
});
const pagina = (await nav.pages())[0];
await pagina.setUserAgent(UA);
await pagina.goto("https://web.whatsapp.com/", { waitUntil: "load", timeout: 60_000, referer: "https://whatsapp.com/" });
for (const s of [5, 15, 30]) {
  await new Promise((ok) => setTimeout(ok, s * 1000));
  const visto = await pagina.evaluate(() => {
    let modulo = "sem window.require";
    try {
      modulo = window.require ? String(!!window.require("WAWebMiscBrowserUtils")) : modulo;
    } catch (e) {
      modulo = `erro: ${e?.message ?? e}`;
    }
    return {
      url: location.href,
      titulo: document.title,
      versao: window.Debug?.VERSION ?? null,
      modulo,
      texto: document.body?.innerText?.slice(0, 300) ?? "",
    };
  });
  console.log(`depois de mais ${s} s:`, JSON.stringify(visto));
}
console.log("versão do Chrome:", await nav.version());
await nav.close();
