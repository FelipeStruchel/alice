// Fotografa os estados das telas da etapa 5 que foram construídos sem um design aprovado próprio, no PC e no
// celular, para o Felipe ver antes do merge. Não compara nada: só abre, confere que não deu erro e tira a foto.
//
//   node medicao/sem-design.mjs --com http://127.0.0.1:8803 --sem http://127.0.0.1:8802 \
//     --celular http://127.0.0.1:8804 --saida medicao/saida
//
// --com: alice-api de medição com a fila e o WhatsApp de mentira; --sem: sem WhatsApp; --celular: o app do
// celular montados para o navegador com a alice-api de mentira (medicao/vitrine).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(" ")
    .split("--")
    .filter(Boolean)
    .map((p) => p.trim().split(/\s+/)),
);
const SAIDA = join(args.saida ?? "medicao/saida", "sem-design");
mkdirSync(SAIDA, { recursive: true });

const browser = await chromium.launch();
const resultado = [];
const FOTOS = process.env.FOTOS_NO_LOG;
// como o PC e o celular descobrem que a alice-api não tem frentes, "O que a Alice sabe" nem arquivos
const SEM_ESTAS = /\/api\/(frentes|sabe\?.*|arquivos)$/;

async function tela(nome, tamanho, passos, { em, semCsp = false } = {}) {
  const ctx = await browser.newContext({
    viewport: tamanho,
    deviceScaleFactor: 2,
    bypassCSP: semCsp,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
  });
  if (em) await ctx.clock.setFixedTime(new Date(em));
  const page = await ctx.newPage();
  const erros = [];
  let foto;
  page.on("pageerror", (e) => erros.push(String(e)));
  // o react-native-web avisa que não tem BackHandler (o botão voltar do Android): no navegador não importa
  // e o 404 de /api/frentes é como o PC descobre que a alice-api não tem frentes: os outros 404 contam
  page.on(
    "console",
    (m) =>
      m.type() === "error" &&
      !m.text().includes("BackHandler") &&
      !m.text().includes("status of 404") &&
      erros.push(m.text()),
  );
  page.on("response", (r) => r.status() === 404 && !SEM_ESTAS.test(r.url()) && erros.push(`404: ${r.url()}`));
  try {
    await passos(page);
    await page.waitForFunction(() => document.fonts.status === "loaded");
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(SAIDA, `${nome}.png`), fullPage: true, animations: "disabled" });
    if (FOTOS) foto = await page.screenshot({ type: "jpeg", quality: 70, scale: "css", fullPage: true });
  } catch (e) {
    erros.push(String(e));
  } finally {
    await ctx.close();
  }
  // FOTOS_NO_LOG com uma expressão ("^sabe-"): a foto dessas telas vai para o log do CI
  if (!erros.length && FOTOS && new RegExp(FOTOS).test(nome)) {
    const b64 = foto.toString("base64");
    console.log(`FOTO-INICIO ${nome}`);
    for (let i = 0; i < b64.length; i += 4000) console.log(`FOTO ${nome} ${b64.slice(i, i + 4000)}`);
    console.log(`FOTO-FIM ${nome}`);
  }
  console.log(`sem design ${nome}: ${erros.length ? erros.join("; ") : "ok"}`);
  resultado.push({ tela: nome, erros });
}

const PC = { width: 1360, height: 1000 };
const CEL = { width: 390, height: 844 };
const post = (page, url, corpo) => page.request.post(url, { data: corpo ?? {} });

// ---------- PC ----------
const com = args.com;
await tela("pc-leitura-pausada", PC, async (page) => {
  await post(page, `${com}/api/whatsapp/pausar`, { pausar: true });
  await page.goto(`${com}/#/whatsapp`);
  await page.getByText("Escolher conversas ligadas").waitFor();
});
await tela("pc-desvinculado-qr", PC, async (page) => {
  await post(page, `${com}/api/whatsapp/pausar`, { pausar: false });
  await post(page, `${com}/api/whatsapp/desvincular`);
  await page.goto(`${com}/#/whatsapp`);
  await page.getByRole("img", { name: "QR para vincular o WhatsApp" }).waitFor();
});
await tela("pc-codigo-no-pc", PC, async (page) => {
  await page.goto(`${com}/#/whatsapp`);
  await page.getByRole("button", { name: "Vincular com código em vez do QR" }).click();
  await page.locator(".codigo-zap").waitFor();
});
await tela("pc-nao-configurado", PC, async (page) => {
  await page.goto(`${args.sem}/#/whatsapp`);
  await page.getByText("O WhatsApp não está ligado neste PC").waitFor();
});

