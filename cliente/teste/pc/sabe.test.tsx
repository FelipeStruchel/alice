/** O que a Alice sabe no PC: a página, a margem da conversa e as ligações das outras telas (quadros 1 a 11 do canvas de
 * mesmo nome, aprovados em 28/12/2026). */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { esquecerEmCurso } from "../../src/comum/useSabe";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { AGORA_DO_DESIGN, dia, lembranca, servidorDoSabe } from "../sabeFalso";
import { dadosIniciais, servidorFalso } from "../servidorFalso";

type Op = Parameters<typeof servidorDoSabe>[0];
function abrir(hash = "#/sabe", op: Op = {}) {
  const s = servidorDoSabe(op);
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const r = render(<AppPC api={new ApiAlice(transporteLocal("", s.buscar))} />, {
    container: document.getElementById("app") as HTMLElement,
  });
  return { ...s, ...r };
}
const botao = (name: string | RegExp) => screen.findByRole("button", { name });
const clicar = async (name: string | RegExp) => fireEvent.click(await botao(name));
const menu = async (de: RegExp, item: string) => {
  await clicar(de);
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
};
const DENTISTA = "O dentista é na quinta, às 15h.";

beforeEach(() => {
  esquecerEmCurso();
  vi.useFakeTimers({ toFake: ["Date"], now: AGORA_DO_DESIGN });
});
afterEach(() => void vi.useRealTimers());

