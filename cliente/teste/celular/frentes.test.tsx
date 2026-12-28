/**
 * Frentes no celular: renderiza o app de verdade (react-native-web, no jsdom) contra o servidor falso com os
 * exemplos do design aprovado e percorre lista, frente, demanda, relatório e sugestão.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { dadosDeFrentes } from "../frentesFalso";
import { dadosIniciais, servidorFalso } from "../servidorFalso";

const novaApi = () => new ApiAlice(transporteLocal("", servidorFalso(dadosIniciais(), { frentes: dadosDeFrentes() })));

const conexao = {
  fase: "pareado" as const,
  api: novaApi(),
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

beforeEach(() => {
  conexao.api = novaApi();
});

async function abrirAba() {
  render(<AppCelular />);
  fireEvent.click(await screen.findByRole("tab", { name: "Frentes" }));
  return screen.findByText("Natal 2026");
}

async function abrirNatal() {
  fireEvent.click(await abrirAba());
  return screen.findByText(/Você leva o/);
}

describe("frentes no celular", () => {
  it("a barra tem Conversas, Frentes e Mais (Aprovações ainda não)", async () => {
    render(<AppCelular />);
    const abas = await screen.findAllByRole("tab");
    expect(abas.map((a) => a.textContent)).toEqual(["Conversas", "Frentes", "Mais"]);
  });

  it("lista as ativas com a sugestão no topo e filtra pausadas e finalizadas", async () => {
    await abrirAba();
    expect(screen.getByRole("button", { name: /^Ativas\s*4/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pausadas\s*1/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Finalizadas\s*2/ })).toBeInTheDocument();
    expect(screen.getByText("Criar a frente Carro?")).toBeInTheDocument();
    expect(screen.getByText("1 relatório novo")).toBeInTheDocument();
    expect(screen.getByText("2 esperam você")).toBeInTheDocument();
    expect(screen.getByText("4 tarefas agendadas")).toBeInTheDocument();
    expect(screen.getByText("Relatório pronto")).toBeInTheDocument();
    expect(screen.queryByText("Reforma da varanda")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Pausadas\s*1/ }));
    expect(await screen.findByText("Reforma da varanda")).toBeInTheDocument();
    expect(screen.getByText("Não recebe demandas")).toBeInTheDocument();
    expect(screen.getByText("Pausada não recebe demandas novas nem roda tarefas agendadas.")).toBeInTheDocument();
    expect(screen.queryByText("Natal 2026")).not.toBeInTheDocument();
    expect(screen.queryByText("Criar a frente Carro?")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Finalizadas\s*2/ }));
    expect(await screen.findByText("Imposto de renda 2026")).toBeInTheDocument();
    expect(screen.getByText("Aniversário da Marina")).toBeInTheDocument();
    expect(screen.getAllByText("Relatório final")).toHaveLength(2);
  });

  it("abre a frente com resumo marcado, o que espera você, relatório novo e demandas", async () => {
    await abrirNatal();
    expect(screen.getByText("pavê de jabuticaba")).toBeInTheDocument(); // marca da memória
    expect(screen.getByText("2 coisas esperam você")).toBeInTheDocument();
    expect(screen.getByText("Relatório novo")).toBeInTheDocument();
    expect(screen.getByText("Demandas · 3")).toBeInTheDocument();
    expect(screen.getByText("Ajustar a lista de compras para 14 pessoas")).toBeInTheDocument();
    expect(screen.getByText("Proposta")).toBeInTheDocument();
    expect(screen.getByText("Em andamento")).toBeInTheDocument();
    expect(screen.getByText("Concluída")).toBeInTheDocument();
    expect(screen.getByText("Chats ligados · 4")).toBeInTheDocument();
    expect(screen.getByText("· WhatsApp · 6 trechos")).toBeInTheDocument();
    expect(screen.getByText("· grupo · 11 trechos")).toBeInTheDocument();
    expect(screen.getByText("Tarefas agendadas · 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deixar uma demanda" })).toBeInTheDocument();

    // aprovar a proposta da Alice com uma das opções
    fireEvent.click(screen.getByText("Ajustar a lista de compras para 14 pessoas"));
    fireEvent.click(await screen.findByRole("button", { name: "Aprovar, dobrando" }));
    expect(await screen.findByText("Na fila")).toBeInTheDocument();
    expect(screen.getByText("1 coisa espera você")).toBeInTheDocument();
  });

  it("deixa uma demanda e ela aparece na frente", async () => {
    await abrirNatal();
    fireEvent.click(screen.getByRole("button", { name: "Deixar uma demanda" }));
    expect(await screen.findByText("Nova demanda")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument(); // tela cheia, sem abas
    fireEvent.change(screen.getByLabelText("O que a Alice deve fazer"), {
      target: { value: "Vê o preço da jabuticaba congelada" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Amanhã cedo" }));
    fireEvent.click(screen.getByRole("button", { name: "Deixar com a Alice" }));
    expect(await screen.findByText("Demandas · 4")).toBeInTheDocument();
    expect(screen.getByText("Vê o preço da jabuticaba congelada")).toBeInTheDocument();
    expect(screen.getByText("Na fila")).toBeInTheDocument();
  });

  it("frente pausada mostra o erro da Alice ao deixar demanda", async () => {
    await abrirAba();
    fireEvent.click(await screen.findByRole("button", { name: /^Pausadas\s*1/ }));
    fireEvent.click(await screen.findByText("Reforma da varanda"));
    fireEvent.click(await screen.findByRole("button", { name: "Deixar uma demanda" }));
    fireEvent.change(await screen.findByLabelText("O que a Alice deve fazer"), {
      target: { value: "Pedir um terceiro orçamento" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Deixar com a Alice" }));
    expect(await screen.findByText("frente pausada ou finalizada não recebe demandas novas")).toBeInTheDocument();
    expect(screen.getByText("Nova demanda")).toBeInTheDocument();
  });

  it("o relatório mostra o que fiz, os itens e marca como lido", async () => {
    await abrirNatal();
    fireEvent.click(screen.getByText("Relatório novo"));
    expect(await screen.findByText("O que fiz:")).toBeInTheDocument();
    expect(screen.getByText("O que falta com você:")).toBeInTheDocument();
    expect(screen.getByText("R$ 139")).toBeInTheDocument();
    expect(screen.getByText("levou 38 min", { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Como a Alice chegou nisso" }));
    expect(await screen.findByText(/Abriu 4 lojas no navegador/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Marcar como lido" }));
    // volta para a frente, sem o relatório novo
    expect(await screen.findByText("1 coisa espera você")).toBeInTheDocument();
    expect(screen.queryByText("Relatório novo")).not.toBeInTheDocument();
  });

  it("a sugestão cria a frente só com os trechos marcados e a tarefa", async () => {
    const pedidos: { caminho: string; corpo: unknown }[] = [];
    const servidor = servidorFalso(dadosIniciais(), { frentes: dadosDeFrentes() });
    conexao.api = new ApiAlice(
      transporteLocal("", async (url, init) => {
        if (init?.method === "POST")
          pedidos.push({ caminho: new URL(url, "http://x").pathname, corpo: JSON.parse(String(init.body ?? "null")) });
        return servidor(url, init);
      }),
    );
    await abrirAba();
    fireEvent.click(screen.getByText("Criar a frente Carro?"));
    expect(await screen.findByText("Trechos · 4 de 5")).toBeInTheDocument();
    expect(screen.getByText("A Alice deixou desmarcado: parece ser sobre o carro do Tio Jorge.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Criar com 4 trechos e 1 tarefa" })).toBeInTheDocument();

    // desmarca um trecho e troca o nome
    fireEvent.click(screen.getByRole("checkbox", { name: /Fechado, sexta 8h/ }));
    expect(await screen.findByText("Trechos · 3 de 5")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Carro e IPVA" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar com 3 trechos e 1 tarefa" }));

    expect(await screen.findByText("Carro e IPVA")).toBeInTheDocument();
    const aceitar = pedidos.find((p) => p.caminho.endsWith("/aceitar"));
    expect(aceitar?.corpo).toEqual({
      nome: "Carro e IPVA",
      cor: "azul",
      trechos: ["e-c1", "e-c2", "e-c4"],
      com_tarefa: true,
    });
  });

  it("recusar a sugestão volta para a lista sem ela", async () => {
    await abrirAba();
    fireEvent.click(screen.getByText("Criar a frente Carro?"));
    fireEvent.click(await screen.findByRole("button", { name: "Recusar" }));
    expect(await screen.findByText("Natal 2026")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Criar a frente Carro?")).not.toBeInTheDocument());
  });
});
