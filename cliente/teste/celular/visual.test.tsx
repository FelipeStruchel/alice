/** Respostas visuais e arquivos de texto no celular (quadros 26 a 38, aprovados em 28/12/2026). */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { falso } from "../../src/celular/arquivos/aparelho.web";
import { ApiAlice, FRASE_COMANDO_CELULAR, transporteLocal } from "../../src/nucleo";
import { arquivosFalso } from "../arquivosFalso";
import { dadosDeFrentes } from "../frentesFalso";
import { dadosIniciais, servidorFalso } from "../servidorFalso";
import { PELA_METADE, QUADROS, visualFalso } from "../visualFalso";

const conexao = {
  fase: "pareado" as const,
  api: null as unknown as ApiAlice,
  estado: { tipo: "pronto" as const, pcLigado: true },
  canal: { tentarAgora: vi.fn(), aoAvisar: () => () => {} },
  aparelho: { relay: "https://relay.exemplo.com" },
  desparear: vi.fn(),
};
vi.mock("../../src/celular/conexao", () => ({
  useConexao: () => conexao,
  useApi: () => conexao.api,
  ProvedorDeConexao: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("expo-font", () => ({ useFonts: () => [true] }));
vi.mock("react-native-svg", () => {
  const Nada = () => null;
  return {
    default: Nada,
    Svg: Nada,
    Path: Nada,
    Circle: Nada,
    Rect: Nada,
    Line: Nada,
    G: Nada,
    Text: Nada,
    Defs: Nada,
    LinearGradient: Nada,
    Stop: Nada,
  };
});
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
}));
vi.mock("expo-local-authentication", () => ({
  hasHardwareAsync: async () => true,
  isEnrolledAsync: async () => true,
  authenticateAsync: async () => ({ success: true }),
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: async () => true }));
vi.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false }, vi.fn()] }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

// a largura de um celular: é ela que decide se a tabela cabe
Object.defineProperty(document.documentElement, "clientWidth", { value: 390 });
Object.defineProperty(document.documentElement, "clientHeight", { value: 844 });
// o jsdom não mede nada: cada peça montada avisa que já tem lugar
vi.stubGlobal(
  "ResizeObserver",
  class {
    constructor(private avisar: (e: { target: Element }[]) => void) {}
    observe(target: Element) {
      setTimeout(() => this.avisar([{ target }]));
    }
    unobserve() {}
    disconnect() {}
  },
);
const { AppCelular } = await import("../../src/celular/App");

beforeEach(() => {
  conexao.estado = { tipo: "pronto", pcLigado: true };
  Object.assign(falso, { saiu: [], galeria: "salva", fotografa: true, copiado: null });
});

const tocar = async (name: string | RegExp, papel = "button", i = 0) => {
  const el = (await screen.findAllByRole(papel, { name }))[i];
  await act(async () => fireEvent.click(el));
};
async function abrir(quadro: string) {
  const s = arquivosFalso(servidorFalso(dadosIniciais(), { frentes: dadosDeFrentes() }), {});
  conexao.api = new ApiAlice(transporteLocal("", visualFalso(s.buscar)));
  const r = render(<AppCelular />);
  await tocar(/^Conversas/);
  const { titulo } = QUADROS[quadro];
  await act(async () => fireEvent.click((await screen.findAllByText(titulo))[0]));
  await screen.findAllByRole("heading", { name: titulo });
  return r;
}

