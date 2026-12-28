/**
 * Conectores no PC (Google Agenda): o link só aparece com um conector instalado, a lista conecta, e a tela da
 * agenda mostra cada estado do design aprovado. As rotas são as de /api/conectores da alice-api (testadas com o
 * Google falso em conectores/google-agenda/tests); aqui o servidor é falso.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Conector } from "../../src/nucleo";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { servidorFalso } from "../servidorFalso";

const json = (d: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

function agenda(parcial: Partial<Conector> = {}): Conector {
  return {
    nome: "google-agenda",
    titulo: "Google Agenda",
    situacao: "conectado",
    conta: "dono@exemplo.com",
    conectado_em: new Date().toISOString(),
    motivo: "",
    preferencias: { calendario: "primary", fuso: "America/Sao_Paulo", lembrete_minutos: 30 },
    lembretes_possiveis: [10, 30, 60, 1440],
    atividade: [{ em: new Date().toISOString(), texto: "Criou “Dentista” para 2026-12-23T14:00:00-03:00." }],
    pendentes: [],
    conexao: { fase: "nenhuma" },
    ...parcial,
  };
}

function servidorComAgenda(inicial: Conector) {
  const base = servidorFalso();
  let c = inicial;
  const pedidos: string[] = [];
  const buscar = async (url: string, init: RequestInit = {}) => {
    const metodo = init.method ?? "GET";
    const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
    if (caminho.startsWith("/api/conectores")) pedidos.push(`${metodo} ${caminho}`);
    if (caminho === "/api/conectores") return json([c]);
    if (caminho === "/api/conectores/google-agenda" && metodo === "GET") return json(c);
    if (caminho === "/api/conectores/google-agenda" && metodo === "DELETE") {
      c = { ...c, situacao: "desconectado", conta: "" };
      return json({ servico_confirmou: true });
    }
    if (caminho === "/api/conectores/google-agenda/preferencias") {
      c = { ...c, preferencias: { ...c.preferencias, ...JSON.parse(String(init.body)) } };
      return json(c);
    }
    if (caminho === "/api/conectores/google-agenda/conexao" && metodo === "POST") {
      c = { ...c, conexao: { fase: "aguardando" } };
      return json({ url: "https://accounts.google.com/o/oauth2/v2/auth?x=1", fase: "aguardando" }, 201);
    }
    if (caminho === "/api/conectores/google-agenda/conexao" && metodo === "GET") return json(c.conexao);
    if (caminho === "/api/conectores/google-agenda/conexao" && metodo === "DELETE") {
      c = { ...c, conexao: { fase: "nenhuma" } };
      return json(null, 204);
    }
    return base(url, init);
  };
  return {
    buscar,
    pedidos,
    voltouDoGoogle: () => {
      c = {
        ...c,
        situacao: "conectado",
        conta: "dono@exemplo.com",
        conexao: { fase: "conectado", conta: "dono@exemplo.com" },
      };
    },
  };
}

function abrir(hash: string, buscar: (u: string, i?: RequestInit) => Promise<Response>) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", buscar));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

const abas: { href: string }[] = [];
beforeEach(() => {
  abas.length = 0;
  vi.spyOn(window, "open").mockImplementation(() => {
    const aba = { location: { href: "" }, opener: {}, close: () => {} };
    abas.push(aba.location);
    return aba as unknown as Window;
  });
});

afterEach(() => {
  document.head.querySelector('link[data-estilo="conectores"]')?.remove();
  vi.restoreAllMocks();
});

describe("conectores no PC", () => {
  it("sem conector instalado, a barra lateral fica como a aprovada", async () => {
    const r = abrir("#/", servidorFalso());
    await screen.findByText("Cofre de segredos");
    await new Promise((ok) => setTimeout(ok, 50));
    expect(screen.queryByText("Conectores")).toBeNull();
    r.unmount();
  });

  it("lista desconectada: conectar abre o Google numa aba e mostra a espera", async () => {
    const s = servidorComAgenda(agenda({ situacao: "desconectado", conta: "", atividade: [] }));
    const r = abrir("#/conectores", s.buscar);
    expect(await screen.findByRole("heading", { name: "Conectores" })).toBeInTheDocument();
    expect(document.head.querySelector('link[href="conectores.css"]')).not.toBeNull();
    // desconectado: o Google Agenda fica em Disponíveis, com o botão Conectar
    const disponiveis = await screen.findByRole("region", { name: "Disponíveis" });
    expect(within(disponiveis).getByText("Google Agenda")).toBeInTheDocument();
    expect(within(disponiveis).getByText("Sua conta Google")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Ligados" })).toBeNull();
    await waitFor(() => expect(document.getElementById("link-conectores")?.getAttribute("aria-current")).toBe("page"));
    fireEvent.click(within(disponiveis).getByRole("button", { name: "Conectar" }));
    expect(await screen.findByText("Continue no navegador")).toBeInTheDocument();
    expect(abas[0].href).toMatch(/^https:\/\/accounts\.google\.com\//);
    expect(screen.getByText(/ver, criar, alterar e apagar eventos nas agendas que você possui/)).toBeInTheDocument();
    s.voltouDoGoogle();
    expect(await screen.findByText("Conectado", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText(/Conta dono@exemplo\.com, desde hoje/)).toBeInTheDocument();
    r.unmount();
  });

  it("conectado: muda o aviso padrão e desconecta com confirmação", async () => {
    const s = servidorComAgenda(agenda());
    const r = abrir("#/conectores/google-agenda", s.buscar);
    expect(await screen.findByText("Conectado")).toBeInTheDocument();
    expect(screen.getByText("Criar eventos só seus, sem perguntar")).toBeInTheDocument();
    expect(screen.getByText(/Criou “Dentista”/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "30 min" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "1 h" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "1 h" })).toHaveAttribute("aria-pressed", "true"));
    expect(s.pedidos).toContain("PUT /api/conectores/google-agenda/preferencias");

    fireEvent.click(screen.getByRole("button", { name: "Desconectar" }));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Desconectar o Google Agenda?")).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole("button", { name: "Desconectar" }));
    await waitFor(() => expect(location.hash).toBe("#/conectores"));
    expect(s.pedidos).toContain("DELETE /api/conectores/google-agenda");
    r.unmount();
  });

  it("precisa conectar de novo: na lista e na tela da agenda", async () => {
    const s = servidorComAgenda(agenda({ situacao: "reconectar" }));
    const r = abrir("#/conectores", s.buscar);
    const ligados = await screen.findByRole("region", { name: "Ligados" });
    expect(await within(ligados).findByText("Precisa reconectar")).toBeInTheDocument();
    expect(within(ligados).getByText("Sua conta Google · dono@exemplo.com")).toBeInTheDocument();
    fireEvent.click(within(ligados).getByRole("button", { name: "Reconectar" }));
    await waitFor(() => expect(s.pedidos).toContain("POST /api/conectores/google-agenda/conexao"));
    expect(abas[0].href).toMatch(/^https:\/\/accounts\.google\.com\//);
    r.unmount();
    const r2 = abrir("#/conectores/google-agenda", servidorComAgenda(agenda({ situacao: "reconectar" })).buscar);
    expect(await screen.findByRole("heading", { name: "Precisa conectar de novo" })).toBeInTheDocument();
    expect(screen.getByText(/Os lembretes em Avisos continuam funcionando/)).toBeInTheDocument();
    r2.unmount();
  });

  it("conectado: a linha fica em Ligados e abre a tela da agenda", async () => {
    const s = servidorComAgenda(agenda());
    const r = abrir("#/conectores", s.buscar);
    const ligados = await screen.findByRole("region", { name: "Ligados" });
    const linha = (await within(ligados).findByText("Google Agenda")).closest("li") as HTMLElement;
    expect(within(linha).getByText("Conectado")).toBeInTheDocument();
    expect(within(linha).getByRole("link", { name: "Abrir" })).toHaveAttribute("href", "#/conectores/google-agenda");
    expect(screen.queryByRole("region", { name: "Disponíveis" })).toBeNull();
    r.unmount();
  });

  it("a conexão não deu certo: diz o motivo e oferece tentar de novo", async () => {
    const s = servidorComAgenda(
      agenda({ situacao: "desconectado", conta: "", conexao: { fase: "erro", erro: "você não aceitou no Google" } }),
    );
    const r = abrir("#/conectores/google-agenda", s.buscar);
    expect(await screen.findByText("Não conectado")).toBeInTheDocument();
    expect(screen.getByText(/Você não aceitou na página do Google, então nada foi conectado/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
    r.unmount();
  });

  it("cópia sem o app da Alice no Google: não mostra tela nenhuma e volta para a lista", async () => {
    const s = servidorComAgenda(agenda({ situacao: "sem_cliente", conta: "" }));
    const r = abrir("#/conectores/google-agenda", s.buscar);
    await waitFor(() => expect(location.hash).toBe("#/conectores"));
    expect(screen.queryByText(/Google Cloud/)).not.toBeInTheDocument();
    expect(screen.queryByText(/registrar-cliente/)).not.toBeInTheDocument();
    expect(s.pedidos).not.toContain("POST /api/conectores/google-agenda/conexao");
    r.unmount();
  });
});
