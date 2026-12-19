/** Conectores no celular: Mais leva à lista, e a agenda mostra conectada ou manda terminar no PC. */
import { fireEvent, render, screen } from "@testing-library/react";
import type { Conector } from "../../src/nucleo";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { servidorFalso } from "../servidorFalso";

const json = (d: unknown) => new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
let agenda: Conector;
const pedidos: string[] = [];
const base = servidorFalso();
const buscar = async (url: string, init: RequestInit = {}) => {
  const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
  const metodo = init.method ?? "GET";
  if (caminho.startsWith("/api/conectores")) pedidos.push(`${metodo} ${caminho}`);
  if (caminho === "/api/conectores") return json([agenda]);
  if (caminho === "/api/conectores/google-agenda" && metodo === "GET") return json(agenda);
  return base(url, init);
};

const conexao = {
  fase: "pareado" as const,
  api: new ApiAlice(transporteLocal("", buscar)),
  estado: { tipo: "pronto" as const, pcLigado: true },
  canal: { tentarAgora: () => {} },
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

function agendaCom(parcial: Partial<Conector>): Conector {
  return {
    nome: "google-agenda",
    titulo: "Google Agenda",
    situacao: "conectado",
    conta: "dono@exemplo.com",
    conectado_em: "2026-12-19T15:20:00-03:00",
    motivo: "",
    preferencias: { calendario: "primary", fuso: "America/Sao_Paulo", lembrete_minutos: 30 },
    lembretes_possiveis: [10, 30, 60, 1440],
    atividade: [{ em: "2026-12-19T18:32:00Z", texto: "Criou “Dentista” para 2026-12-23T14:00:00-03:00." }],
    pendentes: [],
    conexao: { fase: "nenhuma" },
    ...parcial,
  };
}

async function abrirAgenda() {
  render(<AppCelular />);
  fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
  fireEvent.click(await screen.findByRole("button", { name: /Conectores/ }));
  expect(await screen.findByRole("heading", { name: "Conectores" })).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: /Google Agenda/ }));
}

describe("conectores no celular", () => {
  it("agenda conectada: conta, regras e a última ação", async () => {
    agenda = agendaCom({});
    await abrirAgenda();
    expect(await screen.findByText("Conectado")).toBeInTheDocument();
    expect(screen.getByText(/dono@exemplo\.com, desde 19\/12\. Renova sozinho\./)).toBeInTheDocument();
    expect(screen.getByText("Com o seu sim")).toBeInTheDocument();
    expect(screen.getByText("30 min antes")).toBeInTheDocument();
    expect(screen.getByText(/Criou “Dentista”/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Desconectar" })).toBeInTheDocument();
  });

  it("agenda desconectada: termina no PC, sem pedir conexão pelo celular", async () => {
    agenda = agendaCom({ situacao: "desconectado", conta: "", atividade: [] });
    await abrirAgenda();
    expect(await screen.findByText("Termine no PC")).toBeInTheDocument();
    expect(pedidos.some((p) => p.endsWith("/conexao"))).toBe(false);
  });
});
