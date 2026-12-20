// Monta o app: o processo principal, os preloads e as páginas do próprio app num bundle cada (esbuild), e copia
// as fontes do app (cliente/assets/fontes) para as páginas. As telas da conversa não entram aqui: são o build web
// do cliente, conferido pela assinatura (src/main/telas.ts).
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(raiz, "dist");
rmSync(dist, { recursive: true, force: true });

const comum = { bundle: true, platform: "node", target: "node22", sourcemap: false, logLevel: "warning" };
await build({
  ...comum,
  entryPoints: [join(raiz, "src/main/index.ts")],
  outfile: join(dist, "main.js"),
  external: ["electron", "electron-updater"],
  format: "cjs",
});
for (const p of ["preload", "preload-paginas"])
  await build({
    ...comum,
    entryPoints: [join(raiz, `src/main/${p}.ts`)],
    outfile: join(dist, `${p}.js`),
    external: ["electron"],
    format: "cjs",
  });

const paginas = join(dist, "paginas");
mkdirSync(paginas, { recursive: true });
for (const p of ["bandeja", "sair", "perguntar", "desligada", "nao-confere"]) {
  await build({
    ...comum,
    platform: "browser",
    target: "chrome130",
    entryPoints: [join(raiz, `src/paginas/${p}.ts`)],
    outfile: join(paginas, `${p}.js`),
    format: "iife",
  });
  cpSync(join(raiz, `src/paginas/${p}.html`), join(paginas, `${p}.html`));
}
cpSync(join(raiz, "src/paginas/estilo.css"), join(paginas, "estilo.css"));
cpSync(join(raiz, "../cliente/assets/fontes"), join(paginas, "fontes"), { recursive: true });
console.log("app montado em dist/");
