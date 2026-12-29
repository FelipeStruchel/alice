import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ArquivosNoPc, daCaixa, nomeDaPasta, pedidoDoCaminho, podeAbrir, type Sistema } from "../src/main/arquivos";

const BAIXADOS = join("/", "casa", "Baixados");
const IMAGENS = join("/", "casa", "Imagens");

describe("arquivos da conversa no computador", () => {
  let s: { [K in keyof Sistema]: Sistema[K] extends string ? string : ReturnType<typeof vi.fn> };
  let a: ArquivosNoPc;
  beforeEach(() => {
    s = {
      caminho: vi.fn(async () => ({ caminho: join("/", "alice", "lista.pdf"), nome: "lista.pdf" })),
      abrir: vi.fn(async () => ""),
      mostrar: vi.fn(),
      onde: vi.fn(async () => join(BAIXADOS, "lista.pdf")),
      copiar: vi.fn(),
      gravar: vi.fn(),
      downloads: BAIXADOS,
      imagens: IMAGENS,
      documentos: join("/", "casa", "Documentos"),
    } as unknown as typeof s;
    a = new ArquivosNoPc(s as unknown as Sistema);
  });

  it("só aceita um id ou um nome dentro de uma pasta liberada", () => {
    expect(pedidoDoCaminho({ id: "a/../b" })).toBe("/api/no-pc/arquivos/a%2F..%2Fb/caminho");
    expect(pedidoDoCaminho({ pasta: "p1", nome: "2026/luz.pdf" })).toBe(
      "/api/no-pc/pastas/p1/caminho?nome=2026%2Fluz.pdf",
    );
    for (const x of [null, "x", {}, { id: 3 }, { pasta: "p1" }, { caminho: "/etc/passwd" }])
      expect(pedidoDoCaminho(x)).toBeNull();
  });

  it("abre no programa padrão, e nunca o que poderia rodar", async () => {
    expect(await a.abrir({ id: "x" })).toEqual({});
    s.abrir.mockResolvedValue("nenhum programa");
    expect(await a.abrir({ id: "x" })).toEqual({ erro: "sem_programa" });
    s.abrir.mockClear();
    s.caminho.mockResolvedValue({ caminho: "/alice/oi.bat", nome: "oi.bat" });
    expect(await a.abrir({ id: "x" })).toEqual({ erro: "sem_programa" });
    expect(s.abrir).not.toHaveBeenCalled();
    s.caminho.mockResolvedValue(null);
    expect(await a.abrir({ id: "x" })).toEqual({ erro: "sumiu" });
    expect(["a.PDF", "a.docx", "a.exe", "a.sh", "a.html", "a"].map(podeAbrir)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it("salva a foto que a conversa fez, começando em Imagens, com um nome que serve em qualquer sistema", async () => {
    s.onde.mockResolvedValue(join(IMAGENS, "Luz.png"));
    const foto = { nome: "../Luz: 2026?.png", dados: Buffer.from("oi").toString("base64"), pasta: "imagens" };
    const r = await a.salvarConteudo(foto);
    expect(s.onde).toHaveBeenCalledWith(join(IMAGENS, "Luz 2026 .png"));
    expect(s.gravar).toHaveBeenCalledWith(join(IMAGENS, "Luz.png"), Buffer.from("oi"));
    expect(r).toEqual({ salvo: join(IMAGENS, "Luz.png"), onde: "Imagens", nome: "Luz.png" });
    a.mostrarSalvo(r?.salvo);
    expect(s.mostrar).toHaveBeenCalledTimes(1);
    s.onde.mockResolvedValue(null);
    expect(await a.salvarConteudo(foto)).toBeNull();
    s.onde.mockResolvedValue(join("/", "proibida", "a.png"));
    s.gravar.mockImplementation(() => {
      throw new Error("sem permissão");
    });
    expect(await a.salvarConteudo(foto)).toEqual({});
    expect(await a.salvarConteudo({ nome: "x" })).toEqual({});
  });

  it("salva onde ele escolher, começando em Downloads, e só mostra o que salvou", async () => {
    const r = await a.salvar({ id: "x" });
    expect(s.onde).toHaveBeenCalledWith(join(BAIXADOS, "lista.pdf"));
    expect(r).toEqual({ salvo: join(BAIXADOS, "lista.pdf"), onde: "Downloads" });
    a.mostrarSalvo("/etc/passwd");
    expect(s.mostrar).not.toHaveBeenCalled();
    a.mostrarSalvo(r?.salvo);
    expect(s.mostrar).toHaveBeenCalledTimes(1);
    expect(nomeDaPasta(join("/", "casa", "Festa", "a.pdf"), BAIXADOS)).toBe("Festa");
  });

  it("desistir não é erro; uma pasta que não deixa, é", async () => {
    s.onde.mockResolvedValue(null);
    expect(await a.salvar({ id: "x" })).toBeNull();
    s.onde.mockResolvedValue("/so-leitura/a.pdf");
    s.copiar.mockImplementation(() => {
      throw new Error("EACCES");
    });
    expect(await a.salvar({ id: "x" })).toEqual({});
  });

  it("a caixa do atalho só pede o que precisa", () => {
    expect(daCaixa("PUT", "/api/arquivos/envios/abc-1")).toBe(true);
    expect(daCaixa("POST", "/api/no-pc/pastas/olhar")).toBe(true);
    for (const [m, c] of [
      ["DELETE", "/api/arquivos/abc"],
      ["GET", "/api/cofre"],
      ["POST", "/api/no-pc/arquivos/apagar-tudo"],
      ["GET", "/api/arquivos/../cofre"],
      ["POST", "/api/no-pc/pastas/p1/tirar"],
    ])
      expect(daCaixa(m, c)).toBe(false);
  });
});