// ---------- celular ----------
const cel = args.celular;
const abrirAprovacoes = async (page, estado) => {
  await page.goto(`${cel}/celular.html?estado=${estado}`);
  await page.getByRole("tab", { name: /^Aprovações/ }).click();
  await page.getByText("Pendentes", { exact: false }).first().waitFor();
};
const abrirWhatsApp = async (page, estado) => {
  await page.goto(`${cel}/celular.html?estado=${estado}`);
  await page.getByRole("tab", { name: "Mais" }).click();
  await page.getByText("WhatsApp", { exact: true }).first().click();
};
await tela("cel-recusadas", CEL, async (page) => {
  await abrirAprovacoes(page, "conectado");
  await page.getByText("Recusadas", { exact: true }).click();
  await page.getByText("Reabrir como rascunho").first().waitFor();
});
await tela("cel-whatsapp-parado", CEL, async (page) => {
  await abrirWhatsApp(page, "parado");
  await page.getByText("Tentar religar agora").waitFor();
});
await tela("cel-leitura-pausada", CEL, async (page) => {
  await abrirWhatsApp(page, "pausado");
  await page.getByText("Retomar a leitura").waitFor();
});
await tela("cel-desvinculado", CEL, async (page) => {
  await abrirWhatsApp(page, "desvinculado");
  await page.getByText("Não vinculado").waitFor();
});
await tela("cel-sem-whatsapp", CEL, async (page) => {
  await page.goto(`${cel}/celular.html?estado=sem-whatsapp`);
  await page.getByRole("tab", { name: "Mais" }).click();
  await page.getByText("Cofre", { exact: false }).first().waitFor();
});
// as do design aprovado também, para comparar lado a lado com o canvas
await tela("cel-aprovadas-design", CEL, async (page) => {
  await abrirAprovacoes(page, "conectado");
  await page.getByText("Aprovadas", { exact: true }).click();
  await page.getByText("Tentar agora").first().waitFor();
});
await tela("cel-vincular-design", CEL, async (page) => {
  await abrirWhatsApp(page, "vincular");
  await page.getByText("Copiar o código").waitFor();
});

// ---------- a página de revisão (vitrine): as mesmas URLs que ela abre, cada uma até o texto esperado ----------
const vit = (q) => `${cel}/${q}`;
const p = (t) => encodeURIComponent(t);
const VITRINE = [
  ["pc", "pc.html?estado=sem-whatsapp#/whatsapp", "O WhatsApp não está ligado neste PC"],
  ["pc", "pc.html?estado=desvinculado#/whatsapp", "Não vinculado"],
  ["pc", `pc.html?estado=desvinculado&passos=${p("Vincular com código em vez do QR")}#/whatsapp`, "Vincular com o QR"],
  ["pc", "pc.html?estado=pausado#/whatsapp", "Retomar a leitura"],
  ["cel", `celular.html?passos=${p("Aprovações|Recusadas")}`, "Reabrir como rascunho"],
  ["cel", `celular.html?estado=parado&passos=${p("Mais|WhatsApp")}`, "Tentar religar agora"],
  ["cel", `celular.html?estado=pausado&passos=${p("Mais|WhatsApp")}`, "Retomar a leitura"],
  ["cel", `celular.html?estado=desvinculado&passos=${p("Mais|WhatsApp")}`, "Não vinculado"],
  ["cel", "celular.html?estado=sem-whatsapp&passos=Mais", "Cofre de segredos"],
];
for (const [onde, q, texto] of VITRINE)
  await tela(`vitrine-${onde}-${resultado.length}`, onde === "pc" ? PC : CEL, async (page) => {
    await page.goto(vit(q));
    await page.getByText(texto, { exact: false }).first().waitFor({ timeout: 10000 });
  });

// ---------- a página de revisão: cada botão da barra, na ordem, até o texto esperado ----------
const NA_REVISAO = [
  "O WhatsApp não está ligado neste PC",
  "Não vinculado",
  "Vincular com o QR",
  "Retomar a leitura",
  "Reabrir como rascunho",
  "Tentar religar agora",
  "Retomar a leitura",
  "Não vinculado",
  "Cofre de segredos",
  "ficaram de fora",
];
await tela("revisao", PC, async (page) => {
  await page.goto(`${cel}/revisao.html`);
  // Os botões das telas entram depois que o módulo carrega; antes disso o primeiro botão da barra é o
  // "Aprovado e não construído", que já vem no HTML. Esperar por eles evita clicar no botão errado.
  await page.locator("#botoes-pc button").first().waitFor();
  const botoes = page.locator("#barra nav button");
  for (const [i, texto] of NA_REVISAO.entries()) {
    await botoes.nth(i).click();
    try {
      await page.getByText(texto, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 10000 });
    } catch (e) {
      // o que a página mostrava, para achar a causa sem a foto
      const corpo = await page.locator("body").innerText();
      console.log(`revisao ${i + 1}: ${page.url()}\n${corpo.slice(0, 1500)}`);
      throw e;
    }
    await page.screenshot({ path: join(SAIDA, `revisao-${i + 1}.png`), fullPage: true, animations: "disabled" });
  }
});

