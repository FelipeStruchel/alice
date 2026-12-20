// Worker do WhatsApp da Alice: roda no PC, ao lado da alice-api, e só escuta em 127.0.0.1.
// Instalado como peça (`alice pecas instalar whatsapp`), a Alice sobe este processo sozinha (README.md).

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chavePublica } from "./aprovacao.js";
import { chromeDaPeca } from "./chrome.js";
import { Conexao } from "./conexao.js";
import { FilaDeEventos } from "./eventos.js";
import { criarServidor } from "./servidor.js";

const casa = (p) => (p?.startsWith("~/") ? join(homedir(), p.slice(2)) : p);
const PASTA = casa(process.env.ALICE_HOME ?? "~/.alice");
const PORTA = Number(process.env.ALICE_WHATSAPP_PORTA ?? 8767);
const ARQ_TOKEN = casa(process.env.ALICE_WHATSAPP_TOKEN ?? join(PASTA, "whatsapp.token"));
const ARQ_PUBLICA = casa(process.env.ALICE_CHAVE_PUBLICA_ARQUIVO ?? join(PASTA, "aprovacao.pub"));
const SESSAO = casa(process.env.ALICE_WHATSAPP_SESSAO ?? join(PASTA, "whatsapp-sessao"));
const APARELHO = process.env.ALICE_WHATSAPP_APARELHO || "Alice · PC de casa";

mkdirSync(PASTA, { recursive: true, mode: 0o700 });

// O token é o mesmo arquivo que a alice-api lê (ALICE_WHATSAPP_TOKEN); quem subir primeiro cria.
if (!existsSync(ARQ_TOKEN)) writeFileSync(ARQ_TOKEN, randomBytes(32).toString("hex"), { mode: 0o600 });
const token = readFileSync(ARQ_TOKEN, "utf8").trim();

let chave = null;
const publica = process.env.ALICE_CHAVE_PUBLICA ?? (existsSync(ARQ_PUBLICA) ? readFileSync(ARQ_PUBLICA, "utf8") : "");
if (publica.trim()) chave = chavePublica(publica);
else console.warn(`[whatsapp] sem a chave pública da Alice (${ARQ_PUBLICA}): nenhum envio vai sair`);

const jaVinculado = existsSync(join(SESSAO, "session-alice"));
const { default: wwebjs } = await import("whatsapp-web.js");
const { Client, LocalAuth } = wwebjs;

// O whatsapp-web.js dá o nome ao aparelho assim que a página diz a versão, e às vezes o módulo do nome ainda não
// carregou ("reading 'info'"). Aqui ele espera o módulo antes; se nem assim, a Conexao sobe sem o nome.
class ClienteDaAlice extends Client {
  async setDeviceName(deviceName, browserName) {
    if (deviceName || browserName) {
      await this.pupPage
        .waitForFunction(
          () => {
            try {
              return !!window.require?.("WAWebMiscBrowserUtils");
            } catch {
              return false;
            }
          },
          { timeout: 30_000 },
        )
        .catch(() => {});
    }
    return super.setDeviceName(deviceName, browserName);
  }
}

const criarCliente = ({ semNome = false } = {}) =>
  new ClienteDaAlice({
    authStrategy: new LocalAuth({ clientId: "alice", dataPath: SESSAO }),
    // a cópia da página do WhatsApp Web fica na pasta da Alice, não na pasta de onde o worker roda
    webVersionCache: { type: "local", path: join(PASTA, "whatsapp-cache") },
    deviceName: semNome ? undefined : APARELHO,
    browserName: semNome ? undefined : "Chrome",
    puppeteer: {
      headless: true,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || chromeDaPeca() || undefined,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    },
  });

const fila = new FilaDeEventos({ arquivo: join(PASTA, "whatsapp-worker.json") });
const conexao = new Conexao({
  criarCliente,
  fila,
  jaVinculado,
  numero: process.env.ALICE_WHATSAPP_NUMERO?.replace(/\D/g, "") || null,
  aparelho: APARELHO,
});

criarServidor({ conexao, fila, token, chave }).listen(PORTA, "127.0.0.1", () =>
  console.log(`[whatsapp] ouvindo em http://127.0.0.1:${PORTA}`),
);
conexao.ligar();

const sair = async () => {
  await conexao.cliente?.destroy().catch(() => {});
  process.exit(0);
};
process.on("SIGINT", sair);
process.on("SIGTERM", sair);
