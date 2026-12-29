// O script do site público (site/arquivos/baixar.js) sobre as páginas de verdade: qual quadro cada sistema vê, o que
// acontece no clique e o "Mandar o link para mim" do celular. O que o relay preenche tem teste em
// tests/test_relay_downloads.py.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

type Quadro = { quadro: string | null; sem?: string };
type Site = { reconhecer(nav: unknown): Promise<Quadro>; iniciar(nav: unknown): Promise<void> };
const SITE = resolve(__dirname, "../../../site");

const CHROME = (so: string) =>
  `Mozilla/5.0 (${so}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36`;
const WINDOWS = CHROME("Windows NT 10.0; Win64; x64");
const MAC = CHROME("Macintosh; Intel Mac OS X 10_15_7");
const LINUX = CHROME("X11; Linux x86_64");
const SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";
const FIREFOX = (so: string) => `Mozilla/5.0 (${so}; rv:150.0) Gecko/20100101 Firefox/150.0`;

const nav = (userAgent: string, architecture?: string, mais: object = {}) => ({
  userAgent,
  platform: "",
  maxTouchPoints: 0,
  userAgentData:
    architecture === undefined ? undefined : { mobile: false, getHighEntropyValues: async () => ({ architecture }) },
  ...mais,
});

let site: Site;
let baixados: string[];

function abrir(arquivo: string, endereco: string) {
  const html = readFileSync(resolve(SITE, arquivo), "utf8")
    .replace(/<!--\[(nenhum|sem-[a-z]+)\]-->.*?<!--\[\/\1\]-->/gs, "")
    .replace(/\{\{([a-z]+)\.arquivo\}\}/g, "Alice-$1")
    .replace(/<link [^>]*>|<script.*?<\/script>/g, "");
  document.documentElement.className = "";
  document.body.innerHTML = /<body>(.*)<\/body>/s.exec(html)?.[1] ?? "";
  history.replaceState(null, "", endereco);
}

const painel = () => document.getElementById("painel") as HTMLElement;
const texto = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const outro = () => document.getElementById("outro-computador") as HTMLElement;

beforeAll(async () => {
  document.body.innerHTML = "";
  // O arquivo fica fora do cliente/, onde o Vite não lê: entra pelo conteúdo, sem mudar nada nele.
  const caminho = `data:text/javascript,${encodeURIComponent(readFileSync(resolve(SITE, "arquivos/baixar.js"), "utf8"))}`;
  site = await import(/* @vite-ignore */ caminho);
  // O jsdom não baixa nada: anota o que seria baixado e não navega.
  document.addEventListener("click", (e) => {
    const link = (e.target as Element).closest("a[download]");
    if (!link) return;
    e.preventDefault();
    baixados.push(link.getAttribute("href") ?? "");
  });
});
beforeEach(() => {
  baixados = [];
  window.scrollTo = vi.fn() as never;
});
afterEach(() => vi.unstubAllGlobals());

test.each<[string, object, Quadro]>([
  ["Windows no Chrome", nav(WINDOWS, "x86"), { quadro: "windows" }],
  ["Windows no Firefox", nav(FIREFOX("Windows NT 10.0; Win64; x64")), { quadro: "windows" }],
  ["Windows com Snapdragon", nav(WINDOWS, "arm"), { quadro: "sem", sem: "windows" }],
  ["Mac com chip Apple no Chrome", nav(MAC, "arm"), { quadro: "mac" }],
  ["Mac Intel no Chrome", nav(MAC, "x86"), { quadro: "sem", sem: "mac" }],
  ["Mac no Safari, que não diz o chip", nav(SAFARI), { quadro: "mac-sem-chip" }],
  ["Mac num navegador que diz vazio", nav(MAC, ""), { quadro: "mac-sem-chip" }],
  ["iPad, que se apresenta como Mac", nav(SAFARI, undefined, { maxTouchPoints: 5 }), { quadro: "celular" }],
  ["Linux", nav(LINUX, "x86"), { quadro: "linux" }],
  ["Linux ARM no Chrome", nav(LINUX, "arm"), { quadro: "sem", sem: "linux" }],
  ["Linux ARM no Firefox", nav(FIREFOX("X11; Linux aarch64")), { quadro: "sem", sem: "linux" }],
  ["Chromebook", nav(CHROME("X11; CrOS x86_64 14541.0.0"), "x86"), { quadro: "sem", sem: "chromebook" }],
  ["iPhone", nav(IPHONE), { quadro: "celular" }],
  ["Android", nav(ANDROID, "arm"), { quadro: "celular" }],
  ["FreeBSD", nav(FIREFOX("X11; FreeBSD amd64")), { quadro: null }],
  ["sem nada", {}, { quadro: null }],
  [
    "navegador que recusa dizer o processador",
    nav(MAC, undefined, { userAgentData: { getHighEntropyValues: () => Promise.reject(new Error("não")) } }),
    { quadro: "mac-sem-chip" },
  ],
])("reconhece %s", async (_, n, esperado) => {
  expect(await site.reconhecer(n)).toEqual(esperado);
});