// ---------- Conectores com o WhatsApp, o Navegador e o Google Agenda (telas adiadas, 20/12) ----------
// As linhas do desenho aprovado ("Alice: conectores" e a linha do Navegador) e os estados que não têm quadro próprio
// (WhatsApp fora de Conectado, Navegador desligado), para o Felipe conferir antes do merge.
const CONECTORES = [
  ["pc", "pronto", "pc.html?nav=pronto#/conectores", "Abre o Chrome dela quando uma tarefa pede"],
  ["pc", "pedido", "pc.html?nav=pedido#/conectores", "1 ação espera seu sim"],
  ["pc", "pedidos", "pc.html?nav=pedidos#/conectores", "2 ações esperam seu sim"],
  ["pc", "extensao", "pc.html?nav=extensao#/conectores", "Aprove no seu Chrome"],
  ["pc", "parado", "pc.html?nav=parado#/conectores", "Parado por você"],
  ["pc", "desligado", "pc.html?nav=desligado#/conectores", "Sem ele, a Alice não abre sites"],
  ["pc", "agenda-desconectada", "pc.html?nav=pronto&agenda=desconectado#/conectores", "Disponíveis"],
  ["pc", "agenda-reconectar", "pc.html?nav=pronto&agenda=reconectar#/conectores", "Precisa reconectar"],
  ["pc", "zap-vincular", "pc.html?estado=vincular&nav=pronto#/conectores", "Vincular de novo"],
  ["pc", "zap-parado", "pc.html?estado=parado&nav=pronto#/conectores", "Parado"],
  ["pc", "zap-pausado", "pc.html?estado=pausado&nav=pronto#/conectores", "Leitura pausada"],
  ["cel", "pronto", `celular.html?nav=pronto&passos=${p("Mais|Conectores")}`, "Pronto, abre quando precisar"],
  ["cel", "pedido", `celular.html?nav=pedido&passos=${p("Mais|Conectores")}`, "1 ação espera seu sim"],
  ["cel", "parado", `celular.html?nav=parado&passos=${p("Mais|Conectores")}`, "Parado por você"],
  ["cel", "desligado", `celular.html?nav=desligado&passos=${p("Mais|Conectores")}`, "Desligado no PC"],
  [
    "cel",
    "agenda-desconectada",
    `celular.html?nav=pronto&agenda=desconectado&passos=${p("Mais|Conectores")}`,
    "Disponíveis",
  ],
  ["cel", "zap-vincular", `celular.html?estado=vincular&passos=${p("Mais|Conectores")}`, "Vincular de novo"],
];
for (const [onde, nome, q, texto] of CONECTORES)
  await tela(`conectores-${onde}-${nome}`, onde === "pc" ? PC : CEL, async (page) => {
    await page.goto(vit(q));
    await page.getByText(texto, { exact: false }).first().waitFor({ timeout: 10000 });
  });

// ---------- Lembretes e Avisos no celular (canvas "Alice: lembretes e Avisos", aprovado em 28/12) ----------
const AVISOS = [
  ["avisos", `celular.html?avisos=lista&passos=${p("Mais|Avisos")}`, "Atrasados · 2"],
  ["ficha", `celular.html?avisos=lista&passos=${p("Mais|Avisos|Pagar o boleto da internet")}`, "Escolher outra hora"],
  ["novo", `celular.html?avisos=lista&passos=${p("Mais|Avisos|Novo lembrete")}`, "O que lembrar"],
  ["vazio", `celular.html?avisos=vazio&passos=${p("Mais|Avisos")}`, "Nenhum lembrete ainda"],
  ["cartoes", `celular.html?avisos=lista&passos=${p("Almoço de Natal e sobremesa")}`, "Lembrete criado"],
];
for (const [nome, q, texto] of AVISOS)
  await tela(`lembretes-cel-${nome}`, CEL, async (page) => {
    await page.goto(vit(q));
    await page.getByText(texto, { exact: false }).first().waitFor({ timeout: 10000 });
  });

