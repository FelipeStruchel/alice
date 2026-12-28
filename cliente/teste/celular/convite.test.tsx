/**
 * O convite do Google Agenda no celular (canvas "Alice: conectar o Google Agenda"): o cartão novo e com choque,
 * aprovar com a digital, os detalhes, os que não saíram e as abas Aprovadas e Recusadas.
 */
import { configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { convitesDeExemplo, servidorComFila } from "../servidorAprovacoes";

configure({ asyncUtilTimeout: 5000 });

let servidor = servidorComFila();
const conexao = {
  fase: "pareado" as const,
  get api() {
    return new ApiAlice(transporteLocal("", servidor.buscar));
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
  servidor = servidorComFila({ pedidos: convitesDeExemplo });
  autenticar.mockClear();
});

const abrirFila = async () => {
  render(<AppCelular />);
  fireEvent.click(await screen.findByRole("tab", { name: /Aprovações/ }));
  await screen.findByText("Revisão do Corsa");
};

describe("convite da Agenda no celular", () => {
  it("o cartão mostra o evento e quem recebe; aprovar pede a digital e envia", async () => {
    await abrirFila();
    expect(screen.getByText("Carro · 3 pedidos")).toBeInTheDocument();
    expect(screen.getByText("09:00 às 10:00 · Oficina do Rogério")).toBeInTheDocument();
    expect(screen.getByText(/O Google manda o convite por e-mail em seu nome/)).toBeInTheDocument();
    expect(screen.getByText(/Choca com “Dentista”/)).toBeInTheDocument();
    expect(screen.getByText("Marina, Bia e Pedro")).toBeInTheDocument();
    let soltar: (v: { success: boolean }) => void = () => {};
    autenticar.mockImplementationOnce(() => new Promise((ok) => (soltar = ok)));
    fireEvent.click(screen.getAllByRole("button", { name: "Aprovar e enviar convite" })[0]);
    expect(await screen.findByText("Enviar o convite em seu nome?")).toBeInTheDocument();
    expect(screen.getByText("Para rogerio@oficina.example, por e-mail do Google")).toBeInTheDocument();
    expect(
      screen.getByText("A digital é pedida para tudo que sai em seu nome para outra pessoa: mensagens e convites."),
    ).toBeInTheDocument();
    await waitFor(() => expect(autenticar).toHaveBeenCalled());
    soltar({ success: true });
    await waitFor(() => expect(servidor.pedidos.find((p) => p.id === "cv-corsa")?.estado).toBe("feita"));
    const aprovar = servidor.pedidosFeitos.find((p) => p.caminho === "/api/aprovacoes/cv-corsa/aprovar");
    expect(aprovar?.corpo).toMatchObject({ confirmado_com: "digital" });
  });

  it("os detalhes mostram quem vai receber, o que acontece e de onde veio o pedido", async () => {
    await abrirFila();
    fireEvent.click(screen.getAllByRole("button", { name: "Ver detalhes" })[0]);
    expect(await screen.findByText("Vai convidar")).toBeInTheDocument();
    expect(screen.getByText("rogerio@oficina.example")).toBeInTheDocument();
    expect(screen.getByText("O Google manda o convite por e-mail para Rogério, em seu nome.")).toBeInTheDocument();
    expect(screen.getByText(/Você pediu na conversa “Revisão do carro”/)).toBeInTheDocument();
    expect(screen.getByText(/Espera o seu sim até/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Recusar" }));
    await waitFor(() => expect(servidor.pedidos.find((p) => p.id === "cv-corsa")?.estado).toBe("recusada"));
  });

  it("quando não saiu: diz que nada foi enviado e oferece tentar de novo ou conectar de novo", async () => {
    await abrirFila();
    expect(screen.getByText(/o PC não conseguiu falar com o Google às 10:44\. Nada foi enviado\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
    expect(screen.getByText("O Google não aceita mais o acesso da Alice.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Conectar de novo" })).toBeInTheDocument();
  });

  it("aprovadas e recusadas contam o que saiu e o que não saiu", async () => {
    await abrirFila();
    autenticar.mockResolvedValueOnce({ success: true });
    fireEvent.click(screen.getAllByRole("button", { name: "Aprovar e enviar convite" })[0]);
    await waitFor(() => expect(servidor.pedidos.find((p) => p.id === "cv-corsa")?.estado).toBe("feita"));
    fireEvent.click(screen.getByRole("tab", { name: "Aprovadas" }));
    expect(await screen.findByText("Convite enviado")).toBeInTheDocument();
    expect(screen.getByText("Para Rogério")).toBeInTheDocument();
    expect(screen.getByText("Com a digital")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Pendentes 3" }));
    await screen.findByText("Almoço de Natal");
    fireEvent.click(screen.getAllByRole("button", { name: "Recusar" })[0]);
    await waitFor(() => expect(servidor.pedidos.find((p) => p.aba === "recusadas")).toBeTruthy());
    fireEvent.click(screen.getByRole("tab", { name: "Recusadas" }));
    expect(await screen.findByText("Ninguém recebeu nada. O evento continua só seu.")).toBeInTheDocument();
  });
});
