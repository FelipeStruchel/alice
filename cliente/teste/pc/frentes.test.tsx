/**
 * Frentes no PC: o link da barra lateral só aparece com frentes, a lista mostra sugestão e seções, uma frente
 * mostra o resumo e as demandas (e registra a visita depois de carregar) e o relatório marca lido, pede ajuste e
 * guarda na memória. Servidor falso com os exemplos do design (teste/frentesFalso.ts).
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { lerRota } from "../../src/pc/rotas";
import { HTML_CORPO } from "../ambiente";
import { dadosDeFrentes } from "../frentesFalso";
import { AGORA, dadosIniciais, servidorFalso } from "../servidorFalso";

type Buscar = (u: string, i?: RequestInit) => Promise<Response>;

function comFrentes() {
  const dados = dadosDeFrentes();
  const base = servidorFalso(dadosIniciais(), { frentes: dados });
  const pedidos: string[] = [];
  const buscar: Buscar = async (url, init = {}) => {
    const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
    if (caminho.startsWith("/api/frentes")) {
      const corpo = init.body ? ` ${init.body}` : "";
      pedidos.push(`${init.method ?? "GET"} ${caminho}${corpo}`);
    }
    return base(url, init);
  };
  return { buscar, pedidos, dados };
}

function abrir(hash: string, buscar: Buscar) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", buscar));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

const esperar = (ms = 50) => new Promise((ok) => setTimeout(ok, ms));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AGORA) });
});
afterEach(() => {
  vi.useRealTimers();
  document.head.querySelector('link[data-estilo="frentes"]')?.remove();
});

describe("rotas das frentes", () => {
  it("lê todas as rotas, inclusive as reservadas", () => {
    expect(lerRota("#/frentes")).toEqual({ tela: "frentes" });
    expect(lerRota("#/frentes/f-natal")).toEqual({ tela: "frente", id: "f-natal" });
    expect(lerRota("#/frentes/relatorios/r-1")).toEqual({ tela: "relatorio", id: "r-1" });
    expect(lerRota("#/frentes/nova")).toEqual({ tela: "nova-frente" });
    expect(lerRota("#/frentes/sugestoes/s-1")).toEqual({ tela: "sugestao", id: "s-1" });
    expect(lerRota("#/frentes/f-natal/finalizar")).toEqual({ tela: "finalizar", id: "f-natal" });
  });
});

describe("frentes no PC", () => {
  it("sem frentes na alice-api, a barra lateral fica como a aprovada", async () => {
    const r = abrir("#/", servidorFalso());
    await screen.findByText("Cofre de segredos");
    await esperar();
    expect(screen.queryByRole("navigation", { name: "Áreas" })).toBeNull();
    expect(document.getElementById("link-frentes")).toBeNull();
    expect(document.head.querySelector('link[data-estilo="frentes"]')).toBeNull();
    r.unmount();
  });

  it("com frentes, a barra mostra Áreas com Frentes e Tarefas agendadas", async () => {
    const s = comFrentes();
    const r = abrir("#/", s.buscar);
    const areas = await screen.findByRole("navigation", { name: "Áreas" });
    expect(
      within(areas)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Frentes", "Tarefas agendadas"]);
    for (const a of within(areas).getAllByRole("link")) expect(a).not.toHaveAttribute("aria-current");
    expect(screen.queryByText("Aprovações")).toBeNull();
    expect(screen.queryByText("WhatsApp conectado")).toBeNull();
    // o link do estilo entra num efeito, que pode vir um instante depois da barra
    await waitFor(() => expect(document.head.querySelector('link[href="frentes.css"]')).not.toBeNull());
    r.unmount();
  });

  it("lista: sugestão no topo, seções com contagem, cartões e finalizadas", async () => {
    const s = comFrentes();
    const r = abrir("#/frentes", s.buscar);
    expect(await screen.findByRole("heading", { level: 1, name: "Frentes" })).toBeInTheDocument();
    expect(await screen.findByText("Criar a frente Carro?")).toBeInTheDocument();
    expect(screen.getByText("Sugestão da Alice")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Revisar a sugestão" })).toHaveAttribute(
      "href",
      "#/frentes/sugestoes/s-carro",
    );
    expect(screen.getByRole("link", { name: "Nova frente" })).toHaveAttribute("href", "#/frentes/nova");

    const secao = (t: string) => screen.getByRole("heading", { level: 2, name: t }).closest("section") as HTMLElement;
    expect(within(secao("Ativas")).getByText("4")).toBeInTheDocument();
    expect(within(secao("Pausadas")).getByText("1")).toBeInTheDocument();
    expect(within(secao("Finalizadas")).getByText("2")).toBeInTheDocument();

    const natal = screen.getByRole("heading", { level: 3, name: "Natal 2026" }).closest("article") as HTMLElement;
    expect(within(natal).getByText("1 relatório novo")).toBeInTheDocument();
    expect(within(natal).getByText("Ativa")).toBeInTheDocument();
    expect(within(natal).getByText("pavê de jabuticaba")).toHaveClass("mem");
    expect(within(natal).getByText("2 demandas")).toBeInTheDocument();
    expect(within(natal).getByText("2 esperam você")).toBeInTheDocument();
    expect(within(natal).getByText("2 tarefas agendadas")).toBeInTheDocument();
    expect(within(natal).getByText("Atualizado hoje 10:40 · 4 chats ligados")).toBeInTheDocument();

    const thor = screen.getByRole("heading", { level: 3, name: "Thor" }).closest("article") as HTMLElement;
    expect(within(thor).getByText("1 espera você")).toBeInTheDocument();
    const rotina = screen.getByRole("heading", { level: 3, name: "Rotina" }).closest("article") as HTMLElement;
    expect(within(rotina).getByText("Nenhuma demanda")).toBeInTheDocument();
    expect(within(rotina).getByText("Atualizado ontem 22:05 · 3 chats ligados")).toBeInTheDocument();
    const internet = screen.getByRole("heading", { level: 3, name: "Troca da internet" }).closest("article");
    expect(within(internet as HTMLElement).getByText("Relatório pronto")).toBeInTheDocument();
    expect(within(internet as HTMLElement).getByText("Atualizado em 17/12 · 1 chat ligado")).toBeInTheDocument();

    const varanda = screen.getByRole("heading", { level: 3, name: "Reforma da varanda" }).closest("article");
    expect(within(varanda as HTMLElement).getByText("Não recebe demandas nem roda tarefas")).toBeInTheDocument();
    expect(within(varanda as HTMLElement).getByText("Pausada em 05/12 · 2 chats ligados")).toBeInTheDocument();

    expect(screen.getByText("Finalizada em 30/05")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Relatório final" })[0]).toHaveAttribute(
      "href",
      "#/frentes/relatorios/r-final-ir",
    );
    expect(screen.getByText(/Nada de uma frente finalizada é apagado nem escondido/)).toBeInTheDocument();
    await waitFor(() => expect(document.getElementById("link-frentes")).toHaveAttribute("aria-current", "page"));
    r.unmount();
  });

  it("Agora não adia a sugestão e ela some", async () => {
    const s = comFrentes();
    const r = abrir("#/frentes", s.buscar);
    fireEvent.click(await screen.findByRole("button", { name: "Agora não" }));
    await waitFor(() => expect(screen.queryByText("Criar a frente Carro?")).toBeNull());
    expect(s.pedidos).toContain("POST /api/frentes/sugestoes/s-carro/adiar");
    expect(document.getElementById("anuncio")?.textContent).toMatch(/Sugestão adiada/);
    r.unmount();
  });

  it("abre a frente: carrega o detalhe, depois registra a visita e mostra resumo e demandas", async () => {
    const s = comFrentes();
    const r = abrir("#/frentes/f-natal", s.buscar);
    expect(await screen.findByRole("heading", { level: 1, name: "Natal 2026" })).toBeInTheDocument();
    const caminho = screen.getByRole("navigation", { name: "Caminho" });
    expect(within(caminho).getByRole("link", { name: "Frentes" })).toHaveAttribute("href", "#/frentes");
    expect(screen.getByText("Almoço de Natal, amigo secreto e presentes da família.")).toBeInTheDocument();
    expect(screen.getByText("pavê de jabuticaba")).toHaveClass("mem");
    // os eventos vêm do GET, mesmo com a visita registrada logo depois
    expect(screen.getByText("Desde a sua última visita, ontem 22:10")).toBeInTheDocument();
    expect(screen.getByText("WhatsApp, hoje 09:58")).toBeInTheDocument();
    await waitFor(() => expect(s.pedidos).toContain("POST /api/frentes/f-natal/visita"));
    expect(s.pedidos.indexOf("GET /api/frentes/f-natal")).toBeLessThan(
      s.pedidos.indexOf("POST /api/frentes/f-natal/visita"),
    );

    expect(screen.getByText("1 em aberto e 1 proposta")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver as 5 concluídas" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Comparar a jabuticaba congelada em 3 mercados" }));
    expect(screen.getByText("Concluída hoje, 10h40. O relatório está logo abaixo.")).toBeInTheDocument();
    expect(screen.getByText("Nada começa sem o seu sim.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Esperam você · 2" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Chats ligados · 4" })).toBeInTheDocument();
    expect(screen.getByText("Grupo do WhatsApp · 11 trechos")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tarefas agendadas · 2" })).toBeInTheDocument();
    expect(screen.getByText(/^142 lembranças ligadas a esta frente\./)).toBeInTheDocument();
    expect(screen.getByText("Novo")).toBeInTheDocument();
    expect(screen.queryByText("Abrir na fila de aprovação")).toBeNull();
    await waitFor(() => expect(document.getElementById("link-frentes")).toHaveAttribute("aria-current", "page"));
    r.unmount();
  });

  it("aprova a proposta com a opção escolhida", async () => {
    const s = comFrentes();
    const r = abrir("#/frentes/f-natal", s.buscar);
    fireEvent.click(await screen.findByRole("button", { name: "Aprovar, uma e meia" }));
    await waitFor(() => expect(s.pedidos).toContain('POST /api/frentes/demandas/d-lista/aprovar {"opcao":"1"}'));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Aprovar, uma e meia" })).toBeNull());
    expect(document.getElementById("anuncio")?.textContent).toBe("Aprovada. A demanda entrou na fila.");
    r.unmount();
  });

  it("deixa uma demanda com prazo e aviso", async () => {
    const s = comFrentes();
    const r = abrir("#/frentes/f-thor", s.buscar);
    const caixa = await screen.findByRole("textbox", { name: "Deixar uma demanda" });
    fireEvent.change(caixa, { target: { value: "Ver o preço da vacina V10" } });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "hoje" } });
    fireEvent.click(screen.getByRole("button", { name: "Deixar com a Alice" }));
    await waitFor(() =>
      expect(s.pedidos).toContain(
        'POST /api/frentes/f-thor/demandas {"texto":"Ver o preço da vacina V10","prazo":"hoje","avisar":true}',
      ),
    );
    expect(await screen.findByRole("heading", { level: 3, name: "Ver o preço da vacina V10" })).toBeInTheDocument();
    expect((caixa as HTMLTextAreaElement).value).toBe("");
    r.unmount();
  });

  it("pausar bloqueia novas demandas e mostra o aviso", async () => {
    const s = comFrentes();
    const r = abrir("#/frentes/f-natal", s.buscar);
    fireEvent.click(await screen.findByRole("button", { name: "Pausada" }));
    expect(await screen.findByText("Frente pausada.", { selector: "strong" })).toBeInTheDocument();
    expect(s.pedidos).toContain('POST /api/frentes/f-natal/situacao {"status":"pausada"}');
    expect(screen.getByRole("button", { name: "Pausada" })).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByText("Frente pausada: novas demandas ficam bloqueadas. Reative para deixar uma."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Deixar com a Alice" })).toBeNull();
    expect(screen.getByText(/as 2 tarefas agendadas ficam paradas até você reativar/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ativa" }));
    expect(await screen.findByRole("button", { name: "Deixar com a Alice" })).toBeInTheDocument();
    r.unmount();
  });

  it("escolher Finalizada mostra o aviso com o link para revisar o relatório final", async () => {
    const s = comFrentes();
    const r = abrir("#/frentes/f-internet", s.buscar);
    fireEvent.click(await screen.findByRole("button", { name: "Finalizada" }));
    expect(screen.getByRole("link", { name: "Revisar o relatório final" })).toHaveAttribute(
      "href",
      "#/frentes/f-internet/finalizar",
    );
    expect(s.pedidos.some((p) => p.includes("/situacao"))).toBe(false);
    r.unmount();
  });

  it("relatório: mostra o pedido e os itens, marca como lido e guarda na memória", async () => {
    const s = comFrentes();
    const r = abrir("#/frentes/relatorios/r-presente", s.buscar);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Ideias de presente para o Pedro, até R$ 150" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Você pediu hoje 10:02 · pronta às 10:40 · 38 minutos")).toBeInTheDocument();
    expect(screen.getByText("As três ideias")).toBeInTheDocument();
    expect(screen.getByText("preços vistos hoje entre 10:35 e 10:38")).toBeInTheDocument();
    expect(screen.getByText("ele contou no grupo em 02/12")).toHaveClass("mem");
    expect(screen.getByText("R$ 149,90")).toBeInTheDocument();
    const caminho = screen.getByRole("navigation", { name: "Caminho" });
    expect(within(caminho).getByRole("link", { name: "Natal 2026" })).toHaveAttribute("href", "#/frentes/f-natal");

    expect(screen.getByRole("checkbox", { name: "Guardar o resumo na memória da frente" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Marcar como lido" }));
    await waitFor(() => expect(s.pedidos).toContain("POST /api/frentes/relatorios/r-presente/lido"));
    await waitFor(() => expect(s.pedidos).toContain("POST /api/frentes/relatorios/r-presente/guardar"));
    expect(await screen.findByRole("button", { name: "Lido" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Guardar o resumo na memória da frente" })).toBeDisabled();
    r.unmount();
  });

  it("relatório: pedir ajuste sem guardar na memória", async () => {
    const s = comFrentes();
    const r = abrir("#/frentes/relatorios/r-presente", s.buscar);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Guardar o resumo na memória da frente" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Pedir um ajuste" }), {
      target: { value: "algo que chegue amanhã" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Mandar o ajuste" }));
    await waitFor(() =>
      expect(s.pedidos).toContain('POST /api/frentes/relatorios/r-presente/ajuste {"texto":"algo que chegue amanhã"}'),
    );
    expect(await screen.findByText(/Ajuste mandado/, { selector: "p.msg-form" })).toBeInTheDocument();
    expect(s.pedidos.some((p) => p.endsWith("/guardar"))).toBe(false);
    expect((screen.getByRole("textbox", { name: "Pedir um ajuste" }) as HTMLTextAreaElement).value).toBe("");
    r.unmount();
  });

  it("nova frente, sugestão e finalizar têm rota", async () => {
    for (const [hash, texto] of [
      ["#/frentes/nova", "Dê um nome e diga para que serve. Depois você liga conversas e trechos a ela."],
      ["#/frentes/sugestoes/s-carro", "Criar a frente Carro"],
      ["#/frentes/f-internet/finalizar", "Finalizar Troca da internet"],
    ]) {
      const r = abrir(hash, comFrentes().buscar);
      expect(await screen.findByText(texto)).toBeInTheDocument();
      r.unmount();
    }
  });
});
