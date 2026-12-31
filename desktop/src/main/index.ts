// Alice para PC: a casca fina em volta do mesmo build web do celular (docs/app-de-pc.md). Aqui fica só o que é
// do sistema: a bandeja, as notificações, o atalho, ligar e desligar pela porta de controle, a janela das telas
// conferidas e a atualização. A parte web pede essas coisas por uma lista fechada de comandos (preload.ts).
import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  ClipboardItem,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  Notification,
  nativeImage,
  nativeTheme,
  net,
  powerMonitor,
  protocol,
  type Rectangle,
  screen,
  shell,
  Tray,
} from "electron";
import { type Ajustes, gravarAjustes, lerAjustes, teclasDoAtalho, validar } from "./ajustes";
import { ArquivosNoPc, type Caminho, daCaixa, pedidoDoCaminho } from "./arquivos";
import { abrirComOLinux, executavel } from "./autostart";
import {
  ACESSO_APROVADO,
  ACESSO_RECUSADO,
  AINDA_NA_BANDEJA,
  type AlvoLembrete,
  ATUALIZACAO,
  type AvisoApi,
  aindaEsperam,
  alvoDaUrl,
  alvoNaUrl,
  deAviso,
  emOrdem,
  filtrar,
  type LembreteApi,
  type MudancaApi,
  type Notificacao,
  naoDeu,
  pecasQuePararam,
  pedidosNovos,
  semBotoes,
} from "./avisos";
import { arquivos, comandoAlice, gravarPastaEscolhida, lerPastaEscolhida, nomeDoSistema, pastaAlice } from "./caminhos";
import { chavesConfiaveis, SERVIDOR_PADRAO } from "./chaves";
import { Instalacao, nomeSugerido } from "./instalacao";
import { type Contexto, iconeDaBandeja, linhaDoLinux, modeloMenu, type PcInteiro } from "./menu";
import { Nucleo } from "./nucleo";
import { arquivoDasTelas, ESQUEMA, ORIGEM, repassarApi, respostaArquivo } from "./protocolo";
import { type AcaoPeca, type DadosConta, type EstadoAlice, Supervisor } from "./supervisor";
import { type Guardadas, NaoConfere, Telas } from "./telas";

