/** Buscar, renomear e fixar conversas no celular (quadros 11 a 18 do canvas de mesmo nome, aprovados em 28/12/2026). */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { guardados } from "../../src/celular/arquivos/aparelho.web";
import { ApiAlice, type Conversa, transporteLocal } from "../../src/nucleo";
import { dadosDeConversas, type FalhasConversas } from "../conversasFalso";
import { dadosDeFrentes } from "../frentesFalso";
import { servidorFalso } from "../servidorFalso";

const AGORA = "2026-12-28T10:00:00-03:00";
type Estado = { tipo: "pronto"; pcLigado: boolean } | { tipo: "reconectando"; proximaEm: number };
const ouvintes = new Set<() => void>();
let conexao = {
  fase: "pareado" as const,
  api: null as unknown as ApiAlice,
  estado: { tipo: "pronto", pcLigado: true } as Estado,
  canal: { tentarAgora: vi.fn(), aoAvisar: () => () => {} },
  aparelho: { relay: "https://relay.exemplo.com" },
  desparear: vi.fn(),
};
const mudar = (x: Partial<typeof conexao>) => {
  conexao = { ...conexao, ...x };
  for (const f of ouvintes) f();
};
const pc = (pcLigado: boolean) => act(async () => mudar({ estado: { tipo: "pronto", pcLigado } }));

vi.mock("../../src/celular/conexao", () => ({
  useConexao: () =>
    useSyncExternalStore(
      (f) => {
        ouvintes.add(f);
        return () => ouvintes.delete(f);
      },
      () => conexao,
    ),
  useApi: () => conexao.api,
  ProvedorDeConexao: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("expo-font", () => ({ useFonts: () => [true] }));
vi.mock("react-native-svg", () => {
  const Nada = () => null;
  return { default: Nada, Svg: Nada, Path: Nada, Circle: Nada, Rect: Nada };
});
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
const cofre = vi.hoisted(() => {
  // no jsdom, os bytes do TextEncoder são de outro mundo e o tweetnacl não os aceita
  const Original = globalThis.TextEncoder;
  globalThis.TextEncoder = class extends Original {
    encode = (t?: string) => new Uint8Array(new Original().encode(t));
  } as typeof TextEncoder;
  return new Map<string, string>();
});
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => cofre.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void cofre.set(k, v),
  deleteItemAsync: async (k: string) => void cofre.delete(k),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
}));
vi.mock("expo-local-authentication", () => ({}));
vi.mock("expo-clipboard", () => ({ setStringAsync: async () => true }));
vi.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false }, vi.fn()] }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

const { AppCelular } = await import("../../src/celular/App");
const { esquecerConversas, lerConversa, lerLista } = await import("../../src/celular/conversas/guarda");

type Pedido = { rota: string; corpo?: unknown };
type Opcoes = FalhasConversas & {
  antes?: (p: Pedido) => Promise<Response> | null;
  d?: ReturnType<typeof dadosDeConversas>;
};
async function abrir({ antes, d = dadosDeConversas(), ...o }: Opcoes = {}) {
  const base = servidorFalso(d, { ...o, frentes: dadosDeFrentes() });
  const pedidos: Pedido[] = [];
  const buscar = async (url: string, init: RequestInit = {}) => {
    const p = {
      rota: `${init.method ?? "GET"} ${decodeURIComponent(url)}`,
      corpo: init.body ? JSON.parse(String(init.body)) : undefined,
    };
    if (p.rota.includes("/api/conversas")) pedidos.push(p);
    return (await antes?.(p)) ?? base(url, init);
  };
  mudar({ api: new ApiAlice(transporteLocal("", buscar)) });
  render(<AppCelular />);
  fireEvent.click(await screen.findByRole("button", { name: "Conversas" }));
  return { d, pedidos };
}

const clicar = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const linha = (nome: string) => screen.getByText(nome).closest('[role="button"]') as HTMLElement;
/** As linhas da lista, de cima para baixo, só com o nome. */
const nomes = () =>
  screen
    .getAllByRole("button")
    .filter((b) => /\d{1,2}:\d\d|\d+\/\d\d|ontem|hoje/.test(b.textContent ?? ""))
    .map((b) => b.querySelector("div")?.textContent?.replace(/(\d{1,2}:\d\d|\d\d\/\d\d|ontem|hoje).*$/, ""));