// ---------- O que a Alice sabe (canvas de mesmo nome, aprovado em 28/12), no relógio dos quadros ----------
const botao = (page, name) => page.getByRole("button", { name }).first().click();
const SABE_PC = {
  lista: [""],
  aberta: ["", (g) => botao(g, /^Ver de onde veio: A ração/)],
  grupo: ["", (g) => g.getByText("Ver as 14").click()],
  "grupo-menu": [
    "",
    async (g) => {
      await g.getByText("Ver as 14").click();
      await botao(g, /^Mais ações: O salão/);
    },
  ],
  filtro: ["", (g) => botao(g, "De onde veio")],
  datas: [
    "",
    async (g) => {
      await botao(g, "Quando");
      await g.getByRole("option", { name: "Escolher as datas" }).click();
    },
  ],
  procurar: ["", (g) => g.getByLabel("Procurar no que eu sei").fill("o que o cachorro pode comer")],
  "nao-achei": ["palavras", (g) => g.getByLabel("Procurar no que eu sei").fill("seguro do carro")],
  corrigir: ["", (g) => botao(g, /^Corrigir: O dentista/)],
  corrigida: [
    "",
    async (g) => {
      await botao(g, /^Corrigir: O dentista/);
      await g.getByLabel("O certo é").fill("O dentista mudou para quinta, às 16h.");
      await botao(g, "Salvar a correção");
      await g.getByText("Esta também fala disso").waitFor();
    },
  ],
  esquecer: [
    "",
    async (g) => {
      await botao(g, /^Mais ações: O encanador/);
      await g.getByRole("menuitem", { name: "Esquecer" }).click();
      await g.getByText("Achei outras 2").waitFor();
    },
  ],
  selecionar: [
    "",
    async (g) => {
      await botao(g, "Selecionar várias");
      await g.getByText("Ver as 14").click();
      await g.getByRole("checkbox", { name: "Selecionar: Grupo Festa da Bia" }).check();
      await g.getByRole("checkbox", { name: /^Selecionar: O encanador/ }).check();
    },
  ],
  varias: [
    "",
    async (g) => {
      await botao(g, "Selecionar várias");
      await g.getByRole("checkbox", { name: "Selecionar: Grupo Festa da Bia" }).check();
      await g.getByRole("checkbox", { name: /^Selecionar: O encanador/ }).check();
      await botao(g, "Esquecer");
      await g.getByText("Esquecer 15 de uma vez?").waitFor();
    },
  ],
  pausado: ["pausado"],
  vazio: ["vazio"],
  trazer: [
    "vazio",
    async (g) => {
      await tocar(g, "Trazer o arquivo");
      await g.getByRole("button", { name: "Escolher o arquivo" }).waitFor();
    },
  ],
  erro: ["erro"],
};
const tocar = (g, nome) => botao(g, nome);
const SABE_CEL = {
  lista: [""],
  ficha: ["", (g) => tocar(g, /^Abrir: A ração/)],
  grupo: ["", (g) => tocar(g, "Abrir: Grupo Festa da Bia")],
  filtro: ["", (g) => tocar(g, "De onde veio")],
  datas: [
    "",
    async (g) => {
      await tocar(g, "Quando");
      await g.getByRole("radio", { name: "Escolher as datas" }).click();
    },
  ],
  procurar: ["", (g) => g.getByLabel("Procurar no que eu sei").fill("o que o cachorro pode comer")],
  "nao-achei": ["palavras", (g) => g.getByLabel("Procurar no que eu sei").fill("seguro do carro")],
  corrigir: [
    "",
    async (g) => {
      await tocar(g, /^Abrir: O dentista/);
      await tocar(g, "Corrigir");
      await g.getByLabel("O certo é").fill("O dentista mudou para quinta, às 16h.");
    },
  ],
  corrigida: [
    "",
    async (g) => {
      await SABE_CEL.corrigir[1](g);
      await tocar(g, "Salvar a correção");
      await g.getByText("Esta também fala disso").waitFor();
    },
  ],
  "ficha-corrigida": [
    "",
    async (g) => {
      await SABE_CEL.corrigida[1](g);
      await tocar(g, /^Abrir: O dentista mudou/);
      await g.getByText("Antes da correção").waitFor();
    },
  ],
  "corrigir-outra": [
    "",
    async (g) => {
      await tocar(g, "Abrir: Grupo Festa da Bia");
      await tocar(g, /^Abrir: A gente chega/);
      await tocar(g, "Corrigir");
    },
  ],
  esquecer: [
    "",
    async (g) => {
      await tocar(g, /^Abrir: O encanador/);
      await tocar(g, "Esquecer");
      await g.getByText("Achei outras 2").waitFor();
    },
  ],
  selecionar: [
    "",
    async (g) => {
      await tocar(g, "Selecionar");
      await g.getByRole("checkbox", { name: "Selecionar: Grupo Festa da Bia" }).click();
      await g.getByRole("checkbox", { name: /^Selecionar: O encanador/ }).click();
    },
  ],
  varias: [
    "",
    async (g) => {
      await SABE_CEL.selecionar[1](g);
      await tocar(g, "Esquecer");
      await g.getByText("Esquecer 15 de uma vez?").waitFor();
    },
  ],
  vazio: ["vazio"],
  "busca-falhou": ["busca", (g) => g.getByLabel("Procurar no que eu sei").fill("seguro do carro")],
  "nao-abriu": ["naoabre", (g) => tocar(g, /^Abrir: A ração/)],
  "grupo-nao-abriu": ["naoabre", (g) => tocar(g, "Abrir: Grupo Festa da Bia")],
  erro: ["erro"],
};
const NO_DIA = { em: "2026-12-28T14:30:00-03:00" };
for (const [nome, [estado, passos]] of Object.entries(SABE_PC))
  await tela(
    `sabe-pc-${nome}`,
    PC,
    async (page) => {
      await page.goto(vit(`pc.html?sabe=${estado || "lista"}#/sabe`));
      await page.getByRole("heading", { name: "O que a Alice sabe" }).waitFor();
      await page.waitForTimeout(500);
      await passos?.(page);
      await page.waitForTimeout(900); // a busca espera ele parar de digitar
    },
    NO_DIA,
  );
