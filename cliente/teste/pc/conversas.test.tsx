/** Buscar, renomear e fixar conversas no PC (quadros 1 a 10 do canvas de mesmo nome, aprovados em 28/12/2026). */
import { act, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, type Conversa, type Mensagem, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import type { FalhasConversas } from "../conversasFalso";
import { dadosDeFrentes } from "../frentesFalso";
import { servidorFalso } from "../servidorFalso";

const AGORA = "2026-12-28T10:00:00-03:00";
const thor = { id: "f-thor", nome: "Thor", inicial: "T", cor: "laranja" as const };
let mid = 0;

function conversa(id: string, titulo: string, dia: string, textos: string[], resto: Partial<Conversa> = {}) {
  const em = dia.length > 5 ? dia : `2026-${dia}T09:00:00-03:00`;
  const c: Conversa = { id, titulo, criada_em: em, atualizada_em: em, nome_de: "comeco", ...resto };
  const ms = textos.map(
    (texto, i): Mensagem => ({ id: ++mid, papel: i % 2 ? "alice" : "felipe", texto, em, lembrancas: [] }),
  );
  return [c, ms] as const;
}

function dados() {
  mid = 0;
  const todas = [
    conversa(
      "contas",
      "Contas da casa",
      "12-20",
      ["quanto deu?", "Neste mês foram R$ 212 de ração e R$ 90 de banho."],
      {
        fixada: true,
        frentes: [{ id: "f-casa", nome: "Casa", inicial: "C", cor: "verde" }],
      },
    ),
    conversa("festa", "Convidados da festa", "12-10", ["lista de convidados"], { fixada: true }),
    conversa(
      "thor",
      "Consulta do Thor",
      "12-28",
      [
        "A ração do Thor acabou. Compro a de frango ou a de cordeiro?",
        "A ração de cordeiro. Você me contou que [[a de frango faz mal para ele]].",
        "Boa. E a consulta?",
        "É na segunda. Leve o **nome da ração**.",
      ],
      { frentes: [thor], nome_de: "dele" },
    ),
    conversa("pia", "Vazamento na pia", "12-27", ["a pia está vazando"]),
    conversa("marina", "Presente da Marina", "12-24", ["ela pinta aquarela"]),
    conversa("sala", "Pintura da sala", "12-14", ["o orçamento chegou"]),
    conversa("carnaval", "Viagem de carnaval", "11-02", ["deixo a ração separada em potes"]),
    conversa("mudanca", "Mudança para a casa nova", "2025-12-12T09:00:00-03:00", ["caixas"]),
  ];
  return {
    conversas: todas.map(([c]) => c),
    mensagens: Object.fromEntries(todas.map(([c, ms]) => [c.id, ms])),
    segredos: [],
    usos: [],
  };
}

type Pedido = { rota: string; corpo?: unknown };
function abrir(hash = "#/c/thor", o: FalhasConversas & { antes?: (p: Pedido) => Promise<Response> | null } = {}) {
  const d = dados();
  const base = servidorFalso(d, { ...o, frentes: dadosDeFrentes() });
  const pedidos: Pedido[] = [];
  const buscar = async (url: string, init: RequestInit = {}) => {
    const p = {
      rota: `${init.method ?? "GET"} ${decodeURIComponent(url)}`,
      corpo: init.body ? JSON.parse(String(init.body)) : undefined,
    };
    if (p.rota.includes("/api/conversas")) pedidos.push(p);
    return (await o.antes?.(p)) ?? base(url, init);
  };
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const r = render(<AppPC api={new ApiAlice(transporteLocal("", buscar))} />, {
    container: document.getElementById("app") as HTMLElement,
  });
  return { d, pedidos, ...r };
}

const lista = () => screen.findByRole("navigation", { name: "Conversas" });
const nomes = (n: HTMLElement) =>
  within(n)
    .getAllByRole("link")
    .map((x) => x.textContent);
const cabecas = (n: HTMLElement) =>
  within(n)
    .getAllByRole("heading")
    .map((x) => x.textContent);
const clicar = (name: string | RegExp, onde: HTMLElement = document.body) =>
  fireEvent.click(within(onde).getByRole("button", { name }));
const item = (name: string | RegExp) => fireEvent.click(screen.getByRole("menuitem", { name }));
const tecla = (key: string, resto: KeyboardEventInit = {}, alvo: Element | Window = window) =>
  fireEvent.keyDown(alvo, { key, ...resto });
const alto = () => document.querySelector(".cab-conversa") as HTMLElement;
async function procurar(q: string) {
  await within(await lista()).findByText("Consulta do Thor");
  tecla("k", { ctrlKey: true });
  const caixa = await screen.findByRole("dialog", { name: "Procurar conversa" });
  const campo = within(caixa).getByRole("combobox");
  if (q) fireEvent.change(campo, { target: { value: q } });
  return { caixa, campo };
}
/** O <search> que o jsdom ainda não conhece pelo papel. */
const faixa = () => document.querySelector('search[aria-label="Procurar nesta conversa"]') as HTMLElement;
const achadas = (caixa: HTMLElement) => within(caixa).findAllByRole("option");

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AGORA) });
});
afterEach(() => void vi.useRealTimers());

