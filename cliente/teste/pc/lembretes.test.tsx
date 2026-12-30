/** Lembretes no PC: o cartão sob a resposta e a visão Avisos (quadros 1 a 9 e 13 de 28/12/2026). */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { cartao, daqui, lembrete, servidorDeLembretes } from "../lembretesFalso";

function abrir(hash: string, buscar: (u: string, i?: RequestInit) => Promise<Response>) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  return render(<AppPC api={new ApiAlice(transporteLocal("", buscar))} />, {
    container: document.getElementById("app") as HTMLElement,
  });
}
const botao = (name: string | RegExp, onde = document.body) => within(onde).findByRole("button", { name });
const clicar = async (name: string | RegExp, onde?: HTMLElement) => fireEvent.click(await botao(name, onde));

describe("cartão da conversa", () => {
  it("nada é criado sem o clique; criado vira uma linha com Desfazer e Ver em Avisos", async () => {
    const s = servidorDeLembretes([], { cartoes: [cartao()] });
    abrir("#/c/c-hoje", s.buscar);
    expect(await screen.findByText("Amanhã, terça, 29/12, às 9:00")).toBeInTheDocument();
    expect(s.pedidos).toEqual([]);
    await clicar("Criar lembrete");
    expect(await screen.findByText("Lembrete criado")).toBeInTheDocument();
    expect(s.pedidos).toEqual([{ rota: "POST /api/lembretes/cartoes/c1/aceitar", corpo: {} }]);
    expect(screen.getByRole("link", { name: "Ver em Avisos" })).toHaveAttribute("href", "#/avisos/l1");
    await clicar("Desfazer");
    expect((await screen.findAllByText("Lembrete apagado.")).length).toBeGreaterThan(0);
  });

  it("Mudar: Criar só liga quando ela entende o quando", async () => {
    const s = servidorDeLembretes([], { cartoes: [cartao()] });
    abrir("#/c/c-hoje", s.buscar);
    await clicar("Mudar");
    const quando = screen.getByLabelText("Quando");
    fireEvent.change(quando, { target: { value: "um dia desses" } });
    expect(await screen.findByText(/Não entendi o "quando"/)).toBeInTheDocument();
    expect(await botao("Criar lembrete")).toBeDisabled();
    fireEvent.change(quando, { target: { value: "amanhã às 14h" } });
    expect(await screen.findByText("Amanhã, terça, 29/12, às 14:00")).toBeInTheDocument();
    await clicar("Criar lembrete");
    await screen.findByText("Lembrete criado");
    expect(s.pedidos[0].corpo).toEqual({
      titulo: "Pagar o boleto da internet",
      quando: "amanhã às 14h",
      frente_id: null,
    });
  });

  it("sem hora: pergunta quando, e a ficha escolhida vai no pedido", async () => {
    const s = servidorDeLembretes([], { cartoes: [cartao({ situacao: "sem_hora" })] });
    abrir("#/c/c-hoje", s.buscar);
    expect(await screen.findByText("Quando eu te lembro?")).toBeInTheDocument();
    expect(await botao("Criar lembrete")).toBeDisabled();
    await clicar("Amanhã às 9h");
    await clicar("Criar lembrete");
    await screen.findByText("Lembrete criado");
    expect(s.pedidos[0].corpo).toEqual({ quando: "Amanhã às 9h" });
  });

  it("vários: o botão acompanha a conta e só os marcados vão", async () => {
    const [i] = cartao().itens;
    const s = servidorDeLembretes([], {
      cartoes: [cartao({ itens: [i, { ...i, titulo: "Levar o Thor para a vacina", linha: "Quinta, às 14:00" }] })],
    });
    abrir("#/c/c-hoje", s.buscar);
    await botao("Criar os 2");
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    await clicar("Criar lembrete");
    await waitFor(() => expect(s.pedidos[0]?.corpo).toEqual({ quais: [1] }));
  });

  it("agenda desmarcada por padrão; marcada, vai no pedido", async () => {
    const s = servidorDeLembretes([], { cartoes: [cartao({ agenda: true })] });
    abrir("#/c/c-hoje", s.buscar);
    const caixa = await screen.findByLabelText("Marcar também na Google Agenda");
    expect(caixa).not.toBeChecked();
    fireEvent.click(caixa);
    await clicar("Criar lembrete");
    await waitFor(() => expect(s.pedidos[0]?.corpo).toEqual({ na_agenda: true }));
  });

  it("tarefa agendada oferece Só me lembrar; pedido só abre Aprovações", async () => {
    const s = servidorDeLembretes([], {
      cartoes: [
        cartao({ tipo: "tarefa" }),
        cartao({
          id: "c2",
          tipo: "pedido",
          itens: [],
          pedido: { id: "p1", titulo: "Mensagem para Marina", texto: "Vou sim!", estado: "pendente" },
        }),
      ],
    });
    abrir("#/c/c-hoje", s.buscar);
    await clicar("Só me lembrar");
    await waitFor(() => expect(s.pedidos[0]?.corpo).toEqual({ so_lembrar: true }));
    expect(screen.getByRole("link", { name: "Abrir em Aprovações" })).toHaveAttribute("href", "#/aprovacoes");
  });

  it("não deu: diz e tenta de novo; recusado ainda pode ser criado", async () => {
    const s = servidorDeLembretes([], { cartoes: [cartao()] });
    abrir("#/c/c-hoje", s.buscar);
    s.estado.falhar = true;
    await clicar("Criar lembrete");
    expect(await screen.findByText("Não consegui criar o lembrete agora. Tente de novo.")).toBeInTheDocument();
    s.estado.falhar = false;
    await clicar("Agora não");
    await clicar("Agora não");
    expect((await screen.findAllByText("Não criei o lembrete.")).length).toBeGreaterThan(0);
    await clicar("Criar mesmo assim");
    expect(await screen.findByText("Lembrete criado")).toBeInTheDocument();
  });
});