it.each(["1", "2", "4", "6", "10", "11", "12", "13", "14", "15"])(
  "quadro %s: nenhum sinal de formatação solto na tela",
  async (n) => {
    const { container } = await abrir(n);
    await waitFor(() => expect(container.textContent?.length).toBeGreaterThan(150));
    expect(container.textContent).not.toMatch(/\*\*|```|\|\s*---|\[\[|\]\]/);
  },
);

describe("salvar como foto (quadro 34)", () => {
  const peca = "Para onde foi o dinheiro em dezembro";
  const salvar = async () => {
    await abrir("13");
    await tocar(`Mais ações: ${peca}`);
    await tocar("Salvar na galeria", "menuitem");
  };
  it("salva e diz onde ficou", async () => {
    await salvar();
    await screen.findByText("Salva na galeria");
    expect(falso.saiu.length).toBe(1);
  });
  it("sem permissão, explica e oferece Compartilhar", async () => {
    falso.galeria = "negado";
    await salvar();
    await screen.findByText(/A Alice não pode salvar na galeria/);
    expect(screen.getByRole("button", { name: "Abrir os ajustes" })).toBeTruthy();
    await tocar("Compartilhar");
    await waitFor(() => expect(falso.saiu.some((x) => x.startsWith("compartilhar "))).toBe(true));
  });
  it("sem espaço, diz o que fazer", async () => {
    falso.galeria = "sem_espaco";
    await salvar();
    await screen.findByText(/Não coube na galeria/);
  });
  it("quando não dá para fazer a foto, oferece o PC", async () => {
    falso.fotografa = false;
    await salvar();
    await screen.findByText("Não consegui fazer a foto aqui.");
    expect(screen.getByRole("button", { name: "Deixar pronta no PC" })).toBeTruthy();
  });
  it("copiar a imagem", async () => {
    await abrir("13");
    await tocar(`Mais ações: ${peca}`);
    await tocar("Copiar a imagem", "menuitem");
    await screen.findByText("Imagem copiada");
    expect(falso.copiado?.foto).toBeTruthy();
  });
});

it("gráfico: ver em tabela e voltar ao gráfico", async () => {
  await abrir("13");
  await tocar("Mais ações: Gastos da casa em 2026, por mês");
  await tocar("Ver em tabela", "menuitem");
  await screen.findByText("Janeiro");
  await tocar("Mais ações: Gastos da casa em 2026, por mês");
  await tocar("Ver o gráfico", "menuitem");
  await waitFor(() => expect(screen.queryByText("Janeiro")).toBeNull());
});

it("código: copia o que foi escrito", async () => {
  await abrir("3");
  await tocar("Copiar");
  expect(falso.copiado?.texto).toMatch(/^from pathlib import Path/);
  expect(screen.getAllByText("Copiado").length).toBe(1);
});

it("a tabela larga abre na tela toda, com o nome que veio antes dela", async () => {
  await abrir("6");
  await tocar("Abrir maior");
  await screen.findByText("Tabela, 3 linhas");
  expect(screen.getByText("Os planos")).toBeTruthy();
  await screen.findByText(/Arraste para o lado/);
});

it("o desenho fica numa moldura sem permissão nenhuma", async () => {
  const { container } = await abrir("15");
  const m = await waitFor(() => container.querySelector("iframe") as HTMLIFrameElement);
  expect(m.getAttribute("sandbox")).toBe("");
  expect(m.srcdoc).toContain("default-src 'none'");
  expect(m.srcdoc).not.toMatch(/<script/i);
});

describe("enquanto a resposta chega (quadro 33)", () => {
  it.each(Object.keys(PELA_METADE))("%s pela metade nunca mostra o sinal", async (n) => {
    const { container } = await abrir("7");
    const antes = container.textContent?.length ?? 0;
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: n } });
    await tocar("Enviar");
    await waitFor(() => expect(container.textContent?.length).toBeGreaterThan(antes + n.length + 10));
    expect(container.textContent).not.toMatch(/\*|`|\||\[\[|\{/);
  });
});

it("com o PC desligado, a peça que não chegou inteira diz quando aparece", async () => {
  const { PecaDaResposta } = await import("../../src/celular/visual/Pecas");
  const { MensagemVisual } = await import("../../src/celular/visual/contexto");
  render(
    <MensagemVisual value={{ semPc: true }}>
      <PecaDaResposta
        b={{ t: "peca", tipo: "grafico", titulo: "Gastos da casa em 2026", bruto: "{", fechado: false }}
      />
    </MensagemVisual>,
  );
  expect(screen.getByText("Este gráfico aparece quando o PC ligar.")).toBeTruthy();
});

describe("arquivos de texto (quadros 35 a 38)", () => {
  it("o .md abre formatado, mostra o original e copia tudo", async () => {
    await abrir("21");
    await tocar("Abrir");
    await screen.findByText("Copiar tudo");
    expect(screen.queryByText(/## Ingredientes/)).toBeNull();
    await tocar("Texto original");
    await waitFor(() => expect(document.body.textContent).toContain("## Ingredientes"));
    await tocar("Copiar tudo");
    expect(falso.copiado?.texto).toMatch(/^# Bolo de fubá/);
  });
  it("um .bat só mostra o texto e compartilha", async () => {
    await abrir("24");
    await screen.findByText(FRASE_COMANDO_CELULAR);
    await tocar("Ver o texto");
    await waitFor(() => expect(document.body.textContent).toContain("mkdir"));
  });
  it("mostra o que mudou na versão nova e deixa voltar", async () => {
    await abrir("24");
    await tocar("Ver o que mudou", "link");
    await screen.findByText("Versão 2 comparada com a versão 1");
    expect(screen.getByRole("button", { name: "Voltar para a versão 1" })).toBeTruthy();
    await tocar("Ver o arquivo");
    await screen.findByText("Copiar tudo");
  });
});

it("segurar a resposta abre copiar, selecionar e compartilhar", async () => {
  await abrir("8");
  const r = screen.getByText(/O boleto vence/);
  fireEvent.contextMenu(r);
  fireEvent.mouseDown(r, { button: 0 });
  await act(async () => new Promise((ok) => setTimeout(ok, 600)));
  const m = within(document.body);
  await m.findByText("Copiar resposta");
  await tocar("Copiar resposta", "menuitem");
  await waitFor(() => expect(falso.copiado?.texto).toContain("O boleto vence amanhã"));
  expect(falso.copiado?.html).toContain("<strong>");
});
