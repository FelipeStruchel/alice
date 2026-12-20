/**
 * Tarefas agendadas na barra lateral do PC (desenho aprovado em 20/12, canvas "Alice: frentes"): as tarefas de
 * todas as frentes com a última vez, Rodar agora e as próximas execuções; e a página vazia.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiAlice, type TarefasAgendadas, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { diaHora } from "../../src/pc/frentes/TelaTarefas";
import { HTML_CORPO } from "../ambiente";

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

const natal = { id: "natal", nome: "Natal 2026", inicial: "N", cor: "laranja" as const, status: "ativa" as const };
const net = { id: "net", nome: "Troca da internet", inicial: "T", cor: "azul" as const, status: "pausada" as const };

function dados(): TarefasAgendadas {
  return {
    tarefas: [
      {
        id: "t1",
        titulo: "Conferir no grupo quem confirmou",
        quando: "todo dia às 19h, até 23/12",
        status: "ativa",
        criada_em: "2026-12-18T10:00:00-03:00",
        proxima_em: "2026-12-20T22:00:00+00:00",
        repete: true,
        frente: natal,
        ultima: {
          id: "r1",
          status: "concluida",
          disparada_em: "2026-12-19T22:00:10+00:00",
          concluida_em: "2026-12-19T22:02:00+00:00",
          motivo: "",
          relatorio_id: "rel-1",
        },
      },
      {
        id: "t2",
        titulo: "Lembrar de tirar o pavê do congelador",
        quando: "23/12 às 20h",
        status: "ativa",
        criada_em: "2026-12-18T10:00:00-03:00",
        proxima_em: "2026-12-23T23:00:00+00:00",
        repete: false,
        frente: natal,
        ultima: null,
      },
      {
        id: "t3",
        titulo: "Ver se a oficina confirmou a revisão",
        quando: "toda segunda às 9h",
        status: "ativa",
        criada_em: "2026-12-10T10:00:00-03:00",
        proxima_em: "2026-12-21T12:00:00+00:00",
        repete: true,
        frente: { ...natal, id: "carro", nome: "Carro", inicial: "C", cor: "azul" },
        ultima: {
          id: "r3",
          status: "falhou",
          disparada_em: "2026-12-14T12:01:00+00:00",
          concluida_em: "2026-12-14T12:03:00+00:00",
          motivo: "o modelo não respondeu",
          relatorio_id: null,
        },
      },
      {
        id: "t4",
        titulo: "Comparar os planos de internet",
        quando: "dias úteis às 8h",
        status: "ativa",
        criada_em: "2026-12-10T10:00:00-03:00",
        proxima_em: "2026-12-21T11:00:00+00:00",
        repete: true,
        frente: net,
        ultima: {
          id: "r4",
          status: "concluida",
          disparada_em: "2026-12-18T11:03:00+00:00",
          concluida_em: "2026-12-18T11:05:00+00:00",
          motivo: "",
          relatorio_id: "rel-4",
        },
      },
    ],
    proximas: [
      { em: "2026-12-20T22:00:00+00:00", tarefa_id: "t1", titulo: "Conferir no grupo quem confirmou" },
      { em: "2026-12-21T12:00:00+00:00", tarefa_id: "t3", titulo: "Ver se a oficina confirmou a revisão" },
      { em: "2026-12-23T23:00:00+00:00", tarefa_id: "t2", titulo: "Lembrar de tirar o pavê do congelador" },
    ],
  };
}

function servidor(d: TarefasAgendadas, o: { rodarFalha?: boolean } = {}) {
  const pedidos: string[] = [];
  const buscar = async (url: string, init?: RequestInit) => {
    const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
    const metodo = init?.method ?? "GET";
    pedidos.push(`${metodo} ${caminho}`);
    if (caminho === "/api/conversas") return json([]);
    if (caminho === "/api/frentes") return json({ frentes: [], sugestoes: [], cores: [] });
    if (caminho === "/api/frentes/tarefas") return json(d);
    const r = /^\/api\/frentes\/tarefas\/([^/]+)\/rodar$/.exec(caminho);
    if (r && metodo === "POST") {
      if (o.rodarFalha) return json({ detail: "a Alice não respondeu" }, 503);
      const t = d.tarefas.find((x) => x.id === r[1]);
      if (!t) return json({ detail: "não existe" }, 404);
      t.ultima = {
        id: "nova",
        status: "na_fila",
        disparada_em: "2026-12-20T13:00:00+00:00",
        concluida_em: null,
        motivo: "",
        relatorio_id: null,
      };
      return json({ id: "nova", tarefa_id: t.id, status: "na_fila" });
    }
    return json({ detail: "não existe" }, 404);
  };
  return { buscar, pedidos };
}

function abrir(hash: string, buscar: (u: string, i?: RequestInit) => Promise<Response>) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", buscar));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

async function tarefa(titulo: string) {
  return (await screen.findByRole("heading", { name: titulo })).closest("article") as HTMLElement;
}

describe("Tarefas agendadas (PC)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T10:00:00-03:00")); // domingo
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("o link da barra abre as tarefas de todas as frentes, com a última vez de cada uma", async () => {
    const s = servidor(dados());
    abrir("#/", s.buscar);
    const link = await screen.findByRole("link", { name: "Tarefas agendadas" });
    expect(link).toHaveAttribute("href", "#/tarefas");
    fireEvent.click(link);
    history.replaceState(null, "", "/#/tarefas");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    const t1 = await tarefa("Conferir no grupo quem confirmou");
    expect(screen.getByRole("link", { name: "Tarefas agendadas" })).toHaveAttribute("aria-current", "page");
    expect(within(t1).getByText("Todo dia às 19h, até 23/12")).toBeInTheDocument();
    expect(within(t1).getByRole("link", { name: "Natal 2026" })).toHaveAttribute("href", "#/frentes/natal");
    expect(t1).toHaveTextContent("Última vez: ontem, 19:02 · Deu certo · Ver relatório");
    expect(within(t1).getByRole("link", { name: "Ver relatório" })).toHaveAttribute(
      "href",
      "#/frentes/relatorios/rel-1",
    );
    expect(await tarefa("Lembrar de tirar o pavê do congelador")).toHaveTextContent(
      "Ainda não rodou. Na hora, avisa no seu celular.",
    );
    const oficina = await tarefa("Ver se a oficina confirmou a revisão");
    expect(oficina).toHaveTextContent("Última vez: segunda, 9:03 · Não terminou");
    expect(oficina).toHaveTextContent(
      "O modelo não respondeu. Ela tenta de novo amanhã, às 9:00, ou agora se você pedir.",
    );
    const planos = await tarefa("Comparar os planos de internet");
    expect(planos).toHaveTextContent("Última vez: sexta, 8:05 · Parada");
    expect(planos).toHaveTextContent("A frente está pausada, e tarefa de frente pausada não roda.");
    expect(within(planos).getByRole("button", { name: "Rodar agora" })).toBeDisabled();
    const proximas = screen.getByRole("complementary", { name: "Próximas execuções" });
    expect(
      within(proximas)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Hoje, 19:00Conferir no grupo quem confirmou",
      "Amanhã, 9:00Ver se a oficina confirmou a revisão",
      "Quarta, 20:00Lembrar de tirar o pavê do congelador",
    ]);
  });

  it("Rodar agora pede a rodada e a linha mostra que está na fila", async () => {
    const s = servidor(dados());
    abrir("#/tarefas", s.buscar);
    const t1 = await tarefa("Conferir no grupo quem confirmou");
    fireEvent.click(within(t1).getByRole("button", { name: "Rodar agora" }));
    await waitFor(() => expect(t1).toHaveTextContent("Na fila · começa assim que a Alice terminar"));
    expect(s.pedidos).toContain("POST /api/frentes/tarefas/t1/rodar");
    expect(within(t1).getByRole("button", { name: "Rodar agora" })).toBeDisabled();
  });

  it("quando o pedido não chega, a linha diz e o botão continua", async () => {
    const s = servidor(dados(), { rodarFalha: true });
    abrir("#/tarefas", s.buscar);
    const t2 = await tarefa("Lembrar de tirar o pavê do congelador");
    fireEvent.click(within(t2).getByRole("button", { name: "Rodar agora" }));
    expect(await within(t2).findByRole("alert")).toHaveTextContent(
      "Não consegui pedir agora: a Alice não respondeu. Tente de novo daqui a pouco.",
    );
    expect(within(t2).getByRole("button", { name: "Rodar agora" })).toBeEnabled();
  });

  it("sem tarefas, a página manda agendar numa frente", async () => {
    abrir("#/tarefas", servidor({ tarefas: [], proximas: [] }).buscar);
    expect(await screen.findByRole("heading", { name: "Nenhuma tarefa agendada" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver as frentes" })).toHaveAttribute("href", "#/frentes");
  });

  it("escreve o dia como o desenho", () => {
    const agora = new Date("2026-12-20T10:00:00-03:00");
    expect(diaHora("2026-12-20T19:02:00-03:00", agora)).toBe("hoje, 19:02");
    expect(diaHora("2026-12-14T09:01:00-03:00", agora)).toBe("segunda, 9:01");
    expect(diaHora("2026-12-30T20:00:00-03:00", agora)).toBe("30/12, 20:00");
  });
});