describe("Avisos", () => {
  const atrasado = () => lembrete({ id: "velho", titulo: "Mandar a foto do medidor", em: daqui(-90) });

  it("agrupa, conta os atrasados na barra, e Feito risca com Desfazer", async () => {
    const s = servidorDeLembretes([atrasado(), lembrete()]);
    abrir("#/avisos", s.buscar);
    const grupo = (await screen.findByRole("heading", { name: "Atrasados" })).closest("section") as HTMLElement;
    expect(within(grupo).getByText("Mandar a foto do medidor")).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector("#link-avisos")).toHaveTextContent("Avisos1 atrasado"));
    await clicar("Marcar como feito: Mandar a foto do medidor");
    expect((await screen.findAllByText("Feito: mandar a foto do medidor.")).length).toBeGreaterThan(0);
    expect(document.querySelector("#av-velho")).toHaveClass("feita");
    await waitFor(() => expect(document.querySelector("#link-avisos")).toHaveTextContent(/^Avisos$/));
    await clicar("Desfazer");
    await waitFor(() => expect(document.querySelector("#av-velho")).not.toHaveClass("feita"));
    expect(s.pedidos.map((p) => p.rota)).toEqual([
      "POST /api/lembretes/velho/feito",
      "POST /api/lembretes/acoes/a1/desfazer",
    ]);
  });

  it("Adiar mostra a hora nova e manda a vez de que fala", async () => {
    const a = atrasado();
    const s = servidorDeLembretes([a]);
    abrir("#/avisos", s.buscar);
    await clicar("Adiar");
    fireEvent.click(await screen.findByRole("menuitem", { name: /^1 hora/ }));
    expect((await screen.findAllByText(/^Adiado para hoje|^Adiado para amanhã/)).length).toBeGreaterThan(0);
    expect(s.pedidos[0]).toEqual({
      rota: "POST /api/lembretes/velho/adiar",
      corpo: { opcao: "1h", ocorrencia: a.ocorrencia },
    });
  });

  it("falhou: a linha diz, e o lembrete continua", async () => {
    const s = servidorDeLembretes([lembrete()]);
    abrir("#/avisos", s.buscar);
    await botao(/Marcar como feito/);
    s.estado.falhar = true;
    await clicar(/Marcar como feito/);
    expect((await screen.findAllByText("Não consegui marcar como feito agora. Tente de novo.")).length).toBeGreaterThan(
      0,
    );
    expect(document.querySelector("#av-l1")).toBeInTheDocument();
  });

  it("Desfazer que não dá certo diz na barra; se o lembrete já mudou de novo, o botão sai", async () => {
    const s = servidorDeLembretes([lembrete()]);
    abrir("#/avisos", s.buscar);
    await clicar(/^Mais ações/, screen.getByRole("main"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Apagar" }));
    await screen.findByRole("button", { name: "Desfazer" });
    s.estado.falhar = true;
    await clicar("Desfazer");
    expect((await screen.findAllByText("Não consegui desfazer agora. Tente de novo.")).length).toBeGreaterThan(0);
    s.estado.falhar = false;
    s.estado.mudouDepois = true;
    await clicar("Desfazer");
    expect((await screen.findAllByText("Esse lembrete já mudou de novo depois disso.")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
  });

  it("editar só o texto não mexe na hora; apagar deixa Desfazer", async () => {
    const s = servidorDeLembretes([lembrete({ repete: true, repete_texto: "Toda segunda" })]);
    abrir("#/avisos", s.buscar);
    await clicar(/^Mais ações/, screen.getByRole("main"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Editar" }));
    const form = screen.getByRole("form", { name: "Editar: Pagar o boleto da internet" });
    expect(within(form).getByText(/^Vale para todas as próximas vezes/)).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText("O que lembrar"), { target: { value: "Pagar a internet" } });
    fireEvent.click(within(form).getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Pagar a internet")).toBeInTheDocument();
    expect(s.pedidos[0]).toEqual({ rota: "PATCH /api/lembretes/l1", corpo: { titulo: "Pagar a internet" } });
    await clicar(/^Mais ações/, screen.getByRole("main"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Apagar" }));
    expect(
      (await screen.findAllByText("Lembrete apagado, com todas as próximas vezes: pagar a internet.")).length,
    ).toBeGreaterThan(0);
  });

  it("vazio ensina a pedir; criar acende a linha nova", async () => {
    const s = servidorDeLembretes([]);
    abrir("#/avisos", s.buscar);
    expect(await screen.findByRole("heading", { name: "Nenhum lembrete ainda" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("O que lembrar"), { target: { value: "Pagar o boleto" } });
    fireEvent.change(screen.getByLabelText("Quando"), { target: { value: "amanhã às 14h" } });
    await screen.findByText("Amanhã, terça, 29/12, às 14:00");
    await clicar("Criar lembrete");
    await waitFor(() => expect(document.querySelector(".av-item.acesa")).toHaveTextContent("Pagar o boleto"));
  });

  it("não abriu: diz que os lembretes continuam guardados", async () => {
    const s = servidorDeLembretes([lembrete()]);
    s.estado.falhar = true;
    abrir("#/avisos", s.buscar);
    expect(await screen.findByText("Não consegui abrir os seus lembretes.")).toBeInTheDocument();
    s.estado.falhar = false;
    await clicar("Tentar de novo");
    expect(await screen.findByText("Pagar o boleto da internet")).toBeInTheDocument();
  });

  it("o aviso clicado chega aceso", async () => {
    abrir("#/avisos/l1", servidorDeLembretes([lembrete()]).buscar);
    await waitFor(() => expect(document.querySelector("#av-l1")).toHaveClass("acesa"));
  });
});

describe("dentro de uma frente", () => {
  const frente = { id: "f-natal", nome: "Natal 2026", inicial: "N", cor: "laranja" as const, status: "ativa" as const };
  const comFrente = (lembretes: ReturnType<typeof lembrete>[]) => {
    const s = servidorDeLembretes(lembretes, { frentes: true });
    return s;
  };

  it("Avisos e Tarefas agendadas em caixas separadas; Novo lembrete vem marcado como Só me lembrar", async () => {
    const s = comFrente([lembrete({ frente })]);
    abrir("#/frentes/f-natal", s.buscar);
    expect(await screen.findByRole("heading", { name: "Avisos · 1" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Tarefas agendadas · / })).toBeInTheDocument();
    await clicar("Novo lembrete nesta frente");
    const dlg = await screen.findByRole("dialog", { name: "Agendar em Natal 2026", hidden: true });
    expect(within(dlg).getByRole("radio", { name: /^Só me lembrar/, hidden: true })).toBeChecked();
    fireEvent.change(within(dlg).getByLabelText("O que lembrar"), { target: { value: "Comprar as velas" } });
    fireEvent.change(within(dlg).getByLabelText("Quando"), { target: { value: "amanhã às 14h" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Criar lembrete", hidden: true }));
    await waitFor(() =>
      expect(s.pedidos).toContainEqual({
        rota: "POST /api/lembretes",
        corpo: { titulo: "Comprar as velas", quando: "amanhã às 14h", frente_id: "f-natal" },
      }),
    );
  });

  it("Agendar nesta frente vem marcado como Fazer e me contar", async () => {
    abrir("#/frentes/f-natal", comFrente([]).buscar);
    await clicar("Agendar nesta frente");
    const dlg = await screen.findByRole("dialog", { name: "Agendar em Natal 2026", hidden: true });
    expect(within(dlg).getByRole("radio", { name: /^Fazer e me contar/, hidden: true })).toBeChecked();
    expect(within(dlg).getByRole("button", { name: "Agendar tarefa", hidden: true })).toBeInTheDocument();
  });

  it("ao finalizar, diz que os lembretes continuam em Avisos", async () => {
    abrir("#/frentes/f-natal/finalizar", comFrente([lembrete({ frente }), lembrete({ id: "l2", frente })]).buscar);
    expect(await screen.findByText("Os 2 lembretes desta frente continuam em Avisos,")).toBeInTheDocument();
  });
});