describe("página inicial", () => {
  const caixa = () => document.getElementById("baixar-aqui") as HTMLElement;

  test("mostra o botão do sistema, que leva à /baixar já baixando", async () => {
    for (const [n, rotulo, destino] of [
      [nav(WINDOWS, "x86"), "Baixar para Windows", "/baixar#baixar-windows"],
      [nav(MAC, "arm"), "Baixar para Mac", "/baixar#baixar-mac"],
      [nav(SAFARI), "Baixar para Mac com chip Apple", "/baixar#baixar-mac"],
      [nav(LINUX, "x86"), "Baixar para Linux", "/baixar#baixar-linux"],
    ] as const) {
      abrir("index.html", "/");
      await site.iniciar(n);
      const botao = caixa().querySelector("a");
      expect(texto(botao)).toBe(rotulo);
      expect(botao?.getAttribute("href")).toBe(destino);
    }
  });

  test.each([
    [nav(MAC, "x86"), "Ainda não há instalador para Mac com processador Intel."],
    [nav(WINDOWS, "arm"), "Ainda não há instalador para Windows com processador ARM."],
    [nav(LINUX, "arm"), "Ainda não há instalador para Linux com processador ARM."],
    [nav(CHROME("X11; CrOS x86_64 14541.0.0"), "x86"), "Ainda não há instalador para Chromebook."],
  ])("diz quando o computador não tem instalador", async (n, frase) => {
    abrir("index.html", "/");
    await site.iniciar(n);
    expect(texto(caixa().querySelector("[data-frase]"))).toBe(frase);
  });

  test("sem reconhecer o sistema, fica como chegou", async () => {
    abrir("index.html", "/");
    const antes = caixa().innerHTML;
    await site.iniciar({});
    expect(caixa().innerHTML).toBe(antes);
    expect(texto(caixa().querySelector("a"))).toBe("Baixar a Alice");
  });
});

describe("/baixar", () => {
  test("no Windows, o botão baixa e a página vira o passo a passo", async () => {
    abrir("baixar.html", "/baixar");
    await site.iniciar(nav(WINDOWS, "x86"));
    expect(texto(painel().querySelector("h2"))).toBe("Para o seu computador");
    expect(outro().hidden).toBe(false);
    (painel().querySelector("a[data-baixar]") as HTMLElement).click();
    expect(baixados).toEqual(["/download/Alice-windows"]);
    await vi.waitFor(() => expect(texto(painel().querySelector("h2"))).toBe("O download começou"));
    expect(texto(painel())).toContain("Passe pelo aviso do Windows");
    expect(document.activeElement).toBe(painel().querySelector("h2"));
    expect(painel().querySelectorAll("[id]")).toHaveLength(0); // os passos copiados não repetem id
    (painel().querySelector("[data-de-novo]") as HTMLElement).click();
    expect(baixados).toEqual(["/download/Alice-windows", "/download/Alice-windows"]);
  });

  test("um instalador da lista mostra o passo a passo do sistema dele, não o de quem visita", async () => {
    abrir("baixar.html", "/baixar");
    await site.iniciar(nav(WINDOWS, "x86"));
    (document.querySelector("#instaladores a[data-baixar=linux]") as HTMLElement).click();
    expect(baixados).toEqual(["/download/Alice-linux"]);
    await vi.waitFor(() => expect(texto(painel())).toContain("Deixe o arquivo abrir como programa"));
  });

  test("vindo da página inicial, baixa uma vez e recarregar não baixa de novo", async () => {
    abrir("baixar.html", "/baixar#baixar-mac");
    await site.iniciar(nav(MAC, "arm"));
    expect(baixados).toEqual(["/download/Alice-mac"]);
    expect(texto(painel())).toContain("Arraste a Alice para Aplicativos");
    expect(location.pathname + location.hash).toBe("/baixar");
  });

  test("sem instalador para o computador, troca o título e não pergunta se é outro", async () => {
    for (const [n, titulo, sub] of [
      [nav(MAC, "x86"), "Ainda não há instalador para este Mac", "Mac com processador Intel"],
      [nav(WINDOWS, "arm"), "Ainda não há instalador para este computador", "Windows com processador ARM"],
    ] as const) {
      abrir("baixar.html", "/baixar");
      await site.iniciar(n);
      expect(texto(painel().querySelector("h2"))).toBe(titulo);
      expect(texto(painel().querySelector("[data-sub]"))).toBe(sub);
      expect(outro().hidden).toBe(false);
      expect((outro().querySelector("[data-pergunta]") as HTMLElement).hidden).toBe(true);
    }
  });
});

describe("no celular", () => {
  const botao = () => document.querySelector("[data-mandar]") as HTMLElement;

  test("abre o compartilhar do aparelho com o endereço da /baixar", async () => {
    const share = vi.fn(async (_: object) => {});
    vi.stubGlobal("navigator", { share });
    abrir("index.html", "/");
    await site.iniciar(nav(IPHONE));
    expect(document.documentElement.classList.contains("celular")).toBe(true);
    botao().click();
    expect(share).toHaveBeenCalledWith({ title: "Baixar a Alice", url: `${location.origin}/baixar` });
    await Promise.resolve();
    expect(texto(botao())).toBe("Mandar o link para mim");
  });

  test("sem compartilhar, copia o link; se a pessoa desiste, não copia nada", async () => {
    const writeText = vi.fn(async (_: string) => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    abrir("baixar.html", "/baixar");
    await site.iniciar(nav(ANDROID));
    botao().click();
    await vi.waitFor(() => expect(texto(botao())).toBe("Link copiado"));
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/baixar`);
    expect(texto(painel())).toContain("Cole numa mensagem para você mesmo e abra no computador.");

    const share = vi.fn(() => Promise.reject(Object.assign(new Error(), { name: "AbortError" })));
    vi.stubGlobal("navigator", { share, clipboard: { writeText } });
    abrir("baixar.html", "/baixar");
    await site.iniciar(nav(ANDROID));
    botao().click();
    await vi.waitFor(() => expect(share).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(texto(botao())).toBe("Mandar o link para mim");
  });

  test("sem poder copiar, deixa o endereço selecionado", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("não")) } });
    abrir("baixar.html", "/baixar");
    await site.iniciar(nav(IPHONE));
    botao().click();
    await vi.waitFor(() => expect(String(getSelection())).toBe("alice.afrescodigital.com.br/baixar"));
  });
});
