// Teste de fumaça do app empacotado: abre o executável (com ALICE_HOME e ALICE_TELAS_CHAVES no ambiente),
// passa pela instalação guiada (primeira vez), espera a janela mostrar as telas assinadas e confere que ela fala com a alice-api pela chave do app.
// Uso: xvfb-run -a node scripts/fumaca.mjs <executável>
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright-core";

async function desligar() {
  const run = join(process.env.ALICE_HOME || join(homedir(), ".alice"), "run");
  const { porta } = JSON.parse(readFileSync(join(run, "controle.json"), "utf8"));
  const token = readFileSync(join(run, "controle.token"), "utf8").trim();
  await fetch(`http://127.0.0.1:${porta}/sair`, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
}

const executavel = process.argv[2];
if (!executavel) throw new Error("uso: node scripts/fumaca.mjs <executável>");
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

const app = await electron.launch({ executablePath: executavel, args: ["--no-sandbox"], env: process.env });
let falhou = "";
try {
  let janela;
  for (let i = 0; i < 120 && !janela; i++) {
    janela = app.windows().find((w) => w.url().startsWith("alice://app/"));
    if (!janela) await espera(500);
  }
  if (!janela)
    throw new Error(
      `a janela não abriu as telas: ${app
        .windows()
        .map((w) => w.url())
        .join(", ")}`,
    );
  await janela.waitForLoadState("load");
  // Primeira vez: abre a instalação guiada. A pasta da Alice do CI já tem o núcleo, então ela aparece como
  // "já tem uma Alice"; concluir pela ponte e seguir para a janela de sempre.
  if (janela.url().includes("#/instalar")) {
    const inst = await janela.evaluate(() => window.aliceApp.instEstado());
    if (!inst?.existente) throw new Error(`a instalação não achou a Alice da pasta: ${JSON.stringify(inst)}`);
    // Concluir fecha esta janela: a resposta pode não voltar.
    await janela
      .evaluate(() => window.aliceApp.instConcluir({ abrirComSistema: false, atalhoLigado: false }))
      .catch(() => {});
    // A janela de sempre abre na página "Alice desligada" (a do CI não foi ligada pela instalação): ligar por ela.
    let desligada = null;
    for (let i = 0; i < 60 && !desligada; i++) {
      desligada = app.windows().find((w) => w.url().includes("desligada.html"));
      if (!desligada) await espera(500);
    }
    if (!desligada)
      throw new Error(`depois da instalação a janela de sempre não abriu: ${app.windows().map((w) => w.url())}`);
    await desligada.click("#ligar");
    console.log("ok: instalação guiada abriu e concluiu");
    janela = null;
    for (let i = 0; i < 120 && !janela; i++) {
      janela = app.windows().find((w) => w.url().startsWith("alice://app/") && !w.url().includes("#/instalar"));
      if (!janela) await espera(500);
    }
    if (!janela) throw new Error(`a janela não abriu as telas depois de ligar: ${app.windows().map((w) => w.url())}`);
    await janela.waitForLoadState("load");
  }
  let estado = null;
  for (let i = 0; i < 120 && estado?.alice?.estado !== "ligada"; i++) {
    estado = await janela.evaluate(() => window.aliceApp.estado());
    if (estado?.alice?.estado !== "ligada") await espera(500);
  }
  if (estado?.alice?.estado !== "ligada") throw new Error(`a Alice não ligou: ${JSON.stringify(estado)}`);
  const saude = await janela.evaluate(async () => (await fetch("/api/saude")).status);
  if (saude !== 200) throw new Error(`/api/saude pela janela respondeu ${saude}`);
  console.log("ok: telas assinadas abertas, API pela chave, Alice ligada");
} catch (e) {
  falhou = String(e?.message ?? e);
} finally {
  // Fechar a janela só esconde (a Alice fica na bandeja): encerrar o processo do app direto.
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  app.process().kill();
  // Fechar o app deixa a Alice ligada (fica na bandeja); desligar pelo supervisor, como o "Sair e desligar".
  await desligar().catch(() => {});
}
if (falhou) {
  console.error(`falhou: ${falhou}`);
  process.exit(1);
}