describe("a lista (quadros 1 e 9)", () => {
  it("fixadas no alto, na ordem dele, e as outras por dia e por mês, com o ano quando não é este", async () => {
    abrir();
    const n = await lista();
    await within(n).findByText("Consulta do Thor");
    expect(cabecas(n)).toEqual(["Fixadas", "Hoje", "Ontem", "Esta semana", "Dezembro", "Novembro", "Dezembro de 2025"]);
    expect(nomes(n).slice(0, 4)).toEqual([
      "Contas da casa",
      "Convidados da festa",
      "Consulta do Thor",
      "Vazamento na pia",
    ]);
    expect(within(n).getByText("Consulta do Thor")).toHaveAttribute("aria-current", "page");
    expect(within(n).getByText("Consulta do Thor")).toHaveAttribute("title", "Consulta do Thor");
    expect(screen.getByRole("button", { name: /Procurar conversa.*Ctrl K/ })).toBeInTheDocument();
  });

  it("na primeira vez, sem conversa nenhuma, não há busca", async () => {
    abrir("#/", {
      antes: (p) => (p.rota.startsWith("GET /api/conversas") ? Promise.resolve(new Response("[]")) : null),
    });
    expect(await screen.findByText("Nenhuma conversa ainda. As conversas aparecem aqui.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Procurar conversa/ })).toBeNull();
  });

  it("a lista que não abre diz isso, e não que não há conversas", async () => {
    const falhar = new Set(["lista" as const]);
    abrir("#/", { falhar });
    const aviso = await screen.findByText("Não consegui abrir a lista. Suas conversas continuam guardadas.");
    expect(screen.queryByText(/Nenhuma conversa ainda/)).toBeNull();
    falhar.clear();
    clicar("Tentar de novo", aviso.parentElement as HTMLElement);
    expect(await within(await lista()).findByText("Vazamento na pia")).toBeInTheDocument();
  });

  it("demorou para abrir: mostra que está abrindo", async () => {
    abrir("#/", { antes: (p) => (p.rota.includes("/api/conversas?") ? new Promise(() => {}) : null) });
    expect(await screen.findByRole("status", { name: "Abrindo as conversas" })).toBeInTheDocument();
  });

  it("muitas conversas chegam aos poucos, ao rolar", async () => {
    const { d, pedidos } = abrir("#/cofre");
    const [c, ms] = conversa("x", "Antiga", "10-01", ["oi"]);
    for (let i = 0; i < 70; i++) {
      d.conversas.push({ ...c, id: `x${i}`, titulo: `Antiga ${i}` });
      Object.assign(d.mensagens, { [`x${i}`]: ms });
    }
    const n = await lista();
    await within(n).findByText("Antiga 0");
    expect(nomes(n)).toHaveLength(62);
    fireEvent.scroll(n);
    await waitFor(() => expect(nomes(n)).toHaveLength(78));
    expect(pedidos.at(-1)?.rota).toBe("GET /api/conversas?limite=120");
  });

  it("mais de cinco fixadas: mostra cinco, e a aberta sempre", async () => {
    const { d } = abrir("#/c/f7");
    for (let i = 0; i < 8; i++) {
      const [c, ms] = conversa(`f${i}`, `Fixa ${i}`, "12-01", ["oi"], { fixada: true });
      d.conversas.push(c);
      Object.assign(d.mensagens, { [c.id]: ms });
    }
    const n = await lista();
    await within(n).findByText("Fixa 7");
    expect(nomes(n).slice(0, 7)).toEqual([
      "Contas da casa",
      "Convidados da festa",
      "Fixa 0",
      "Fixa 1",
      "Fixa 2",
      "Fixa 7",
      "Consulta do Thor",
    ]);
    clicar("Mostrar as outras 4", n);
    expect(within(n).getByText("Fixa 5")).toBeInTheDocument();
    clicar("Mostrar menos", n);
    expect(within(n).queryByText("Fixa 5")).toBeNull();
  });
});

describe("procurar (quadros 2 e 4)", () => {
  it("abre com as últimas; escrevendo, mostra nome, data, trecho, frente e quantas vezes", async () => {
    abrir();
    const { caixa, campo } = await procurar("");
    expect(within(caixa).getByText("Abertas por último")).toBeInTheDocument();
    expect(await achadas(caixa)).toHaveLength(5);
    fireEvent.change(campo, { target: { value: "racao" } });
    expect(await within(caixa).findByText("3 conversas")).toBeInTheDocument();
    const [t, contas, carnaval] = await achadas(caixa);
    expect(t).toHaveTextContent(/^Consulta do ThorhojeVocê: A ração do Thor acabou.*TThorAparece 3 vezes$/);
    expect(t.querySelector("mark")).toHaveTextContent("ração");
    expect(contas).toHaveTextContent(/^Contas da casa20 de dezembroAlice: Neste mês/);
    expect(contas.querySelector("svg")).not.toBeNull(); // fixada
    expect(carnaval).toHaveTextContent("2 de novembro");
    expect(caixa).toHaveTextContent("↑ ↓ para escolher, Enter para abrir, Esc para fechar");
  });

  it("as setas escolhem e o Enter abre no trecho", async () => {
    abrir("#/cofre");
    const { caixa, campo } = await procurar("ração");
    await within(caixa).findByText("3 conversas");
    tecla("ArrowDown", {}, campo);
    const escolhida = within(caixa).getByRole("option", { selected: true });
    expect(escolhida).toHaveTextContent("Contas da casa");
    expect(campo).toHaveAttribute("aria-activedescendant", escolhida.id);
    tecla("Enter", {}, campo);
    await waitFor(() => expect(location.hash).toBe(`#/c/contas/m/2?achar=${encodeURIComponent("ração")}`));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.querySelector("mark.agora")).toHaveTextContent("ração"));
  });

  it("primeiro as que têm a palavra no nome; o nome de uma frente traz as conversas dela", async () => {
    abrir();
    const { caixa, campo } = await procurar("pint");
    const nomesAchados = async () => (await achadas(caixa)).map((x) => x.querySelector("strong")?.textContent);
    await within(caixa).findByText("2 conversas");
    expect(await nomesAchados()).toEqual(["Pintura da sala", "Presente da Marina"]);
    fireEvent.change(campo, { target: { value: "casa" } });
    await within(caixa).findByText(/Mudança para a/);
    expect(await nomesAchados()).toEqual(["Contas da casa", "Mudança para a casa nova"]);
  });

  it("não achou: oferece procurar no que a Alice sabe, com a mesma palavra", async () => {
    abrir();
    const { caixa } = await procurar("encanamento");
    expect(await within(caixa).findByText('Nenhuma conversa tem "encanamento"')).toBeInTheDocument();
    expect(within(caixa).getByRole("link", { name: "Procurar no que a Alice sabe" })).toHaveAttribute(
      "href",
      "#/sabe?procurar=encanamento",
    );
  });

  it("não deu para procurar: diz que nada se perdeu e tenta de novo", async () => {
    const falhar = new Set(["buscar" as const]);
    abrir("#/c/thor", { falhar });
    const { caixa } = await procurar("ração");
    expect(await within(caixa).findByRole("alert")).toHaveTextContent(
      "Não consegui procurar agora. Suas conversas continuam guardadas neste computador.",
    );
    falhar.clear();
    clicar("Tentar de novo", caixa);
    expect(await within(caixa).findByText("3 conversas")).toBeInTheDocument();
  });

  it("demorou: mostra que está procurando", async () => {
    abrir("#/c/thor", { antes: (p) => (p.rota.includes("/buscar") ? new Promise(() => {}) : null) });
    const { caixa } = await procurar("ração");
    expect(await within(caixa).findByRole("status", { name: "Procurando" })).toBeInTheDocument();
  });

  it("mais de trinta: diz que mostrou as primeiras", async () => {
    const { d } = abrir();
    for (let i = 0; i < 40; i++) {
      const [c, ms] = conversa(`z${i}`, `Zebra ${i}`, "12-01", ["oi"]);
      d.conversas.push(c);
      Object.assign(d.mensagens, { [c.id]: ms });
    }
    const { caixa } = await procurar("zebra");
    expect(await within(caixa).findByText("40 conversas")).toBeInTheDocument();
    expect(caixa).toHaveTextContent("Mostrei as 30 primeiras. Escreva mais uma palavra para chegar mais perto.");
  });

  it("enquanto ela responde, a outra conversa espera, ou ele para e abre na hora", async () => {
    let terminar = () => {};
    const { pedidos } = abrir("#/c/thor", {
      antes: (p) => {
        if (p.rota.endsWith("/parar")) {
          terminar();
          return Promise.resolve(new Response("null"));
        }
        if (p.rota !== "POST /api/conversas/thor/mensagens") return null;
        const corpo = new ReadableStream<Uint8Array>({
          start(c) {
            terminar = () => {
              c.enqueue(new TextEncoder().encode("event: parada\ndata: {}\n\n"));
              c.close();
            };
          },
        });
        return Promise.resolve(new Response(corpo, { headers: { "Content-Type": "text/event-stream" } }));
      },
    });
    await within(await lista()).findByText("Vazamento na pia");
    fireEvent.change(screen.getByLabelText("Mensagem para a Alice"), { target: { value: "oi" } });
    clicar("Enviar");
    await screen.findByRole("button", { name: "Parar" });
    // pela barra lateral, o aviso fica no pé
    fireEvent.click(within(await lista()).getByText("Presente da Marina"));
    expect(await screen.findByText("Abro Presente da Marina assim que eu terminar esta resposta.")).toBeInTheDocument();
    // pela busca, dentro dela
    const { caixa } = await procurar("banho");
    fireEvent.click((await achadas(caixa))[0]);
    expect(await within(caixa).findByText("Abro Contas da casa assim que eu terminar esta resposta.")).toBeTruthy();
    expect(location.hash).toBe("#/c/thor");
    clicar("Parar e abrir agora", caixa);
    await waitFor(() => expect(location.hash).toBe("#/c/contas/m/2?achar=banho"));
    expect(pedidos.some((p) => p.rota === "POST /api/conversas/thor/parar")).toBe(true);
  });
});

