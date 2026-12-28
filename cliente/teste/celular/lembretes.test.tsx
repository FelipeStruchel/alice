/** Lembretes no celular: o cartão, a lista com e sem o PC, e o aviso do sistema (quadros 15 a 27 de 28/12/2026). */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiAlice, type CartaoAlice, type Lembrete, transporteLocal } from "../../src/nucleo";
import { cartao, daqui, lembrete, servidorDeLembretes } from "../lembretesFalso";
import { sistema } from "../notificacoesFalsas";

const conexao = {
  fase: "pareado" as const,
  api: null as unknown as ApiAlice,
  estado: { tipo: "pronto" as const, pcLigado: true },
  canal: { tentarAgora: () => {}, aoAvisar: () => () => {} },
  aparelho: { relay: "https://relay.exemplo.com" },
  desparear: vi.fn(),
};
const cofre = new Map<string, string>();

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
  getItemAsync: async (k: string) => cofre.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => {
    if (v.length > 2048) throw new Error("grande demais para o Keychain");
    cofre.set(k, v);
  },
  deleteItemAsync: async (k: string) => void cofre.delete(k),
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

const { AppCelular } = await import("../../src/celular/App");

function abrir(
  lembretes: Lembrete[],
  op: { pcLigado?: boolean; avisa?: boolean; falha?: boolean; cartoes?: CartaoAlice[] } = {},
) {
  const s = servidorDeLembretes(lembretes, { cartoes: op.cartoes });
  s.estado.falhar = !!op.falha;
  conexao.api = new ApiAlice(transporteLocal("", s.buscar));
  conexao.estado = { tipo: "pronto", pcLigado: op.pcLigado ?? true };
  if (op.avisa !== undefined) cofre.set("alice.ajustes.v1", JSON.stringify({ digital: true, lembretes: op.avisa }));
  return { ...s, ...render(<AppCelular />) };
}
const tocar = async (name: string | RegExp, papel = "button") =>
  fireEvent.click(await screen.findByRole(papel, { name }));
async function irParaAvisos() {
  await tocar(/^Mais/, "tab");
  await tocar(/^Avisos/);
}

beforeEach(() => {
  cofre.clear();
  sistema.limpar();
});