const esperar = (ms: number) => act(() => new Promise((ok) => setTimeout(ok, ms)));
async function segurar(nome: string) {
  const l = linha(nome);
  fireEvent.mouseDown(l, { button: 0, buttons: 1 });
  await esperar(500);
  fireEvent.mouseUp(l, { button: 0 });
  fireEvent.click(l); // o navegador manda também o clique, e ele não abre a conversa
}
/** Um toque inteiro: depois de um dedo que segurou, só o clique não basta. */
function tocar(l: HTMLElement) {
  fireEvent.mouseDown(l, { button: 0, buttons: 1 });
  fireEvent.mouseUp(l, { button: 0 });
  fireEvent.click(l);
}
const campo = (rotulo: string) => screen.getByRole("textbox", { name: rotulo });
const escrever = (rotulo: string, value: string) => fireEvent.change(campo(rotulo), { target: { value } });
const marcas = () => screen.queryAllByTestId("achado").map((x) => x.textContent);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AGORA) });
  mudar({ estado: { tipo: "pronto", pcLigado: true } });
  await esquecerConversas();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a lista (quadros 11 e 18)", () => {
  it("busca, fixadas sem prévia e as outras por dia, com hora, prévia e frente", async () => {
    await abrir();
    expect(await screen.findByText("Fixadas")).toBeInTheDocument();
    for (const g of ["Hoje", "Ontem", "Esta semana", "Dezembro", "Novembro", "Dezembro de 2025"])
      expect(screen.getByRole("heading", { name: g })).toBeInTheDocument();
    expect(linha("Contas da casa")).toHaveTextContent(/^Contas da casa20\/12$/);
    expect(linha("Consulta do Thor")).toHaveTextContent(/^Consulta do Thor9:00É na segunda.*Thor$/);
    expect(linha("Presente da Marina")).toHaveTextContent(/^Presente da Marinaqui/);
    expect(screen.getByRole("button", { name: "Procurar conversa" })).toBeInTheDocument();
  });

  it("na primeira vez não há busca, e enquanto abre mostra que está abrindo", async () => {
    let soltar = () => {};
    await abrir({
      antes: (p) =>
        p.rota.startsWith("GET /api/conversas?")
          ? new Promise((ok) => {
              soltar = () => ok(new Response("[]"));
            })
          : null,
    });
    expect(screen.getByLabelText("Abrindo as conversas")).toBeInTheDocument();
    await act(async () => soltar());
    expect(await screen.findByText("Nenhuma conversa ainda. As conversas aparecem aqui.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Procurar conversa" })).toBeNull();
  });

  it("a lista que não abre diz isso, e tenta de novo", async () => {
    const falhar = new Set(["lista" as const]);
    await abrir({ falhar });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não consegui abrir a lista. Suas conversas continuam guardadas no PC.",
    );
    falhar.clear();
    clicar("Tentar de novo");
    expect(await screen.findByText("Vazamento na pia")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("um PC com a Alice antiga mostra a lista de antes, sem o que ele não sabe fazer", async () => {
    const d = dadosDeConversas();
    for (const c of d.conversas) c.nome_de = undefined;
    await abrir({ d });
    await screen.findByText("Vazamento na pia");
    expect(screen.queryByRole("button", { name: "Procurar conversa" })).toBeNull();
    await segurar("Vazamento na pia");
    expect(screen.queryByText("Renomear")).toBeNull();
  });
});

