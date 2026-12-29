// Roda o app instalado pelo MSIX (pelo atalho de comando do pacote), passa pela instalação guiada como uma
// pessoa passaria e testa cada parte de dentro do pacote. Cada prova é independente: uma falha não para as outras.
// Uso: node teste-msix/guia.mjs <executável> <instalar|conferir>
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "playwright-core";

const [, , executavel, modo] = process.argv;
const BASE = join(homedir(), ".alice");
const SAIDA = process.env.RESULTADOS || ".";
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const anotar = (nome, valor) => {
  const linha = `### ${nome}\n${typeof valor === "string" ? valor : JSON.stringify(valor, null, 1)}\n`;
  console.log(linha);
  appendFileSync(join(SAIDA, `guia-${modo}.txt`), `${linha}\n`);
};
const prova = async (nome, f) => {
  try {
    anotar(nome, (await f()) ?? "ok");
  } catch (e) {
    anotar(nome, `FALHOU: ${String(e?.message ?? e).slice(0, 1500)}`);
  }
};

const app = await electron.launch({ executablePath: executavel, args: [], env: process.env, timeout: 90_000 });
/** Roda um comando como filho do app, então dentro do pacote. */
const dentro = (cmd, args, ms = 60_000) =>
  app.evaluate(
    (_e, [c, a, t]) =>
      new Promise((ok) =>
        process
          .getBuiltinModule("node:child_process")
          .execFile(c, a, { timeout: t, windowsHide: true, maxBuffer: 8e6 }, (erro, out, err) =>
            ok(`${erro ? `[erro ${erro.code ?? erro.message}] ` : ""}${out}${err}`.trim()),
          ),
      ),
    [cmd, args, ms],
  );
const ps = (codigo, ms) => dentro("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", codigo], ms);
const WINRT = `Add-Type -AssemblyName System.Runtime.WindowsRuntime
$as = ([System.WindowsRuntimeSystemExtensions].GetMethods() | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Esperar($op, $tipo) { $t = $as.MakeGenericMethod($tipo).Invoke($null, @($op)); $t.Wait(20000) | Out-Null; $t.Result }
`;

async function janelaCom(filtro, segundos = 60) {
  for (let i = 0; i < segundos * 2; i++) {
    const w = app.windows().find((x) => filtro(x.url()));
    if (w) return w;
    await espera(500);
  }
  throw new Error(`janela não apareceu: ${app.windows().map((w) => w.url())}`);
}

await prova("o app sabe que está no pacote", () =>
  app.evaluate(({ app: a }) => ({
    windowsStore: process.windowsStore,
    executavel: process.execPath,
    versao: a.getVersion(),
    userData: a.getPath("userData"),
    empacotado: a.isPackaged,
  })),
);