describe("Avisos no celular", () => {
  const atrasado = () => lembrete({ id: "velho", titulo: "Mandar a foto do medidor", em: daqui(-90) });

  it("Mais mostra os atrasados; Feito risca, com Desfazer", async () => {
    const s = abrir([atrasado(), lembrete()]);
    expect(await screen.findByRole("tab", { name: "Mais, 1 lembrete atrasado" })).toBeInTheDocument();
    await irParaAvisos();
    expect(await screen.findByText("Atrasados · 1")).toBeInTheDocument();
    await tocar("Marcar como feito: Mandar a foto do medidor");
    expect(await screen.findByText("Feito.")).toBeInTheDocument();
    await tocar("Desfazer");
    await screen.findByRole("button", { name: "Marcar como feito: Mandar a foto do medidor" });
    expect(s.pedidos.map((p) => p.rota)).toEqual([
      "POST /api/lembretes/velho/feito",
      "POST /api/lembretes/acoes/a1/desfazer",
    ]);
  });

  it("Desfazer que não dá certo diz na barra", async () => {
    const s = abrir([atrasado()]);
    await irParaAvisos();
    await tocar("Marcar como feito: Mandar a foto do medidor");
    await screen.findByText("Feito.");
    s.estado.mudouDepois = true;
    await tocar("Desfazer");
    expect(await screen.findByText("Esse lembrete já mudou de novo depois disso.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
  });

  it("a ficha adia, e novo lembrete só cria com o quando entendido", async () => {
    const s = abrir([atrasado()]);
    await irParaAvisos();
    await tocar("Abrir lembrete: Mandar a foto do medidor");
    await tocar(/^Adiar: 1 hora/);
    expect(await screen.findByText(/^Adiado para /)).toBeInTheDocument();
    await tocar("Novo lembrete");
    fireEvent.change(await screen.findByLabelText("O que lembrar"), { target: { value: "Comprar ração" } });
    fireEvent.change(screen.getByLabelText("Quando"), { target: { value: "amanhã às 14h" } });
    await screen.findByText("Amanhã, terça, 29/12, às 14:00");
    await tocar("Criar lembrete");
    expect(await screen.findByText("Comprar ração")).toBeInTheDocument();
    expect(s.pedidos.map((p) => p.rota)).toEqual(["POST /api/lembretes/velho/adiar", "POST /api/lembretes"]);
  });

  it("sem o PC: a lista guardada abre, Feito espera na fila e chega quando ele volta", async () => {
    const a = atrasado();
    // Muitos, e com acento: a lista guardada passa do que o Keychain aceita num valor só.
    const outros = Array.from({ length: 12 }, (_, i) => lembrete({ id: `o${i}`, titulo: `Lição de violão ${i}` }));
    const primeira = abrir([a, lembrete(), ...outros]);
    await irParaAvisos();
    await screen.findByText("Pagar o boleto da internet");
    await waitFor(() => expect(Number(cofre.get("alice.lembretes.v1"))).toBeGreaterThan(1));
    primeira.unmount();

    const sem = abrir([a, lembrete()], { pcLigado: false });
    await irParaAvisos();
    expect(await screen.findByText("Lição de violão 7")).toBeInTheDocument();
    expect(await screen.findByText("O PC de casa está desligado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Novo lembrete" })).toHaveAttribute("aria-disabled", "true");
    await tocar("Marcar como feito: Mandar a foto do medidor");
    await screen.findByText("Feito.");
    expect(sem.pedidos).toEqual([]);
    sem.unmount();

    const volta = abrir([a, lembrete()]);
    await waitFor(() => expect(volta.pedidos).toHaveLength(1));
    expect(volta.pedidos[0]).toMatchObject({
      rota: "POST /api/lembretes/velho/feito",
      corpo: { ocorrencia: a.ocorrencia, em: expect.any(String) },
    });
    await waitFor(() => expect(cofre.get("alice.lembretes.fila.v1.0")).toBe("[]"));
  });

  it("vazio ensina a pedir", async () => {
    abrir([]);
    await irParaAvisos();
    expect(await screen.findByText("Nenhum lembrete ainda")).toBeInTheDocument();
  });

  it("não abriu na primeira vez: diz e tenta de novo", async () => {
    const s = abrir([lembrete()], { falha: true });
    await irParaAvisos();
    expect(await screen.findByText(/Eles continuam guardados no PC/)).toBeInTheDocument();
    s.estado.falhar = false;
    await tocar("Tentar de novo");
    expect(await screen.findByText("Pagar o boleto da internet")).toBeInTheDocument();
  });
});

describe("o aviso no próprio celular", () => {
  it("marca no sistema, com título, texto e a vez certa; desligar tira", async () => {
    const l = lembrete();
    abrir([l], { avisa: true });
    await waitFor(() => expect(sistema.marcadas).toHaveLength(1));
    expect(sistema.marcadas[0].content).toMatchObject({
      title: "Pagar o boleto da internet",
      categoryIdentifier: "lembrete",
      data: { lembrete: "l1", ocorrencia: l.ocorrencia },
    });
    await tocar(/^Mais/, "tab");
    fireEvent.click(await screen.findByLabelText("Lembretes avisam aqui"));
    await waitFor(() => expect(sistema.marcadas).toHaveLength(0));
  });

  it("Feito no aviso resolve e tira da tela; tocar no texto abre o lembrete", async () => {
    const l = lembrete({ em: daqui(-1) });
    const s = abrir([l], { avisa: true });
    const aviso = {
      identifier: "lembrete|l1|1|x",
      content: {
        title: l.titulo,
        body: "",
        categoryIdentifier: "lembrete",
        data: { lembrete: "l1", ocorrencia: l.em },
      },
      trigger: null,
    };
    sistema.naTela = [aviso];
    await screen.findByRole("tab", { name: "Mais, 1 lembrete atrasado" });
    sistema.tocar(aviso);
    expect(await screen.findByText("Escolher outra hora")).toBeInTheDocument();
    sistema.tocar(aviso, "feito");
    await waitFor(() =>
      expect(s.pedidos[0]).toEqual({ rota: "POST /api/lembretes/l1/feito", corpo: { ocorrencia: l.ocorrencia } }),
    );
    await waitFor(() => expect(sistema.naTela).toHaveLength(0));
  });

  it("notificações desligadas no aparelho: diz em Avisos e não marca nada", async () => {
    sistema.permitido = false;
    abrir([lembrete()], { avisa: true });
    await irParaAvisos();
    expect(await screen.findByText("Este celular não está avisando")).toBeInTheDocument();
    expect(sistema.marcadas).toHaveLength(0);
  });
});

describe("cartão na conversa do celular", () => {
  async function abrirConversa() {
    await tocar("Conversas");
    fireEvent.click(await screen.findByText("Vacina do Thor"));
  }

  it("cria só com o toque, e na primeira vez pergunta se avisa aqui também", async () => {
    const s = abrir([lembrete()], { cartoes: [cartao()] });
    await abrirConversa();
    await screen.findByText("Amanhã, terça, 29/12, às 9:00");
    expect(s.pedidos).toEqual([]);
    await tocar("Criar lembrete");
    expect(await screen.findByText("Lembrete criado")).toBeInTheDocument();
    await tocar("Avisar neste celular");
    await waitFor(() => expect(screen.queryByText("Quer o aviso neste celular também?")).toBeNull());
    await waitFor(() => expect(sistema.marcadas).toHaveLength(1));
    await tocar("Ver em Avisos");
    expect(await screen.findByText("Escolher outra hora")).toBeInTheDocument();
  });

  it("não deu: o cartão continua e tenta de novo", async () => {
    const s = abrir([], { cartoes: [cartao()] });
    await abrirConversa();
    await screen.findByRole("button", { name: "Criar lembrete" });
    s.estado.falhar = true;
    await tocar("Criar lembrete");
    expect(await screen.findByText("Não consegui criar o lembrete agora. Tente de novo.")).toBeInTheDocument();
    s.estado.falhar = false;
    await tocar("Tentar de novo");
    expect(await screen.findByText("Lembrete criado")).toBeInTheDocument();
  });

  it("vários: desmarcar muda a conta e o que vai", async () => {
    const [i] = cartao().itens;
    const s = abrir([], { cartoes: [cartao({ itens: [i, { ...i, titulo: "Levar o Thor para a vacina" }] })] });
    await abrirConversa();
    await screen.findByRole("button", { name: "Criar os 2" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Criar: Pagar o boleto da internet" }));
    await tocar("Criar lembrete");
    await waitFor(() => expect(s.pedidos[0]?.corpo).toEqual({ quais: [1] }));
  });
});