describe("procurar (quadros 12 e 18)", () => {
  const procurar = async (q?: string) => {
    await screen.findByText("Vazamento na pia");
    clicar("Procurar conversa");
    if (q) escrever("Procurar conversa", q);
  };

  it("começa pelas últimas; escrevendo, mostra o trecho, a frente e quantas vezes", async () => {
    await abrir();
    await procurar();
    expect(screen.getByText("Abertas por último")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Mais" })).toBeNull(); // sem as abas
    escrever("Procurar conversa", "racao");
    expect(await screen.findByText("3 conversas")).toBeInTheDocument();
    expect(linha("Consulta do Thor")).toHaveTextContent(
      /^Consulta do ThorhojeVocê: A ração do Thor acabou.*TThorAparece 3 vezes$/,
    );
    expect(linha("Viagem de carnaval")).toHaveTextContent(/^Viagem de carnaval2\/11Você: deixo a ração/);
    expect(marcas()).toEqual(["ração", "ração", "ração"]);
    clicar("Limpar");
    expect(screen.getByText("Abertas por último")).toBeInTheDocument();
    clicar("Cancelar");
    expect(await screen.findByText("Fixadas")).toBeInTheDocument();
  });

  it("não achou: oferece procurar no que a Alice sabe, com a mesma palavra", async () => {
    await abrir();
    await procurar("encanamento");
    expect(await screen.findByText('Nenhuma conversa tem "encanamento"')).toBeInTheDocument();
    clicar("Procurar no que a Alice sabe");
    expect(await screen.findByRole("textbox", { name: "Procurar no que eu sei" })).toHaveValue("encanamento");
  });

  it("não deu para procurar: diz que nada se perdeu e tenta de novo", async () => {
    const falhar = new Set(["buscar" as const]);
    await abrir({ falhar });
    await procurar("ração");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não consegui procurar agora. Suas conversas continuam guardadas no PC.",
    );
    falhar.clear();
    clicar("Tentar de novo");
    expect(await screen.findByText("3 conversas")).toBeInTheDocument();
  });
});

