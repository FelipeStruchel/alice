/** Atualização pronta (canvas "Alice: app de PC"): a faixa no alto, O que mudou e Reiniciar agora. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import type { PonteApp } from "../../src/pc/appPc";
import { HTML_CORPO } from "../ambiente";

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

function abrir(hash: string, pronta: boolean) {
  const chamadas: string[] = [];
  const p = {
    info: async () => ({
      atualizacao: pronta
        ? {
            pronta: true,
            versao: "0.9.3",
            novidades: ["Botão Parar no meio da resposta."],
            baixadaEm: "2026-12-21T19:05:00Z",
          }
        : { pronta: false, versao: "", novidades: [] },
    }),
    estado: async () => ({ alice: { estado: "ligada" }, partes: [] }),
    aoMudar: () => () => {},
    aoAtualizacao: () => () => {},
    reiniciarParaAtualizar: async () => {
      chamadas.push("reiniciar");
    },
  } as unknown as PonteApp;
  (globalThis as { aliceApp?: PonteApp }).aliceApp = p;
  document.body.innerHTML = HTML_CORPO;
  sessionStorage.clear();
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(
    transporteLocal("", async (url: string) =>
      new URL(url, "http://x").pathname === "/api/conversas" ? json([]) : json({ detail: "não existe" }, 404),
    ),
  );
  render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
  return chamadas;
}

describe("Atualização pronta", () => {
  afterEach(() => {
    cleanup();
    delete (globalThis as { aliceApp?: PonteApp }).aliceApp;
  });

  it("sem versão nova, nenhuma faixa", async () => {
    abrir("#/", false);
    await waitFor(() => expect(screen.queryByText(/Versão nova da Alice pronta/)).not.toBeInTheDocument());
  });

  it("com versão nova: faixa em qualquer tela, fechar esconde, Reiniciar agora reinicia", async () => {
    const chamadas = abrir("#/", true);
    expect(await screen.findByText(/Versão nova da Alice pronta/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reiniciar agora" }));
    expect(chamadas).toEqual(["reiniciar"]);
    fireEvent.click(screen.getByRole("button", { name: "Fechar aviso" }));
    expect(screen.queryByText(/Versão nova da Alice pronta/)).not.toBeInTheDocument();
  });

  it("O que mudou mostra a lista da versão", async () => {
    abrir("#/computador/atualizacao", true);
    expect(await screen.findByText("O que mudou na 0.9.3")).toBeInTheDocument();
    expect(screen.getByText("Botão Parar no meio da resposta.")).toBeInTheDocument();
    expect(screen.getByText(/Conferida com a assinatura da Alice às/)).toBeInTheDocument();
  });
});