for (const [nome, [estado, passos]] of Object.entries(SABE_CEL))
  await tela(
    `sabe-cel-${nome}`,
    CEL,
    async (page) => {
      await page.goto(vit(`celular.html?sabe=${estado || "lista"}&passos=${p("Mais|O que a Alice sabe")}`));
      await page.getByRole("heading", { name: "O que a Alice sabe" }).waitFor();
      await page.waitForTimeout(1200); // o fim dos passos
      await passos?.(page);
      await page.waitForTimeout(900);
    },
    NO_DIA,
  );
await tela(
  "sabe-cel-mais",
  CEL,
  async (page) => {
    await page.goto(vit(`celular.html?sabe=lista&passos=${p("Mais")}`));
    await page.getByText("O que a Alice sabe").waitFor();
  },
  NO_DIA,
);

// ---------- Buscar, renomear e fixar conversas (canvas de mesmo nome, aprovado em 28/12), no relógio dos quadros ----------
const ALTO = { width: 1360, height: 1262 };
const pcProcurar = (texto) => async (g) => {
  await botao(g, /^Procurar conversa/);
  if (texto) await g.getByRole("combobox").fill(texto);
};
const noNome = async (g) => {
  await g.locator(".cab-conversa h1").dblclick();
  await g.getByRole("textbox", { name: "Nome da conversa" }).waitFor();
};
const menuDa = async (g, nome) => {
  await g.getByRole("link", { name: nome }).hover();
  await botao(g, `Mais ações: ${nome}`);
};
const itemDoMenu = (g, nome) => g.getByRole("menuitem", { name: nome }).click();
const escreverDevagar = async (g) => {
  await g.getByLabel("Mensagem para a Alice").fill("e o que mais?");
  await botao(g, "Enviar");
  await g.getByRole("button", { name: "Parar" }).waitFor();
};
// nome: [estado, endereço, passos, tamanho]; o número é o do quadro
const CONVERSAS_PC = {
  "1-lista": ["lista", "#/c/thor", null, ALTO],
  "2-procurar": ["lista", "#/c/thor", pcProcurar("ração")],
  "3-achou": ["lista", `#/c/thor/m/0?achar=${p("ração")}`, async (g) => g.locator("mark.agora").waitFor()],
  "4-ultimas": ["lista", "#/c/thor", pcProcurar("")],
  "4-nada": ["lista", "#/c/thor", pcProcurar("encanamento")],
  "4-demorou": ["buscademora", "#/c/thor", pcProcurar("ração")],
  "4-falhou": ["buscafalha", "#/c/thor", pcProcurar("ração")],
  "4-frente": ["lista", "#/c/thor", pcProcurar("casa")],
  "4-respondendo": [
    "respondendo",
    "#/c/thor",
    async (g) => {
      await escreverDevagar(g);
      await pcProcurar("banho")(g);
      await g.getByRole("option").first().click();
      await g.getByText("assim que eu terminar esta resposta").waitFor();
    },
  ],
  "4-nenhum-trecho": [
    "lista",
    "#/c/thor",
    async (g) => {
      await g.keyboard.press("Control+f");
      await g.locator("#achar-na-conversa").fill("frango assado");
    },
  ],
  "5-menu": ["lista", "#/c/thor", (g) => menuDa(g, "Vazamento na pia")],
  "6-na-barra": [
    "lista",
    "#/c/thor",
    async (g) => {
      await menuDa(g, "Vazamento na pia");
      await itemDoMenu(g, "Renomear");
    },
  ],
  "6-no-alto": ["lista", "#/c/thor", noNome],
  "6-pensando": [
    "pensando",
    "#/c/thor",
    async (g) => {
      await noNome(g);
      await botao(g, "Pedir um nome para a Alice");
    },
  ],
  "6-chegou": [
    "lista",
    "#/c/thor",
    async (g) => {
      await noNome(g);
      await botao(g, "Pedir um nome para a Alice");
      await g.getByRole("button", { name: "Pedir outro" }).waitFor();
    },
  ],
  "6-salvo": [
    "lista",
    "#/c/pia",
    async (g) => {
      await noNome(g);
      await g.getByRole("textbox", { name: "Nome da conversa" }).fill("Encanador da mãe");
      await botao(g, "Salvar");
      await g.getByText("Agora ela se chama").first().waitFor();
    },
  ],
  "6-vazio": [
    "lista",
    "#/c/thor",
    async (g) => {
      await noNome(g);
      await g.getByRole("textbox", { name: "Nome da conversa" }).fill("");
    },
  ],
  "6-nao-salvou": [
    "naosalva",
    "#/c/pia",
    async (g) => {
      await noNome(g);
      await g.getByRole("textbox", { name: "Nome da conversa" }).fill("Pia");
      await botao(g, "Salvar");
      await g.getByText("Não consegui salvar o nome").waitFor();
    },
  ],
  "6-sem-ideia": [
    "naosalva",
    "#/c/pia",
    async (g) => {
      await noNome(g);
      await botao(g, "Pedir um nome para a Alice");
      await g.getByText("Não consegui pensar em um nome").waitFor();
    },
  ],
  "7-nome-dela": ["lista", "#/c/pia", async (g) => nomeDela(g)],
  "8-fixou": [
    "lista",
    "#/c/thor",
    async (g) => {
      await menuDa(g, "Vazamento na pia");
      await itemDoMenu(g, "Fixar no alto");
      await g.getByText("Fixei Vazamento na pia.").first().waitFor();
    },
  ],
  "8-menu-fixada": ["lista", "#/c/thor", (g) => menuDa(g, "Convidados da festa")],
  "8-nao-fixou": [
    "naofixa",
    "#/c/thor",
    async (g) => {
      await menuDa(g, "Vazamento na pia");
      await itemDoMenu(g, "Fixar no alto");
      await g.getByText("Não consegui fixar agora.").first().waitFor();
    },
  ],
  "8-mais-de-cinco": ["muitas", "#/c/thor", null, ALTO],
  "8-nenhuma": ["semfixadas", "#/c/thor"],
  "9-primeira-vez": ["vazia", "#/"],
  "9-abrindo": ["abrindo", "#/"],
  "9-nao-abriu": ["naoabre", "#/"],
  "9-longos": ["longos", "#/c/longo"],
  "9-estreita": ["lista", "#/c/thor", null, { width: 700, height: 900 }],
  "10-ligar": [
    "lista",
    "#/frentes/f-natal",
    async (g) => {
      await botao(g, "Ligar outro chat");
      await g.locator("dialog input[role=combobox]").fill("pint");
      await g.locator("dialog [role=option]").first().waitFor();
    },
  ],
  "10-menu-do-alto": ["lista", "#/c/thor", (g) => botao(g, "Mais ações desta conversa")],
  // sem quadro: a barra lateral enquanto ela responde
  "sem-quadro-espera": [
    "respondendo",
    "#/c/thor",
    async (g) => {
      await escreverDevagar(g);
      await g.getByRole("link", { name: "Contas da casa" }).click();
      await g.getByText("assim que eu terminar esta resposta").waitFor();
    },
  ],
};
/** O nome que a Alice dá, chegando com ele na conversa. */
const nomeDela = async (g) => {
  const mudar = (x) =>
    g.evaluate(
      (y) =>
        Object.assign(
          conversasFalsas.conversas.find((c) => c.id === "pia"),
          y,
        ),
      x,
    );
  await mudar({ titulo: "oi, preciso ver um negócio do vazamento que apareceu", nome_de: "comeco", nomeando: true });
  await g.getByLabel("Mensagem para a Alice").fill("quero sim");
  await botao(g, "Enviar");
  await g.waitForTimeout(1500);
  await mudar({ titulo: "Vazamento na pia", nome_de: "alice", nomeando: false });
  await g.getByText(/^Dei (este|o) nome/).waitFor();
};
const segurarO = async (g, nome) => {
  const l = g.getByRole("button", { name: nome }).first();
  const { x, y } = await l.boundingBox();
  await g.mouse.move(x + 60, y + 18);
  await g.mouse.down();
  await g.waitForTimeout(500);
  await g.mouse.up();
  await g.waitForTimeout(500);
};
const celProcurar = (texto) => async (g) => {
  await tocar(g, "Procurar conversa");
  if (texto) await g.getByRole("textbox", { name: "Procurar conversa" }).fill(texto);
};
const semPc = (g) => g.evaluate(() => ligarPc(false));
const abrirNoCel = (nome) => async (g) => {
  await tocar(g, nome);
  await g.getByRole("button", { name: "Mais ações desta conversa" }).waitFor();
};
const celRenomear = async (g) => {
  await segurarO(g, /^Vazamento na pia/);
  await tocar(g, "Renomear");
  await g.waitForTimeout(400);
};
const CONVERSAS_CEL = {
  "11-lista": ["lista"],
  "12-procurar": ["lista", celProcurar("ração")],
  "13-achou": [
    "lista",
    async (g) => {
      await celProcurar("ração")(g);
      await g.getByRole("button", { name: /^Consulta do Thor/ }).click();
      await g.getByText("1 de 3").waitFor();
    },
  ],
  "14-acoes": ["lista", (g) => segurarO(g, /^Vazamento na pia/)],
  "15-nome-dela": [
    "lista",
    async (g) => {
      await abrirNoCel(/^Vazamento na pia/)(g);
      await nomeDela(g);
    },
  ],
  "16-renomear": ["lista", celRenomear],
  "17-sem-pc": [
    "lista",
    async (g) => {
      await semPc(g);
      await celProcurar("thor")(g);
    },
  ],
  "18-primeira-vez": ["vazia"],
  "18-abrindo": ["abrindo"],
  "18-nao-abriu": ["naoabre"],
  "18-lista-sem-pc": ["lista", semPc],
  "18-ultimas": ["lista", celProcurar("")],
  "18-nada": ["lista", celProcurar("encanamento")],
  "18-nada-sem-pc": [
    "lista",
    async (g) => {
      await semPc(g);
      await celProcurar("encanamento")(g);
    },
  ],
  "18-nao-procurou": ["buscafalha", celProcurar("ração")],
  "18-mais-de-cinco": ["muitas"],
  "18-fixou": [
    "lista",
    async (g) => {
      await segurarO(g, /^Vazamento na pia/);
      await tocar(g, /^Fixar no alto/);
      await g.getByText("Fixei Vazamento na pia.").waitFor();
      await g.waitForTimeout(400);
    },
  ],
  "18-fixada": ["lista", (g) => segurarO(g, /^Convidados da festa/)],
  "18-tres-pontos": [
    "lista",
    async (g) => {
      await abrirNoCel(/^Consulta do Thor/)(g);
      await tocar(g, "Mais ações desta conversa");
      await g.waitForTimeout(400);
    },
  ],
  "18-acoes-sem-pc": [
    "lista",
    async (g) => {
      await semPc(g);
      await segurarO(g, /^Vazamento na pia/);
    },
  ],
  "18-pensando": [
    "pensando",
    async (g) => {
      await celRenomear(g);
      await tocar(g, "Pedir um nome para a Alice");
    },
  ],
  "18-chegou": [
    "lista",
    async (g) => {
      await celRenomear(g);
      await tocar(g, "Pedir um nome para a Alice");
      await g.getByText("Pedir outro").waitFor();
    },
  ],
  "18-nao-salvou": [
    "naosalva",
    async (g) => {
      await celRenomear(g);
      await g.getByRole("textbox", { name: "Nome da conversa" }).fill("Pia");
      await semPc(g);
      await tocar(g, "Salvar");
      await g.getByText("o PC de casa desligou").waitFor();
    },
  ],
  "18-salvou": [
    "lista",
    async (g) => {
      await celRenomear(g);
      await g.getByRole("textbox", { name: "Nome da conversa" }).fill("Encanador da mãe");
      await tocar(g, "Salvar");
      await g.getByText("Nome trocado.").waitFor();
      await g.waitForTimeout(400);
    },
  ],
  // sem quadro: uma conversa que não está guardada neste celular
  "sem-quadro-falta": [
    "lista",
    async (g) => {
      await semPc(g);
      await tocar(g, /^Lista do mercado/);
      await g.getByText("ainda não está neste celular").waitFor();
    },
  ],
  "sem-quadro-arrastar": [
    "lista",
    async (g) => {
      const { x, y } = await g.getByRole("button", { name: /^Contas da casa/ }).boundingBox();
      await g.mouse.move(x + 60, y + 18);
      await g.mouse.down();
      await g.waitForTimeout(500);
      await g.mouse.move(x + 60, y + 34, { steps: 4 });
      await g.mouse.move(x + 60, y + 56, { steps: 4 });
    },
  ],
};
const NA_NOITE = { em: "2026-12-28T19:02:00-03:00" };
for (const [nome, [estado, onde, passos, tamanho = { width: 1360, height: 1110 }]] of Object.entries(CONVERSAS_PC))
  await tela(
    `conversas-pc-${nome}`,
    tamanho,
    async (page) => {
      await page.goto(vit(`pc.html?conversas=${estado}${onde}`));
      await page.locator("main").waitFor();
      await page.waitForTimeout(500);
      await passos?.(page);
      await page.waitForTimeout(900); // a busca espera ele parar de digitar
    },
    NA_NOITE,
  );
