// O Chromium que o WhatsApp Web usa. Como peça da Alice, o pacote de cada sistema já traz o Chrome for Testing
// numa pasta `chrome/` ao lado deste arquivo (a peça instala as dependências sem rodar o download do puppeteer).
// Fora da peça (npm ci comum aqui no repositório), vale o que o puppeteer baixou.

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PASTA = dirname(fileURLToPath(import.meta.url));

const DENTRO = {
  linux: ["chrome"],
  win32: ["chrome.exe"],
  darwin: ["Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"],
};

/** Caminho do Chrome que veio no pacote da peça, ou null quando ele não veio (o puppeteer escolhe). */
export function chromeDaPeca({ pasta = PASTA, plataforma = process.platform, existe = existsSync } = {}) {
  const partes = DENTRO[plataforma];
  if (!partes) return null;
  const caminho = join(pasta, "chrome", ...partes);
  return existe(caminho) ? caminho : null;
}