describe("na conversa (quadros 13 e 15)", () => {
  it("abre no trecho achado, anda entre eles, e a seta volta para a busca", async () => {
    await abrir();
    await screen.findByText("Vazamento na pia");
    clicar("Procurar conversa");
    escrever("Procurar conversa", "ração");
    await screen.findByText("3 conversas");
    fireEvent.click(linha("Consulta do Thor"));
    expect(await screen.findByText("1 de 3")).toBeInTheDocument();
    expect(marcas()).toEqual(["ração", "ração", "ração"]);
    expect(screen.getByRole("link", { name: "Frente: Thor" })).toBeInTheDocument();
    clicar("Trecho anterior");
    expect(screen.getByText("3 de 3")).toBeInTheDocument();
    clicar("Próximo trecho");
    expect(screen.getByText("1 de 3")).toBeInTheDocument();
    clicar("Fechar a busca");
    expect(marcas()).toEqual([]);
    clicar("Voltar para conversas");
    expect(campo("Procurar conversa")).toHaveValue("ração");
  });

  it("o alto diz a frente ou o dia; os três pontos procuram nela", async () => {
    await abrir();
    fireEvent.click(await screen.findByText("Vazamento na pia"));
    expect(await screen.findByRole("heading", { name: "Vazamento na pia" })).toBeInTheDocument();
    expect(screen.getByText("ontem")).toBeInTheDocument();
    clicar("Mais ações desta conversa");
    clicar("Procurar nesta conversa");
    expect(campo("Procurar nesta conversa")).toHaveFocus();
    escrever("Procurar nesta conversa", "vazou");
    expect(await screen.findByText("Nenhum trecho")).toBeInTheDocument();
    escrever("Procurar nesta conversa", "pia");
    expect(await screen.findByText("1 de 1")).toBeInTheDocument();
  });

  it("a frente do alto abre a frente", async () => {
    await abrir();
    fireEvent.click(await screen.findByText("Consulta do Thor"));
    fireEvent.click(await screen.findByRole("link", { name: "Frente: Thor" }));
    expect(await screen.findByRole("button", { name: "Voltar para Frentes" })).toBeInTheDocument();
  });

  it("uma conversa nova diz hoje, e o nome que a Alice dá aparece com Trocar", async () => {
    const { d } = await abrir();
    fireEvent.click(await screen.findByText("Vazamento na pia"));
    await screen.findByText("a pia está vazando");
    const c = d.conversas.find((x) => x.id === "pia") as Conversa;
    c.nomeando = true;
    escrever("Mensagem para a Alice", "é na cozinha");
    clicar("Enviar");
    await screen.findByText("é na cozinha");
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar" })).toBeInTheDocument());
    Object.assign(c, { titulo: "Pia da cozinha", nome_de: "alice", nomeando: false });
    expect(
      await screen.findByText("Dei o nome Pia da cozinha a esta conversa.", {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    clicar("Trocar");
    expect(campo("Nome da conversa")).toHaveValue("Pia da cozinha");
  });
});

describe("segurar o dedo (quadros 14 e 18)", () => {
  it("fixar, com Desfazer", async () => {
    await abrir();
    await screen.findByText("Vazamento na pia");
    await segurar("Vazamento na pia");
    expect(screen.getByText("Fica sempre no começo da lista, aqui e no PC")).toBeInTheDocument();
    clicar(/^Fixar no alto/);
    expect(await screen.findByText("Fixei Vazamento na pia.")).toBeInTheDocument();
    expect(nomes().slice(0, 3)).toEqual(["Contas da casa", "Convidados da festa", "Vazamento na pia"]);
    clicar("Desfazer");
    await waitFor(() => expect(nomes()[2]).toBe("Consulta do Thor"));
  });

  it("uma fixada muda de lugar e sai das fixadas", async () => {
    const { pedidos } = await abrir();
    await screen.findByText("Contas da casa");
    await segurar("Contas da casa");
    expect(screen.queryByRole("button", { name: "Mover para cima" })).toBeNull();
    clicar("Mover para baixo");
    await waitFor(() => expect(nomes().slice(0, 2)).toEqual(["Convidados da festa", "Contas da casa"]));
    expect(pedidos.find((p) => p.rota.startsWith("PATCH"))?.corpo).toEqual({ fixada: true, posicao: 1 });
    await segurar("Convidados da festa");
    clicar("Tirar das fixadas");
    expect(await screen.findByText("Convidados da festa voltou para Dezembro.")).toBeInTheDocument();
  });

  it("segurar e arrastar muda a ordem, sem abrir a folha", async () => {
    const { pedidos } = await abrir();
    await screen.findByText("Contas da casa");
    const l = linha("Contas da casa");
    fireEvent.mouseDown(l, { button: 0, buttons: 1, clientY: 10, pageY: 10 });
    await esperar(500);
    for (const [i, clientY] of [30, 60].entries()) {
      vi.setSystemTime(Date.parse(AGORA) + i + 1); // dois movimentos no mesmo instante contam como um
      fireEvent.mouseMove(l, { button: 0, buttons: 1, clientY });
    }
    fireEvent.mouseUp(l, { button: 0, clientY: 60 });
    await waitFor(() => expect(nomes().slice(0, 2)).toEqual(["Convidados da festa", "Contas da casa"]));
    expect(pedidos.find((p) => p.rota.startsWith("PATCH"))?.corpo).toEqual({ fixada: true, posicao: 1 });
    expect(screen.queryByText("Tirar das fixadas")).toBeNull();
  });

  it("não deu para fixar: volta ao que era e tenta de novo", async () => {
    const falhar = new Set(["mudar" as const]);
    await abrir({ falhar });
    await screen.findByText("Vazamento na pia");
    await segurar("Vazamento na pia");
    clicar(/^Fixar no alto/);
    expect(await screen.findByText("Não consegui fixar agora.")).toBeInTheDocument();
    falhar.clear();
    clicar("Tentar de novo");
    expect(await screen.findByText("Fixei Vazamento na pia.")).toBeInTheDocument();
  });
});

describe("renomear (quadros 16 e 18)", () => {
  const renomear = async () => {
    await screen.findByText("Vazamento na pia");
    await segurar("Vazamento na pia");
    clicar("Renomear");
  };

  it("escrever, salvar e desfazer", async () => {
    await abrir();
    await renomear();
    escrever("Nome da conversa", "");
    expect(screen.getByText("Escreva um nome para salvar.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toHaveAttribute("aria-disabled", "true");
    escrever("Nome da conversa", "Pia da cozinha");
    clicar("Salvar");
    expect(await screen.findByText("Nome trocado.")).toBeInTheDocument();
    expect(screen.getByText("Pia da cozinha")).toBeInTheDocument();
    clicar("Desfazer");
    expect(await screen.findByText("Vazamento na pia")).toBeInTheDocument();
  });

  it("pedir um nome para a Alice, pedir outro e voltar ao que estava", async () => {
    await abrir({ nomes: ["Pia da cozinha", "Encanador"] });
    await renomear();
    clicar("Pedir um nome para a Alice");
    expect(screen.getByText("Pensando em um nome")).toBeInTheDocument();
    await waitFor(() => expect(campo("Nome da conversa")).toHaveValue("Pia da cozinha"));
    clicar("Pedir outro");
    await waitFor(() => expect(campo("Nome da conversa")).toHaveValue("Encanador"));
    clicar("Voltar ao que estava");
    expect(campo("Nome da conversa")).toHaveValue("Vazamento na pia");
  });

  it("o PC desligou enquanto ele escrevia: o texto fica", async () => {
    const falhar = new Set<"mudar" | "nome">(["mudar", "nome"]);
    await abrir({ falhar });
    await renomear();
    clicar("Pedir um nome para a Alice");
    expect(await screen.findByText(/^Não consegui pensar em um nome agora/)).toBeInTheDocument();
    escrever("Nome da conversa", "Pia");
    await pc(false);
    clicar("Salvar");
    expect(
      await screen.findByText("Não consegui salvar: o PC de casa desligou. O seu texto continua aqui."),
    ).toBeInTheDocument();
    expect(campo("Nome da conversa")).toHaveValue("Pia");
    falhar.clear();
    await pc(true);
    clicar("Tentar de novo");
    expect(await screen.findByText("Nome trocado.")).toBeInTheDocument();
  });
});

describe("com o PC desligado (quadros 17 e 18)", () => {
  it("a última lista e as conversas já abertas aqui ficam, e o que muda a lista espera", async () => {
    await abrir();
    fireEvent.click(await screen.findByText("Consulta do Thor"));
    await screen.findByText(/Compro a de frango/);
    await waitFor(async () => expect(await lerConversa("thor")).toHaveLength(4));
    cleanup();
    mudar({ estado: { tipo: "pronto", pcLigado: false } });
    // o app abre de novo, sem o PC
    await abrir({ antes: () => Promise.reject(new Error("sem PC")) });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "O PC de casa está desligadoEsta é a lista de hoje, às 10:00. A Alice responde quando ele voltar.",
    );
    expect(screen.getByText("Vazamento na pia")).toBeInTheDocument();
    await segurar("Vazamento na pia");
    expect(screen.getByText("Para mudar a lista, preciso do PC de casa ligado.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Renomear" })).toHaveAttribute("aria-disabled", "true");
    clicar("Fechar");
    tocar(linha("Vazamento na pia"));
    expect(await screen.findByText(/^Esta conversa ainda não está neste celular/)).toBeInTheDocument();
    clicar("Voltar para conversas");
    fireEvent.click(await screen.findByText("Consulta do Thor"));
    expect(await screen.findByText(/Compro a de frango/)).toBeInTheDocument();
  });

  it("procura só pelos nomes", async () => {
    await abrir();
    await screen.findByText("Vazamento na pia");
    await pc(false);
    clicar("Procurar conversa");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Procuro só pelo nome das conversas. Para procurar no que foi escrito, preciso dele ligado.",
    );
    escrever("Procurar conversa", "pintura sala");
    expect(screen.getByText("1 conversa")).toBeInTheDocument();
    expect(marcas()).toEqual(["Pintura", "sala"]);
    escrever("Procurar conversa", "ração");
    expect(screen.getByText("Nenhuma conversa tem esse nome")).toBeInTheDocument();
    expect(screen.getByText("Pode estar no que foi escrito. Procure de novo quando o PC ligar.")).toBeInTheDocument();
  });

  it("o que fica no celular é cifrado, some quando ele apaga algo na conversa e quando o celular sai", async () => {
    const { d } = await abrir();
    fireEvent.click(await screen.findByText("Consulta do Thor"));
    await waitFor(async () => expect(await lerConversa("thor")).toHaveLength(4));
    const tudo = [...guardados.values()].map((b) => new TextDecoder().decode(b)).join("");
    expect(tudo).not.toMatch(/Thor|ração/);
    // apagou uma mensagem dela no PC
    (d.conversas.find((c) => c.id === "thor") as Conversa).apagadas = 1;
    clicar("Voltar para conversas");
    await waitFor(async () => expect(await lerConversa("thor")).toBeNull());
    expect((await lerLista())?.conversas).toHaveLength(8);
    await esquecerConversas();
    expect(guardados.size).toBe(0);
    expect(cofre.has("alice.conversas.v1")).toBe(false);
  });
});