for (const [nome, [estado, passos]] of Object.entries(CONVERSAS_CEL))
  await tela(
    `conversas-cel-${nome}`,
    CEL,
    async (page) => {
      await page.goto(vit(`celular.html?conversas=${estado}&passos=${p("Conversas")}`));
      await page.getByRole("heading", { name: "Conversas" }).waitFor();
      await page.waitForTimeout(600);
      await passos?.(page);
      await page.waitForTimeout(700);
    },
    NA_NOITE,
  );

// ---------- Arquivos na conversa (canvas de mesmo nome, 1 a 25 e 30 a 34, aprovados em 28/12), com o núcleo de verdade ----------
const ids = await (await fetch(`${com}/teste/frentes`)).json();
const titulos = await (await fetch(`${com}/api/conversas`)).json();
const titulo = (id) => titulos.find((c) => c.id === ids[id]).titulo;
const ALTA = { width: 1360, height: 1700 };
const abrirPdf = async (page) => {
  await page.getByRole("region", { name: "Arquivo da Alice: lista-da-festa.pdf" }).first().waitFor();
  await page.getByRole("button", { name: "Abrir", exact: true }).first().click();
};
const ARQUIVOS_PC = {
  dele: ["dele", (page) => page.getByRole("button", { name: "Abrir boleto-internet.pdf" }).waitFor()],
  dela: ["dela", (page) => page.getByText("PDF, 1 página · versão 2").waitFor()],
  pasta: ["na_pasta", (page) => page.getByRole("button", { name: "Ver os 5 arquivos" }).click()],
  previa: [
    "dela",
    async (page) => {
      await abrirPdf(page);
      await page.getByAltText("lista-da-festa.pdf, página 1").waitFor();
    },
  ],
};
for (const [nome, [conversa, passos]] of Object.entries(ARQUIVOS_PC))
  await tela(`arquivos-pc-${nome}`, ALTA, async (page) => {
    await page.goto(`${com}/#/c/${ids[conversa]}`);
    await passos(page);
    await page.waitForTimeout(700);
  });