describe("na conversa (quadros 3 e 4)", () => {
  const conta = () => within(faixa()).getByRole("status");
  const agora = () => document.querySelector("mark.agora")?.closest("[data-acha]")?.getAttribute("data-acha");

  it("abre no trecho achado, anda entre eles e volta para a busca", async () => {
    abrir("#/c/thor/m/3?achar=ração");
    await waitFor(() => expect(conta()).toHaveTextContent("1 de 3"));
    expect([...document.querySelectorAll("mark")].map((m) => m.textContent)).toEqual(["ração", "ração", "ração"]);
    expect(document.querySelector(".mem")).toHaveTextContent("a de frango faz mal para ele"); // o amarelo continua
    clicar("Próximo trecho");
    expect(conta()).toHaveTextContent("2 de 3");
    expect(agora()).toBe("1");
    clicar("Trecho anterior");
    clicar("Trecho anterior");
    expect(conta()).toHaveTextContent("3 de 3");
    clicar("Voltar para a busca");
    expect(within(await screen.findByRole("dialog")).getByRole("combobox")).toHaveValue("ração");
  });

  it("Ctrl F procura só nela; sem trecho, os botões não andam, e Esc fecha", async () => {
    abrir();
    await screen.findByText(/Compro a de frango/);
    const e = createEvent.keyDown(window, { key: "f", ctrlKey: true });
    fireEvent(window, e);
    expect(e.defaultPrevented).toBe(true);
    const campo = await screen.findByRole("textbox", { name: "Procurar nesta conversa" });
    expect(campo).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Voltar para a busca" })).toBeNull();
    fireEvent.change(campo, { target: { value: "frango assado" } });
    await waitFor(() => expect(conta()).toHaveTextContent("Nenhum trecho"));
    expect(screen.getByRole("button", { name: "Próximo trecho" })).toBeDisabled();
    fireEvent.change(campo, { target: { value: "FRANGO" } });
    await waitFor(() => expect(conta()).toHaveTextContent("1 de 2"));
    tecla("Enter", {}, campo);
    expect(conta()).toHaveTextContent("2 de 2");
    tecla("Escape", {}, campo);
    expect(faixa()).toBeNull();
    expect(document.querySelector("mark")).toBeNull();
  });
});

