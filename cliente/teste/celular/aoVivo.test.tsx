/**
 * Resposta ao vivo no celular (design "Alice: pensando antes da resposta"): pensando, etapa real, Parar no lugar
 * do Enviar, o que chegou fica com "Tentar de novo" e a linha do que ela usou.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiAlice, ROTULO_MIN_MS, transporteLocal } from "../../src/nucleo";
import { dadosIniciais, servidorFalso } from "../servidorFalso";

const enc = new TextEncoder();
const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const base = servidorFalso(dadosIniciais());
let fluxo: ReadableStreamDefaultController<Uint8Array> | null = null;
const pedidos: string[] = [];
const buscar = async (url: string, init: RequestInit = {}) => {
  const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
  const metodo = init.method ?? "GET";
  if (metodo === "POST" && /\/mensagens$/.test(caminho)) {
    await base(url, init);
    const corpo = new ReadableStream<Uint8Array>({
      start: (c) => {
        fluxo = c;
      },
    });
    return new Response(corpo, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }
  if (metodo === "POST" && /\/parar$/.test(caminho)) {
    pedidos.push(caminho);
    return new Response(null, { status: 204 });
  }
  return base(url, init);
};
const mandar = (ev: string, d: unknown) => fluxo?.enqueue(enc.encode(`event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`));

// Os mocks abaixo são os mesmos de telas.test.tsx: mantenha os dois iguais.
const conexao = {
  fase: "pareado" as const,
  api: new ApiAlice(transporteLocal("", buscar)),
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

it("mostra pensando, a etapa real, para no meio e guarda o que ela usou", async () => {
  render(<AppCelular />);
  const caixa = await screen.findByLabelText("Mensagem para a Alice");
  fireEvent.change(caixa, { target: { value: "Tenho algo marcado na segunda de manhã?" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

  expect(await screen.findByText("Pensando")).toBeInTheDocument();
  const parar = await screen.findByRole("button", { name: "Parar a resposta" });
  await waitFor(() => expect(fluxo).not.toBeNull());
  mandar("etapa", { rotulo: "Olhando sua agenda", depois: "Olhou sua agenda" });
  await esperar(ROTULO_MIN_MS + 100);
  expect(await screen.findByText("Olhando sua agenda")).toBeInTheDocument();

  fireEvent.click(parar);
  await waitFor(() => expect(pedidos).toHaveLength(1));
  mandar("texto", { texto: "Tem, sim: às 9h" });
  mandar("parada", {});
  fluxo?.close();

  expect(await screen.findByText("Você parou a resposta aqui.")).toBeInTheDocument();
  expect(screen.getByText("Olhou sua agenda")).toBeInTheDocument();
  expect(screen.getByText(/Tem, sim: às 9h/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Enviar" })).toBeInTheDocument();
});
