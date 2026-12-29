/** O Navegador como peça no celular: a linha em cada estado, ligar no PC, a versão nova e falta o Chrome. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PecaNavegador, Pedido, ResumoNavegador, ResumoWhatsApp } from "../../src/nucleo";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { pecaFalsa } from "../pecaNavegadorFalsa";
import { servidorFalso } from "../servidorFalso";

const json = (d: unknown) => new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
let zap: Partial<ResumoWhatsApp> | null = null;
let nav: ResumoNavegador | null = null;
let fila: Pedido[] = [];
let peca: PecaNavegador | null = null;
const pedidos: string[] = [];
const base = servidorFalso();
const buscar = async (url: string, init: RequestInit = {}) => {
  const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
  const metodo = init.method ?? "GET";
  if (caminho.startsWith("/api/conectores") || caminho.startsWith("/api/navegador"))
    pedidos.push(`${metodo} ${caminho}`);
  if (caminho === "/api/navegador/peca" && peca) return json(peca);
  const acao = /^\/api\/navegador\/peca\/([a-z_]+)$/.exec(caminho);
  if (acao && peca) return json(peca);
  if (caminho === "/api/conectores") return json([]);
  if (caminho === "/api/whatsapp" && zap) return json({ conversas: 3, ligadas: 1, ...zap });
  if (caminho === "/api/navegador" && nav) return json(nav);
  if (caminho === "/api/navegador/retomar" && nav) {
    nav = { ...nav, parado: false } as ResumoNavegador;
    return json(nav);
  }
  if (caminho === "/api/aprovacoes")
    return json({ itens: fila, frentes: [], pendentes: fila.length, resolvidas_hoje: 0 });
  return base(url, init);
};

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

const ON = { instalado: true, online: true, parado: false, modo: "cdp", conexao: { estado: "conectado" } } as const;

async function abrirConectores() {
  render(<AppCelular />);
  fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
  fireEvent.click(await screen.findByRole("button", { name: /Conectores/ }));
  expect(await screen.findByRole("heading", { name: "Conectores" })).toBeInTheDocument();
}

afterEach(cleanup);
beforeEach(() => {
  pedidos.length = 0;
  fila = [];
  zap = null;
});

describe("o Navegador como peça no celular", () => {
  it("antes de ligar fica em Disponíveis; Ligar abre a tela e Ligar no PC pede ao PC", async () => {
    nav = { instalado: false };
    peca = pecaFalsa({ instalada: false, ligada: false, versao: null, anterior: null, parte: null });
    await abrirConectores();
    expect(await screen.findByText("Disponíveis · 1")).toBeInTheDocument();
    expect(screen.getByText("Abre sites e pesquisa por você")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ligar" }));
    expect(await screen.findByRole("heading", { name: "Ligar o navegador" })).toBeInTheDocument();
    expect(screen.getByText("Enviar, comprar, postar, apagar e entrar com senha")).toBeInTheDocument();
    expect(
      screen.getByText(
        "O PC baixa 60 MB e usa o Chrome que já está lá, com um perfil só da Alice. Basta ele estar ligado.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Ligar no PC" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Ligar no PC" }));
    await waitFor(() => expect(pedidos).toContain("POST /api/navegador/peca/ligar"));
  });

  it("baixando, religando, não religou e a versão nova", async () => {
    nav = { instalado: false };
    peca = pecaFalsa({
      instalada: false,
      ligada: false,
      trabalhando: "instalar",
      progresso: { baixado: 38e6, total: 60e6 },
    });
    const r = render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /Conectores/ }));
    expect(await screen.findByText("Baixando no PC, 38 de 60 MB")).toBeInTheDocument();
    r.unmount();

    nav = ON as ResumoNavegador;
    peca = pecaFalsa({
      parte: { situacao: "tentando", tentativa: 2, tentativas: 3, caiu_em: null, desde: null, motivo: "" },
    });
    const r2 = render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /Conectores/ }));
    expect(await screen.findByText("Religando no PC, 2 de 3")).toBeInTheDocument();
    r2.unmount();

    peca = pecaFalsa({
      parte: { situacao: "parado", tentativa: 3, tentativas: 3, caiu_em: null, desde: null, motivo: "" },
    });
    const r3 = render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /Conectores/ }));
    expect(await screen.findByText("Não religou no PC")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar" }));
    await waitFor(() => expect(pedidos).toContain("POST /api/navegador/peca/tentar"));
    r3.unmount();

    peca = pecaFalsa({ atualizacao: { para: "1.3.0", espera_voce: "pede permissão nova", novidades: [] } });
    render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /Conectores/ }));
    fireEvent.click(await screen.findByText("A 1.3 espera você"));
    expect(await screen.findByRole("heading", { name: "Navegador 1.3 muda o que ela pode fazer" })).toBeInTheDocument();
    expect(screen.getByText("Pede permissão nova")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ficar na 1.2.0" }));
    await waitFor(() => expect(pedidos).toContain("POST /api/navegador/peca/ficar"));
  });

  it("falta o Chrome: no Windows instala no PC; no Mac termina no PC; o Edge como outra opção", async () => {
    nav = ON as ResumoNavegador;
    const falta = { achado: false, nome: null, edge: true };
    peca = pecaFalsa({
      chrome: falta,
      instalar_chrome: {
        sistema: "windows",
        pede_senha: false,
        tamanho_bytes: 100e6,
        pagina: "https://www.google.com/chrome/",
        instalando: null,
      },
    });
    const r = render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /Conectores/ }));
    expect(await screen.findByText("Falta o Chrome no PC")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resolver" }));
    expect(await screen.findByRole("heading", { name: "O navegador precisa de um Chrome no PC" })).toBeInTheDocument();
    expect(screen.getByText(/No Windows nada precisa ser clicado lá/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Instalar no PC" }));
    await waitFor(() => expect(pedidos).toContain("POST /api/navegador/peca/instalar_chrome"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Usar o Edge" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Usar o Edge" }));
    await waitFor(() => expect(pedidos).toContain("POST /api/navegador/peca/usar_edge"));
    r.unmount();

    peca = pecaFalsa({
      chrome: falta,
      instalar_chrome: {
        sistema: "mac",
        pede_senha: true,
        tamanho_bytes: 100e6,
        pagina: "https://www.google.com/chrome/",
        instalando: null,
      },
    });
    render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /Conectores/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Resolver" }));
    expect(await screen.findByText("Termina no PC.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Baixar agora, terminar no PC" })).toBeInTheDocument();
  });

  it("instalando no PC e o erro com o motivo", async () => {
    nav = ON as ResumoNavegador;
    const falta = { achado: false, nome: null, edge: false };
    peca = pecaFalsa({
      chrome: falta,
      instalar_chrome: {
        sistema: "windows",
        pede_senha: false,
        tamanho_bytes: 100e6,
        pagina: "https://www.google.com/chrome/",
        instalando: { fase: "baixando", baixado: 58e6, total: 100e6, erro: "", motivo: "" },
      },
    });
    const r = render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /Conectores/ }));
    fireEvent.click(await screen.findByText("Instalando o Chrome no PC, 58 de 100 MB"));
    expect(await screen.findByRole("heading", { name: "Instalando o Chrome no PC" })).toBeInTheDocument();
    expect(screen.getByText("58 de 100 MB")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(pedidos).toContain("POST /api/navegador/peca/cancelar_chrome"));
    r.unmount();

    peca = pecaFalsa({
      chrome: falta,
      instalar_chrome: {
        sistema: "windows",
        pede_senha: false,
        tamanho_bytes: 100e6,
        pagina: "https://www.google.com/chrome/",
        instalando: {
          fase: "erro",
          baixado: 58e6,
          total: 100e6,
          erro: "A conexão caiu em 58 de 100 MB.",
          motivo: "rede",
        },
      },
    });
    render(<AppCelular />);
    fireEvent.click(await screen.findByRole("tab", { name: "Mais" }));
    fireEvent.click(await screen.findByRole("button", { name: /Conectores/ }));
    expect(await screen.findByText("Não instalou o Chrome no PC")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resolver" }));
    expect(await screen.findByRole("heading", { name: "Não consegui instalar o Chrome" })).toBeInTheDocument();
    expect(screen.getByText("A conexão do PC caiu em 58 de 100 MB.")).toBeInTheDocument();
    expect(screen.queryByText("Usar o Edge")).not.toBeInTheDocument(); // sem o Edge no PC, a linha dele não aparece
  });
});
