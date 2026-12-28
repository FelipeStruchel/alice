// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Cartao, CartaoNaCaixa, fichas, type Ponte } from "../src/paginas/cartao";

const item = {
  titulo: "Buscar a encomenda",
  frente: null,
  repete: false,
  negrito: "Hoje, às 15:00",
  resto: "",
  quando: "hoje às 15h",
  em: "2026-12-29T18:00:00+00:00",
};
const cartao = (m: Partial<Cartao> = {}): Cartao => ({
  id: "c1",
  tipo: "lembrete",
  situacao: "pronto",
  itens: [item],
  parecido: null,
  agenda: false,
  ...m,
});
const criado = cartao({
  situacao: "criado",
  partes: ["", "Lembrete criado", " para hoje, às 15:00: buscar a encomenda."],
  lembrete: "l1",
});

describe("cartão na caixa Perguntar à Alice (quadro 4 de 28/12)", () => {
  let raiz: HTMLElement;
  let ponte: { [K in keyof Ponte]: ReturnType<typeof vi.fn> };
  const montar = (c: Cartao) => new CartaoNaCaixa(raiz, c, ponte as unknown as Ponte);
  const calma = () => new Promise((ok) => setTimeout(ok));

  beforeEach(() => {
    document.body.innerHTML = "<div></div>";
    raiz = document.body.firstElementChild as HTMLElement;
    ponte = {
      cartao: vi.fn(async () => criado),
      entender: vi.fn(async () => ({ texto: "Amanhã, às 14:00", erro: null })),
      frentes: vi.fn(async () => [{ id: "f1", nome: "Casa", status: "ativa" }]),
      avisos: vi.fn(),
      ajustar: vi.fn(),
      resolvido: vi.fn(),
    };
  });

  it("Enter cria, a linha diz para quando, e a caixa pode fechar", async () => {
    const c = montar(cartao());
    expect(raiz.textContent).toContain("Hoje, às 15:00");
    expect(raiz.textContent).toContain("Enter cria");
    expect(c.enter()).toBe(true);
    await calma();
    expect(ponte.cartao).toHaveBeenCalledWith("c1", "aceitar", {});
    expect(raiz.textContent).toBe("Lembrete criado para hoje, às 15:00.Desfazer");
    expect(ponte.resolvido).toHaveBeenLastCalledWith(true);
    expect(c.pendente).toBe(false);
  });

  it("sem hora: as setas escolhem e só então dá para criar", async () => {
    const c = montar(cartao({ situacao: "sem_hora" }));
    const criar = () => raiz.querySelector<HTMLButtonElement>('[data-faz="aceitar"]');
    expect(criar()?.disabled).toBe(true);
    c.seta(1);
    expect(criar()?.disabled).toBe(false);
    c.enter();
    await calma();
    expect(ponte.cartao).toHaveBeenCalledWith("c1", "aceitar", { quando: fichas(new Date())[0] });
  });

  it("não deu: diz, não fecha sozinha, e tenta de novo com o mesmo pedido", async () => {
    ponte.cartao.mockRejectedValueOnce(new Error("503"));
    montar(cartao()).enter();
    await calma();
    expect(raiz.textContent).toContain("Não consegui criar o lembrete agora. O texto continua aqui.");
    expect(ponte.resolvido).not.toHaveBeenCalledWith(true);
    raiz.querySelector<HTMLButtonElement>('[data-faz="de-novo"]')?.click();
    await calma();
    expect(raiz.textContent).toContain("Lembrete criado");
  });

  it("Mudar abre os campos e mostra como ela entendeu", async () => {
    montar(cartao());
    raiz.querySelector<HTMLButtonElement>('[data-faz="mudar"]')?.click();
    await calma();
    expect(raiz.querySelector(".leitura")?.textContent).toBe("Amanhã, às 14:00");
    expect([...raiz.querySelectorAll("option")].map((o) => o.textContent)).toEqual(["Sem frente", "Casa"]);
    raiz.querySelector<HTMLButtonElement>('[data-faz="aceitar"]')?.click();
    await calma();
    expect(ponte.cartao).toHaveBeenCalledWith("c1", "aceitar", {
      titulo: "Buscar a encomenda",
      quando: "hoje às 15h",
      frente_id: null,
    });
  });

  it("de vários, o botão acompanha a conta; e o texto dele nunca vira HTML", () => {
    montar(cartao({ itens: [item, { ...item, titulo: "<b>x</b>" }] }));
    expect(raiz.querySelector("b")).toBeNull();
    const criar = raiz.querySelector('[data-faz="aceitar"]');
    expect(criar?.textContent).toBe("Criar os 2");
    raiz.querySelector<HTMLInputElement>(".c-qual")?.click();
    expect(criar?.textContent).toBe("Criar lembrete");
  });
});