describe("a lista", () => {
  it("mostra o que foi dito, por dia, com o WhatsApp numa linha por conversa", async () => {
    abrir();
    expect(await screen.findByRole("heading", { name: "Hoje" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ontem" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Novembro" })).toBeInTheDocument();
    expect(screen.getByText("22 lembranças.")).toBeInTheDocument();
    expect(screen.getByText(/17 vieram de 2 conversas do WhatsApp/)).toBeInTheDocument();
    expect(screen.getByText("14 mensagens do WhatsApp")).toBeInTheDocument();
    expect(screen.getByText("8:02 às 9:30")).toBeInTheDocument();
    expect(screen.queryByText("Rafa")).toBeNull();
    const link = await screen.findByRole("link", { name: "O que a Alice sabe" });
    expect(link).toHaveAttribute("aria-current", "page");
  });

  it("sem a peça na alice-api, a barra lateral não ganha o link", async () => {
    document.body.innerHTML = HTML_CORPO;
    history.replaceState(null, "", "/#/");
    render(<AppPC api={new ApiAlice(transporteLocal("", servidorFalso()))} />, {
      container: document.getElementById("app") as HTMLElement,
    });
    await screen.findByText("Cofre de segredos");
    await act(() => new Promise((ok) => setTimeout(ok, 30)));
    expect(screen.queryByRole("link", { name: "O que a Alice sabe" })).toBeNull();
  });

  it("abre de onde veio, com a conversa, a mensagem certa e em que resposta usei", async () => {
    abrir();
    await clicar(/^Ver de onde veio: A ração do Thor/);
    expect(await screen.findByText("Quer que eu coloque a ração na lista do mercado?")).toBeInTheDocument();
    expect(screen.getByText(/Usei isto em uma resposta hoje, em/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Lista do mercado" })).toHaveAttribute("href", "#/c/c-ontem/m/2");
    expect(screen.getByRole("link", { name: "Abrir a conversa" })).toHaveAttribute("href", "#/c/c-hoje/m/3");
  });

  it("abre um dia do WhatsApp: as primeiras, depois as outras", async () => {
    abrir();
    fireEvent.click(await screen.findByText("Ver as 14"));
    expect(await screen.findByText("Eu levo a caixa de som")).toBeInTheDocument();
    expect(screen.queryByText("Fechado, até sábado")).toBeNull();
    await clicar("Mostrar as outras 10");
    expect(screen.getByText("Fechado, até sábado")).toBeInTheDocument();
    expect(await botao("Esquecer as 14")).toBeInTheDocument();
  });

  it("filtra pela origem, mostra a escolha no botão e limpa", async () => {
    abrir();
    await screen.findByRole("heading", { name: "Hoje" });
    await clicar("De onde veio");
    fireEvent.click(await screen.findByRole("option", { name: /^Clínica Patas/ }));
    await waitFor(() => expect(screen.getByText("3 lembranças.")).toBeInTheDocument());
    expect(await botao("De onde veio: Clínica Patas")).toBeInTheDocument();
    await clicar("Limpar filtros");
    expect(await screen.findByText("22 lembranças.")).toBeInTheDocument();
  });

  it("mostra mais antigas em páginas", async () => {
    const itens = Array.from({ length: 40 }, (_, i) => lembranca({ id: `n${i}`, texto: `Fato ${i}`, em: dia(i) }));
    abrir("#/sabe", { itens });
    expect(await screen.findByText("Fato 29")).toBeInTheDocument();
    expect(screen.queryByText("Fato 30")).toBeNull();
    await clicar("Mostrar mais antigas");
    expect(await screen.findByText("Fato 39")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mostrar mais antigas" })).toBeNull();
  });

  it("as que não contam nada ficam no fim, e só aparecem se ele pedir", async () => {
    abrir();
    expect(await screen.findByText(/Mensagens que não contam nada, como "oi"/)).toBeInTheDocument();
    expect(screen.queryByText("que horas são?")).toBeNull();
    await clicar("Mostrar essas 2");
    expect(await screen.findByText("que horas são?")).toBeInTheDocument();
    expect(await botao("Esquecer as 2")).toBeInTheDocument();
  });

  it("vazia: trazer o arquivo de outro assistente abre uma conversa com o cartão de escolher", async () => {
    const s = abrir("#/sabe", { itens: [], vazias: [], falhas: { trazer: true } });
    expect(await screen.findByText("Trazer o que outro assistente sabe")).toBeInTheDocument();
    await clicar("Trazer o arquivo");
    expect(await screen.findByText("Não consegui abrir agora. Tente de novo.")).toBeInTheDocument();
    s.falhas.trazer = false;
    await clicar("Trazer o arquivo");
    expect(await botao("Escolher o arquivo")).toBeInTheDocument();
    expect(location.hash).toBe("#/c/c-trazer");
    expect(s.pedidos.filter((p) => p.rota === "POST /api/entendi/arquivo").at(-1)?.corpo).toEqual({});
    // a conversa fica na barra lateral, para voltar ao cartão
    expect(await screen.findByRole("link", { name: /Trazer o que outro assistente sabe/ })).toBeInTheDocument();
  });

  it("vazia: diz os caminhos; com erro: nada se perdeu e tenta de novo", async () => {
    const vazio = abrir("#/sabe", { itens: [], vazias: [] });
    expect(await screen.findByRole("heading", { name: "Ainda não sei nada sobre você" })).toBeInTheDocument();
    vazio.unmount();
    const s = abrir("#/sabe", { falhas: { lista: true } });
    expect(await screen.findByText("Não consegui abrir a lista.")).toBeInTheDocument();
    // Um tropeço não tira a página do menu.
    expect(await screen.findByRole("link", { name: "O que a Alice sabe" })).toHaveAttribute("aria-current", "page");
    s.falhas.lista = false;
    await clicar("Tentar de novo");
    expect(await screen.findByRole("heading", { name: "Hoje" })).toBeInTheDocument();
  });
});

describe("procurar", () => {
  const procurar = async (t: string) =>
    fireEvent.change(await screen.findByLabelText("Procurar no que eu sei"), { target: { value: t } });

  it("acha pelo sentido e volta para a lista ao limpar", async () => {
    abrir();
    await screen.findByRole("heading", { name: "Hoje" });
    await procurar("o que o cachorro pode comer");
    expect(await screen.findByRole("heading", { name: "3 resultados" })).toBeInTheDocument();
    expect(screen.getByText("Os mais parecidos primeiro")).toBeInTheDocument();
    await clicar("Limpar a busca");
    expect(await screen.findByRole("heading", { name: "Hoje" })).toBeInTheDocument();
  });

  it("quando só acha as mesmas palavras, avisa; quando não acha, oferece procurar em tudo", async () => {
    abrir("#/sabe?frente=f-casa", { soPalavras: true });
    await screen.findByText("2 lembranças.");
    await procurar("seguro do carro");
    expect(
      await screen.findByRole("heading", { name: 'Não achei nada sobre "seguro do carro" na frente Casa' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Agora só acho quando você usa as mesmas palavras/)).toBeInTheDocument();
    await clicar("Procurar em tudo");
    expect(await screen.findByRole("heading", { name: 'Não achei nada sobre "seguro do carro"' })).toBeInTheDocument();
  });
});

describe("corrigir", () => {
  it("salva a versão nova, mostra as que dizem o antigo e desfaz", async () => {
    const s = abrir("#/sabe", { parecidas: { "dentista~*": ["encanador"] } });
    await clicar(`Corrigir: ${DENTISTA}`);
    const campo = await screen.findByLabelText("O certo é");
    expect(campo).toHaveValue(DENTISTA);
    expect(await botao("Salvar a correção")).toBeDisabled();
    fireEvent.change(campo, { target: { value: "O dentista mudou para quinta, às 16h." } });
    await clicar("Salvar a correção");
    expect(await screen.findByText("Corrigida por você hoje")).toBeInTheDocument();
    expect(screen.getByText("O dentista mudou para quinta, às 16h.")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Esta também fala disso. Quer mudar?" })).toBeInTheDocument();
    expect(s.pedidos.at(-1)).toEqual({
      rota: "POST /api/sabe/lembrancas/dentista/corrigir",
      corpo: { texto: "O dentista mudou para quinta, às 16h." },
    });
    await clicar("Desfazer");
    await waitFor(() => expect(screen.queryByText("Corrigida por você hoje")).toBeNull());
    expect(screen.getByText(DENTISTA)).toBeInTheDocument();
  });

  it("a de outra pessoa não muda: o campo começa vazio e diz o que ela escreveu", async () => {
    abrir();
    fireEvent.click(await screen.findByText("Ver as 14"));
    await menu(/^Mais ações: O salão está reservado/, "Corrigir");
    expect(await screen.findByText("Marina escreveu:")).toBeInTheDocument();
    expect(screen.getByLabelText("O certo é")).toHaveValue("");
    expect(await botao("Salvar a correção")).toBeDisabled();
  });

  it("não salvou: o texto continua no campo", async () => {
    const s = abrir("#/sabe", { falhas: { corrigir: true } });
    await clicar(`Corrigir: ${DENTISTA}`);
    fireEvent.change(await screen.findByLabelText("O certo é"), { target: { value: "É na sexta." } });
    await clicar("Salvar a correção");
    expect(await screen.findByText("Não consegui salvar agora. O seu texto continua aqui.")).toBeInTheDocument();
    expect(screen.getByLabelText("O certo é")).toHaveValue("É na sexta.");
    s.falhas.corrigir = false;
    await clicar("Tentar de novo");
    expect(await screen.findByText("Corrigida por você hoje")).toBeInTheDocument();
  });

  it("uma já corrigida mostra a antiga e volta a ela; senha no texto avisa do Cofre", async () => {
    abrir();
    await clicar(`Corrigir: ${DENTISTA}`);
    fireEvent.change(await screen.findByLabelText("O certo é"), { target: { value: "A senha do dentista é 1234." } });
    await clicar("Salvar a correção");
    expect(await screen.findByText(/Tirei a senha antes de guardar/)).toBeInTheDocument();
    await clicar(/^Ver de onde veio: A senha do dentista/);
    expect(await screen.findByRole("heading", { name: "Antes da correção" })).toBeInTheDocument();
    await clicar("Voltar à antiga");
    await waitFor(() => expect(screen.queryByText("Corrigida por você hoje")).toBeNull());
    expect(screen.getByText(DENTISTA)).toBeInTheDocument();
  });
});

describe("esquecer", () => {
  it("pergunta, oferece as parecidas e a mensagem na conversa, e diz que esqueceu", async () => {
    const s = abrir("#/sabe", { parecidas: { encanador: ["relatorio"] } });
    await menu(/^Mais ações: O encanador bom/, "Esquecer");
    const d = await screen.findByRole("dialog", { name: "Esquecer isto?" });
    expect(within(d).getByText("Não uso mais isso em nenhuma resposta. Não dá para desfazer.")).toBeInTheDocument();
    fireEvent.click(await within(d).findByRole("checkbox", { name: /A internet nova custa/ }));
    fireEvent.click(within(d).getByRole("checkbox", { name: /Apagar também a mensagem na conversa Vazamento/ }));
    fireEvent.click(within(d).getByRole("button", { name: "Esquecer as 2" }));
    expect((await screen.findAllByText("Esqueci as 2.")).length).toBeGreaterThan(0);
    expect(s.pedidos.at(-1)).toEqual({
      rota: "POST /api/sabe/esquecer",
      corpo: { ids: ["encanador", "relatorio"], na_conversa: true },
    });
    expect(screen.queryByText(/O encanador bom/)).toBeNull();
  });

  it("falhou: a pergunta continua aberta e a lembrança também", async () => {
    abrir("#/sabe", { falhas: { esquecer: ["encanador"] } });
    await menu(/^Mais ações: O encanador bom/, "Esquecer");
    const d = await screen.findByRole("dialog");
    fireEvent.click(within(d).getByRole("button", { name: "Esquecer" }));
    expect(await within(d).findByText("Não consegui esquecer agora. Ela continua guardada.")).toBeInTheDocument();
    fireEvent.click(within(d).getByRole("button", { name: "Manter" }));
    expect(screen.getByText(/O encanador bom/)).toBeInTheDocument();
  });

  it("várias: marca um dia do WhatsApp e uma solta; se uma parte ficar, tenta só com ela", async () => {
    const s = abrir("#/sabe", { falhas: { esquecer: ["encanador"] } });
    await clicar("Selecionar várias");
    expect(screen.getByText("Marque o que eu devo esquecer")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Selecionar: Grupo Festa da Bia" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /^Selecionar: O encanador/ }));
    expect(screen.getByText("15 selecionadas")).toBeInTheDocument();
    await clicar("Esquecer");
    const d = await screen.findByRole("dialog", { name: "Esquecer 15 de uma vez?" });
    expect(within(d).getByText("14 mensagens do grupo Festa da Bia")).toBeInTheDocument();
    fireEvent.click(within(d).getByRole("button", { name: "Esquecer as 15" }));
    expect(await screen.findByText("Esqueci 14. Faltou 1.")).toBeInTheDocument();
    s.falhas.esquecer = [];
    await clicar("Tentar com ela");
    await waitFor(() => expect(screen.queryByText(/O encanador bom/)).toBeNull());
  });

  it("muitas de um grupo: diz o período, segue sozinho e conta quando termina", async () => {
    const bia = { id: "bia", nome: "Grupo Festa da Bia" };
    const itens = Array.from({ length: 164 }, (_, i) =>
      lembranca({ id: `m${i}`, texto: `msg ${i}`, quem: "Rafa", de: "whatsapp", whatsapp: bia, em: dia(i % 20) }),
    );
    abrir("#/sabe?de=whatsapp%3Abia", { itens });
    await clicar("Selecionar várias");
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    await clicar("Selecionar as 164 do grupo Festa da Bia");
    await clicar("Esquecer");
    const d = await screen.findByRole("dialog", { name: "Esquecer as 164 mensagens do grupo Festa da Bia?" });
    expect(within(d).getByText(/São mensagens de 9\/12 até hoje/)).toBeInTheDocument();
    expect(within(d).getByRole("link", { name: "Desligar o grupo" })).toHaveAttribute(
      "href",
      "#/whatsapp/conversas/bia",
    );
    fireEvent.click(within(d).getByRole("button", { name: "Esquecer as 164" }));
    expect(await screen.findByText("90 de 164", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(
      (await screen.findAllByText("Esqueci as 164 mensagens do grupo Festa da Bia.", {}, { timeout: 3000 })).length,
    ).toBeGreaterThan(0);
  });
});

describe("nas outras telas", () => {
  const nota = lembranca({ id: "ep-1", conversa: { id: "c-hoje", titulo: "Vacina do Thor", mensagem_id: 1 } });

  it("a margem da conversa ganha Corrigir e Esquecer; a lembrança comprida abre inteira", async () => {
    const dados = dadosIniciais();
    const [curta, comprida] = dados.mensagens["c-hoje"][1].lembrancas ?? [];
    comprida.texto = `Marina ${"faz aniversário ".repeat(12)}em março.`;
    const base = servidorFalso(dados);
    const ep = dados.mensagens["c-hoje"][1].lembrancas?.[0].episodio_id as string;
    const s = abrir("#/c/c-hoje", { itens: [{ ...nota, id: ep }], outras: base });
    const daCurta = within(
      (await screen.findByText(curta.texto, { selector: ".resumo" })).closest("section") as HTMLElement,
    );
    expect(daCurta.queryByRole("button", { name: "Ver o que você disse" })).toBeNull();
    expect(daCurta.getByRole("link", { name: "Corrigir" })).toHaveAttribute("href", `#/sabe/l/${ep}/corrigir`);
    await clicar("Ver o que você disse");
    expect(screen.getByText(`"${comprida.texto}"`)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver tudo o que a Alice sabe" })).toHaveAttribute("href", "#/sabe");
    fireEvent.click(daCurta.getByRole("button", { name: "Esquecer" }));
    const d = await screen.findByRole("dialog", { name: "Esquecer isto?" });
    fireEvent.click(within(d).getByRole("checkbox", { name: /Apagar também a mensagem na conversa/ }));
    dados.mensagens["c-hoje"][0].apagada = true;
    fireEvent.click(within(d).getByRole("button", { name: "Esquecer" }));
    expect(await screen.findByText("Você apagou esta mensagem")).toBeInTheDocument();
    expect(s.pedidos.at(-1)?.corpo).toEqual({ ids: [ep], na_conversa: true });
  });

  it("quem vem de Corrigir na conversa chega com o campo aberto", async () => {
    abrir("#/sabe/l/dentista/corrigir");
    expect(await screen.findByLabelText("O certo é")).toHaveValue(DENTISTA);
  });
});
