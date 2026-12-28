/**
 * Navegador da Alice no celular: os cartões na fila, a ação que envia (com a digital), o login com a senha (com a
 * digital), o código, o aviso de site trocado, o desafio de imagem e Mais > Navegador com Entrar num site.
 */
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { servidorComNavegador } from "../servidorNavegador";

configure({ asyncUtilTimeout: 5000 });

let servidor = servidorComNavegador();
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
  servidor = servidorComNavegador();
  autenticar.mockClear();
});
vi.setConfig({ testTimeout: 20000 });

async function abrirFila() {
  render(<AppCelular />);
  fireEvent.click(await screen.findByRole("tab", { name: /Aprovações/ }));
  return screen.findByText("Sem frente · 2 ações e 2 passos seus");
}

describe("navegador no celular", () => {
  it("cartões na fila e a ação que envia pede a digital", async () => {
    await abrirFila();
    expect(screen.getByText("Esse passo é no computador.")).toBeInTheDocument();
    expect(screen.getAllByText(/^Vence às/).length).toBe(2);
    fireEvent.click(screen.getAllByRole("button", { name: "Ver e aprovar" })[1]);
    expect(await screen.findByText("Clicar em “Enviar”")).toBeInTheDocument();
    expect(screen.getByText("Enviar, comprar, postar e excluir pedem a digital.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aprovar com a digital" }));
    await waitFor(() => expect(autenticar).toHaveBeenCalled());
    await waitFor(() =>
      expect(servidor.feitos.find((f) => f.caminho === "/api/aprovacoes/a-enviar/aprovar")?.corpo).toEqual({
        confirmado_com: "digital",
      }),
    );
  });

  it("login: senha com a digital, depois o código", async () => {
    servidor.preencherVai("proximo_passo");
    await abrirFila();
    fireEvent.click(screen.getByRole("button", { name: "Preencher" }));
    expect(await screen.findByText(/Sua senha vai para/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("E-mail ou celular"), { target: { value: "felipe@exemplo.com" } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "segredo-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Preencher com a digital" }));
    expect(await screen.findByText("Código de verificação")).toBeInTheDocument();
    expect(autenticar).toHaveBeenCalled();
    const envio = servidor.feitos.find((f) => f.caminho === "/api/aprovacoes/a-login/navegador/preencher");
    expect(envio?.corpo).toEqual({
      usuario: "felipe@exemplo.com",
      senha: "segredo-123",
      enviar: true,
      confirmado_com: "digital",
    });
    expect(screen.getByText(/Seu código vai para/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Código"), { target: { value: "482913" } });
    servidor.preencherVai("entrou");
    fireEvent.click(screen.getByRole("button", { name: "Preencher e entrar" }));
    await waitFor(() =>
      expect(servidor.feitos.find((f) => f.caminho === "/api/aprovacoes/a-codigo/navegador/preencher")?.corpo).toEqual({
        codigo: "482913",
        enviar: true,
      }),
    );
  });

  it("aba mudou de site: não preenchi nada", async () => {
    servidor.preencherVai("dominio_mudou");
    await abrirFila();
    fireEvent.click(screen.getByRole("button", { name: "Preencher" }));
    fireEvent.change(await screen.findByLabelText("Senha"), { target: { value: "segredo-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Preencher com a digital" }));
    expect(await screen.findByText("Não preenchi nada")).toBeInTheDocument();
    expect(screen.getByText(/amazon-conta-segura.net/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar no endereço oficial" })).toBeInTheDocument();
  });

  it("desafio de imagem fica para o computador", async () => {
    await abrirFila();
    fireEvent.click(screen.getByRole("button", { name: "Ver" }));
    expect(await screen.findByText("Esse passo é no computador.", { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Já resolvi pelo computador" }));
    await waitFor(() =>
      expect(servidor.feitos.some((f) => f.caminho === "/api/aprovacoes/a-desafio/aprovar")).toBe(true),
    );
  });

  it("Mais > Navegador: parar e entrar num site", async () => {
    render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /Navegador/ }));
    expect(await screen.findByText("Conectado no perfil da Alice")).toBeInTheDocument();
    expect(screen.getByText("github.com")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Entrar num site" }));
    fireEvent.change(screen.getByLabelText("Qual site?"), { target: { value: "amazon.com.br" } });
    fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
    expect(await screen.findByText(/Sua senha vai para/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aprovações" }));
    fireEvent.click(await screen.findByRole("button", { name: "Parar o navegador" }));
    expect(await screen.findByText("Parado")).toBeInTheDocument();
    expect(within(document.body).getByRole("button", { name: "Retomar" })).toBeInTheDocument();
  });
});
