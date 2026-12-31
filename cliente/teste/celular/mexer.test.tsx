/** O Mexer no PC no celular: só tira poder, o plano pede a digital, e o que ele pediu espera o PC ligar. */
import { act, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { inteiroLigado, type OpcoesMexer, servidorDoMexer } from "../mexerFalso";
import { servidorComFila } from "../servidorAprovacoes";

configure({ asyncUtilTimeout: 3000 });

const cofre = new Map<string, string>();
let servidor = servidorDoMexer(servidorComFila().buscar);
let api = new ApiAlice(transporteLocal("", servidor.buscar));
const montarConexao = (pcLigado: boolean) => ({
  fase: "pareado" as const,
  api,
  estado: { tipo: "pronto" as const, pcLigado },
  canal: { tentarAgora: () => {}, aoAvisar: () => () => {} },
  aparelho: { relay: "https://relay.exemplo.com" },
  desparear: vi.fn(),
});
let conexao = montarConexao(true);
const ouvintes = new Set<() => void>();
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
};
const ligarPc = (sim: boolean) =>
  act(async () => {
    conexao = montarConexao(sim);
    for (const f of ouvintes) f();
  });
const autenticar = vi.fn(async (_: unknown) => ({ success: true }));

vi.mock("../../src/celular/conexao", () => ({
  useConexao: () => useSyncExternalStore(ouvir, () => conexao),
  useApi: () => api,
  ProvedorDeConexao: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("expo-font", () => ({ useFonts: () => [true] }));
vi.mock("react-native-svg", () => {
  const Nada = () => null;
  return { default: Nada, Svg: Nada, Path: Nada, Circle: Nada, Rect: Nada };
});
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => cofre.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void cofre.set(k, v),
  deleteItemAsync: async () => {},
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
}));
vi.mock("expo-local-authentication", () => ({
  hasHardwareAsync: async () => true,
  isEnrolledAsync: async () => true,
  authenticateAsync: (o: unknown) => autenticar(o),
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: async () => true }));
vi.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false }, vi.fn()] }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

const { AppCelular } = await import("../../src/celular/App");

const tocar = async (nome: string | RegExp, papel = "button") =>
  fireEvent.click((await screen.findAllByRole(papel, { name: nome }))[0]);
const mandou = (caminho: string) => servidor.mandados.filter((m) => m.caminho === caminho);

async function abrir(o: OpcoesMexer = {}) {
  servidor = servidorDoMexer(servidorComFila().buscar, o);
  api = new ApiAlice(transporteLocal("", servidor.buscar));
  conexao = montarConexao(true);
  autenticar.mockClear();
  render(<AppCelular />);
}
async function conversa(...quais: string[]) {
  await abrir({ conversa: quais });
  await tocar("Conversas");
  await tocar(/^Mexer no PC/);
}
async function painel(o: OpcoesMexer = {}) {
  await abrir(o);
  await tocar(/^Mais/, "tab");
  await tocar(/^Conectores/);
  await tocar(/^Mexer no PC/);
  await screen.findByText("Pastas liberadas");
}