describe("renomear (quadros 5 e 6)", () => {
  const naBarra = async (nome: string) => {
    const n = await lista();
    await within(n).findByText(nome);
    clicar(`Mais ações: ${nome}`, n);
    item(/^Renomear/);
    return within(n).getByRole("textbox", { name: "Nome da conversa" });
  };

  it("na barra: Enter salva, o nome aparece no lugar e Desfazer devolve o de antes", async () => {
    const { pedidos } = abrir();
    const campo = await naBarra("Vazamento na pia");
    expect(campo).toHaveFocus();
    expect(screen.getByText("Enter salva, Esc cancela.")).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: "Encanador da mãe" } });
    tecla("Enter", {}, campo);
    expect(await screen.findAllByText("Agora ela se chama Encanador da mãe.")).not.toHaveLength(0);
    expect(within(await lista()).getByText("Encanador da mãe")).toBeInTheDocument();
    clicar("Desfazer");
    expect(await within(await lista()).findByText("Vazamento na pia")).toBeInTheDocument();
    const mudancas = pedidos.filter((p) => p.rota.startsWith("PATCH")).map((p) => p.corpo);
    expect(mudancas).toEqual([
      { titulo: "Encanador da mãe", nome_de: "dele" },
      { titulo: "Vazamento na pia", nome_de: "comeco" },
    ]);
  });

  it("na barra, Esc cancela e clicar fora salva; F2 abre o campo", async () => {
    abrir();
    const campo = await naBarra("Vazamento na pia");
    fireEvent.change(campo, { target: { value: "Outro" } });
    tecla("Escape", {}, campo);
    const link = within(await lista()).getByText("Vazamento na pia");
    tecla("F2", {}, link);
    const de_novo = screen.getByRole("textbox", { name: "Nome da conversa" });
    fireEvent.change(de_novo, { target: { value: "Pia" } });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    fireEvent.blur(de_novo);
    expect(await within(await lista()).findByText("Pia")).toBeInTheDocument();
  });

  it("no alto da conversa: clicar duas vezes no nome, pedir um para a Alice, pedir outro e voltar", async () => {
    abrir("#/c/pia", { nomes: ["Pia da cozinha", "Encanador"] });
    fireEvent.doubleClick(await screen.findByRole("heading", { level: 1, name: "Vazamento na pia" }));
    const campo = () => within(alto()).getByRole("textbox", { name: "Nome da conversa" });
    clicar("Pedir um nome para a Alice", alto());
    expect(within(alto()).getByText("Pensando em um nome")).toBeInTheDocument();
    await waitFor(() => expect(campo()).toHaveValue("Pia da cozinha"));
    clicar("Pedir outro", alto());
    await waitFor(() => expect(campo()).toHaveValue("Encanador"));
    clicar("Voltar ao que estava", alto());
    expect(campo()).toHaveValue("Vazamento na pia");
    fireEvent.change(campo(), { target: { value: "" } });
    expect(within(alto()).getByText("Escreva um nome para salvar.")).toBeInTheDocument();
    expect(within(alto()).getByRole("button", { name: "Salvar" })).toBeDisabled();
    fireEvent.change(campo(), { target: { value: "x".repeat(90) } });
    expect(campo()).toHaveValue("x".repeat(80));
    expect(within(alto()).getByText("Chegou a 80 letras, que é o máximo.")).toBeInTheDocument();
    clicar("Cancelar", alto());
    expect(screen.getByRole("heading", { level: 1, name: "Vazamento na pia" })).toBeInTheDocument();
  });

  it("não deu para salvar, ou ela não pensou em um nome: o texto dele continua no campo", async () => {
    const falhar = new Set<"mudar" | "nome">(["mudar", "nome"]);
    abrir("#/c/pia", { falhar });
    await screen.findByRole("heading", { level: 1, name: "Vazamento na pia" });
    tecla("F2");
    clicar("Pedir um nome para a Alice", alto());
    expect(
      await within(alto()).findByText(
        "Não consegui pensar em um nome agora. Escreva o seu, ou peça de novo mais tarde.",
      ),
    ).toBeInTheDocument();
    const campo = within(alto()).getByRole("textbox", { name: "Nome da conversa" });
    fireEvent.change(campo, { target: { value: "Pia" } });
    clicar("Salvar", alto());
    expect(await within(alto()).findByRole("alert")).toHaveTextContent(
      "Não consegui salvar o nome. O seu texto continua aqui.",
    );
    expect(campo).toHaveValue("Pia");
    expect(within(await lista()).getByText("Vazamento na pia")).toBeInTheDocument(); // voltou ao que era
    falhar.clear();
    clicar("Tentar de novo", alto());
    expect(await screen.findByRole("heading", { level: 1, name: "Pia" })).toBeInTheDocument();
  });

  it("se ele continua escrevendo enquanto ela pensa, vale o dele", async () => {
    let soltar = () => {};
    abrir("#/c/pia", {
      antes: (p) =>
        p.rota.endsWith("/nome")
          ? new Promise((ok) => {
              soltar = () => ok(new Response('{"nome":"Pia da cozinha"}'));
            })
          : null,
    });
    await screen.findByRole("heading", { level: 1, name: "Vazamento na pia" });
    tecla("F2");
    clicar("Pedir um nome para a Alice", alto());
    const campo = within(alto()).getByRole("textbox", { name: "Nome da conversa" });
    fireEvent.change(campo, { target: { value: "O meu" } });
    await act(async () => soltar());
    expect(campo).toHaveValue("O meu");
    expect(within(alto()).queryByText("Pensando em um nome")).toBeNull();
  });
});

