/**
 * Resposta ao vivo no PC (design "Alice: pensando antes da resposta"): pensando na hora do envio, etapa real,
 * Parar no lugar do Enviar, o texto que chegou fica com "Tentar de novo" e a linha do que ela usou.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiAlice, ROTULO_MIN_MS, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { dadosIniciais, servidorFalso } from "../servidorFalso";

const enc = new TextEncoder();
const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

function controlado() {
  const base = servidorFalso(dadosIniciais());
  let fluxo: ReadableStreamDefaultController<Uint8Array> | null = null;
  const pedidos: string[] = [];
  const buscar = async (url: string, init: RequestInit = {}) => {
    const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
    const metodo = init.method ?? "GET";
    if (metodo === "POST" && /\/mensagens$/.test(caminho)) {
      await base(url, init); // cria a mensagem dele no falso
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
  const fechar = () => fluxo?.close();
  return { buscar, mandar, fechar, pedidos };
}

afterEach(() => document.head.querySelector('link[data-estilo="resposta"]')?.remove());

it("mostra pensando, a etapa real, para no meio e guarda o que ela usou", async () => {
  const s = controlado();
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", "/#/");
  const api = new ApiAlice(transporteLocal("", s.buscar));
  render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });

  const caixa = (await screen.findByLabelText("Mensagem para a Alice")) as HTMLTextAreaElement;
  caixa.value = "Tenho algo marcado na segunda de manhã?";
  fireEvent.submit(caixa.closest("form") as HTMLFormElement);

  expect(await screen.findByText("Pensando")).toBeInTheDocument();
  const parar = await screen.findByRole("button", { name: "Parar" });
  expect(document.head.querySelector('link[data-estilo="resposta"]')).not.toBeNull();

  s.mandar("etapa", { rotulo: "Olhando sua agenda", depois: "Olhou sua agenda" });
  await esperar(ROTULO_MIN_MS + 100);
  await waitFor(() => expect(document.querySelector(".etapa-viva")).toHaveTextContent("Olhando sua agenda"));

  fireEvent.click(parar);
  await waitFor(() => expect(s.pedidos).toHaveLength(1));
  s.mandar("texto", { texto: "Tem, sim: às 9h" });
  s.mandar("parada", {});
  s.fechar();

  expect(await screen.findByText("Você parou a resposta aqui.")).toBeInTheDocument();
  expect(document.querySelector(".trilha")).toHaveTextContent("Olhou sua agenda");
  expect(screen.getByText(/Tem, sim: às 9h/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Enviar" })).toBeInTheDocument();
  expect(document.querySelector(".etapa-viva")).toBeNull();
});
