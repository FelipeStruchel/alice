/**
 * Aprovações e WhatsApp no celular (etapa 5): a aba aparece com o número de pendentes, aprovar pede a digital
 * (ou o PIN), editar antes de enviar, o envio que falhou, o WhatsApp, vincular com código e as conversas.
 */
import { configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { servidorComFila } from "../servidorAprovacoes";

configure({ asyncUtilTimeout: 5000 });

const estado = { conexao: "conectado" as "conectado" | "vincular" };
let servidor = servidorComFila();
// A mesma api enquanto o servidor for o mesmo, como no app: uma nova a cada leitura refaz os pedidos sem parar, e uma
// resposta antiga chegava depois do código e o apagava da tela.
let apiDe = { servidor, api: new ApiAlice(transporteLocal("", servidor.buscar)) };
const conexao = {
  fase: "pareado" as const,
  get api() {
    if (apiDe.servidor !== servidor) apiDe = { servidor, api: new ApiAlice(transporteLocal("", servidor.buscar)) };
    return apiDe.api;
  },
  estado: { tipo: "pronto" as const, pcLigado: true },
  canal: { tentarAgora: () => {}, aoAvisar: () => () => {} },
  aparelho: { relay: "https://relay.exemplo.com" },
  desparear: vi.fn(),
};
const autenticar = vi.fn(async (_: unknown) => ({ success: true }));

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
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
}));
vi.mock("expo-local-authentication", () => ({
  hasHardwareAsync: async () => true,
  isEnrolledAsync: async () => true,
  authenticateAsync: (o: unknown) => autenticar(o),
}));
const copiar = vi.fn(async (_: string) => true);
vi.mock("expo-clipboard", () => ({ setStringAsync: (t: string) => copiar(t) }));
vi.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false }, vi.fn()] }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

const { AppCelular } = await import("../../src/celular/App");

beforeEach(() => {
  servidor = servidorComFila({ conexao: estado.conexao });
  autenticar.mockClear();
});

describe("aprovações no celular", () => {
  it("a aba mostra as pendentes e aprovar pede a digital", async () => {
    render(<AppCelular />);
    const aba = await screen.findByRole("tab", { name: "Aprovações, 3 pendentes" });
    fireEvent.click(aba);
    expect(await screen.findByText("Natal 2026 · 1 pedido")).toBeInTheDocument();
    expect(screen.getByText("Responde a Marina · 21:10")).toBeInTheDocument();
    expect(screen.getByText("Perguntou e você ainda não respondeu.")).toBeInTheDocument();
    let soltar: (v: { success: boolean }) => void = () => {};
    autenticar.mockImplementationOnce(() => new Promise((ok) => (soltar = ok)));
    fireEvent.click(screen.getAllByRole("button", { name: "Aprovar e enviar" })[0]);
    // a folha mostra o que vai sair enquanto o sensor espera
    expect(await screen.findByText("Enviar do seu número?")).toBeInTheDocument();
    expect(screen.getByText("Para Marina, pelo WhatsApp")).toBeInTheDocument();
    expect(screen.getByText("Usar o PIN do celular")).toBeInTheDocument();
    await waitFor(() => expect(autenticar).toHaveBeenCalled());
    soltar({ success: true });
    await waitFor(() => expect(servidor.pedidos.find((p) => p.id === "p-marina")?.estado).toBe("enviada"));
    expect(autenticar).toHaveBeenCalledWith(expect.objectContaining({ disableDeviceFallback: true }));
    const aprovar = servidor.pedidosFeitos.find((p) => p.caminho === "/api/aprovacoes/p-marina/aprovar");
    expect(aprovar?.corpo).toMatchObject({ confirmado_com: "digital" });
  });

  it("editar antes de enviar manda a versão dele", async () => {
    render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: /Aprovações/ }));
    await screen.findByText("Natal 2026 · 1 pedido");
    fireEvent.click(screen.getAllByRole("button", { name: "Editar" })[0]);
    expect(await screen.findByText("Editar antes de enviar")).toBeInTheDocument();
    expect(screen.getByText("A Alice guarda a sua versão, não a dela.")).toBeInTheDocument();
    const caixa = screen.getByDisplayValue(/Consigo sim/);
    fireEvent.change(caixa, { target: { value: "Levo sim: o pavê e um sorvete!" } });
    fireEvent.click(screen.getByRole("button", { name: "Aprovar e enviar a sua versão" }));
    await waitFor(() =>
      expect(servidor.pedidosFeitos.find((p) => p.caminho.endsWith("/aprovar"))?.corpo).toMatchObject({
        texto: "Levo sim: o pavê e um sorvete!",
        confirmado_com: "digital",
      }),
    );
  });

  it("aprovadas: o envio que falhou e a edição dele", async () => {
    render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: /Aprovações/ }));
    fireEvent.click(await screen.findByRole("tab", { name: "Aprovadas" }));
    expect(await screen.findByText(/Não saiu: o WhatsApp estava parado às 03:52/)).toBeInTheDocument();
    expect(screen.getByText("Editada por você")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar agora" }));
    await waitFor(() => expect(servidor.pedidos.find((p) => p.id === "p-rogerio")?.estado).toBe("enviada"));
  });
});

describe("WhatsApp no celular", () => {
  it("Mais leva ao WhatsApp e às conversas", async () => {
    render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /WhatsApp/ }));
    expect(await screen.findByText("Conectado")).toBeInTheDocument();
    expect(screen.getByText("248")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Conversas ligadas/ }));
    expect(await screen.findByText("Conversas do WhatsApp")).toBeInTheDocument();
    expect(await screen.findByText("Nova")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Guardar a conversa Pedro na memória"));
    await waitFor(() => expect(servidor.pedidosFeitos.some((p) => p.metodo === "PATCH")).toBe(true));
  });

  it("precisa vincular: mostra o código para digitar no próprio celular", async () => {
    estado.conexao = "vincular";
    servidor = servidorComFila({ conexao: "vincular" });
    render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /WhatsApp/ }));
    expect(await screen.findByText("Precisa vincular de novo")).toBeInTheDocument();
    expect(await screen.findByDisplayValue("K7QM-2XRP")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copiar o código" }));
    await waitFor(() => expect(copiar).toHaveBeenCalledWith("K7QM2XRP"));
    estado.conexao = "conectado";
  });
});