describe("o nome que a Alice dá (quadro 7)", () => {
  it("troca na barra e no alto, avisa enquanto ele está na conversa, e Trocar abre o campo", async () => {
    const { d } = abrir("#/c/pia");
    await screen.findByRole("heading", { level: 1, name: "Vazamento na pia" });
    const c = d.conversas.find((x) => x.id === "pia") as Conversa;
    c.nomeando = true;
    fireEvent.change(screen.getByLabelText("Mensagem para a Alice"), { target: { value: "é na cozinha" } });
    clicar("Enviar");
    await screen.findByText("Resposta pronta.");
    Object.assign(c, { titulo: "Pia da cozinha", nome_de: "alice", nomeando: false });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Pia da cozinha" }, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(alto()).toHaveTextContent("Dei este nome à conversa. Trocar");
    expect(within(await lista()).getByText("Pia da cozinha")).toBeInTheDocument();
    clicar("Trocar", alto());
    expect(within(alto()).getByRole("textbox", { name: "Nome da conversa" })).toHaveValue("Pia da cozinha");
  });

  it("quem abre depois não vê o aviso", async () => {
    const { d } = abrir("#/c/marina");
    await screen.findByRole("heading", { level: 1, name: "Presente da Marina" });
    Object.assign(d.conversas.find((x) => x.id === "pia") as Conversa, { nome_de: "alice" });
    fireEvent.click(within(await lista()).getByText("Vazamento na pia"));
    await screen.findByRole("heading", { level: 1, name: "Vazamento na pia" });
    expect(alto()).not.toHaveTextContent("Dei este nome");
  });
});