const ARQUIVOS_CEL = {
  escolher: ["dela", (page) => page.getByRole("button", { name: "Mandar um arquivo" }).click(), CEL],
  dele: ["dele", (page) => page.getByRole("button", { name: "Abrir boleto-internet.pdf" }).waitFor()],
  dela: ["dela", (page) => page.getByText("PDF, 1 página · versão 2").waitFor()],
  pasta: ["na_pasta", (page) => page.getByText("Leu 5 arquivos em Contas de 2026, no PC").waitFor()],
  previa: ["dela", (page) => page.getByRole("button", { name: "Abrir", exact: true }).first().click(), CEL],
};
for (const [nome, [conversa, passos, tamanho = { ...CEL, height: 1700 }]] of Object.entries(ARQUIVOS_CEL))
  await tela(
    `arquivos-cel-${nome}`,
    tamanho,
    async (page) => {
      await page.goto(`${com}/vitrine/celular.html?real&passos=${p(`Conversas|${titulo(conversa)}`)}`);
      await page.waitForTimeout(1500); // o fim dos passos
      await passos(page);
      await page.waitForTimeout(700);
    },
    { semCsp: true }, // a página de verdade não leva o react-native-web, que põe estilos na hora
  );
await (await fetch(`${com}/teste/pedidos-com-arquivo`)).json();
await tela("arquivos-pc-aprovacoes", ALTA, async (page) => {
  await page.goto(`${com}/#/aprovacoes`);
  await page.getByRole("button", { name: "Aprovar com a versão nova" }).waitFor();
});
await tela(
  "arquivos-cel-aprovacoes",
  { ...CEL, height: 2200 },
  async (page) => {
    await page.goto(`${com}/vitrine/celular.html?real&passos=${p("Aprovações")}`);
    await page.getByRole("button", { name: "Aprovar com a versão nova" }).waitFor();
  },
  { semCsp: true },
);

