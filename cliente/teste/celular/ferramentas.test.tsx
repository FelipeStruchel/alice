/** Ferramentas no celular: aprovar, editar, a digital para o que não dá para liberar, o histórico e as permissões. */
import { configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { DISCOS, em, type OpcoesFerramentas, servidorDeFerramentas } from "../ferramentasFalso";
import { servidorComFila } from "../servidorAprovacoes";

configure({ asyncUtilTimeout: 5000 });

const novo = (o: OpcoesFerramentas = {}) => servidorDeFerramentas(servidorComFila().buscar, o);
let servidor = novo();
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

const tocar = async (nome: string | RegExp, papel = "button") =>
  fireEvent.click((await screen.findAllByRole(papel, { name: nome }))[0]);

async function abrir(o: OpcoesFerramentas = {}) {
  servidor = novo(o);
  autenticar.mockClear();
  render(<AppCelular />);
}

describe("ferramentas no celular", () => {
  it("aprova na hora o que dá para liberar, com o que a tela mostrou", async () => {
    await abrir();
    await tocar(/^Aprovações/, "tab");
    await screen.findByText("Você pediu na conversa Consulta do Thor");
    await tocar("Aprovar");
    await waitFor(() =>
      expect(servidor.mandados[0]).toMatchObject({ caminho: "/api/aprovacoes/f-thor/aprovar", corpo: { visto: "m1" } }),
    );
    expect(autenticar).not.toHaveBeenCalled();
  });

  it("apagar pede a digital, e sem ela nada vai", async () => {
    autenticar.mockResolvedValueOnce({ success: false, error: "authentication_failed" } as never);
    await abrir();
    await tocar(/^Aprovações/, "tab");
    autenticar.mockResolvedValueOnce({ success: false, error: "authentication_failed" } as never);
    await tocar("Apagar o evento");
    expect(await screen.findByText("Não reconheci a digital")).toBeInTheDocument();
    expect(servidor.mandados).toHaveLength(0);
    autenticar.mockReset();
    autenticar.mockResolvedValue({ success: true });
    await tocar("Usar a senha do celular");
    await waitFor(() =>
      expect(servidor.mandados[0]).toMatchObject({
        caminho: "/api/aprovacoes/f-almoco/aprovar",
        corpo: { confirmado_com: "pin", visto: "m1" },
      }),
    );
  });

  it("edita, vê o choque, volta ao dela e aprova com a mudança", async () => {
    await abrir();
    await tocar(/^Aprovações/, "tab");
    await tocar("Editar");
    expect(await screen.findByRole("heading", { name: "Mudar o evento" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Começa"), { target: { value: "11:30" } });
    expect(await screen.findByText("Bate com Almoço com a Marina, às 11:45.")).toBeInTheDocument();
    await tocar("Voltar ao dela");
    expect(screen.getByLabelText("Começa")).toHaveValue("11:00");
    fireEvent.change(screen.getByLabelText("Começa"), { target: { value: "11:30" } });
    await tocar(/Não perguntar mais para mudar eventos/, "checkbox");
    await tocar("Aprovar com a mudança");
    await waitFor(() =>
      expect(servidor.mandados.find((m) => m.caminho.endsWith("/aprovar"))?.corpo).toEqual({
        campos: { das: "11:30" },
        nao_perguntar: true,
        visto: "m1",
      }),
    );
  });

  it("Conectores leva ao que ela fez e ao que ela faz sem perguntar", async () => {
    const { marca: _, ...c } = DISCOS;
    await abrir({ deFora: [{ ...c, conferido_em: em("9:00"), mudou: true, queda: null }] });
    await tocar(/^Mais/, "tab");
    await tocar(/^Conectores/);
    expect(await screen.findByText("Mudou. Confira no computador.")).toBeInTheDocument();
    await tocar("O que a Alice fez");
    await tocar(/Criou Sessão 12/);
    await tocar("Desfazer");
    await waitFor(() => expect(servidor.mandados[0].caminho).toBe("/api/portao/acoes/h3/desfazer"));
    await tocar("Conectores");
    await tocar("O que ela faz sem perguntar");
    await tocar("Tirar: Mudar eventos que são só seus");
    expect(await screen.findByText("Ela volta a perguntar para mudar eventos que são só seus.")).toBeInTheDocument();
    await tocar("Desfazer");
    expect(await screen.findByRole("button", { name: "Tirar: Mudar eventos que são só seus" })).toBeInTheDocument();
  });
});