if (modo === "instalar") {
  const j = await janelaCom((u) => u.startsWith("alice://app/") && u.includes("#/instalar"));
  await j.waitForLoadState("load");
  await espera(2500);
  await j.screenshot({ path: join(SAIDA, "1-instalacao.png") }).catch(() => {});
  const est = () => j.evaluate(() => window.aliceApp.instEstado());
  await prova("instalação guiada: baixar e instalar a base (uv, Python, núcleo, Node)", async () => {
    const t0 = Date.now();
    await j.evaluate(() => window.aliceApp.instComecar("Pessoa de teste", "nova"));
    let e;
    let ultima = "";
    for (let i = 0; i < 1200; i++) {
      e = await est();
      if (e.base.texto !== ultima) console.log("   ", (ultima = e.base.texto));
      if (e.base.fase === "pronto" || e.base.fase === "erro") break;
      await espera(1000);
    }
    return { fase: e.base.fase, erro: e.base.erro, segundos: Math.round((Date.now() - t0) / 1000) };
  });
  await prova("medir este PC e situação do Claude", async () => {
    let e;
    for (let i = 0; i < 120; i++) {
      e = await est();
      if (!e.medindo && e.memoria && !["esperando", "conferindo"].includes(e.claude.fase)) break;
      await espera(1000);
    }
    return { claude: e.claude, medicao: e.memoria?.busca?.medicao?.perfil ?? null };
  });
  await prova("instalar o Claude Code", async () => {
    await j.evaluate(() => window.aliceApp.instInstalarClaude());
    let e;
    for (let i = 0; i < 300; i++) {
      await espera(1000);
      e = await est();
      if (["pronto", "erro"].includes(e.claude.fase)) break;
    }
    return e.claude;
  });
  await prova("rodar o Claude Code (--version) de dentro do pacote", async () => {
    const s = JSON.parse((await dentro(join(BASE, "nucleo/Scripts/alice.exe"), ["claude"])).split("\n").pop());
    return dentro(s.caminho, ["--version"]);
  });
  await j.screenshot({ path: join(SAIDA, "2-depois-da-base.png") }).catch(() => {});
  // O modelo de mentira: nada de conta nem de gasto neste teste.
  const cfg = join(BASE, "config.toml");
  const antes = existsSync(cfg) ? readFileSync(cfg, "utf8") : "";
  anotar("config.toml que a instalação deixou", antes || "(não existe)");
  if (!antes.trim()) writeFileSync(cfg, '[no]\nativo = false\n[api.ambiente]\nALICE_LLM = "falso"\n');
  await prova("instalar e baixar uma peça de verdade (busca neste PC)", async () => {
    const t0 = Date.now();
    await j.evaluate(() => window.aliceApp.instEscolher("pc", "lite", false));
    let m;
    for (let i = 0; i < 900; i++) {
      m = await j.evaluate(() => window.aliceApp.memoria());
      if (m.busca.peca?.instalada || m.busca.peca?.erro) break;
      await espera(1000);
    }
    return { peca: m.busca.peca, segundos: Math.round((Date.now() - t0) / 1000) };
  });
  await prova("ligar a Alice", async () => {
    await j.evaluate(() => window.aliceApp.instLigar());
    let e;
    for (let i = 0; i < 180; i++) {
      e = await est();
      const s = await j.evaluate(() => window.aliceApp.estado());
      if (s.alice.estado === "ligada") return s.partes.map((p) => `${p.nome}: ${p.situacao} ${p.detalhe} ${p.motivo}`);
      await espera(1000);
    }
    throw new Error(JSON.stringify(e.ligar));
  });
  await prova("concluir a instalação", async () => {
    await j.evaluate(() => window.aliceApp.instConcluir({ abrirComSistema: true, atalhoLigado: true })).catch(() => {});
  });
}

const principal = await janelaCom((u) => u.startsWith("alice://app/") && !u.includes("#/instalar"), 120).catch((e) => {
  anotar("janela principal", `FALHOU: ${e.message}`);
  return null;
});
if (principal) {
  await principal.waitForLoadState("load").catch(() => {});
  await prova("a janela fala com a Alice", async () => {
    let s;
    for (let i = 0; i < 90; i++) {
      s = await principal.evaluate(async () => ({
        api: (await fetch("/api/saude")).status,
        estado: (await window.aliceApp.estado().catch((e) => ({ alice: { estado: String(e) } }))).alice.estado,
      }));
      if (s.api === 200 && s.estado === "ligada") break;
      await espera(1000);
    }
    return s;
  });
  if (modo === "instalar")
    await prova("conversa com o modelo de mentira", () =>
      principal.evaluate(async () => {
        const c = await (await fetch("/api/conversas", { method: "POST" })).json();
        const r = await fetch(`/api/conversas/${c.id}/mensagens`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ texto: "Meu cachorro se chama Thor." }),
        });
        return `${r.status} ${(await r.text()).includes("event: fim") ? "resposta completa" : "sem fim"}`;
      }),
    );
  await espera(2500);
  await principal.screenshot({ path: join(SAIDA, `3-janela-${modo}.png`) }).catch(() => {});
}

