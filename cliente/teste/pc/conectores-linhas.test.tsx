/**
 * A página Conectores com o WhatsApp e o Navegador ao lado dos plugins (Ligados, no desenho do canvas
 * "Alice: conectores" e da linha do Navegador aprovada em 20/12). O link Conectores da barra sempre leva a ela.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ResumoNavegador } from "../../src/nucleo";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { servidorComFila } from "../servidorAprovacoes";
import { servidorComNavegador } from "../servidorNavegador";

type Buscar = (u: string, i?: RequestInit) => Promise<Response>;

/** WhatsApp da fila de aprovação + navegador com os pedidos dele. */
function servidor(o: { resumo?: ResumoNavegador; conexao?: "conectado" | "vincular" | "parado" } = {}) {
  const fila = servidorComFila({ conexao: o.conexao });
  const nav = servidorComNavegador({ resumo: o.resumo });
  const buscar: Buscar = (url, init) => {
    const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
    if (caminho.startsWith("/api/navegador") || caminho === "/api/aprovacoes") return nav.buscar(url, init);
    return fila.buscar(url, init);
  };
  return { buscar, nav };
}

/** O mesmo servidor, com a fila vazia. */
const semPedidos =
  (buscar: Buscar): Buscar =>
  (url, init) =>
    new URL(url, "http://127.0.0.1:8766").pathname === "/api/aprovacoes"
      ? Promise.resolve(
          new Response(JSON.stringify({ itens: [], frentes: [], pendentes: 0, resolvidas_hoje: 0 }), {
            headers: { "Content-Type": "application/json" },
          }),
        )
      : buscar(url, init);

function abrir(hash: string, buscar: Buscar) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", buscar));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

async function linha(nome: string) {
  const ligados = await screen.findByRole("region", { name: "Ligados" });
  return (await within(ligados).findByText(nome)).closest("li") as HTMLElement;
}

const base = {
  instalado: true as const,
  online: true,
  parado: false,
  modo: "cdp" as const,
  conexao: { estado: "conectado" as const },
  config: {
    modo: "cdp" as const,
    sites: { "github.com": "confirmar" as const, "wikipedia.org": "livre" as const, "g1.globo.com": "livre" as const },
    sempreBloqueados: 22,
    extensao: { perfil: "Default", cor: "purple", comToken: false },
  },
};

afterEach(() => {
  document.head.querySelector('link[data-estilo="conectores"]')?.remove();
});

describe("Conectores com WhatsApp e Navegador", () => {
  it("o link Conectores da barra abre a página, e o WhatsApp está em Ligados", async () => {
    const s = servidor();
    const r = abrir("#/", s.buscar);
    const link = await screen.findByRole("link", { name: "Conectores" });
    expect(link).toHaveAttribute("href", "#/conectores");
    r.unmount();
    const r2 = abrir("#/conectores", s.buscar);
    const zap = await linha("WhatsApp");
    expect(within(zap).getByText("Seu número · 1 conversa ligada")).toBeInTheDocument();
    expect(within(zap).getByText("Conectado")).toBeInTheDocument();
    expect(within(zap).getByRole("link", { name: "Abrir" })).toHaveAttribute("href", "#/whatsapp");
    r2.unmount();
  });

  it("WhatsApp que precisa vincular de novo mostra o estado na linha", async () => {
    const r = abrir("#/conectores", servidor({ conexao: "vincular" }).buscar);
    expect(within(await linha("WhatsApp")).getByText("Vincular de novo")).toBeInTheDocument();
    r.unmount();
  });

  it("Navegador com ações na fila: espera seu sim e leva aos pedidos", async () => {
    const r = abrir("#/conectores", servidor({ resumo: base }).buscar);
    const nav = await linha("Navegador");
    expect(await within(nav).findByText("4 ações esperam seu sim")).toBeInTheDocument();
    expect(within(nav).getByText("Digitar em “Title” em github.com e mais 3")).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Ver pedidos" })).toHaveAttribute("href", "#/aprovacoes");
    r.unmount();
  });

  it("Navegador pronto: sites liberados e Abrir leva ao painel", async () => {
    const r = abrir("#/conectores", semPedidos(servidor({ resumo: base }).buscar));
    const nav = await linha("Navegador");
    expect(await within(nav).findByText("Pronto")).toBeInTheDocument();
    expect(within(nav).getByText("Abre o Chrome dela quando uma tarefa pede · 2 sites liberados")).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Abrir" })).toHaveAttribute("href", "#/navegador");
    r.unmount();
  });

  it("Navegador parado por você: Retomar direto da linha", async () => {
    const s = servidor({ resumo: { ...base, parado: true } });
    const r = abrir("#/conectores", s.buscar);
    const nav = await linha("Navegador");
    expect(within(nav).getByText("Parado por você")).toBeInTheDocument();
    expect(within(nav).getByText("Ela não abre nem clica em nada até você retomar.")).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole("button", { name: "Retomar" }));
    await waitFor(() => expect(s.nav.feitos.some((f) => f.caminho === "/api/navegador/retomar")).toBe(true));
    r.unmount();
  });

  it("Navegador no seu Chrome esperando o sim", async () => {
    const s = servidor({ resumo: { ...base, modo: "extensao", conexao: { estado: "conectando" } } });
    const r = abrir("#/conectores", semPedidos(s.buscar));
    const nav = await linha("Navegador");
    expect(await within(nav).findByText("Aprove no seu Chrome")).toBeInTheDocument();
    expect(within(nav).getByText("Seu Chrome, grupo de abas “Alice”")).toBeInTheDocument();
    r.unmount();
  });

  it("uma ação só: Ver pedido abre a ação em Aprovações", async () => {
    const s = servidor({ resumo: base });
    s.nav.pedidos.splice(1);
    const r = abrir("#/conectores", s.buscar);
    const nav = await linha("Navegador");
    expect(await within(nav).findByText("1 ação espera seu sim")).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Ver pedido" })).toHaveAttribute("href", "#/aprovacoes/n/a-digitar");
    r.unmount();
  });
});
