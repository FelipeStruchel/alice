/**
 * O convite do Google Agenda na fila do PC (canvas "Alice: conectar o Google Agenda"): o novo, o que choca com
 * outro compromisso, os que não saíram, recusar com a confirmação própria e Aprovadas.
 */
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, ateQuando, type DadosConvite, jaEstavam, quemConvida, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { convitesDeExemplo, servidorComFila } from "../servidorAprovacoes";

function abrir(hash: string, buscar: (u: string, i?: RequestInit) => Promise<Response>) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", buscar));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  document.head.querySelector('link[data-estilo="aprovacoes"]')?.remove();
});

const cartaoDe = async (titulo: string) => {
  const t = await screen.findByText(titulo, { selector: ".conv-titulo, .conv-linha strong" });
  return t.closest("article") as HTMLElement;
};

describe("convite da Agenda no PC", () => {
  it("mostra o evento, quem recebe e o prazo; aprovar envia pelo Google", async () => {
    const s = servidorComFila({ pedidos: convitesDeExemplo });
    const r = abrir("#/aprovacoes", s.buscar);
    const c = await cartaoDe("Revisão do Corsa");
    expect(within(c).getByText("Convite em seu nome")).toBeInTheDocument();
    expect(within(c).getByText("09:00 às 10:00")).toBeInTheDocument();
    expect(within(c).getByText("Oficina do Rogério")).toBeInTheDocument();
    expect(within(c).getByText("rogerio@oficina.example")).toBeInTheDocument();
    expect(within(c).getByText(/o Google manda o convite por e-mail para Rogério, em seu nome/)).toBeInTheDocument();
    expect(within(c).getByText(/Espera o seu sim até/)).toBeInTheDocument();
    expect(within(c).getByRole("link", { name: /Ver na agenda/ })).toHaveAttribute(
      "href",
      "https://calendar.google.com/event?eid=abc",
    );
    fireEvent.click(within(c).getByRole("button", { name: "Aprovar e enviar convite" }));
    await waitFor(() =>
      expect(s.pedidosFeitos.some((p) => p.caminho === "/api/aprovacoes/cv-corsa/aprovar")).toBe(true),
    );
    r.unmount();
  });

  it("o choque de horário aparece e Pedir outro horário volta à conversa com o pedido escrito", async () => {
    const s = servidorComFila({ pedidos: convitesDeExemplo });
    const r = abrir("#/aprovacoes", s.buscar);
    const c = await cartaoDe("Almoço de Natal");
    expect(within(c).getByText(/No mesmo horário você tem “Dentista”, das 11:30 às 12:30/)).toBeInTheDocument();
    expect(within(c).getByText(/para as 3 pessoas, em seu nome/)).toBeInTheDocument();
    fireEvent.click(within(c).getByRole("button", { name: "Pedir outro horário" }));
    await waitFor(() => expect(location.hash).toBe("#/c/c-carro"));
    r.unmount();
  });

  it("quando não saiu: tentar de novo, ou conectar a agenda de novo", async () => {
    const s = servidorComFila({ pedidos: convitesDeExemplo });
    const r = abrir("#/aprovacoes", s.buscar);
    const semRede = await cartaoDe("Churrasco");
    expect(within(semRede).getByText(/O PC não conseguiu falar com o Google/)).toBeInTheDocument();
    expect(within(semRede).getByText(/Nada foi enviado/)).toBeInTheDocument();
    expect(within(semRede).getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
    const acesso = await cartaoDe("Reunião do condomínio");
    expect(within(acesso).getByText(/O Google não aceita mais o acesso da Alice à sua agenda/)).toBeInTheDocument();
    expect(within(acesso).getByRole("link", { name: "Conectar a agenda de novo" })).toHaveAttribute(
      "href",
      "#/conectores/google-agenda",
    );
    r.unmount();
  });

  it("recusar pede confirmação própria e manda o motivo", async () => {
    const s = servidorComFila({ pedidos: convitesDeExemplo });
    const r = abrir("#/aprovacoes", s.buscar);
    const c = await cartaoDe("Revisão do Corsa");
    fireEvent.click(within(c).getByRole("button", { name: "Recusar" }));
    const d = await screen.findByRole("dialog");
    expect(within(d).getByText("Recusar o convite para Rogério?")).toBeInTheDocument();
    fireEvent.click(within(d).getByRole("button", { name: "Recusar o convite" }));
    await waitFor(() =>
      expect(s.pedidosFeitos.some((p) => p.caminho === "/api/aprovacoes/cv-corsa/recusar")).toBe(true),
    );
    r.unmount();
  });
});

describe("textos do convite", () => {
  const d = {
    pessoas: [
      { nome: "Marina", email: "marina@exemplo.com" },
      { nome: "Bia", email: "bia@exemplo.com" },
      { nome: "", email: "pedro@exemplo.com" },
    ],
    ja_estavam: ["bia@exemplo.com"],
  } as unknown as DadosConvite;

  it("junta os nomes, usa o e-mail de quem não tem nome e não supõe gênero", () => {
    expect(quemConvida(d.pessoas)).toBe("Marina, Bia e pedro@exemplo.com");
    expect(quemConvida(d.pessoas, ["marina@exemplo.com"])).toBe("Marina");
    expect(jaEstavam(d)).toBe("Bia já estava na lista de convidados");
  });

  it("diz até quando o convite espera", () => {
    const agora = new Date("2026-12-19T12:00:00");
    expect(ateQuando("2026-12-19T18:30:00", agora)).toMatch(/^hoje, 18:30$/);
    expect(ateQuando("2026-12-20T10:41:00", agora)).toMatch(/^amanhã, 10:41$/);
    expect(ateQuando(null, agora)).toBe("");
  });
});