describe("fixar (quadro 8)", () => {
  it("vai para o fim das fixadas; tirar devolve para o dia dela; os dois se desfazem", async () => {
    abrir();
    const n = await lista();
    await within(n).findByText("Vazamento na pia");
    clicar("Mais ações: Vazamento na pia", n);
    item("Fixar no alto");
    expect(nomes(n).slice(0, 3)).toEqual(["Contas da casa", "Convidados da festa", "Vazamento na pia"]);
    expect(await screen.findAllByText("Fixei Vazamento na pia.")).not.toHaveLength(0);
    clicar("Mais ações: Vazamento na pia", n);
    item("Tirar das fixadas");
    expect(await screen.findAllByText("Vazamento na pia voltou para Ontem.")).not.toHaveLength(0);
    clicar("Desfazer");
    await waitFor(() => expect(nomes(n)[2]).toBe("Vazamento na pia"));
  });

  it("mudar de lugar pelo menu e arrastando", async () => {
    const { pedidos } = abrir();
    const n = await lista();
    await within(n).findByText("Contas da casa");
    clicar("Mais ações: Contas da casa", n);
    expect(screen.queryByRole("menuitem", { name: "Mover para cima" })).toBeNull();
    item("Mover para baixo");
    expect(nomes(n).slice(0, 2)).toEqual(["Convidados da festa", "Contas da casa"]);
    await waitFor(() => expect(pedidos.at(-1)?.rota).toMatch(/^GET/));
    expect(pedidos.find((p) => p.rota.startsWith("PATCH"))?.corpo).toEqual({ fixada: true, posicao: 1 });
    const linha = (t: string) => within(n).getByText(t).parentElement as HTMLElement;
    const dataTransfer = { setData: () => {}, effectAllowed: "" };
    fireEvent.dragStart(linha("Contas da casa"), { dataTransfer });
    const passar = createEvent.dragOver(linha("Convidados da festa"));
    Object.defineProperty(passar, "clientY", { value: -1 });
    fireEvent(linha("Convidados da festa"), passar);
    fireEvent.drop(linha("Convidados da festa"));
    await waitFor(() => expect(nomes(n).slice(0, 2)).toEqual(["Contas da casa", "Convidados da festa"]));
  });

  it("não deu certo: volta para onde estava e tenta de novo", async () => {
    const falhar = new Set(["mudar" as const]);
    abrir("#/c/thor", { falhar });
    const n = await lista();
    await within(n).findByText("Vazamento na pia");
    clicar("Mais ações: Vazamento na pia", n);
    item("Fixar no alto");
    expect(await screen.findByRole("alert")).toHaveTextContent("Não consegui fixar agora.");
    expect(nomes(n)[2]).toBe("Consulta do Thor");
    falhar.clear();
    clicar("Tentar de novo");
    await waitFor(() => expect(nomes(n)[2]).toBe("Vazamento na pia"));
  });

  it("no alto da conversa: o alfinete e o menu com Procurar nesta conversa", async () => {
    abrir("#/c/contas");
    await screen.findByRole("heading", { level: 1, name: "Contas da casa" });
    expect(within(alto()).getByTitle("Fixada")).toBeInTheDocument();
    clicar("Mais ações desta conversa", alto());
    item(/^Procurar nesta conversa/);
    expect(faixa()).toBeInTheDocument();
  });
});

describe("com as frentes (quadro 10)", () => {
  it("ligar outra conversa usa a mesma busca", async () => {
    const { pedidos } = abrir("#/frentes/f-natal");
    clicar(await screen.findByRole("button", { name: "Ligar outro chat" }).then(() => "Ligar outro chat"));
    const dlg = await screen.findByRole("dialog", { name: /^Ligar outra conversa à frente/ });
    expect(await achadas(dlg)).toHaveLength(5);
    fireEvent.change(within(dlg).getByRole("combobox"), { target: { value: "pint" } });
    await within(dlg).findByText("Pint");
    fireEvent.click(within(dlg).getByText("Presente da Marina"));
    clicar("Ligar", dlg);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(pedidos.length).toBeGreaterThan(0);
  });
});
