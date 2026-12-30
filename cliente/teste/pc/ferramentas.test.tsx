/** As telas de ferramentas do PC: aprovar, editar, "Não perguntar mais", o histórico e o conector de fora. */
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import {
  acaoDela,
  DISCOS,
  em,
  type OpcoesFerramentas,
  pedidoFerramenta,
  pedidosFeitos,
  servidorDeFerramentas,
} from "../ferramentasFalso";
import { servidorComFila } from "../servidorAprovacoes";

configure({ asyncUtilTimeout: 5000 });

function abrir(hash: string, o: OpcoesFerramentas = {}) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const s = servidorDeFerramentas(servidorComFila().buscar, o);
  render(<AppPC api={new ApiAlice(transporteLocal("", s.buscar))} />, {
    container: document.getElementById("app") as HTMLElement,
  });
  return s;
}
const artigo = async (texto: string) => (await screen.findByText(texto)).closest("article") as HTMLElement;

describe("ações de ferramenta em Aprovações", () => {
  it("aprova com 'Não perguntar mais', e a permissão dá para desfazer ali", async () => {
    const s = abrir("#/aprovacoes");
    const a = await artigo("9:00");
    expect(within(a).getByText("9:00").tagName).toBe("DEL");
    expect(a).toHaveTextContent("Você pediu na conversa Consulta do Thor: “passa a consulta para mais tarde”.");
    fireEvent.click(within(a).getByLabelText(/Não perguntar mais para mudar eventos que são só meus/));
    fireEvent.click(within(a).getByRole("button", { name: "Aprovar" }));
    const desfazer = await screen.findByRole("button", { name: "Desfazer esta permissão" });
    expect(s.mandados[0]).toMatchObject({
      caminho: "/api/aprovacoes/f-thor/aprovar",
      corpo: { nao_perguntar: true, visto: "m1" },
    });
    fireEvent.click(desfazer);
    await waitFor(() => expect(screen.queryByText("Desfazer esta permissão")).toBeNull());
    expect(s.mandados.at(-1)).toMatchObject({ metodo: "DELETE", caminho: "/api/portao/regras/r-nova" });
  });

  it("edita antes de aprovar: só vai o que mudou, e o que não serve não vai", async () => {
    const s = abrir("#/aprovacoes");
    const a = await artigo("Seu Nilton: conserto da pia");
    fireEvent.click(within(a).getByRole("button", { name: "Editar" }));
    const ate = await screen.findByLabelText("Até");
    fireEvent.change(ate, { target: { value: "cedo" } });
    expect(screen.getByRole("button", { name: "Aprovar a sua versão" })).toBeDisabled();
    fireEvent.change(ate, { target: { value: "9:30" } });
    expect(await screen.findByText("O fim precisa ser depois do começo.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aprovar a sua versão" })).toBeDisabled();
    fireEvent.change(ate, { target: { value: "11h30" } });
    expect(screen.getByText(/A Alice tinha proposto das 10:00 às/)).toHaveTextContent("às 11:00.");
    fireEvent.click(screen.getByRole("button", { name: "Aprovar a sua versão" }));
    await waitFor(() =>
      expect(s.mandados.find((m) => m.caminho.endsWith("/aprovar"))?.corpo).toMatchObject({ campos: { ate: "11:30" } }),
    );
  });

  it("o que mudou depois do pedido leva a Recusar; apagar pede outro clique", async () => {
    abrir("#/aprovacoes");
    const a = await artigo("O evento mudou depois deste pedido.");
    expect(
      within(a)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Recusar", "Apagar o evento"]);
    expect(within(a).queryByText(/Não perguntar mais/)).toBeNull();
  });

  it("com o conector desconectado, não dá para aprovar", async () => {
    abrir("#/aprovacoes", {
      pedidos: [
        pedidoFerramenta({
          id: "x",
          situacao: "reconectar",
          dados: {
            conector: "google-agenda",
            ferramenta: "Google Agenda",
            acao: "Mudar um evento",
            resumo: "Mudar **Consulta do Thor**.",
            liberar: "mudar",
          },
        }),
      ],
    });
    expect(await screen.findByText("A Google Agenda está desconectada.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aprovar" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Reconectar" })).toHaveAttribute("href", "#/conectores/google-agenda");
  });

  it("texto de fora fica só texto", async () => {
    abrir("#/aprovacoes", {
      pedidos: [
        pedidoFerramenta({
          id: "x",
          dados: { ferramenta: "Agenda", acao: "Criar", resumo: "Criar <img src=x onerror=alert(1)> **<b>oi</b>**" },
        }),
      ],
    });
    await screen.findByText("<b>oi</b>");
    expect(document.querySelector("article img")).toBeNull();
  });

  it("aprovadas: andamento, desfazer e tentar de novo", async () => {
    const s = abrir("#/aprovacoes/aprovadas", { pedidos: pedidosFeitos() });
    expect(await screen.findByRole("progressbar")).toHaveAttribute("aria-valuenow", "64");
    const dentista = await artigo("O Google não respondeu.");
    expect(dentista).toHaveTextContent("Não consegui criar o evento Dentista. A sua aprovação ainda vale até");
    fireEvent.click(screen.getAllByRole("button", { name: "Desfazer" })[0]);
    expect(await screen.findByText("Voltou como era.")).toBeInTheDocument();
    fireEvent.click(within(await artigo("O Google não respondeu.")).getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(s.mandados.at(-1)?.caminho).toBe("/api/aprovacoes/g-dentista/tentar"));
  });
});

describe("o que ela faz sem perguntar", () => {
  it("tira, desfaz e muda o que já vem assim", async () => {
    const s = abrir("#/conectores/regras");
    fireEvent.click(await screen.findByRole("button", { name: "Tirar: Mudar eventos que são só seus" }));
    const tarja = await screen.findByText("Ela volta a perguntar para mudar eventos que são só seus.", {
      selector: ".fe-desfazer span",
    });
    expect(screen.queryByRole("button", { name: "Tirar: Mudar eventos que são só seus" })).toBeNull();
    fireEvent.click(within(tarja.parentElement as HTMLElement).getByRole("button", { name: "Desfazer" }));
    expect(await screen.findByRole("button", { name: "Tirar: Mudar eventos que são só seus" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Criar um evento só seu na agenda"), { target: { value: "pergunta" } });
    await waitFor(() =>
      expect(s.mandados.at(-1)).toMatchObject({
        metodo: "PUT",
        corpo: { chave: "google-agenda:criar_evento", modo: "pergunta" },
      }),
    );
  });

  it("sem nada liberado, diz que ela pergunta sempre", async () => {
    abrir("#/conectores/regras", { regras: [] });
    expect(await screen.findByText("Por enquanto, ela pergunta sempre")).toBeInTheDocument();
    expect(screen.getByText("Rodar um comando no computador")).toBeInTheDocument();
  });
});

describe("tudo o que a Alice fez", () => {
  it("abre uma ação, desfaz, e filtra pelo endereço", async () => {
    const s = abrir("#/conectores/historico");
    fireEvent.click(await screen.findByRole("button", { name: /Criou Sessão 12.md/ }));
    expect(screen.getByText("Você liberou criar arquivos em RPG sem perguntar, em 28 de dezembro")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver a conversa" })).toHaveAttribute("href", "#/c/c-rpg");
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(s.mandados[0]?.caminho).toBe("/api/portao/acoes/h3/desfazer"));
  });

  it("vem do link do conector já filtrado", async () => {
    abrir("#/conectores/historico?conector=google-agenda&filtro=nao_deu");
    expect(await screen.findByText("Tentou criar o evento Dentista")).toBeInTheDocument();
    expect(screen.queryByText("Leu a agenda do dia")).toBeNull();
    expect(screen.getByRole("button", { name: "Não deu certo" })).toHaveAttribute("aria-pressed", "true");
  });

  it("falhou ao abrir e nada ainda", async () => {
    const s = abrir("#/conectores/historico", { semHistorico: true, acoes: [] });
    fireEvent.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    s.estado.semHistorico = false;
    fireEvent.click(await screen.findByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Nada por aqui ainda")).toBeInTheDocument();
  });

  it("o que anda se atualiza sozinho", async () => {
    const acoes = [acaoDela({ id: "z", texto: "Mudar um evento", estado: "fazendo", em: em("9:00") })];
    abrir("#/conectores/historico", { acoes });
    expect(await screen.findByText("Fazendo")).toBeInTheDocument();
    acoes[0].estado = "feito";
    expect(await screen.findByText("Feito")).toBeInTheDocument();
  });
});

describe("conector fora do catálogo", () => {
  it("mostra o que ele oferece antes de ligar, liga e entra na lista", async () => {
    const s = abrir("#/conectores/adicionar");
    const url = await screen.findByLabelText("Endereço");
    fireEvent.change(url, { target: { value: "http://discos.exemplo" } });
    expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled(); // só https
    fireEvent.change(url, { target: { value: "https://discos.exemplo" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    const d = await screen.findByRole("dialog", { name: "Ligar Coleção de discos?" });
    expect(within(d).getAllByText("Sempre pergunta")).toHaveLength(3);
    expect(within(d).getByText("Ninguém conferiu este conector.")).toBeInTheDocument();
    expect(s.mandados.some((m) => m.caminho.endsWith("/ligar"))).toBe(false);
    fireEvent.click(within(d).getByRole("button", { name: "Ligar" }));
    expect(await screen.findByText("Testando se ele responde")).toBeInTheDocument();
    expect(await screen.findByText("Fora do catálogo. Sempre pergunta.")).toBeInTheDocument();
    expect(s.mandados.find((m) => m.caminho.endsWith("/ligar"))?.corpo).toEqual({ id: "discos", marca: DISCOS.marca });
  });

  it("a pasta sem conector e o conector com erro", async () => {
    abrir("#/conectores/adicionar", {
      erroAoOlhar: { codigo: "sem_manifesto", erro: "", detalhe: "", pasta: "discos-mcp" },
    });
    fireEvent.change(await screen.findByLabelText("Endereço"), { target: { value: "https://x.exemplo" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByText("Não achei um conector em discos-mcp.")).toBeInTheDocument();
  });

  it("mudou depois de ligado: para até ele conferir", async () => {
    const { marca: _, ...c } = DISCOS;
    abrir("#/conectores/fora/discos", { deFora: [{ ...c, conferido_em: em("9:00", 1), mudou: true, queda: null }] });
    expect(await screen.findByText("Os arquivos deste conector mudaram desde ontem.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Conferir de novo" }));
    expect(await screen.findByRole("dialog", { name: "Ligar Coleção de discos de novo?" })).toBeInTheDocument();
  });

  it("o que caiu três vezes fica desligado até ele ligar", async () => {
    const { marca: _, ...c } = DISCOS;
    const queda = {
      desligado: true,
      vezes: 3,
      de: 3,
      desde: em("9:12"),
      ultima: em("9:40"),
      motivo: "",
    };
    const s = abrir("#/conectores", { deFora: [{ ...c, conferido_em: em("9:00"), mudou: false, queda }] });
    expect(await screen.findByText("Desligado por falha")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ligar de novo" }));
    expect(await screen.findByText("Fora do catálogo. Sempre pergunta.")).toBeInTheDocument();
    expect(s.mandados[0].caminho).toBe("/api/conectores/discos/ligar-de-novo");
  });
});
