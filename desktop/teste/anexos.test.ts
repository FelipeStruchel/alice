// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AnexosDaCaixa } from "../src/paginas/anexos";

type Pedido = { metodo: string; caminho: string; corpo?: { nome?: string; senha?: string; alcance?: string } };

describe("arquivos em Perguntar à Alice (quadro 15 de 28/12)", () => {
  let raiz: HTMLElement;
  let clipe: HTMLButtonElement;
  let caixa: AnexosDaCaixa;
  let pedidos: Pedido[];
  let prender: ReturnType<typeof vi.fn<(sim: boolean) => void>>;
  const arquivo = (nome: string, estado: string) => ({
    id: "a1",
    nome,
    estado,
    tipo: "pdf",
    selo: "PDF",
    detalhe: "PDF, 1 página",
    recebido: 3,
    tamanho: 3,
    motivo: null,
  });
  const ate = async (f: () => void) => vi.waitFor(f);

  beforeEach(async () => {
    document.body.innerHTML = '<button id="c" hidden></button><div id="r"></div>';
    raiz = document.getElementById("r") as HTMLElement;
    clipe = document.getElementById("c") as HTMLButtonElement;
    pedidos = [];
    prender = vi.fn<(sim: boolean) => void>();
    let nome = "";
    caixa = new AnexosDaCaixa(raiz, clipe, {
      arquivos: async (metodo, caminho, corpo) => {
        const p = { metodo, caminho, corpo } as Pedido;
        pedidos.push(p);
        const ok = (c: unknown, status = 200) => ({ status, corpo: c });
        if (caminho === "/api/arquivos") return ok({ por_vez: 10, pedaco: 1024 });
        if (caminho === "/api/conversas") return ok({ id: "c1" }, 201);
        if (metodo === "POST" && caminho.endsWith("/envios")) {
          nome = p.corpo?.nome ?? "";
          if (nome.endsWith(".mp4"))
            return ok({ erro: "ficou de fora: ainda não consigo ver vídeo.", codigo: "tipo" }, 415);
          return ok({ ...arquivo(nome, "recebendo"), recebido: 0 }, 201);
        }
        if (metodo === "PUT") return ok(arquivo(nome, nome.includes("senha") ? "senha" : "pronto"));
        if (caminho.endsWith("/senha"))
          return p.corpo?.senha === "1234"
            ? ok(arquivo(nome, "pronto"))
            : ok({ erro: "Essa senha não abriu o PDF. Tente de novo.", codigo: "senha" }, 422);
        if (caminho.endsWith("/olhar")) return ok({ nome: "Contas", arquivos: 38, ja_pode: null, alcance: null });
        return ok({ id: "p1", nome: "Contas" }, 201);
      },
      caminhoSolto: () => "/docs/Contas",
      prender,
      mudou: () => {},
    });
    await caixa.ligar();
  });

  it("o clipe só aparece quando a Alice tem arquivos, e segura a caixa enquanto ele escolhe", () => {
    expect(clipe.hidden).toBe(false);
    clipe.click();
    expect(prender).toHaveBeenLastCalledWith(true);
    document.querySelector("input")?.dispatchEvent(new Event("cancel"));
    expect(prender).toHaveBeenLastCalledWith(false);
  });

  it("manda o arquivo para uma conversa nova e diz o que ficou de fora", async () => {
    await caixa.por([new File(["abc"], "boleto.pdf"), new File(["abc"], "festa.mp4")]);
    await ate(() => expect(raiz.textContent).toContain("PDF, 1 página"));
    expect(raiz.textContent).toContain("festa.mp4 ficou de fora");
    expect(caixa.presa).toBe(false);
    expect(await caixa.anexos()).toEqual({ conversa: "c1", arquivos: ["a1"], pastas: [] });
    expect(pedidos.filter((p) => p.caminho === "/api/conversas")).toHaveLength(1);
    raiz.querySelector<HTMLButtonElement>('[aria-label="Tirar boleto.pdf"]')?.click();
    expect(caixa.tem).toBe(false);
  });

  it("pede a senha ali mesmo", async () => {
    await caixa.por([new File(["abc"], "fatura-senha.pdf")]);
    const campo = () => raiz.querySelector<HTMLInputElement>('input[type="password"]') as HTMLInputElement;
    expect(caixa.presa).toBe(true);
    campo().value = "9";
    raiz.querySelector<HTMLButtonElement>("[data-senha]")?.click();
    await ate(() => expect(raiz.textContent).toContain("Essa senha não abriu o PDF."));
    campo().value = "1234";
    campo().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await ate(() => expect(caixa.presa).toBe(false));
  });

  it("uma pasta solta abre o mesmo pedido da conversa", async () => {
    const e = new Event("drop", { bubbles: true, cancelable: true });
    const item = {
      kind: "file",
      getAsFile: () => new File([], "Contas"),
      webkitGetAsEntry: () => ({ isDirectory: true }),
    };
    Object.defineProperty(e, "dataTransfer", { value: { items: [item] } });
    document.dispatchEvent(e);
    await ate(() => expect(raiz.querySelector("legend")?.textContent).toBe("Posso ler a pasta Contas?"));
    expect(caixa.presa).toBe(true);
    raiz.querySelector<HTMLButtonElement>("[data-deixar]")?.click();
    await ate(() => expect(raiz.textContent).toContain("Pasta, já posso ler"));
    expect(pedidos.at(-1)?.corpo?.alcance).toBe("conversa");
  });
});
