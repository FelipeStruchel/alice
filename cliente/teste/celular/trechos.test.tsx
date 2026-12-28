/**
 * "Ver trechos" no celular (desenho aprovado em 20/12, canvas "Alice: frentes"): as frentes de cada conversa abrem os
 * trechos dela; a tela em cartões com Tirar desta frente e Desfazer; e os estados (PC não respondeu, nenhum trecho,
 * erro ao tirar, finalizada).
 */
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AGORA_TRECHOS, servidorDeTrechos } from "../trechosFalso";

configure({ asyncUtilTimeout: 5000 });

let servidor = servidorDeTrechos();
const estado = { pcLigado: true };
// Uma api só (as telas dependem dela nos efeitos); ela fala com o servidor de cada teste.
const api = new ApiAlice(transporteLocal("", (u, i) => servidor.buscar(u, i)));
const conexao = {
  fase: "pareado" as const,
  api,
  get estado() {
    return { tipo: "pronto" as const, pcLigado: estado.pcLigado };
  },
  canal: { tentarAgora: () => {}, aoAvisar: () => () => {} },
  aparelho: { relay: "https://relay.exemplo.com" },
  desparear: vi.fn(),
};

vi.mock("../../src/celular/conexao", () => ({
  useConexao: () => conexao,
  useApi: () => api,
  ProvedorDeConexao: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("react-native-svg", () => {
  const Nada = () => null;
  return { default: Nada, Svg: Nada, Path: Nada, Circle: Nada, Rect: Nada };
});
vi.mock("expo-clipboard", () => ({ setStringAsync: async () => true }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

const { Trechos, diaDoTrecho } = await import("../../src/celular/telas/Trechos");
const { ConversasZap } = await import("../../src/celular/telas/WhatsApp");

const acoes = { voltar: vi.fn(), trocarFrente: vi.fn(), abrirFrente: vi.fn() };
const abrir = () => render(<Trechos conversa="marina" frente="natal" {...acoes} />);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(AGORA_TRECHOS));
  servidor = servidorDeTrechos();
  estado.pcLigado = true;
  for (const f of Object.values(acoes)) f.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Ver trechos no celular", () => {
  it("as frentes de cada conversa ligada abrem os trechos", async () => {
    const abrirTrechos = vi.fn();
    render(<ConversasZap voltar={() => {}} abrirTrechos={abrirTrechos} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ver os trechos de Marina em Natal 2026: 31 trechos" }));
    expect(abrirTrechos).toHaveBeenCalledWith("marina", "natal");
    expect(screen.getByRole("button", { name: "Ver os trechos de Marina em Rotina: 4 trechos" })).toBeInTheDocument();
    expect(screen.getByText("Ligada · 12 mensagens · nenhuma frente ainda")).toBeInTheDocument();
    expect(screen.getByText(/Toque numa frente para ver quais trechos da conversa entram nela\./)).toBeInTheDocument();
  });

  it("mostra os trechos em cartões, por dia, e troca de frente pelas abas", async () => {
    abrir();
    expect(await screen.findByText("Marina em Natal 2026")).toBeInTheDocument();
    expect(screen.getByText("31 trechos")).toBeInTheDocument();
    expect(screen.getByText("Hoje, 20/12")).toBeInTheDocument();
    expect(screen.getByText("Também em Rotina")).toBeInTheDocument();
    expect(screen.getByText("Mostrar mais 1 trecho")).toBeInTheDocument();
    expect(screen.getByText(/guarda as mensagens por 1 ano/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Rotina/ }));
    expect(acoes.trocarFrente).toHaveBeenCalledWith("rotina");
    fireEvent.click(screen.getByRole("link", { name: "Abrir a frente" }));
    expect(acoes.abrirFrente).toHaveBeenCalledWith("natal");
  });

  it("tirar desta frente e desfazer", async () => {
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: "Tirar de Natal 2026 o trecho de Marina das 09:21" }));
    const aviso = await screen.findByText(
      "Trecho tirado de Natal 2026. A Alice para de usá-lo nesta frente; a mensagem continua guardada.",
    );
    expect(aviso).toBeInTheDocument();
    expect(screen.getByText("30 trechos")).toBeInTheDocument();
    expect(servidor.pedidos).toContain("DELETE /api/whatsapp/conversas/marina/frentes/natal/trechos/n3");
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(screen.getByText("31 trechos")).toBeInTheDocument());
    expect(servidor.pedidos).toContain("POST /api/whatsapp/conversas/marina/frentes/natal/trechos/n3");
  });

  it("erro ao tirar: o trecho fica onde estava", async () => {
    servidor = servidorDeTrechos({ falharAoTirar: true });
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: /Tirar de Natal 2026 o trecho de Marina das 09:21/ }));
    expect(
      await screen.findByText("Não consegui tirar este trecho: a Alice não respondeu. Ele continua em Natal 2026."),
    ).toBeInTheDocument();
    expect(screen.getByText("31 trechos")).toBeInTheDocument();
  });

  it("PC desligado ou sem resposta: diz que nada foi mudado e tenta de novo", async () => {
    estado.pcLigado = false;
    abrir();
    expect(screen.getByText(/Os trechos ficam no PC/)).toBeInTheDocument();
    expect(servidor.pedidos.some((p) => p.includes("/frentes/natal"))).toBe(false);
    cleanup();
    estado.pcLigado = true;
    servidor = servidorDeTrechos({ falharAoCarregar: true });
    abrir();
    expect(await screen.findByText("Seu PC não respondeu.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("31 trechos")).toBeInTheDocument();
  });

  it("nenhum trecho e frente finalizada", async () => {
    servidor = servidorDeTrechos({ vazio: true });
    abrir();
    expect(await screen.findByText("Nenhum trecho desta conversa está em Natal 2026")).toBeInTheDocument();
    cleanup();
    servidor = servidorDeTrechos({ status: "finalizada" });
    abrir();
    expect(await screen.findByText("Natal 2026 foi finalizada.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tirar de Natal 2026/ })).toBeNull();
    const cartao = screen.getByText("Fechado! Eu levo o pavê de jabuticaba.");
    expect(within(cartao.parentElement as HTMLElement).getByText("Você")).toBeInTheDocument();
  });

  it("dias como no desenho", () => {
    const agora = new Date(AGORA_TRECHOS);
    expect(diaDoTrecho("2026-12-15T09:00:00-03:00", agora)).toBe("Terça, 15/12");
    expect(diaDoTrecho("2025-12-02T09:00:00-03:00", agora)).toBe("02/12/2025");
  });
});