if (modo === "instalar") {
  await prova("abrir com o Windows, como o app faz hoje", () =>
    app.evaluate(({ app: a }) => a.getLoginItemSettings({ args: ["--ao-entrar"] })),
  );
  await prova("abrir com o Windows, pelo manifesto (StartupTask): ler, desligar e ligar", () =>
    ps(`${WINRT}
[Windows.ApplicationModel.StartupTask,Windows.ApplicationModel,ContentType=WindowsRuntime] | Out-Null
$t = Esperar ([Windows.ApplicationModel.StartupTask]::GetAsync('AliceAoEntrar')) ([Windows.ApplicationModel.StartupTask])
"no começo: $($t.State)"; $t.Disable(); "depois de desligar: $($t.State)"
$op = $t.RequestEnableAsync(); $r = Esperar $op ([Windows.ApplicationModel.StartupTaskState]); "depois de ligar: $r"`),
  );
  await prova("identidade do pacote vista por um filho (powershell)", () =>
    ps(`[Windows.ApplicationModel.Package,Windows.ApplicationModel,ContentType=WindowsRuntime] | Out-Null
[Windows.ApplicationModel.Package]::Current.Id.FamilyName`),
  );
  const familia = process.env.FAMILIA;
  for (const [rotulo, id] of [
    ["como o app faz hoje (com.alice.pc)", null],
    ["com a identidade do pacote", `${familia}!Alice`],
  ])
    await prova(`notificação ${rotulo}`, () =>
      app.evaluate(
        async ({ app: a, Notification: N }, aumid) => {
          if (aumid) a.setAppUserModelId(aumid);
          return new Promise((ok) => {
            const eventos = [];
            const n = new N({
              toastXml:
                '<toast launch="alice://acao/abrir?abrir=%23/" activationType="protocol"><visual><binding template="ToastGeneric"><text>Teste da Alice</text><text>Notificação do pacote</text></binding></visual><actions><action content="Abrir" activationType="protocol" arguments="alice://acao/abrir?abrir=%23/"/></actions></toast>',
            });
            for (const ev of ["show", "failed", "close"]) n.on(ev, (_e, m) => eventos.push(`${ev} ${m ?? ""}`));
            n.show();
            setTimeout(() => ok({ suportada: N.isSupported(), eventos }), 5000);
          });
        },
        id,
      ),
    );
  await prova("notificações que o Windows guardou deste pacote", () =>
    ps(`[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime] | Out-Null
"no histórico: " + @([Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory()).Count
"notificações: " + [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier().Setting`),
  );
  await prova("gravar no AppData, no registro e na pasta pessoal (filho do app)", () =>
    ps(`Set-Content "$env:LOCALAPPDATA\\alice-teste-msix.txt" 'x'; Set-Content "$env:USERPROFILE\\alice-teste-msix.txt" 'x'
New-Item 'HKCU:\\Software\\AliceTesteMsix' -Force | Out-Null; 'gravei; do lado de dentro vejo: ' + (Test-Path "$env:LOCALAPPDATA\\alice-teste-msix.txt") + ' ' + (Test-Path 'HKCU:\\Software\\AliceTesteMsix')`),
  );
  await prova("cofre do Windows pelo Python da Alice", () =>
    dentro(join(BASE, "nucleo/Scripts/python.exe"), [
      "-c",
      "from pathlib import Path; from alice_sistema import chaveiro; b=Path.home()/'.alice'; chaveiro.gravar(b,'teste-msix','ok'); print('gravou e leu:', chaveiro.ler(b,'teste-msix'))",
    ]),
  );
  await prova("abrir o Chrome como filho, com perfil próprio", () =>
    ps(
      `$c = @("$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe","\${env:ProgramFiles(x86)}\\Google\\Chrome\\Application\\chrome.exe") | ? { Test-Path $_ } | select -First 1
$p = Start-Process $c -PassThru -ArgumentList "--user-data-dir=\`"$env:USERPROFILE\\.alice\\cache\\chrome-teste\`"","--remote-debugging-port=9333","--no-first-run","about:blank"
Start-Sleep 8; try { (Invoke-WebRequest -UseBasicParsing http://127.0.0.1:9333/json/version).Content } catch { "sem resposta: $_" }
Get-Process chrome -EA SilentlyContinue | Stop-Process -Force`,
      60_000,
    ),
  );
  await prova("abrir uma pasta e a caixa de arquivo do sistema (shell.openPath)", () =>
    app.evaluate(({ shell }, p) => shell.openPath(p), BASE),
  );
  await prova("procurar atualização do jeito de hoje (electron-updater)", () =>
    app.evaluate(() => {
      const fs = process.getBuiltinModule("node:fs");
      const p = process.getBuiltinModule("node:path").join(process.resourcesPath, "app-update.yml");
      return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "o pacote não traz app-update.yml";
    }),
  );
  await prova("gravar dentro da pasta do app", () =>
    app.evaluate(() => {
      const fs = process.getBuiltinModule("node:fs");
      try {
        fs.writeFileSync(`${process.resourcesPath}\\teste.txt`, "x");
        return "deixou";
      } catch (e) {
        return `não deixa: ${e.code}`;
      }
    }),
  );
}
// Fechar só o app: a Alice (o supervisor e a API) tem de continuar ligada.
await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
await espera(1500);
process.exit(0);
