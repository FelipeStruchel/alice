/**
 * Aprovações e WhatsApp no PC (etapa 5): a barra só muda com a fila ativa, os pedidos aparecem como no design,
 * aprovar, editar, recusar com motivo, a conversa que andou, o envio que falhou, as recusadas e o WhatsApp.
 */
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, comparar, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { servidorComFila } from "../servidorAprovacoes";
import { servidorFalso } from "../servidorFalso";

function abrir(hash: string, buscar: (u: string, i?: RequestInit) => Promise<Response>) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", buscar));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

// O primeiro teste paga a compilação das telas; em máquina lenta (CI) 1 s pode não bastar.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  document.head.querySelector('link[data-estilo="aprovacoes"]')?.remove();
});

describe("aprovações no PC", () => {
  it("sem a fila ativa, a barra lateral fica como a aprovada", async () => {
    const r = abrir("#/", servidorFalso());
    await screen.findByText("Cofre de segredos");
    await new Promise((ok) => setTimeout(ok, 50));
    expect(screen.queryByText("Aprovações")).toBeNull();
    expect(screen.queryByText("Conectores")).toBeNull();
    expect(document.head.querySelector('link[href="aprovacoes.css"]')).toBeNull();
    r.unmount();
  });

  it("mostra as pendentes por frente, com o que a Alice usou da memória", async () => {
    const s = servidorComFila();
    const r = abrir("#/aprovacoes", s.buscar);
    expect(await screen.findByRole("heading", { name: "Aprovações", level: 1 })).toBeInTheDocument();
    expect(document.head.querySelector('link[href="aprovacoes.css"]')).not.toBeNull();
    // barra lateral: Aprovações com o número, Conectores e o estado do WhatsApp
    const areas = await screen.findByRole("navigation", { name: "Áreas" });
    await waitFor(() => expect(within(areas).getByText("3")).toBeInTheDocument());
    expect(within(areas).getByRole("link", { name: /Aprovações/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("WhatsApp conectado")).toBeInTheDocument();

    const natal = await screen.findByRole("region", { name: "Natal 2026" });
    expect(within(natal).getByText("1 pedido")).toBeInTheDocument();
    expect(within(natal).getByText("Mensagem em seu nome")).toBeInTheDocument();
    expect(
      within(natal).getByText("A Alice sugeriu: Marina perguntou às 21:10 e você ainda não respondeu."),
    ).toBeInTheDocument();
    expect(within(natal).getByText("Responde a Marina · 21:10")).toBeInTheDocument();
    expect(within(natal).getByText("pavê de jabuticaba")).toHaveClass("mem");
    expect(
      within(natal).getByText("Marcado veio da memória: você contou na conversa Almoço de Natal, em 14/12."),
    ).toBeInTheDocument();
    expect(within(natal).getByRole("link", { name: "Ver a conversa" })).toHaveAttribute(
      "href",
      "#/aprovacoes/p/p-marina",
    );
    // a sugestão de frente fica em "Sem frente", contada como sugestão
    const sem = screen.getByRole("region", { name: "Sem frente" });
    expect(within(sem).getByText("1 sugestão")).toBeInTheDocument();
    expect(within(sem).getByRole("button", { name: "Criar a frente" })).toBeInTheDocument();
    // filtro por frente e agrupar por tipo
    fireEvent.click(screen.getByRole("button", { name: /Rotina/ }));
    expect(screen.queryByRole("region", { name: "Natal 2026" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Todas/ }));
    fireEvent.click(screen.getByRole("button", { name: "Tipo" }));
    expect(await screen.findByRole("region", { name: "Mensagens em seu nome" })).toBeInTheDocument();
    expect(screen.getByText(/aprovação assinada por este PC, que vale 30 minutos/)).toBeInTheDocument();
    r.unmount();
  });

  it("aprova, edita e recusa com motivo", async () => {
    const s = servidorComFila();
    const r = abrir("#/aprovacoes", s.buscar);
    const natal = await screen.findByRole("region", { name: "Natal 2026" });
    fireEvent.click(within(natal).getByRole("button", { name: "Editar" }));
    const caixa = within(natal).getByLabelText("Você está editando");
    expect(caixa).toHaveValue("Oi, Marina! Consigo sim: levo o pavê de jabuticaba. Precisa de mais alguma coisa?");
    expect(within(natal).getByText("Ver o que a Alice tinha escrito")).toBeInTheDocument();
    fireEvent.change(caixa, { target: { value: "Levo sim: o pavê e um sorvete!" } });
    fireEvent.click(within(natal).getByRole("button", { name: "Aprovar e enviar a sua versão" }));
    await waitFor(() =>
      expect(s.pedidosFeitos.some((p) => p.caminho === "/api/aprovacoes/p-marina/aprovar")).toBe(true),
    );
    expect(s.pedidosFeitos.find((p) => p.caminho.endsWith("/aprovar"))?.corpo).toEqual({
      texto: "Levo sim: o pavê e um sorvete!",
      mesmo_assim: false,
    });

    // recusar pede um motivo opcional
    const sem = await screen.findByRole("region", { name: "Sem frente" });
    fireEvent.click(within(sem).getByRole("button", { name: "Recusar" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.change(within(dlg).getByLabelText(/Motivo/), { target: { value: "não preciso" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Recusar" }));
    await waitFor(() => expect(s.pedidos.find((p) => p.id === "p-carro")?.motivo).toBe("não preciso"));
    r.unmount();
  });

  it("rascunho de conversa que andou pede recusar, outra versão ou enviar mesmo assim", async () => {
    const s = servidorComFila();
    const r = abrir("#/aprovacoes", s.buscar);
    const rotina = await screen.findByRole("region", { name: "Rotina" });
    expect(within(rotina).getByText("A conversa andou depois deste rascunho.")).toBeInTheDocument();
    expect(within(rotina).getByText(/Bia escreveu às 20:58: “Ah, esquece, já peguei!”/)).toBeInTheDocument();
    fireEvent.click(within(rotina).getByRole("button", { name: "Pedir outra versão" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText("Isto é uma conversa com a Alice, não vai para Bia.")).toBeInTheDocument();
    fireEvent.change(within(dlg).getByLabelText("O que mudar"), { target: { value: "agradece" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Pedir" }));
    expect(await screen.findByText("Ah, que bom, Bia! Qualquer coisa me avisa.")).toBeInTheDocument();
    expect(s.pedidosFeitos.find((p) => p.caminho.endsWith("/outra-versao"))?.corpo).toEqual({ pedido: "agradece" });
    r.unmount();
  });

  it("aprovadas: envio que falhou com tentar de novo e a edição comparada", async () => {
    const s = servidorComFila();
    const r = abrir("#/aprovacoes/aprovadas", s.buscar);
    expect(await screen.findByText("Não saiu.")).toBeInTheDocument();
    expect(
      screen.getByText(/O WhatsApp estava parado às 03:52\. A sua aprovação ainda vale até 04:22/),
    ).toBeInTheDocument();
    expect(screen.getByText("Editada por você")).toBeInTheDocument();
    expect(screen.getByText("Lida")).toBeInTheDocument();
    expect(screen.getByText("Posso sim,").tagName).toBe("DEL");
    expect(screen.getByText("Claro,").tagName).toBe("INS");
    fireEvent.click(screen.getByRole("button", { name: "Tentar enviar agora" }));
    await waitFor(() => expect(s.pedidos.find((p) => p.id === "p-rogerio")?.estado).toBe("enviada"));
    r.unmount();
  });

  it("recusadas: aprovação cancelada porque a conversa andou", async () => {
    const s = servidorComFila();
    const r = abrir("#/aprovacoes/recusadas", s.buscar);
    expect(await screen.findByText("A conversa andou antes do envio.")).toBeInTheDocument();
    expect(
      screen.getByText(/Você aprovou às 20:46 e, antes de a mensagem sair, Pedro escreveu: “Mudou/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reabrir como rascunho" }));
    await waitFor(() => expect(s.pedidos.find((p) => p.id === "p-pedro")?.estado).toBe("pendente"));
    r.unmount();
  });

  it("o rascunho aberto na conversa mostra o espelho e o porquê", async () => {
    const s = servidorComFila();
    const r = abrir("#/aprovacoes/p/p-marina", s.buscar);
    expect(await screen.findByRole("heading", { name: "Marina", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("WhatsApp · alimenta Natal 2026 e Rotina")).toBeInTheDocument();
    expect(screen.getByText("Só leitura, espelho do seu WhatsApp")).toBeInTheDocument();
    expect(screen.getByText("Vou fazer o peru e a farofa")).toBeInTheDocument();
    expect(screen.getByText("Rascunho da Alice · ainda não enviado")).toBeInTheDocument();
    expect(screen.getByText(/fez uma pergunta direta às 21:10/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mudar nas conversas do WhatsApp" })).toHaveAttribute(
      "href",
      "#/whatsapp/conversas/marina",
    );
    fireEvent.change(screen.getByLabelText("Peça outra versão"), { target: { value: "mais curta" } });
    fireEvent.click(screen.getByRole("button", { name: "Pedir" }));
    await waitFor(() => expect(s.pedidosFeitos.some((p) => p.caminho.endsWith("/outra-versao"))).toBe(true));
    r.unmount();
  });
});

describe("WhatsApp no PC", () => {
  it("conectado: números do dia, pausar e escolher conversas", async () => {
    const s = servidorComFila();
    const r = abrir("#/whatsapp", s.buscar);
    expect(await screen.findByRole("heading", { name: "Conectado" })).toBeInTheDocument();
    expect(screen.getByText(/terminado em 47, como o aparelho “Alice · PC de casa”/)).toBeInTheDocument();
    expect(screen.getByText("248")).toBeInTheDocument();
    expect(screen.getByText(/231 descartadas, de conversas desligadas/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Escolher conversas ligadas (1)" })).toHaveAttribute(
      "href",
      "#/whatsapp/conversas",
    );
    fireEvent.click(screen.getByRole("button", { name: "Pausar a leitura" }));
    expect(await screen.findByRole("heading", { name: "Leitura pausada" })).toBeInTheDocument();
    r.unmount();
  });

  it("vincular de novo pede o QR e troca para o código", async () => {
    const s = servidorComFila({ conexao: "vincular" });
    const r = abrir("#/whatsapp", s.buscar);
    expect(await screen.findByRole("heading", { name: "Precisa vincular de novo" })).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: "QR para vincular o WhatsApp" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vincular com código em vez do QR" }));
    expect(await screen.findByText("K7QM-2XRP")).toBeInTheDocument();
    r.unmount();
  });

  it("parado: religar e o registro", async () => {
    const s = servidorComFila({ conexao: "parado" });
    const r = abrir("#/whatsapp", s.buscar);
    expect(await screen.findByRole("heading", { name: "O WhatsApp parou" })).toBeInTheDocument();
    expect(
      screen.getByText(/depois de 3 tentativas\. Motivo: a fila de mensagens no PC não respondeu\./),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "O que aconteceu" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar religar agora" }));
    await waitFor(() => expect(s.pedidosFeitos.some((p) => p.caminho === "/api/whatsapp/religar")).toBe(true));
    r.unmount();
  });

  it("conversas: começam desligadas, ligar, sugerir, grupo grande e esquecer", async () => {
    const s = servidorComFila();
    const r = abrir("#/whatsapp/conversas", s.buscar);
    expect(await screen.findByRole("heading", { name: "Conversas do WhatsApp" })).toBeInTheDocument();
    expect(await screen.findByText("Ligada · 412 mensagens · Natal 2026 e Rotina")).toBeInTheDocument();
    expect(screen.getByText("Nova")).toBeInTheDocument();
    expect(
      screen.getByText("Grupo grande, com gente que você mal conhece. Melhor deixar desligado."),
    ).toBeInTheDocument();
    const pedro = screen.getAllByRole("switch", { name: "Guardar a conversa Pedro na memória" })[0];
    expect(pedro).toHaveAttribute("aria-checked", "false");
    fireEvent.click(pedro);
    await waitFor(() => expect(s.pedidosFeitos.some((p) => p.metodo === "PATCH")).toBe(true));
    expect(s.pedidosFeitos.find((p) => p.metodo === "PATCH")?.corpo).toEqual({ memoria: true });
    // detalhe da primeira conversa: frentes com trechos, prazo e esquecer
    const detalhe = screen.getByRole("complementary", { name: "Marina" });
    expect(within(detalhe).getByText("31 trechos")).toBeInTheDocument();
    fireEvent.click(within(detalhe).getByRole("button", { name: "Esquecer todas" }));
    const pergunta = await screen.findByRole("dialog", { name: "Esquecer as 412 mensagens da conversa Marina?" });
    expect(within(detalhe).getByRole("link", { name: "Ver" })).toHaveAttribute("href", "#/sabe?de=whatsapp%3Amarina");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Esquecer as 412" }));
    await waitFor(() => expect(s.pedidosFeitos.some((p) => p.metodo === "DELETE")).toBe(true));
    r.unmount();
  });
});

describe("comparar o que ele editou", () => {
  it("marca o que saiu e o que entrou, palavra por palavra", () => {
    expect(comparar("Posso sim, levo amanhã.", "Claro, levo hoje à noite.")).toEqual([
      { tipo: "tirou", texto: "Posso sim," },
      { tipo: "pos", texto: "Claro," },
      { tipo: "igual", texto: " levo " },
      { tipo: "tirou", texto: "amanhã." },
      { tipo: "pos", texto: "hoje à noite." },
    ]);
  });
});
