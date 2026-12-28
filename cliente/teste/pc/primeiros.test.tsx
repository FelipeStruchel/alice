/**
 * Primeiro dia (canvas "Alice: primeira instalação revisada", D2 e D3): a pergunta da primeira conversa e os
 * primeiros passos no topo das conversas novas, com a alice-api de mentira.
 */
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";

configure({ asyncUtilTimeout: 4000 });

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

function abrir(estado: { conversas?: unknown[]; fechada?: boolean; jaFechou?: boolean; frentes?: number } = {}) {
  const pedidos: unknown[] = [];
  let pp = {
    fechada_em: estado.fechada ? "2026-12-20T12:00:00Z" : null,
    concluida_em: null,
    ja_fechou: !!estado.jaFechou,
    nome: "Ana",
  };
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", "/#/");
  const api = new ApiAlice(
    transporteLocal("", async (url: string, init: RequestInit = {}) => {
      const c = new URL(url, "http://127.0.0.1:8766").pathname;
      if (c === "/api/conversas") return json(estado.conversas ?? []);
      if (c === "/api/primeiros-passos") {
        if (init.method === "POST") {
          const corpo = JSON.parse(String(init.body));
          pedidos.push(corpo);
          if (corpo.fechada !== undefined)
            pp = { ...pp, fechada_em: corpo.fechada ? "2026-12-28T12:00:00Z" : null, ja_fechou: true };
        }
        return json(pp);
      }
      if (c === "/api/whatsapp") return json({ configurado: true, conexao: "conectado" });
      if (c === "/api/conectores") return json([{ nome: "google-agenda", situacao: "desconectado" }]);
      if (c === "/api/frentes")
        return json({
          frentes: Array.from({ length: estado.frentes ?? 0 }, (_, i) => ({ id: `f${i}` })),
          sugestoes: [],
          cores: [],
        });
      if (c === "/api/celulares") return json({ registrado: false });
      return json({ detail: "não existe" }, 404);
    }),
  );
  render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
  return { pedidos };
}

describe("primeiro dia", () => {
  afterEach(() => cleanup());

  it("primeira conversa: a pergunta com o nome, os atalhos e a lista com o WhatsApp feito", async () => {
    abrir();
    expect(await screen.findByText("Oi, Ana. Que bom ter você por aqui.")).toBeTruthy();
    expect(await screen.findByText("1 de 4")).toBeTruthy();
    expect(screen.getByText("Pronto")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Parear" }).getAttribute("href")).toBe("#/celulares/parear");
    expect(screen.getByRole("link", { name: "Conectar" }).getAttribute("href")).toBe("#/conectores/google-agenda");
    fireEvent.click(screen.getByRole("button", { name: "Não esquecer contas e datas" }));
    expect((screen.getByLabelText("Mensagem para a Alice") as HTMLTextAreaElement).value).toBe(
      "Não esquecer contas e datas",
    );
  });

  it("fechar na primeira vez avisa onde reabrir, e Desfazer mostra de novo", async () => {
    const { pedidos } = abrir({ conversas: [{ id: "c1", titulo: "Antiga", criada_em: "2026-12-27T10:00:00Z" }] });
    await screen.findByText(/, Ana\.$/);
    fireEvent.click(await screen.findByRole("button", { name: "Fechar primeiros passos" }));
    expect(await screen.findByText(/Lista fechada\. Dá para mostrar de novo em Ajustes > Sua conta\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(pedidos).toEqual([{ fechada: true }, { fechada: false }]));
    expect(await screen.findByText("1 de 4")).toBeTruthy();
    expect(screen.queryByText("Oi, Ana. Que bom ter você por aqui.")).toBeNull(); // só na primeira de todas
  });

  it("lista fechada não aparece", async () => {
    abrir({ fechada: true, conversas: [{ id: "c1", titulo: "Antiga", criada_em: "2026-12-27T10:00:00Z" }] });
    await screen.findByText(/, Ana\.$/);
    expect(screen.queryByText("Primeiros passos")).toBeNull();
  });
});