protocol.registerSchemesAsPrivileged([
  { scheme: ESQUEMA, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const ARQ_PASTA = join(app.getPath("userData"), "pasta.json");
const BASE = lerPastaEscolhida(ARQ_PASTA) ?? pastaAlice();
const sup = new Supervisor(BASE);
const RECURSOS = app.isPackaged ? process.resourcesPath : join(__dirname, "..", "recursos");
const PAGINAS = join(__dirname, "paginas");
const ARQ_AJUSTES = join(app.getPath("userData"), "ajustes.json");

let ajustes: Ajustes = lerAjustes(ARQ_AJUSTES);
let estado: EstadoAlice | null = null;
let aprovacoes = 0;
let mexer: Contexto["mexer"];
let mexendo: string | null = null;
let ultimoAviso: number | null = null;
let atualizacao: { pronta: boolean; versao: string; novidades: string[]; baixadaEm?: string } = {
  pronta: false,
  versao: "",
  novidades: [],
};
let naoConfere: NaoConfere | null = null;
let telasAbertas: Guardadas | null = null;
let saindo = false;

let tray: Tray | null = null;
let janela: BrowserWindow | null = null;
let menuJanela: BrowserWindow | null = null;
let perguntar: BrowserWindow | null = null;
/** a caixa do atalho abriu uma janela do sistema (escolher arquivo, salvar): perder o foco não a fecha */
let caixaPresa = false;
/** "Abrir" num arquivo em Perguntar à Alice: a janela mostra a prévia assim que estiver pronta */
let arquivoParaAbrir: string | null = null;
let sairJanela: BrowserWindow | null = null;

const telas = new Telas(join(app.getPath("userData"), "telas"), chavesConfiaveis(), join(RECURSOS, "telas"));

// --- a ponte com a alice-api ---------------------------------------------------------------------------------

function tokenApi(): string {
  try {
    return readFileSync(arquivos(BASE).tokenApi, "utf8").trim();
  } catch {
    return "";
  }
}

const urlApi = () => estado?.alice.api ?? "http://127.0.0.1:8766";

async function api<T>(caminho: string, init?: RequestInit): Promise<T> {
  const r = await fetch(urlApi() + caminho, {
    ...init,
    headers: { ...(init?.headers ?? {}), Authorization: `Bearer ${tokenApi()}`, "Content-Type": "application/json" },
    signal: init?.signal ?? AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`${caminho}: ${r.status}`);
  return (await r.json()) as T;
}

const noPc = new ArquivosNoPc({
  caminho: (pedido) => api<Caminho>(pedido).catch(() => null),
  abrir: (c) => shell.openPath(c),
  mostrar: (c) => shell.showItemInFolder(c),
  onde: async (sugestao) => {
    const dono = BrowserWindow.getFocusedWindow() ?? janela ?? undefined;
    const opcoes: Electron.SaveDialogOptions = { title: "Salvar uma cópia", defaultPath: sugestao };
    const r = dono ? await dialog.showSaveDialog(dono, opcoes) : await dialog.showSaveDialog(opcoes);
    return r.canceled ? null : r.filePath || null;
  },
  copiar: (de, para) => copyFileSync(de, para),
  gravar: (para, dados) => writeFileSync(para, dados),
  downloads: app.getPath("downloads"),
  imagens: app.getPath("pictures"),
  documentos: app.getPath("documents"),
});

/** A foto de um gráfico, tabela ou desenho que a janela acabou de fazer (png em base64). */
async function copiarFoto(dados: unknown): Promise<{ erro?: string }> {
  const img = nativeImage.createFromBuffer(Buffer.from(String(dados), "base64"));
  return img.isEmpty() ? { erro: "imagem" } : copiarNativa(img);
}
async function copiarNativa(img: Electron.NativeImage): Promise<{ erro?: string }> {
  const png = new Blob([new Uint8Array(img.toPNG())], { type: "image/png" });
  await clipboard.write([new ClipboardItem({ "image/png": png })]);
  return {};
}

/** Só endereço de site, e no navegador da pessoa. */
function abrirSite(url: string): { action: "deny" } {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  return { action: "deny" };
}

async function copiarImagem(alvo: unknown): Promise<{ erro?: string }> {
  const pedido = pedidoDoCaminho(alvo);
  const c = pedido && (await api<Caminho>(pedido).catch(() => null));
  if (!c) return { erro: "sumiu" };
  let img = nativeImage.createFromPath(c.caminho);
  const id = (alvo as { id?: string }).id;
  if (img.isEmpty() && id) {
    // um formato que o sistema não abre (webp): vale a prévia que a Alice já faz
    const p = await api<{ imagem?: string }>(`/api/arquivos/${encodeURIComponent(id)}/previa?lado=2000`).catch(
      () => null,
    );
    if (p?.imagem) img = nativeImage.createFromDataURL(p.imagem);
  }
  if (img.isEmpty()) return { erro: "imagem" };
  return copiarNativa(img);
}

async function escolherPastas(varias: boolean): Promise<string[]> {
  const dono = BrowserWindow.getFocusedWindow() ?? janela ?? undefined;
  const opcoes: Electron.OpenDialogOptions = {
    title: varias ? "Quais pastas a Alice pode ver?" : "Qual pasta a Alice pode ver?",
    properties: varias ? ["openDirectory", "multiSelections"] : ["openDirectory"],
  };
  const r = dono ? await dialog.showOpenDialog(dono, opcoes) : await dialog.showOpenDialog(opcoes);
  return r.canceled ? [] : r.filePaths;
}

/** A tela do sistema que mostra o que ocupa o disco (no Linux não há uma igual em todo lugar: abre a pasta dele). */
async function verOEspaco(): Promise<void> {
  if (process.platform === "win32") await shell.openExternal("ms-settings:storagesense");
  else if (process.platform === "darwin")
    await shell.openExternal("x-apple.systempreferences:com.apple.settings.Storage");
  else await shell.openPath(app.getPath("home"));
}

function servidor(): string {
  try {
    const st = JSON.parse(readFileSync(join(BASE, "no", "status.json"), "utf8")) as { relay?: string };
    if (st.relay?.startsWith("https://")) return st.relay.replace(/\/+$/, "");
  } catch {}
  return SERVIDOR_PADRAO;
}

// --- estado e bandeja ----------------------------------------------------------------------------------------

function contexto(): Contexto {
  return {
    estado,
    aprovacoes,
    atualizacaoPronta: atualizacao.pronta,
    atalho: teclasDoAtalho(ajustes.atalho).join("+"),
    mexer,
  };
}

let quadroOnda = 0;
function icone(): Electron.NativeImage {
  let nome = iconeDaBandeja(contexto());
  if (nome === "ligando") nome = `ligando-${quadroOnda % 8}`;
  // Barra de tarefas clara: a versão com a onda azul-escura (troca sozinho quando o tema do sistema muda).
  // No Windows a barra segue o tema do sistema, que pode ser escuro com os apps claros.
  const escura =
    process.platform === "linux"
      ? nativeTheme.shouldUseDarkColors
      : nativeTheme.shouldUseDarkColorsForSystemIntegratedUI;
  if (!escura) nome = `clara-${nome}`;
  const arq = join(RECURSOS, "icones", "bandeja", `${nome}.png`);
  const img = nativeImage.createFromPath(arq);
  return img.isEmpty() ? nativeImage.createFromPath(join(RECURSOS, "icones", "bandeja", "ligada.png")) : img;
}

function atualizarBandeja(): void {
  if (!tray) return;
  tray.setImage(icone());
  const m = modeloMenu(contexto());
  tray.setToolTip(`${m.titulo}. ${m.texto}`);
  if (process.platform === "linux") tray.setContextMenu(menuDoSistema());
  menuJanela?.webContents.send("menu", m);
  janela?.webContents.send("alice:estado", estado);
}

/** No Linux a bandeja só aceita o menu do sistema: os mesmos itens, sem o cabeçalho desenhado. */
function menuDoSistema(): Menu {
  const c = contexto();
  const m = modeloMenu(c);
  const itens: Electron.MenuItemConstructorOptions[] = [{ label: linhaDoLinux(m, c), enabled: false }];
  for (const g of m.grupos) {
    itens.push({ type: "separator" });
    for (const i of g) itens.push({ label: i.rotulo, enabled: !i.desligado, click: () => void executar(i.acao) });
  }
  return Menu.buildFromTemplate(itens);
}

async function lerEstado(): Promise<void> {
  try {
    const novo = await sup.estado();
    if (estado) for (const n of pecasQuePararam(estado, novo)) notificar(n);
    const mudou = JSON.stringify(novo) !== JSON.stringify(estado);
    estado = novo;
    if (mudou && janela && !janela.isDestroyed()) janela.webContents.send("alice:estado", novo);
  } catch {
    estado = null;
  }
  if (estado?.alice.estado === "ligada" || estado?.alice.estado === "ligando") await lerAvisos();
  else {
    aprovacoes = 0;
    mexer = undefined;
  }
  atualizarBandeja();
}

async function lerAvisos(): Promise<void> {
  try {
    const r = await api<{ pendentes: number; pc_inteiro?: PcInteiro; mexendo?: string | null }>(
      "/api/aprovacoes/resumo",
    );
    aprovacoes = r.pendentes;
    mexendo = r.mexendo ?? null;
    mexer = r.pc_inteiro && { inteiro: r.pc_inteiro, mexendo: !!mexendo };
    if (ultimoAviso === null) {
      ultimoAviso = (await api<{ ultimo: number }>(`/api/avisos?desde=${2 ** 53 - 1}`)).ultimo;
      await lembretesPerdidos(ajustes.ultimoAviso, ultimoAviso);
      mudarAjustes({ ultimoAviso });
      return;
    }
    const { avisos, mudancas = [] } = await api<{ avisos: AvisoApi[]; mudancas?: MudancaApi[] }>(
      `/api/avisos?desde=${ultimoAviso}`,
    );
    for (const a of emOrdem(avisos, mudancas)) {
      ultimoAviso = a.seq;
      if ("lembrete" in a) {
        // Feito, adiado, mudado ou apagado em qualquer aparelho: o aviso dele sai da tela.
        lembretesNaTela.get(a.lembrete)?.close();
        lembretesNaTela.delete(a.lembrete);
        continue;
      }
      let pedido = null;
      const id = /^aprovacoes\/([^/]+)$/.exec(a.caminho)?.[1];
      if (id)
        pedido = await api<{ pedido: never }>(`/api/aprovacoes/${encodeURIComponent(id)}`)
          .then((d) => d.pedido)
          .catch(() => null);
      const n = deAviso(a, pedido);
      if (n) notificar(n);
    }
    if (ultimoAviso !== ajustes.ultimoAviso) mudarAjustes({ ultimoAviso });
  } catch {}
}

/** Os lembretes que venceram com o app fechado (o PC desligado, por exemplo) e ainda esperam: aparecem ao abrir. */
async function lembretesPerdidos(desde: number, ate: number): Promise<void> {
  if (!desde || desde >= ate) return;
  const { avisos } = await api<{ avisos: AvisoApi[] }>(`/api/avisos?desde=${desde}`);
  const { lembretes } = await api<{ lembretes: LembreteApi[] }>("/api/lembretes");
  for (const n of aindaEsperam(avisos, lembretes)) notificar(n);
}

/** Feito, Daqui a 1 hora ou Amanhã, direto do aviso. */
async function resolverLembrete(acao: string, l: AlvoLembrete): Promise<void> {
  const [caminho, corpo] =
    acao === "lembrete-feito" ? ["feito", {}] : ["adiar", { opcao: acao === "lembrete-1h" ? "1h" : "amanha" }];
  try {
    await api(`/api/lembretes/${encodeURIComponent(l.id)}/${caminho}`, {
      method: "POST",
      body: JSON.stringify({ ...corpo, ocorrencia: l.ocorrencia }),
    });
  } catch (e) {
    if (/: 404$/.test(String(e))) return; // já não existe: não há o que marcar
    notificar(naoDeu(acao, l, estado?.alice.estado === "ligada"));
  }
}

/** Entrar com o Google: o navegador abre a página do próprio servidor da Alice, que leva ao Google. */
function abrirPaginaDaConta(d: DadosConta): void {
  const url = d.entrada?.metodo === "google" ? d.entrada.endereco : undefined;
  if (url?.startsWith(`${d.relay}/v1/entrar/google/ir/`) && /^https?:\/\//.test(url)) void shell.openExternal(url);
}

/** De minuto em minuto: a situação da conta (avisa quando o acesso sai ou é recusado) e, para quem cuida do
 * servidor, os pedidos novos. */
async function lerConta(): Promise<void> {
  if (!ajustes.instalada) return;
  try {
    const d = await sup.conta(true);
    if ("erro" in d || !d.conta) return;
    const agora = d.conta.situacao;
    if (agora !== ajustes.contaSituacao) {
      const antes = ajustes.contaSituacao;
      mudarAjustes({ contaSituacao: agora });
      if (antes === "esperando" && agora === "aprovada") notificar(ACESSO_APROVADO);
      if (antes === "esperando" && agora === "recusada") notificar(ACESSO_RECUSADO);
    }
    if (d.conta.admin && agora === "aprovada") {
      const p = await sup.pedidos();
      if ("erro" in p) return;
      const vistos = new Set(ajustes.pedidosAvisados);
      const novos = p.esperando.filter((x) => !vistos.has(x.id));
      if (novos.length) {
        mudarAjustes({ pedidosAvisados: [...ajustes.pedidosAvisados, ...novos.map((x) => x.id)] });
        const n = pedidosNovos(novos);
        if (n) notificar(n);
      }
    }
  } catch {}
}

// --- notificações ------------------------------------------------------------------------------------------

function escaparXml(t: string): string {
  return t.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const lembretesNaTela = new Map<string, Notification>();

function notificar(bruta: Notificacao): void {
  const filtrada = filtrar(bruta, ajustes);
  if (!filtrada || !Notification.isSupported()) return;
  const n = process.platform === "linux" ? semBotoes(filtrada) : filtrada;
  const opcoes: Electron.NotificationConstructorOptions = { title: n.titulo, body: n.texto, silent: false };
  if (n.fixa) opcoes.timeoutType = "never";
  if (process.platform === "win32" && n.botoes.length) {
    // Os botões do Windows abrem alice://acao/..., que volta para este app (second-instance).
    const acoes = n.botoes
      .map(
        (b) =>
          `<action content="${escaparXml(b.rotulo)}" activationType="protocol" arguments="${ESQUEMA}://acao/${encodeURIComponent(b.acao)}?abrir=${encodeURIComponent(n.abrir)}${alvoNaUrl(n)}"/>`,
      )
      .join("");
    opcoes.toastXml = `<toast launch="${ESQUEMA}://acao/abrir?abrir=${encodeURIComponent(n.abrir)}" activationType="protocol"${n.fixa ? ' scenario="reminder"' : ""}><visual><binding template="ToastGeneric"><text>${escaparXml(n.titulo)}</text><text>${escaparXml(n.texto)}</text></binding></visual><actions>${acoes}</actions></toast>`;
  } else if (process.platform === "darwin") {
    opcoes.actions = n.botoes
      .filter((b) => b.acao !== "abrir")
      .map((b) => ({ type: "button" as const, text: b.rotulo }));
  }
  const nota = new Notification(opcoes);
  nota.on("click", () => abrirJanela(n.abrir));
  nota.on("action", (_e, i) => {
    const b = n.botoes.filter((x) => x.acao !== "abrir")[i];
    if (b) void executar(b.acao, n.abrir, n.lembrete);
  });
  if (n.lembrete) {
    lembretesNaTela.get(n.lembrete.id)?.close();
    lembretesNaTela.set(n.lembrete.id, nota);
  }
  nota.show();
}

/** A pasta de um grupo do que ela fez. Daqui só vai o id da ação e o número do grupo. */
async function abrirPastaDaAcao(acao: string, grupo = 0): Promise<{ erro?: string }> {
  const c = await api<Caminho>(`/api/no-pc/mexer/acoes/${encodeURIComponent(acao)}/caminho?grupo=${grupo}`).catch(
    () => null,
  );
  if (!c) return { erro: "sumiu" };
  return (await shell.openPath(c.caminho)) ? { erro: "sumiu" } : {};
}

/** Desligar o PC inteiro, parar, desfazer e abrir, direto da bandeja e dos avisos. Se não der, abre a tela certa. */
async function doMexer(acao: string, abrir: string): Promise<void> {
  const [o, id = ""] = acao.split(":");
  const acoes = "/api/portao/acoes";
  try {
    if (o === "mexer-desligar") await api("/api/mexer/inteiro/desligar", { method: "POST" });
    else if (o === "mexer-parar") {
      if (mexendo) await api(`${acoes}/${encodeURIComponent(mexendo)}/parar`, { method: "POST" });
    } else if (o === "mexer-desfazer") await api(`${acoes}/${encodeURIComponent(id)}/desfazer`, { method: "POST" });
    else if (o === "mexer-pasta") {
      if ((await abrirPastaDaAcao(id)).erro) abrirJanela(abrir);
    } else if (o === "mexer-abrir") {
      const a = await api<{ abrir?: { pasta?: string; nome?: string } | null }>(
        `/api/mexer/acoes/${encodeURIComponent(id)}`,
      );
      if ((await noPc.abrir({ pasta: a.abrir?.pasta, nome: a.abrir?.nome })).erro) abrirJanela(abrir);
    }
  } catch {
    return abrirJanela(o === "mexer-desligar" || o === "mexer-parar" ? "#/conectores/mexer" : abrir);
  }
  void lerEstado();
}

// --- o que a bandeja, as notificações e as telas pedem --------------------------------------------------------

async function executar(acao: string, abrir = "#/", lembrete?: AlvoLembrete): Promise<void> {
  menuJanela?.hide();
  if (acao.startsWith("lembrete-")) return lembrete ? resolverLembrete(acao, lembrete) : abrirJanela(abrir);
  if (acao.startsWith("cofre-amanha:")) {
    const id = encodeURIComponent(acao.slice("cofre-amanha:".length));
    await api(`/api/cofre/itens/${id}/adiar`, { method: "POST" }).catch(() => abrirJanela(abrir));
    return;
  }
  if (acao.startsWith("mexer-")) return doMexer(acao, abrir);
  if (acao.startsWith("tentar:")) {
    for (const nome of acao.slice(7).split(",")) await sup.parte(nome, "tentar").catch(() => {});
    return void lerEstado();
  }
  switch (acao) {
    case "abrir":
      return abrirJanela(abrir);
    case "mexer":
      return abrirJanela("#/conectores/mexer");
    case "aprovacoes":
      return abrirJanela("#/aprovacoes");
    case "computador":
      return abrirJanela("#/computador");
    case "ajustes":
      return abrirJanela("#/computador/ajustes");
    case "novidades":
      return abrirJanela("#/computador");
    case "perguntar":
      return abrirPerguntar();
    case "ligar":
      await sup.garantir({ ligar: true });
      await sup.ligar("bandeja").catch(() => {});
      return void lerEstado();
    case "desligar":
      await sup.desligar("bandeja").catch(() => {});
      return void lerEstado();
    case "atualizar":
      return reiniciarParaAtualizar();
    case "depois":
    case "fechar":
    case "detalhes-telas": // o quadro aberto de "Ver detalhes" ainda espera desenho aprovado
      return;
    case "fechar-perguntar":
      return void perguntar?.hide();
    case "sair":
      return pedirParaSair();
  }
}

// --- janelas -----------------------------------------------------------------------------------------------

function preferencias(preload: string): Electron.WebPreferences {
  return {
    preload: join(__dirname, preload),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    spellcheck: false,
  };
}

function abrirJanela(hash = "#/", mesmoInstalando = false): void {
  if (!ajustes.instalada && !mesmoInstalando) {
    abrirInstalacao();
    return;
  }
  if (!janela) {
    janela = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 720,
      minHeight: 520,
      title: "Alice",
      icon: join(RECURSOS, "icones", "app.png"),
      show: false,
      backgroundColor: "#FBFAF7",
      webPreferences: preferencias("preload.js"),
    });
    janela.removeMenu();
    janela.webContents.setWindowOpenHandler(({ url }) => abrirSite(url));
    janela.webContents.on("will-navigate", (e, url) => {
      if (!url.startsWith(`${ORIGEM}/`) && !url.startsWith("file://")) e.preventDefault();
    });
    janela.on("close", (e) => {
      if (saindo || !ajustes.fecharDeixaLigada) return;
      e.preventDefault();
      janela?.hide();
      if (!ajustes.jaAvisouBandeja) {
        mudarAjustes({ jaAvisouBandeja: true });
        notificar(AINDA_NA_BANDEJA);
      }
    });
    janela.on("closed", () => {
      janela = null;
    });
    janela.once("ready-to-show", () => janela?.show());
  }
  carregarJanela(hash);
  janela.show();
  janela.focus();
}

function carregarJanela(hash: string): void {
  if (!janela) return;
  const desligada = !estado || estado.alice.estado === "desligada" || estado.alice.estado === "desligando";
  if (naoConfere) return void janela.loadFile(join(PAGINAS, "nao-confere.html"));
  if (desligada) return void janela.loadFile(join(PAGINAS, "desligada.html"));
  telasAbertas = telas.atual();
  if (!telasAbertas) return void janela.loadFile(join(PAGINAS, "nao-confere.html"), { hash: "sem-telas" });
  const atual = janela.webContents.getURL();
  if (atual.startsWith(`${ORIGEM}/`)) janela.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`);
  else void janela.loadURL(`${ORIGEM}/index.html${hash}`);
}

function abrirMenu(limites: Rectangle): void {
  if (!menuJanela) {
    menuJanela = new BrowserWindow({
      width: 320,
      height: 420,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      webPreferences: preferencias("preload-paginas.js"),
    });
    menuJanela.on("blur", () => menuJanela?.hide());
    menuJanela.on("closed", () => {
      menuJanela = null;
    });
    void menuJanela.loadFile(join(PAGINAS, "bandeja.html"));
  }
  const tela = screen.getDisplayNearestPoint({ x: limites.x, y: limites.y }).workArea;
  const [l, a] = menuJanela.getSize();
  const x = Math.min(Math.max(tela.x, Math.round(limites.x + limites.width / 2 - l / 2)), tela.x + tela.width - l);
  const embaixo = limites.y > tela.y + tela.height / 2;
  const y = embaixo ? limites.y - a : limites.y + limites.height;
  menuJanela.setPosition(x, Math.max(tela.y, y));
  menuJanela.webContents.send("menu", modeloMenu(contexto()));
  menuJanela.show();
  menuJanela.focus();
}

function abrirPerguntar(): void {
  if (perguntar?.isVisible()) return void perguntar.hide();
  if (!perguntar) {
    const t = screen.getPrimaryDisplay().workArea;
    perguntar = new BrowserWindow({
      width: 680,
      height: 150,
      x: Math.round(t.x + t.width / 2 - 340),
      y: Math.round(t.y + t.height * 0.28),
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      webPreferences: preferencias("preload-paginas.js"),
    });
    perguntar.on("blur", () => !caixaPresa && perguntar?.hide());
    perguntar.webContents.setWindowOpenHandler(({ url }) => abrirSite(url));
    perguntar.on("closed", () => {
      perguntar = null;
    });
    void perguntar.loadFile(join(PAGINAS, "perguntar.html"));
  }
  perguntar.webContents.send("perguntar:abrir", { ligada: estado?.alice.estado === "ligada" });
  perguntar.show();
  perguntar.focus();
}

function pedirParaSair(): void {
  if (ajustes.naoPerguntarAoSair) return void sairDeVez();
  if (!sairJanela) {
    sairJanela = new BrowserWindow({
      width: 460,
      height: 300,
      frame: false,
      transparent: true,
      resizable: false,
      alwaysOnTop: true,
      show: false,
      webPreferences: preferencias("preload-paginas.js"),
    });
    sairJanela.on("closed", () => {
      sairJanela = null;
    });
    void sairJanela.loadFile(join(PAGINAS, "sair.html"));
    sairJanela.once("ready-to-show", () => sairJanela?.show());
  } else sairJanela.show();
}

async function sairDeVez(): Promise<void> {
  saindo = true;
  await sup.sair().catch(() => {});
  app.quit();
}

// --- atualização --------------------------------------------------------------------------------------------

async function procurarTelas(): Promise<void> {
  try {
    const r = await telas.atualizar(`${servidor()}/telas/`);
    naoConfere = null;
    if (r.nova) janela?.webContents.send("alice:telas", r.manifesto.versao);
  } catch (e) {
    if (e instanceof NaoConfere) {
      naoConfere = e;
      if (janela?.isVisible()) carregarJanela("#/");
    }
  }
}

async function procurarApp(): Promise<void> {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = await import("electron-updater");
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.on("update-downloaded", (info) => {
      atualizacao = {
        pronta: true,
        versao: info.version,
        novidades: String(info.releaseNotes ?? "")
          .split("\n")
          .map((l) => l.replace(/^[-*]\s*/, "").trim())
          .filter(Boolean),
        // O electron-updater só entrega a versão depois de conferir a assinatura e o hash do arquivo.
        baixadaEm: new Date().toISOString(),
      };
      if (janela && !janela.isDestroyed()) janela.webContents.send("alice:atualizacao", atualizacao);
      notificar(ATUALIZACAO);
      atualizarBandeja();
    });
    await autoUpdater.checkForUpdates();
  } catch {}
}

async function reiniciarParaAtualizar(): Promise<void> {
  const { autoUpdater } = await import("electron-updater");
  saindo = true;
  autoUpdater.quitAndInstall(false, true);
}

/** "Reinicia de madrugada se você não estiver usando": entre 2h e 5h, com o PC parado há 15 minutos. */
function talvezReiniciarDeMadrugada(): void {
  const h = new Date().getHours();
  if (atualizacao.pronta && ajustes.atualizarSozinha && h >= 2 && h < 5 && powerMonitor.getSystemIdleTime() > 15 * 60)
    void reiniciarParaAtualizar();
}

// --- ajustes ------------------------------------------------------------------------------------------------

function mudarAjustes(parcial: Partial<Ajustes>): Ajustes {
  const antes = ajustes;
  ajustes = validar({ ...ajustes, ...parcial });
  gravarAjustes(ARQ_AJUSTES, ajustes);
  if (antes.atalho !== ajustes.atalho || antes.atalhoLigado !== ajustes.atalhoLigado) registrarAtalho(antes.atalho);
  if (antes.abrirComSistema !== ajustes.abrirComSistema || antes.comecarNaBandeja !== ajustes.comecarNaBandeja)
    abrirComOSistema();
  atualizarBandeja();
  return ajustes;
}

function registrarAtalho(anterior?: string): void {
  if (anterior) globalShortcut.unregister(anterior);
  else globalShortcut.unregister(ajustes.atalho);
  if (!ajustes.atalhoLigado || !ajustes.instalada) return;
  try {
    globalShortcut.register(ajustes.atalho, abrirPerguntar);
  } catch {}
}

// --- primeira instalação -------------------------------------------------------------------------------------

const PASTA_INSTALADOR = app.isPackaged
  ? join(process.resourcesPath, "instalar")
  : join(__dirname, "..", "..", "instalar");
let instalacao: Instalacao | null = null;
/** O núcleo publicado e a atualização dele (Ajustes > Modo avançado > Versões do núcleo e das peças). */
const nucleo = new Nucleo({
  base: BASE,
  pastaInstalador: PASTA_INSTALADOR,
  sup,
  ajustes: () => ajustes,
  avisar: (e) => {
    if (janela && !janela.isDestroyed()) janela.webContents.send("alice:nucleo", e);
  },
});
let janelaInstalar: BrowserWindow | null = null;
let acompanhar: NodeJS.Timeout | null = null;

function abrirInstalacao(): void {
  if (janelaInstalar) return void janelaInstalar.show();
  instalacao ??= new Instalacao(
    BASE,
    PASTA_INSTALADOR,
    (e) => janelaInstalar?.webContents.send("alice:instalacao", e),
    sup,
  );
  void instalacao.verSeLigada();
  void nomeSugerido().then((n) => instalacao?.sugerirNome(n));
  janelaInstalar = new BrowserWindow({
    width: 960,
    height: 760,
    minWidth: 760,
    minHeight: 600,
    title: "Alice: primeira instalação",
    icon: join(RECURSOS, "icones", "app.png"),
    backgroundColor: "#F4F4FA",
    webPreferences: preferencias("preload.js"),
  });
  janelaInstalar.removeMenu();
  janelaInstalar.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  janelaInstalar.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(`${ORIGEM}/`)) e.preventDefault();
  });
  janelaInstalar.on("closed", () => {
    janelaInstalar = null;
    if (acompanhar) clearInterval(acompanhar);
    acompanhar = null;
    instalacao?.cancelarLogin();
  });
  acompanhar = setInterval(() => void instalacao?.acompanhar(), 1500);
  telasAbertas = telas.atual();
  if (!telasAbertas) return void janelaInstalar.loadFile(join(PAGINAS, "nao-confere.html"), { hash: "sem-telas" });
  void janelaInstalar.loadURL(`${ORIGEM}/index.html#/instalar`);
}

/** "Já uso a Alice pelo terminal" quando ela não está em ~/.alice: escolher a pasta e abrir o app de novo nela. */
async function escolherPastaExistente(): Promise<void> {
  const dono = janelaInstalar ?? undefined;
  const r = dono
    ? await dialog.showOpenDialog(dono, {
        title: "Onde a Alice foi instalada?",
        properties: ["openDirectory", "showHiddenFiles"],
      })
    : await dialog.showOpenDialog({
        title: "Onde a Alice foi instalada?",
        properties: ["openDirectory", "showHiddenFiles"],
      });
  const pasta = r.filePaths[0];
  if (r.canceled || !pasta) return;
  if (!existsSync(comandoAlice(pasta))) {
    const msg = {
      type: "info" as const,
      message: "Esta pasta não tem uma Alice.",
      detail: "Escolha a pasta em que ela foi instalada pelo terminal: a que tem a pasta nucleo dentro.",
    };
    await (dono ? dialog.showMessageBox(dono, msg) : dialog.showMessageBox(msg));
    return;
  }
  gravarPastaEscolhida(ARQ_PASTA, pasta);
  app.relaunch();
  app.exit(0);
}

/** Abrir a Alice (passo Pronto): grava as escolhas, fecha a instalação e abre a janela de sempre. */
function concluirInstalacao(escolhas: { abrirComSistema: boolean; atalhoLigado: boolean }): void {
  mudarAjustes({
    abrirComSistema: !!escolhas.abrirComSistema,
    atalhoLigado: !!escolhas.atalhoLigado,
    instalada: true,
  });
  abrirComOSistema();
  registrarAtalho();
  janelaInstalar?.close();
  void lerEstado().then(() => abrirJanela());
}

function abrirComOSistema(): void {
  if (process.platform === "linux") {
    if (!app.isPackaged) return; // rodando do código: não grava o electron de desenvolvimento no autostart
    try {
      abrirComOLinux(ajustes.abrirComSistema, executavel(process.env, process.execPath));
    } catch {}
    return;
  }
  app.setLoginItemSettings({ openAtLogin: ajustes.abrirComSistema, args: ["--ao-entrar"] });
}

// --- comandos da parte web (lista fechada) ------------------------------------------------------------------

function deTelaConferida(e: Electron.IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url ?? "";
  return url.startsWith(`${ORIGEM}/`) || url.startsWith("file://");
}

function comandos(): void {
  const canal = <A extends unknown[], R>(nome: string, f: (...a: A) => R | Promise<R>) =>
    ipcMain.handle(nome, async (e, ...a) => {
      if (!deTelaConferida(e)) throw new Error("pedido de fora das telas da Alice");
      return f(...(a as A));
    });
  canal("app:info", () => ({
    versao: app.getVersion(),
    sistema: process.platform,
    nomeDoSistema: nomeDoSistema(),
    telas: telasAbertas ? { versao: telasAbertas.manifesto.versao, conferidasEm: telasAbertas.conferidasEm } : null,
    atualizacao,
    atalho: teclasDoAtalho(ajustes.atalho),
    pasta: BASE,
  }));
  canal("app:estado", () => sup.estado());
  // A conta deste PC no servidor da Alice (instalação, passo 3, e Ajustes > Sua conta).
  // Modo avançado: Cliente OAuth próprio. O arquivo é escolhido aqui e só o texto vai para o núcleo.
  canal("app:clienteOauth", () => sup.clienteOauth());
  canal("app:importarClienteOauth", async () => {
    const dono = BrowserWindow.getFocusedWindow() ?? janela ?? undefined;
    const opcoes: Electron.OpenDialogOptions = {
      title: "O arquivo JSON do cliente OAuth",
      properties: ["openFile"],
      filters: [{ name: "JSON", extensions: ["json"] }],
    };
    const r = dono ? await dialog.showOpenDialog(dono, opcoes) : await dialog.showOpenDialog(opcoes);
    const arq = r.filePaths[0];
    if (r.canceled || !arq) return null;
    if (statSync(arq).size > 64 * 1024) return { erro: "arquivo" };
    return sup.importarClienteOauth(readFileSync(arq, "utf8"));
  });
  canal("app:voltarClienteOauth", () => sup.voltarClienteOauth());
  // O que eu entendi: a exportação de outro assistente. Só o caminho volta; o núcleo, neste PC, lê o arquivo.
  canal("app:escolherExportacao", async () => {
    const dono = BrowserWindow.getFocusedWindow() ?? janela ?? undefined;
    const opcoes: Electron.OpenDialogOptions = {
      title: "A exportação do ChatGPT, do Claude ou de outro assistente",
      properties: ["openFile"],
      filters: [{ name: "Exportação (.zip ou .json)", extensions: ["zip", "json"] }],
    };
    const r = dono ? await dialog.showOpenDialog(dono, opcoes) : await dialog.showOpenDialog(opcoes);
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
  // Modo avançado: Reconstruir o grafo. A estimativa demora alguns segundos (abre o banco e conta o log).
  canal("app:reconstrucao", () => sup.reconstrucao());
  canal("app:estimativaGrafo", (deNovo?: boolean) => sup.estimativaGrafo(deNovo === true));
  canal("app:reconstruir", (acao: unknown) => {
    if (acao !== "comecar" && acao !== "continuar" && acao !== "parar") throw new Error("ação desconhecida");
    return sup.reconstruir(acao);
  });
  canal("app:nucleo", () => nucleo.estado());
  canal("app:nucleoProcurar", () => nucleo.procurar());
  canal("app:nucleoAtualizar", () => {
    void nucleo.atualizar();
    return nucleo.estado();
  });
  canal("app:nucleoFicar", () => {
    const v = nucleo.ficarEm();
    if (v) mudarAjustes({ nucleoFicarEm: v });
    return nucleo.estado();
  });
  // A chave de Versões do núcleo e das peças: a mesma escolha no núcleo e em todas as peças.
  canal("app:versoesSozinha", async (sim: unknown) => {
    const ligada = sim === true;
    mudarAjustes({ nucleoSozinho: ligada });
    return { nucleoSozinho: ligada, ...(await sup.pecasSozinha(ligada)) };
  });
  canal("app:voce", () => sup.voce());
  canal("app:mudarVoce", (nome: string) => sup.mudarVoce(String(nome ?? "").slice(0, 60)));
  canal("conta:dados", (atualizar: boolean) => sup.conta(!!atualizar));
  canal("conta:google", async (maquina?: string) => {
    const d = await sup.contaGoogle(typeof maquina === "string" ? maquina.slice(0, 80) : undefined);
    if (!("erro" in d)) abrirPaginaDaConta(d);
    return d;
  });
  canal("conta:abrirGoogle", async () => {
    const d = await sup.conta();
    if (!("erro" in d)) abrirPaginaDaConta(d);
  });
  canal("conta:email", (email: string, maquina?: string) =>
    sup.contaEmail(String(email ?? "").slice(0, 254), typeof maquina === "string" ? maquina.slice(0, 80) : undefined),
  );
  canal("conta:reenviar", () => sup.contaReenviar());
  canal("conta:codigo", (codigo: string) => sup.contaCodigo(String(codigo ?? "").slice(0, 12)));
  canal("conta:cancelar", () => sup.contaCancelar());
  canal("conta:sair", async () => {
    const d = await sup.contaSair();
    mudarAjustes({ contaSituacao: "" });
    return d;
  });
  canal("conta:tentar", () => sup.contaTentar());
  canal("conta:pedidos", () => sup.pedidos());
  canal("conta:responder", (id: string, acao: string, mensagem: string) => {
    if (!["aprovar", "recusar", "tirar"].includes(acao)) throw new Error("ação desconhecida");
    return sup.responderPedido(
      String(id),
      acao as "aprovar" | "recusar" | "tirar",
      String(mensagem ?? "").slice(0, 300),
    );
  });
  // A primeira instalação (só a janela da instalação usa).
  const inst = () => {
    if (!instalacao) throw new Error("a instalação não está aberta");
    return instalacao;
  };
  canal("inst:estado", () => inst().estado);
  canal("inst:comecar", (nome: string, modo: "nova" | "existente" | "do-zero") => {
    if (!["nova", "existente", "do-zero"].includes(modo)) throw new Error("modo desconhecido");
    const limpo = String(nome ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    if (!limpo) throw new Error("falta o nome");
    void inst().comecar(limpo, modo);
  });
  canal("inst:tentarBase", () => void inst().seguir());
  canal("inst:medir", () => void inst().medir());
  canal("inst:instalarClaude", () => void inst().instalarClaude());
  canal("inst:escolher", (busca: string, modelos: string | undefined, grafo: boolean) => {
    if (!["pc", "voyage", "palavras"].includes(busca)) throw new Error("jeito desconhecido");
    const m = modelos === "padrao" ? "padrao" : modelos === "lite" ? "lite" : undefined;
    return inst().escolher(busca as "pc" | "voyage" | "palavras", m, !!grafo);
  });
  canal(
    "inst:entrarClaude",
    () =>
      void inst().entrarNoClaude((url) => {
        if (/^https:\/\/(claude\.ai|console\.anthropic\.com)\//.test(url)) void shell.openExternal(url);
      }),
  );
  canal("inst:abrirLogin", () => {
    const url = inst().estado.login.url;
    if (url && /^https:\/\/(claude\.ai|console\.anthropic\.com)\//.test(url)) void shell.openExternal(url);
  });
  canal("inst:codigoClaude", (codigo: string) => inst().enviarCodigo(String(codigo ?? "")));
  canal("inst:cancelarLogin", () => inst().cancelarLogin());
  canal("inst:testarModelo", () => void inst().testarModelo());
  canal("inst:ligar", () => inst().ligarAlice());
  canal("inst:escolherPasta", () => escolherPastaExistente());
  canal("inst:verRegistros", (parte: string) => {
    if (!/^[a-z0-9_-]{1,40}$/.test(String(parte))) throw new Error("parte desconhecida");
    abrirJanela(`#/computador/registros/${parte}`, true);
  });
  canal("inst:concluir", (e: { abrirComSistema: boolean; atalhoLigado: boolean }) => concluirInstalacao(e ?? {}));
  canal("app:ligar", async () => {
    await sup.garantir({ ligar: true });
    const r = await sup.ligar("app");
    await lerEstado(); // a página "Alice desligada" abre as telas logo depois: que ela já veja ligando
    return r;
  });
  canal("app:desligar", () => sup.desligar("app"));
  canal("app:reiniciar", () => sup.reiniciar("app"));
  canal("app:parte", (nome: string, acao: "reiniciar" | "desligar" | "tentar") => {
    if (!["reiniciar", "desligar", "tentar"].includes(acao)) throw new Error("ação desconhecida");
    return sup.parte(String(nome), acao);
  });
  canal("app:registros", (q: { parte?: string; soProblemas?: boolean; linhas?: number; paraCopiar?: boolean }) =>
    sup.registros(q ?? {}),
  );
  canal("app:sobre", () => sup.sobre());
  canal("app:pecas", () => sup.pecas());
  canal("app:peca", (id: string, acao: AcaoPeca) => {
    if (!["atualizar", "voltar", "desinstalar", "ficar", "peca_da_alice"].includes(acao))
      throw new Error("ação desconhecida");
    return sup.peca(String(id), acao);
  });
  canal("app:memoria", () => sup.memoria());
  canal("app:memoriaGrafo", (p: Record<string, unknown>) => {
    const ok = ["ligado", "provedor", "limite_mes", "limite_dia"];
    const limpo = Object.fromEntries(Object.entries(p ?? {}).filter(([k]) => ok.includes(k)));
    return sup.memoriaGrafo(limpo);
  });
  canal("app:memoriaBusca", (jeito: string, modelos?: string, aceito?: boolean) => {
    if (!["pc", "voyage", "palavras"].includes(jeito)) throw new Error("jeito desconhecido");
    return sup.memoriaBusca(jeito, modelos === "padrao" ? "padrao" : "lite", aceito === true);
  });
  canal("app:memoriaChave", (qual: string, valor: string, guardar: boolean) => {
    if (!["gemini", "deepseek", "openai", "voyage"].includes(qual)) throw new Error("chave desconhecida");
    return sup.memoriaChave(qual, String(valor ?? ""), guardar === true);
  });
  // O banco do grafo que já existe: só o que a janela precisa, e a senha vai direto para o núcleo (cofre).
  const pedidoBanco = (p: Record<string, unknown>) => ({
    endereco: String(p?.endereco ?? "").slice(0, 300),
    usuario: String(p?.usuario ?? "").slice(0, 200),
    senha: String(p?.senha ?? "").slice(0, 500),
    docker: p?.docker === true,
    abrir_docker: p?.abrir_docker === true,
  });
  canal("app:testarBanco", (p: Record<string, unknown>) => sup.testarBanco(pedidoBanco(p)));
  canal("app:usarBanco", (p: Record<string, unknown>) => sup.usarBanco(pedidoBanco(p)));
  canal("app:voltarParaPecaDoGrafo", () => sup.voltarParaPecaDoGrafo());
  canal("app:abrirDocker", () => sup.abrirDocker());
  // "Instalar de novo" (Docker Desktop desinstalado): o endereço fica aqui, fora das telas assinadas.
  canal("app:baixarDocker", () => void shell.openExternal("https://www.docker.com/products/docker-desktop/"));
  canal("app:memoriaMedir", (testar: boolean) => sup.memoriaMedir(testar === true));
  canal("app:instalarPeca", (id: string) => {
    if (!/^[a-z0-9_-]+$/.test(String(id))) throw new Error("peça desconhecida");
    return sup.instalarPeca(String(id));
  });
  canal("app:config", () => sup.config());
  canal("app:conferirConfig", (t: string) => sup.conferirConfig(String(t)));
  canal("app:salvarConfig", (t: string) => sup.salvarConfig(String(t)));
  canal("app:ajustes", () => ajustes);
  canal("app:mudarAjustes", (p: Partial<Ajustes>) => mudarAjustes(p ?? {}));
  canal("app:copiar", (t: string) => clipboard.writeText(String(t)));
  canal("app:abrirPasta", async (qual: "alice" | "registros" | "arquivos") =>
    shell.openPath(
      qual === "registros"
        ? arquivos(BASE).logs
        : qual === "arquivos"
          ? (await api<{ caminho: string }>("/api/no-pc/arquivos/pasta")).caminho
          : BASE,
    ),
  );
  // Arquivos na conversa: o caminho nunca vem das telas, só o id (ver ./arquivos.ts).
  canal("app:arquivoAbrir", (alvo: unknown) => noPc.abrir(alvo));
  canal("app:arquivoSalvar", (alvo: unknown) => noPc.salvar(alvo));
  canal("app:arquivoMostrar", (alvo: unknown) => noPc.mostrar(alvo));
  canal("app:arquivoCopiar", (alvo: unknown) => copiarImagem(alvo));
  canal("app:conteudoSalvar", (c: unknown) => noPc.salvarConteudo(c));
  canal("app:conteudoCopiarImagem", (png: unknown) => copiarFoto(png));
  canal("app:mostrarSalvo", (caminho: unknown) => noPc.mostrarSalvo(caminho));
  canal("app:escolherPasta", async () => (await escolherPastas(false))[0] ?? null);
  canal("app:escolherPastas", () => escolherPastas(true));
  canal("app:verOEspaco", () => verOEspaco());
  canal("app:abrirDoMexer", (acao: unknown, grupo: unknown) => abrirPastaDaAcao(String(acao), Number(grupo) || 0));
  canal("app:abrirPastaLiberada", async (id: unknown) => {
    const c = await api<Caminho>(`/api/no-pc/pastas/${encodeURIComponent(String(id))}/caminho`).catch(() => null);
    if (!c) return { erro: "sumiu" };
    return (await shell.openPath(c.caminho)) ? { erro: "sumiu" } : {};
  });
  canal("app:abrirPrivacidade", () => {
    if (process.platform === "darwin")
      void shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders");
  });
  canal("app:arquivoPendente", () => {
    const id = arquivoParaAbrir;
    arquivoParaAbrir = null;
    return id;
  });
  canal("app:abrirTerminal", () => abrirTerminal());
  canal("app:procurarAtualizacao", async () => {
    await Promise.all([procurarApp(), procurarTelas()]);
    return atualizacao;
  });
  canal("app:reiniciarParaAtualizar", () => reiniciarParaAtualizar());
  canal("app:naoConfere", () =>
    naoConfere
      ? {
          motivo: naoConfere.message,
          arquivo: naoConfere.arquivo,
          esperado: naoConfere.esperado,
          recebido: naoConfere.recebido,
          versao: naoConfere.versao,
          commit: naoConfere.commit,
          aberta: telasAbertas
            ? { versao: telasAbertas.manifesto.versao, conferidasEm: telasAbertas.conferidasEm }
            : null,
        }
      : null,
  );
  canal("app:continuarConferida", () => {
    naoConfere = null;
    carregarJanela("#/");
  });
  // Páginas do próprio app (bandeja, perguntar, sair, desligada)
  canal("pagina:acao", (acao: string) => executar(String(acao)));
  canal("pagina:sair", (desligar: boolean, naoPerguntar: boolean) => {
    if (naoPerguntar) mudarAjustes({ naoPerguntarAoSair: true });
    sairJanela?.close();
    if (desligar) return sairDeVez();
    janela?.hide();
  });
  canal("pagina:tamanho", (altura: number) => {
    const w = BrowserWindow.getFocusedWindow();
    if (w && w !== janela) w.setSize(w.getSize()[0], Math.min(Math.round(Number(altura)), 900));
  });
  // Sem nenhuma versão conferida: baixar de novo agora; se ainda não conferir, a próxima tentativa sozinha.
  canal("pagina:baixarTelas", async () => {
    await procurarTelas();
    if (telas.atual()) {
      naoConfere = null;
      carregarJanela("#/");
      return { ok: true };
    }
    return { ok: false, proxima: new Date(Date.now() + 3600_000).toISOString() };
  });
  canal("pagina:copiar", (t: string) => clipboard.writeText(String(t)));
  canal("pagina:perguntar", (texto: string, anexos?: AnexosDaCaixa) => perguntarAgora(String(texto), anexos));
  canal("pagina:arquivos", async (metodo: string, caminho: string, corpo?: unknown) => {
    if (!daCaixa(metodo, caminho)) throw new Error("pedido desconhecido");
    const r = await fetch(urlApi() + caminho, {
      method: metodo,
      headers: { Authorization: `Bearer ${tokenApi()}`, "Content-Type": "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(60_000),
    });
    return { status: r.status, corpo: r.status === 204 ? null : await r.json().catch(() => null) };
  });
  canal("pagina:prender", (sim: boolean) => {
    caixaPresa = sim === true;
  });
  canal("pagina:salvarArquivo", async (id: string) => {
    caixaPresa = true;
    try {
      return await noPc.salvar({ id: String(id) });
    } finally {
      caixaPresa = false;
      perguntar?.focus();
    }
  });
  canal("pagina:abrirArquivo", (conversa: string, id: string) => {
    perguntar?.hide();
    arquivoParaAbrir = String(id);
    const aberta = janela && !janela.webContents.isLoading();
    abrirJanela(`#/c/${encodeURIComponent(String(conversa))}`);
    if (aberta && janela) {
      janela.webContents.send("alice:abrirArquivo", arquivoParaAbrir);
      arquivoParaAbrir = null;
    }
  });
  // O cartão da caixa do atalho: criar, recusar, desfazer, e a leitura do "quando" enquanto ele digita.
  canal("pagina:cartao", (id: string, acao: string, corpo: unknown) => {
    if (!["aceitar", "recusar", "desfazer"].includes(acao)) throw new Error("ação desconhecida");
    return api(`/api/lembretes/cartoes/${encodeURIComponent(String(id))}/${acao}`, {
      method: "POST",
      body: JSON.stringify(corpo ?? {}),
    });
  });
  canal("pagina:entender", async (quando: string) => {
    const r = await fetch(`${urlApi()}/api/lembretes/entender?quando=${encodeURIComponent(String(quando))}`, {
      headers: { Authorization: `Bearer ${tokenApi()}` },
      signal: AbortSignal.timeout(10_000),
    });
    const d = (await r.json()) as { texto?: string; erro?: string };
    return r.ok ? { texto: d.texto ?? null, erro: null } : { texto: null, erro: d.erro ?? null };
  });
  canal("pagina:frentes", async () => (await api<{ frentes: unknown[] }>("/api/frentes")).frentes);
  canal("pagina:avisos", (id: string) => {
    perguntar?.hide();
    abrirJanela(id ? `#/avisos/${encodeURIComponent(String(id))}` : "#/avisos");
  });
  canal("pagina:continuarNaJanela", (id: string) => {
    perguntar?.hide();
    abrirJanela(`#/c/${encodeURIComponent(String(id))}`);
  });
  canal("pagina:ligarEPerguntar", async () => {
    await sup.garantir({ ligar: true });
    await sup.ligar("perguntar").catch(() => {});
  });
}

/** A pergunta da caixa do atalho vira uma conversa nova; as etapas e a resposta vão chegando para a caixa. */
type AnexosDaCaixa = { conversa: string; arquivos: string[]; pastas: string[] };
async function perguntarAgora(texto: string, anexos?: AnexosDaCaixa): Promise<string> {
  const conversa = anexos
    ? { id: String(anexos.conversa) }
    : await api<{ id: string }>("/api/conversas", { method: "POST" });
  const r = await fetch(`${urlApi()}/api/conversas/${encodeURIComponent(conversa.id)}/mensagens`, {
    method: "POST",
    headers: { Authorization: `Bearer ${tokenApi()}`, "Content-Type": "application/json" },
    body: JSON.stringify(anexos ? { texto, arquivos: anexos.arquivos, pastas: anexos.pastas } : { texto }),
  });
  if (!r.ok || !r.body) throw new Error("Não consegui enviar.");
  const leitor = r.body.getReader();
  const dec = new TextDecoder();
  let resto = "";
  for (;;) {
    const { value, done } = await leitor.read();
    if (done) break;
    resto += dec.decode(value, { stream: true });
    let i = resto.indexOf("\n\n");
    while (i >= 0) {
      const bloco = resto.slice(0, i);
      resto = resto.slice(i + 2);
      const evento = /^event: (.*)$/m.exec(bloco)?.[1];
      const dados = bloco
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => l.slice(6))
        .join("\n");
      if (evento) perguntar?.webContents.send("perguntar:evento", { evento, dados: dados ? JSON.parse(dados) : {} });
      i = resto.indexOf("\n\n");
    }
  }
  return conversa.id;
}

function abrirTerminal(): void {
  const bin = join(BASE, "nucleo", process.platform === "win32" ? "Scripts" : "bin");
  if (process.platform === "win32") {
    execFile("cmd.exe", ["/c", "start", "cmd.exe", "/k", `cd /d "${BASE}" && set "PATH=${bin};%PATH%"`]);
  } else if (process.platform === "darwin") {
    execFile("open", ["-a", "Terminal", BASE]);
  } else {
    execFile("x-terminal-emulator", ["--working-directory", BASE], () => {});
  }
}

// --- começo -------------------------------------------------------------------------------------------------

function servirTelas(): void {
  protocol.handle(ESQUEMA, async (pedido) => {
    const u = new URL(pedido.url);
    if (u.host === "acao") return new Response("", { status: 204 });
    if (u.host !== "app") return new Response("não existe", { status: 404 });
    if (u.pathname.startsWith("/api/"))
      return repassarApi(pedido, urlApi(), tokenApi(), (x, i) => net.fetch(String(x), i));
    if (!telasAbertas) return new Response("sem telas conferidas", { status: 503 });
    const arq = arquivoDasTelas(telasAbertas.pasta, new Set(Object.keys(telasAbertas.manifesto.arquivos)), u.pathname);
    return arq ? respostaArquivo(arq) : new Response("não existe", { status: 404 });
  });
}

/** alice://acao/<ação>?abrir=... chega dos botões das notificações do Windows, por uma segunda instância. */
function deUrl(argv: string[]): void {
  const url = argv.find((a) => a.startsWith(`${ESQUEMA}://acao/`));
  if (!url) return;
  const u = new URL(url);
  const acao = decodeURIComponent(u.pathname.replace(/^\//, ""));
  const abrir = u.searchParams.get("abrir") ?? "#/";
  if (/^[\w:-]+$/.test(acao) && abrir.startsWith("#/")) void executar(acao, abrir, alvoDaUrl(u));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    if (argv.some((a) => a.startsWith(`${ESQUEMA}://acao/`))) deUrl(argv);
    else abrirJanela();
  });
  app.on("window-all-closed", () => {}); // a Alice fica na bandeja
  app.whenReady().then(async () => {
    app.setAppUserModelId("com.alice.pc");
    if (process.platform === "win32") app.setAsDefaultProtocolClient(ESQUEMA);
    mkdirSync(join(app.getPath("userData"), "telas"), { recursive: true });
    servirTelas();
    comandos();
    tray = new Tray(icone());
    nativeTheme.on("updated", () => atualizarBandeja());
    if (process.platform === "linux") tray.setContextMenu(menuDoSistema());
    else {
      tray.on("click", () =>
        process.platform === "darwin"
          ? abrirMenu(tray?.getBounds() ?? (screen.getCursorScreenPoint() as never))
          : abrirJanela(),
      );
      tray.on("right-click", () => abrirMenu(tray?.getBounds() as Rectangle));
    }
    registrarAtalho();
    abrirComOSistema();
    if (!ajustes.instalada) abrirInstalacao();
    else {
      await sup.garantir({ ligar: true });
      await lerEstado();
      if (!(process.argv.includes("--ao-entrar") && ajustes.comecarNaBandeja)) abrirJanela();
    }
    deUrl(process.argv);
    setInterval(() => void lerEstado(), 2_000);
    setInterval(() => void lerConta(), 60_000);
    setInterval(() => {
      if (estado?.alice.estado === "ligando") {
        quadroOnda++;
        tray?.setImage(icone());
      }
    }, 200);
    setInterval(() => void procurarTelas(), 6 * 3600_000);
    setInterval(() => {
      if (!telas.atual()) void procurarTelas(); // sem nenhuma versão conferida, tenta a cada hora
    }, 3600_000);
    setInterval(() => void procurarApp(), 6 * 3600_000);
    setInterval(talvezReiniciarDeMadrugada, 10 * 60_000);
    setInterval(() => void nucleo.procurar(), 6 * 3600_000);
    setInterval(() => void nucleo.talvezSozinho(new Date(), powerMonitor.getSystemIdleTime()), 10 * 60_000);
    void nucleo.procurar();
    void procurarTelas();
    void procurarApp();
  });
  app.on("will-quit", () => globalShortcut.unregisterAll());
}
