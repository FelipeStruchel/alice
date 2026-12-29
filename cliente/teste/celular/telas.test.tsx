/**
 * Fumaça das telas do celular: renderiza o app de verdade (via react-native-web, no jsdom) contra o servidor
 * falso e percorre o caminho principal. Não substitui olhar no aparelho, mas pega tela que quebra ou fluxo
 * que não fecha.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AGORA, servidorFalso } from "../servidorFalso";

const conexao = {
  fase: "pareado" as const,
  api: new ApiAlice(transporteLocal("", servidorFalso())),
  estado: { tipo: "pronto" as const, pcLigado: true },
  canal: { tentarAgora: () => {}, aoAvisar: () => () => {} },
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
  return { default: Nada, Svg: Nada, Path: Nada, Circle: Nada, Rect: Nada };
});
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("expo-secure-store", () => {
  const m = new Map<string, string>();
  return {
    getItemAsync: async (k: string) => m.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => void m.set(k, v),
    deleteItemAsync: async (k: string) => void m.delete(k),
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
  };
});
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

const { AppCelular } = await import("../../src/celular/App");

// Os dados falsos são de 19/12/2026: com o relógio de verdade, "Hoje" vira "Ontem" no dia seguinte. Só o Date
// fica parado; os timers continuam os de verdade, para os findBy* esperarem como sempre.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AGORA) });
});
afterAll(() => {
  vi.useRealTimers();
});

describe("app do celular", () => {
  it("abre na conversa nova, sem foco na caixa, e conversa com a Alice", async () => {
    render(<AppCelular />);
    expect(await screen.findByText(/, Felipe\.$/)).toBeInTheDocument();
    expect(screen.getByText("O que você quer me contar ou perguntar?")).toBeInTheDocument();
    expect(await screen.findByText("Continuar: Vacina do Thor")).toBeInTheDocument();
    const caixa = screen.getByLabelText("Mensagem para a Alice");
    expect(document.activeElement).not.toBe(caixa); // o teclado não sobe sozinho

    fireEvent.change(caixa, { target: { value: "Quando é a vacina do Thor?" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    expect(await screen.findByText("Dr. Paulo")).toBeInTheDocument(); // trecho marcado da memória
    // a mensagem aparece uma vez só (o título da conversa repete o texto, por isso fica de fora)
    expect(screen.getAllByText("Quando é a vacina do Thor?", { ignore: "h1, script, style" })).toHaveLength(1);
    const chip = await screen.findByRole("button", { name: /lembranças desta resposta/ });
    fireEvent.click(chip);
    expect((await screen.findAllByRole("button", { name: "Corrigir" })).length).toBeGreaterThan(0);
  });

  it("lista as conversas com a última mensagem e abre uma", async () => {
    // As conversas do servidor falso têm datas fixas: o relógio fica no dia delas, senão "Hoje" some.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-19T15:00:00-03:00"));
    try {
      render(<AppCelular />);
      fireEvent.click(await screen.findByRole("button", { name: "Conversas" }));
      expect(await screen.findByText("Presente da Marina")).toBeInTheDocument();
      expect(screen.getByText("Hoje")).toBeInTheDocument();
      fireEvent.click(screen.getByText("Presente da Marina"));
      expect(await screen.findByText("14 de março")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Mais leva ao cofre e o novo segredo volta para a lista", async () => {
    render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /Cofre de segredos/ }));
    expect(await screen.findByText("openai")).toBeInTheDocument();
    expect(screen.getByText("Chave pessoal · Chave de API")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Novo segredo" }));
    const campos = await screen.findAllByRole("textbox");
    fireEvent.change(campos[0], { target: { value: "anthropic" } });
    fireEvent.change(document.querySelector("input[type=password]") as Element, { target: { value: "sk-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar no cofre" }));
    expect(await screen.findByText("anthropic")).toBeInTheDocument();
  });
});
