/**
 * Cofre, dados e notas no celular: a digital antes de qualquer valor aparecer ou sair, o PC desligado e os cartões da
 * conversa.
 */
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { type OpcoesGuardados, pedidosDeLogin, pedidosDeSegredo, servidorDeGuardados } from "../guardadosFalso";
import { servidorFalso } from "../servidorFalso";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

let servidor = servidorDeGuardados(servidorFalso());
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
let bloqueio = 3;
const autenticar = vi.fn(async (_: unknown): Promise<{ success: boolean; error?: string }> => ({ success: true }));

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
  getEnrolledLevelAsync: async () => bloqueio,
  SecurityLevel: { NONE: 0 },
  authenticateAsync: (o: unknown) => autenticar(o),
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: async () => true }));
vi.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false }, vi.fn()] }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

const { falso } = await import("../../src/celular/arquivos/aparelho.web");
const { AppCelular } = await import("../../src/celular/App");

beforeEach(() => {
  autenticar.mockClear();
  autenticar.mockImplementation(async () => ({ success: true }));
  bloqueio = 3;
  conexao.estado = { tipo: "pronto", pcLigado: true };
});

async function abrir(o: OpcoesGuardados, ...passos: (string | RegExp)[]) {
  servidor = servidorDeGuardados(servidorFalso(), o);
  render(<AppCelular />);
  for (const p of passos) await tocar(p);
}
async function tocar(nome: string | RegExp) {
  const achar = () => {
    for (const papel of ["button", "tab", "radio", "menuitem"] as const) {
      const [el] = screen.queryAllByRole(papel, { name: nome });
      if (el) return el;
    }
    throw new Error(`não achei ${nome}`);
  };
  fireEvent.click(await waitFor(achar));
}
const escrever = (rotulo: string, valor: string) =>
  fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
const mandado = (fim: string) => servidor.mandados.find((m) => m.caminho.endsWith(fim));

describe("cofre", () => {
  it("guarda um login e volta para a lista", async () => {
    await abrir({}, "Mais", /^Cofre de segredos/, "Guardar um segredo");
    escrever("Nome", "Conta de água");
    escrever("Site", "agua.exemplo.com.br");
    escrever("Senha", "segredo-123");
    await tocar("Guardar no cofre");
    expect(await screen.findByText("Conta de água está no cofre.")).toBeInTheDocument();
    expect(mandado("/api/cofre")?.corpo).toMatchObject({ campos: [{ nome: "", valor: "segredo-123" }] });
    expect(document.body.innerHTML).not.toContain("segredo-123");
  });

  it("mostrar pede a digital, e sem ela nada vai ao PC", async () => {
    autenticar.mockImplementation(async () => ({ success: false, error: "user_cancel" }));
    await abrir({}, "Mais", /^Cofre de segredos/, /Plano de saúde/, "Mostrar Carteirinha");
    await waitFor(() => expect(autenticar).toHaveBeenCalled());
    expect(mandado("/mostrar")).toBeUndefined();
    autenticar.mockImplementation(async () => ({ success: true }));
    await tocar("Mostrar Carteirinha");
    expect(await screen.findByText(/0421 7788 1200/)).toBeInTheDocument();
    expect(mandado("/mostrar")?.corpo).toMatchObject({ campo: "Carteirinha", confirmado_com: "digital" });
    // copiado, dá para limpar antes de um minuto
    await tocar("Copiar Carteirinha");
    await waitFor(() => expect(falso.copiado).toEqual({ texto: "0421 7788 1200" }));
    await tocar("Limpar já");
    await waitFor(() => expect(falso.copiado).toEqual({ texto: "" }));
  });

  it("num celular sem bloqueio de tela, nada do cofre aparece", async () => {
    bloqueio = 0;
    await abrir({}, "Mais", /^Cofre de segredos/, /Plano de saúde/, "Mostrar Carteirinha");
    await waitFor(() => expect(screen.getByRole("button", { name: "Mostrar Carteirinha" })).toBeEnabled());
    expect(autenticar).not.toHaveBeenCalled();
    expect(mandado("/mostrar")).toBeUndefined();
  });

  it("com o PC desligado, diz onde o cofre fica", async () => {
    conexao.estado = { tipo: "pronto", pcLigado: false };
    await abrir({}, "Mais", /^Cofre de segredos/);
    expect(await screen.findByText(/O cofre fica no seu PC/)).toBeInTheDocument();
    expect(screen.queryByText("Conta de luz")).toBeNull();
  });
});

describe("pedidos", () => {
  it("liberar um login: escolhe o prazo e confirma com a digital", async () => {
    await abrir({ pedidos: pedidosDeSegredo().slice(0, 1) }, /^Aprovações/, "Escolher por quanto tempo", "Por 7 dias");
    await tocar("Liberar");
    await waitFor(() => expect(mandado("/liberar")?.corpo).toEqual({ prazo: "dias", confirmado_com: "digital" }));
  });

  it("entrar com o login do cofre", async () => {
    await abrir({ pedidos: pedidosDeLogin().slice(0, 1) }, /^Aprovações/);
    expect(await screen.findByRole("radio", { name: /Conta de luz/ })).toBeInTheDocument();
    expect(screen.queryByLabelText("Senha")).toBeNull();
    await tocar("Entrar");
    await waitFor(() =>
      expect(mandado("/navegador/preencher")?.corpo).toEqual({
        enviar: true,
        item: "luz",
        nao_perguntar: false,
        confirmado_com: "digital",
      }),
    );
  });

  it("desistir da digital não manda a senha que ele digitou", async () => {
    autenticar.mockImplementation(async () => ({ success: false, error: "user_cancel" }));
    await abrir({ pedidos: pedidosDeLogin().slice(0, 1) }, /^Aprovações/, "Usar outro login");
    fireEvent.change(await screen.findByLabelText("Senha"), { target: { value: "segredo-123" } });
    await tocar("Entrar");
    await waitFor(() => expect(autenticar).toHaveBeenCalled());
    expect(mandado("/navegador/preencher")).toBeUndefined();
  });

  it("um site que imita o do login não recebe nada", async () => {
    await abrir({ pedidos: pedidosDeLogin().slice(-1) }, /^Aprovações/);
    expect(await screen.findByText(/Pode ser golpe/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Entrar" })).toBeNull();
  });
});

describe("dados e conversa", () => {
  it("a linha do que ela guardou: proteger pergunta, e Não guardar tira", async () => {
    await abrir({ conversa: ["dado"] }, "Conversas", /Previsão do tempo/);
    expect(await screen.findByText(/Carro, Placa: ABC1D23/)).toBeInTheDocument();
    await tocar("Proteger");
    expect(await screen.findByText("Proteger Placa no cofre?")).toBeInTheDocument();
    await tocar("Cancelar");
    await tocar("Não guardar");
    await waitFor(() => expect(screen.queryByText(/Carro, Placa: ABC1D23/)).toBeNull());
  });

  it("o que parecia segredo aparece escondido", async () => {
    await abrir({ conversa: ["escondido"] }, "Conversas", /Previsão do tempo/);
    expect(await screen.findByText(/escondido por segurança/)).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("REDIGIDO");
    expect(within(document.body).getByRole("button", { name: "Apagar de vez" })).toBeInTheDocument();
  });
});