describe("Mexer no PC no celular", () => {
  it("passa uma pasta para só ler e tira o acesso; escrever e liberar não aparecem", async () => {
    await painel();
    await tocar("Mais ações: Downloads");
    expect(screen.queryByText(/escrever$/i)).toBeNull();
    await tocar("Mudar para só ler", "menuitem");
    await waitFor(() => expect(mandou("/api/mexer/pastas/downloads/modo")[0]?.corpo).toEqual({ modo: "ler" }));
    await tocar("Mais ações: RPG");
    await tocar("Tirar o acesso", "menuitem");
    await tocar("Tirar");
    await waitFor(() => expect(servidor.painel().pastas.map((p) => p.id)).toEqual(["downloads", "notas"]));
    expect(screen.getByText(/Só dá para ligar no computador/)).toBeInTheDocument();
  });

  it("tirar com o PC desligado vale assim que ele liga", async () => {
    await painel();
    await ligarPc(false);
    expect(await screen.findByText(/Estas são as pastas da última vez/)).toBeInTheDocument();
    await tocar("Mais ações: RPG");
    await tocar("Tirar o acesso", "menuitem");
    await tocar("Tirar");
    expect(mandou("/api/mexer/pastas/rpg/tirar")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Mais ações: RPG" })).toBeNull();
    await ligarPc(true);
    await waitFor(() => expect(mandou("/api/mexer/pastas/rpg/tirar")).toHaveLength(1));
  });

  it("o plano pede a digital e manda só o que ficou marcado", async () => {
    await conversa("plano");
    await tocar("Ver o plano");
    await tocar("Incluir nfe-3391.pdf", "checkbox");
    await tocar("Arrumar 36 arquivos");
    await waitFor(() => expect(autenticar).toHaveBeenCalled());
    await waitFor(() =>
      expect(mandou("/api/aprovacoes/plano/aprovar")[0]?.corpo).toMatchObject({
        confirmado_com: "digital",
        visto: "m1",
      }),
    );
    const { campos } = mandou("/api/aprovacoes/plano/aprovar")[0].corpo as { campos: { fora: string } };
    expect(campos.fora.split(",")).toHaveLength(2);
  });

  it("deixar escrever numa pasta só de ler vale uma vez, e diz isso", async () => {
    await conversa("escrever");
    expect(await screen.findByText(/O seu sim vale só desta vez/)).toBeInTheDocument();
    await tocar("Criar");
    await waitFor(() =>
      expect(mandou("/api/aprovacoes/escrever/aprovar")[0]?.corpo).toMatchObject({
        campos: { escrever: "uma" },
        nao_perguntar: false,
      }),
    );
  });

  it("o que ele pede com o PC desligado fica anotado, e vai quando ele liga", async () => {
    await conversa("plano");
    await screen.findByText("Arrumar 38 arquivos em Downloads?");
    await ligarPc(false);
    const escrever = async (t: string) => {
      fireEvent.change(await screen.findByLabelText("Mensagem para a Alice"), { target: { value: t } });
      await tocar("Enviar");
    };
    await escrever("deixa pra lá");
    await escrever("monta a sessão 13");
    expect(await screen.findAllByText(/Anotei e faço quando ele ligar/)).toHaveLength(2);
    await tocar("Não precisa mais");
    expect(screen.queryByText("deixa pra lá")).toBeNull();
    expect(mandou("/api/conversas/mexer/mensagens")).toHaveLength(0);
    await ligarPc(true);
    await waitFor(() =>
      expect(mandou("/api/conversas/mexer/mensagens").map((m) => m.corpo)).toEqual([{ texto: "monta a sessão 13" }]),
    );
  });

  it("o PC inteiro só liga no computador: o celular deixa o pedido lá, e desliga sem a digital", async () => {
    await conversa("inteiro");
    await tocar("Deixar pronto no PC");
    expect(await screen.findByText(/Deixei o aviso no PC de casa/)).toBeInTheDocument();
    expect(mandou("/api/perguntas/av")[0]?.corpo).toEqual({ como: "no_pc" });
    expect(servidor.mandados.some((m) => m.caminho.startsWith("/api/no-pc/"))).toBe(false);
  });

  it("a faixa na conversa desliga o PC inteiro na hora", async () => {
    await abrir({ conversa: ["comando"], painel: inteiroLigado() });
    await tocar("Conversas");
    await tocar(/^Mexer no PC/);
    expect(await screen.findByText("PC inteiro ligado até meia-noite")).toBeInTheDocument();
    await tocar("Desligar o PC inteiro");
    await waitFor(() => expect(servidor.painel().inteiro.ligado).toBe(false));
    expect(autenticar).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText("PC inteiro ligado até meia-noite")).toBeNull());
  });
});