// Temporário: as fotos de cada tela no log do CI, para conferir com o design aprovado.
if (FOTOS === "1") {
  const IDS = (
    "pc-fila pc-rascunho pc-aprovadas pc-recusadas pc-conversas pc-zap pc-vincular pc-parado " +
    "cel-fila cel-editar cel-digital cel-aprovadas cel-conversas cel-zap cel-vincular " +
    "pc-sem-whatsapp pc-desvinculado pc-codigo pc-pausado cel-recusadas cel-parado cel-pausado cel-desvinculado cel-sem-whatsapp"
  ).split(" ");
  const ALTURA = {
    "pc-fila": 2100,
    "pc-rascunho": 1000,
    "pc-aprovadas": 1400,
    "pc-recusadas": 1520,
    "pc-conversas": 1160,
    "pc-zap": 1180,
    "pc-vincular": 1100,
    "pc-parado": 1160,
  };
  for (const id of IDS) {
    const cel_ = id.startsWith("cel");
    const ctx = await browser.newContext({
      // PC na altura de cada prancha aprovada (Alice: etapa 5), para a foto pegar a tela inteira
      viewport: cel_ ? { width: 410, height: 864 } : { width: 1360, height: ALTURA[id] ?? 1100 },
      locale: "pt-BR",
      timezoneId: "America/Sao_Paulo",
    });
    const page = await ctx.newPage();
    await page.goto(`${cel}/revisao.html#${id}`);
    await page.waitForTimeout(3000);
    const img = await page.screenshot({ type: "jpeg", quality: 82, fullPage: !cel_ });
    const b64 = img.toString("base64");
    console.log(`FOTO-INICIO ${id}`);
    for (let i = 0; i < b64.length; i += 4000) console.log(`FOTO ${id} ${b64.slice(i, i + 4000)}`);
    console.log(`FOTO-FIM ${id}`);
    await ctx.close();
  }
}

await browser.close();
writeFileSync(join(SAIDA, "resultado.json"), JSON.stringify(resultado, null, 2));
const falhas = resultado.filter((r) => r.erros.length);
console.log(`sem design: ${resultado.length - falhas.length} de ${resultado.length} telas abriram sem erro`);
