/**
 * "Ver trechos" no PC (desenho aprovado em 20/12, canvas "Alice: frentes", seção "Ver trechos"): o link no painel da
 * conversa, a tela com as abas das frentes, os trechos por dia, Tirar desta frente com Desfazer, Mostrar mais e os
 * estados (carregando, erro ao carregar, nenhum trecho, erro ao tirar, frente pausada e finalizada).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { diaDoTrecho, notaDoPrazo } from "../../src/pc/TelaTrechos";
import { HTML_CORPO } from "../ambiente";
import { AGORA_TRECHOS, servidorDeTrechos } from "../trechosFalso";

function abrir(hash: string, buscar: (u: string, i?: RequestInit) => Promise<Response>) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", buscar));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

const NATAL = "#/whatsapp/conversas/marina/frentes/natal";

async function trecho(texto: string) {
  return (await screen.findByText(texto)).closest("article") as HTMLElement;
}

describe("Ver trechos (PC)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(AGORA_TRECHOS));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("o painel da conversa leva aos trechos de cada frente", async () => {
    const s = servidorDeTrechos();
    abrir("#/whatsapp/conversas/marina", s.buscar);
    const detalhe = await screen.findByRole("complementary", { name: "Marina" });
    expect(within(detalhe).getByRole("link", { name: "Ver trechos de Natal 2026" })).toHaveAttribute("href", NATAL);
    expect(within(detalhe).getByRole("link", { name: "Ver trechos de Rotina" })).toHaveAttribute(
      "href",
      "#/whatsapp/conversas/marina/frentes/rotina",
    );
  });

  it("mostra os trechos por dia, as abas das frentes e o prazo", async () => {
    const s = servidorDeTrechos();
    abrir(NATAL, s.buscar);
    expect(await screen.findByRole("heading", { name: "Marina em Natal 2026", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Conectores" })).toHaveAttribute("href", "#/conectores");
    expect(screen.getByRole("link", { name: "Conversas" })).toHaveAttribute("href", "#/whatsapp/conversas/marina");
    expect(screen.getByRole("link", { name: "Abrir a frente" })).toHaveAttribute("href", "#/frentes/natal");
    const abas = screen.getByRole("navigation", { name: "Frentes desta conversa" });
    expect(within(abas).getByRole("link", { name: "Natal 2026 31" })).toHaveAttribute("aria-current", "page");
    expect(within(abas).getByRole("link", { name: "Rotina 4" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("heading", { name: "31 trechos em Natal 2026" })).toBeInTheDocument();
    expect(screen.getByText("Mostrando 30 de 31, dos mais novos para os mais antigos")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Hoje, 20/12", level: 3 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ontem, 19/12", level: 3 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Terça, 15/12", level: 3 })).toBeInTheDocument();
    const eu = await trecho("Fechado! Eu levo o pavê de jabuticaba.");
    expect(within(eu).getByText("Você")).toBeInTheDocument();
    expect(within(eu).getByText("09:20")).toBeInTheDocument();
    const shopping = await trecho("Boa. Amanhã depois do trabalho eu passo no shopping e vejo o presente do Pedro.");
    expect(within(shopping).getByText("Também em Rotina")).toBeInTheDocument();
    expect(screen.getByText(/guarda as mensagens por 1 ano/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mudar o prazo" })).toHaveAttribute("href", "#/whatsapp/conversas/marina");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar mais 1 trecho" }));
    await waitFor(() => expect(screen.getByText("Dos mais novos para os mais antigos")).toBeInTheDocument());
    expect(s.pedidos.filter((p) => p === "GET /api/whatsapp/conversas/marina/frentes/natal")).toHaveLength(2);
  });

  it("tirar desta frente vai direto, com Desfazer", async () => {
    const s = servidorDeTrechos();
    abrir(NATAL, s.buscar);
    const t = await trecho("Perfeito. Alguém já viu o presente do Pedro?");
    fireEvent.click(within(t).getByRole("button", { name: "Tirar de Natal 2026 o trecho de Marina das 09:21" }));
    const aviso = "Trecho tirado de Natal 2026. A Alice para de usá-lo nesta frente; a mensagem continua guardada.";
    expect(await screen.findByText(aviso)).toBeInTheDocument();
    expect(s.pedidos).toContain("DELETE /api/whatsapp/conversas/marina/frentes/natal/trechos/n3");
    expect(screen.queryByText("Perfeito. Alguém já viu o presente do Pedro?")).toBeNull();
    expect(screen.getByRole("heading", { name: "30 trechos em Natal 2026" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Natal 2026 30" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    expect(await screen.findByText("Perfeito. Alguém já viu o presente do Pedro?")).toBeInTheDocument();
    expect(s.pedidos).toContain("POST /api/whatsapp/conversas/marina/frentes/natal/trechos/n3");
    expect(screen.getByRole("heading", { name: "31 trechos em Natal 2026" })).toBeInTheDocument();
    expect(screen.queryByText(aviso)).toBeNull();
  });

  it("se tirar falha, o trecho fica e a tela diz por quê", async () => {
    const s = servidorDeTrechos({ falharAoTirar: true });
    abrir(NATAL, s.buscar);
    const t = await trecho("Perfeito. Alguém já viu o presente do Pedro?");
    fireEvent.click(within(t).getByRole("button", { name: /Tirar de Natal 2026/ }));
    expect(await within(t).findByRole("alert")).toHaveTextContent(
      "Não consegui tirar este trecho: a Alice não respondeu. Ele continua em Natal 2026. Tente de novo daqui a pouco.",
    );
    expect(screen.getByRole("heading", { name: "31 trechos em Natal 2026" })).toBeInTheDocument();
  });

  it("carregando: o cabeçalho já aparece enquanto o PC busca os trechos", async () => {
    abrir(NATAL, servidorDeTrechos({ semResposta: true }).buscar);
    expect(await screen.findByText("Buscando os trechos no PC…")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Marina em Natal 2026", level: 1 })).toBeInTheDocument();
  });

  it("erro ao carregar, com Tentar de novo", async () => {
    const s = servidorDeTrechos({ falharAoCarregar: true });
    abrir(NATAL, s.buscar);
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("Não deu para mostrar os trechos.");
    expect(alerta).toHaveTextContent("Os trechos continuam ligados à frente; só não consegui buscá-los agora.");
    expect(screen.getByRole("heading", { name: "Marina em Natal 2026", level: 1 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("heading", { name: "31 trechos em Natal 2026" })).toBeInTheDocument();
  });

  it("nenhum trecho: diz que um trecho novo passa por Aprovações", async () => {
    const s = servidorDeTrechos({ vazio: true });
    abrir(NATAL, s.buscar);
    expect(
      await screen.findByRole("heading", { name: "Nenhum trecho desta conversa está em Natal 2026" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/a Alice pede em Aprovações para ligar o trecho/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Voltar para a conversa" })).toHaveAttribute(
      "href",
      "#/whatsapp/conversas/marina",
    );
  });

  it("frente pausada: dá para tirar; finalizada: só leitura", async () => {
    const p = servidorDeTrechos({ status: "pausada" });
    abrir(NATAL, p.buscar);
    expect(await screen.findByText("Natal 2026 está pausada.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Tirar de Natal 2026/ }).length).toBeGreaterThan(0);
    cleanup();
    const f = servidorDeTrechos({ status: "finalizada" });
    abrir(NATAL, f.buscar);
    expect(await screen.findByText("Natal 2026 foi finalizada em 26/12.")).toBeInTheDocument();
    expect(screen.getByText(/Para tirar ou ligar trechos, reative a frente\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tirar de Natal 2026/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Abrir a frente para reativar" })).toHaveAttribute(
      "href",
      "#/frentes/natal",
    );
  });

  it("dias e prazo como no desenho", () => {
    const agora = new Date(AGORA_TRECHOS);
    expect(diaDoTrecho("2026-12-20T09:00:00-03:00", agora)).toBe("Hoje, 20/12");
    expect(diaDoTrecho("2026-12-19T09:00:00-03:00", agora)).toBe("Ontem, 19/12");
    expect(diaDoTrecho("2026-12-15T09:00:00-03:00", agora)).toBe("Terça, 15/12");
    expect(diaDoTrecho("2026-12-02T09:00:00-03:00", agora)).toBe("02/12");
    expect(notaDoPrazo("Marina", 0)).toBe(
      "A conversa com Marina guarda as mensagens sem prazo. Quando você esquece a conversa, os trechos saem da frente junto.",
    );
  });
});
