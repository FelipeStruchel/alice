/** Arquivos na conversa do PC (quadros 1 a 15 e 30 a 32, aprovados em 28/12): mandar, ver, apagar, pastas e Aprovações. */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, type Mensagem, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import type { PonteApp } from "../../src/pc/appPc";
import { HTML_CORPO } from "../ambiente";
import { arquivo, arquivosFalso, ha, pasta } from "../arquivosFalso";
import { pedidosIniciais, servidorComFila } from "../servidorAprovacoes";
import { dadosIniciais, servidorFalso } from "../servidorFalso";

const enc = new TextEncoder();

/** A alice-api de mentira, com a resposta dela roteirizada: cada envio usa os próximos eventos. */
function montar(
  hash: string,
  op: Parameters<typeof arquivosFalso>[1] = {},
  { respostas = [], ponte }: { respostas?: [string, unknown][][]; ponte?: Partial<PonteApp> } = {},
) {
  const s = arquivosFalso(servidorFalso(dadosIniciais()), op);
  const buscar = async (url: string, init: RequestInit = {}) => {
    const evs = init.method === "POST" && /\/mensagens$/.test(url) ? respostas.shift() : undefined;
    if (!evs) return s.buscar(url, init);
    await s.buscar(url, init);
    const corpo = new ReadableStream<Uint8Array>({
      start(c) {
        for (const [ev, d] of evs) c.enqueue(enc.encode(`event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`));
        c.close();
      },
    });
    return new Response(corpo, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
  (globalThis as { aliceApp?: unknown }).aliceApp = ponte;
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  render(<AppPC api={new ApiAlice(transporteLocal("", buscar))} />, {
    container: document.getElementById("app") as HTMLElement,
  });
  return s;
}
const ponte = (m: Partial<PonteApp> = {}): Partial<PonteApp> => ({
  estado: () => new Promise(() => {}),
  info: async () => ({}) as never,
  conta: async () => ({ erro: "x" }),
  aoMudar: () => () => {},
  arquivoAbrir: async () => ({}),
  arquivoSalvar: async () => ({ salvo: "/d/x", onde: "Downloads" }),
  arquivoMostrar: async () => ({}),
  ...m,
});
const escolher = async (...fs: File[]) => {
  const i = await screen.findByTestId("escolher-arquivo");
  await act(async () => {
    fireEvent.change(i, { target: { files: fs } });
  });
};
const f = (nome: string, texto = "conteudo") => new File([texto], nome);
const enviar = () =>
  fireEvent.submit(screen.getByLabelText("Mensagem para a Alice").closest("form") as HTMLFormElement);
const daAlice = (m: Partial<Mensagem>): Mensagem[] => [
  { id: 1, papel: "felipe", texto: "faz aí", em: ha(9) },
  { id: 2, papel: "alice", texto: "Pronto.", em: ha(8), ...m },
];
afterEach(() => {
  delete (globalThis as { aliceApp?: unknown }).aliceApp;
});

it("sem arquivos na alice-api, a caixa fica como sempre foi", async () => {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", "/#/");
  render(<AppPC api={new ApiAlice(transporteLocal("", servidorFalso(dadosIniciais())))} />, {
    container: document.getElementById("app") as HTMLElement,
  });
  await screen.findByLabelText("Mensagem para a Alice");
  expect(screen.queryByRole("button", { name: "Mandar um arquivo" })).toBeNull();
});

it("manda um arquivo sem escrever nada, avisa o que ficou de fora e explica na primeira vez", async () => {
  const s = montar(
    "#/",
    { primeiro: true },
    {
      respostas: [
        [
          ["texto", { texto: "É o boleto da internet." }],
          ["fim", {}],
        ],
      ],
    },
  );
  await escolher(f("boleto.pdf"), f("festa.mp4"));
  expect(await screen.findByText("PDF, 1 página")).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("festa.mp4 ficou de fora: ainda não consigo ver vídeo.");
  expect(screen.getByText(/^O arquivo fica neste computador\./)).toBeInTheDocument();
  enviar();
  expect(await screen.findByText("É o boleto da internet.")).toBeInTheDocument();
  const m = s.pedidos.find((p) => p.caminho.endsWith("/mensagens"));
  expect(m?.corpo).toMatchObject({ texto: "", arquivos: ["e1"] });
  expect(screen.getByRole("button", { name: "Abrir boleto.pdf" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Tirar boleto.pdf" })).toBeNull();
  expect(screen.getByRole("heading", { name: "boleto" })).toBeInTheDocument();
});

it("o PDF com senha segura o Enviar até abrir", async () => {
  montar("#/");
  await escolher(f("fatura-senha.pdf"));
  const campo = await screen.findByLabelText("Senha do PDF");
  expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled();
  fireEvent.input(campo, { target: { value: "9" } });
  fireEvent.keyDown(campo, { key: "Enter" });
  expect(await screen.findByText("Essa senha não abriu o PDF. Tente de novo.")).toBeInTheDocument();
  fireEvent.input(campo, { target: { value: "1234" } });
  fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Enviar" })).toBeEnabled());
  expect(screen.queryByLabelText("Senha do PDF")).toBeNull();
});

it("mostra o cartão se montando e depois pronto, com a versão de antes", async () => {
  const pronto = arquivo({
    nome: "lista.pdf",
    autor: "alice",
    versao: 2,
    versoes: 2,
    anterior: { id: "v1", versao: 1 },
  });
  montar(
    "#/c/c-hoje",
    { arquivos: [pronto] },
    {
      respostas: [
        [
          ["montando", { nome: "lista.pdf", tipo: "pdf" }],
          ["texto", { texto: "Mudei a ordem." }],
          ["arquivos", { arquivos: [pronto], trilha: ["Montou um PDF"], mensagem_id: 9 }],
          ["fim", {}],
        ],
      ],
    },
  );
  fireEvent.change(await screen.findByLabelText("Mensagem para a Alice"), { target: { value: "põe na ordem" } });
  enviar();
  expect(await screen.findByText("PDF, 1 página · versão 2")).toBeInTheDocument();
  const cartao = screen.getByRole("region", { name: "Arquivo da Alice: lista.pdf" });
  expect(within(cartao).getByRole("button", { name: "Ver a versão 1" })).toBeInTheDocument();
  expect(screen.getByText("Montou um PDF")).toBeInTheDocument();
});

it("parar antes de o arquivo ficar pronto diz qual era", async () => {
  montar(
    "#/c/c-hoje",
    {},
    {
      respostas: [
        [
          ["montando", { nome: "a.pdf", tipo: "pdf" }],
          ["parada", {}],
        ],
      ],
    },
  );
  fireEvent.change(await screen.findByLabelText("Mensagem para a Alice"), { target: { value: "faz um PDF" } });
  enviar();
  expect(await screen.findByText("Você parou antes de o PDF ficar pronto.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
});

it("não conseguir ler diz o nome e que o arquivo não se perdeu", async () => {
  montar("#/c/c-hoje", {}, { respostas: [[["erro", { mensagem: "x", arquivo: "gastos.xlsx" }]]] });
  fireEvent.change(await screen.findByLabelText("Mensagem para a Alice"), { target: { value: "soma" } });
  enviar();
  expect(await screen.findByText("Não consegui ler gastos.xlsx agora.")).toBeInTheDocument();
});

it("a prévia abre na Alice, passa as páginas, troca de aba e abre no programa do computador", async () => {
  const abrir = vi.fn(async () => ({ erro: "sem_programa" as const }));
  const contrato = arquivo({ nome: "contrato.pdf", paginas: 3, autor: "alice" });
  const gastos = arquivo({ nome: "gastos.xlsx", autor: "alice" });
  montar(
    "#/c/c-hoje",
    { arquivos: [contrato, gastos], mensagens: daAlice({ arquivos: [contrato, gastos] }) },
    { ponte: ponte({ arquivoAbrir: abrir }) },
  );
  const lista = await screen.findByRole("region", { name: "2 arquivos da Alice" });
  fireEvent.click(within(lista).getAllByRole("button", { name: "Abrir" })[0]);
  const d = await screen.findByRole("dialog");
  expect(await within(d).findByText("Página 1 de 3")).toBeInTheDocument();
  fireEvent.click(within(d).getByRole("button", { name: "Próxima página" }));
  expect(await within(d).findByAltText("contrato.pdf, página 2")).toBeInTheDocument();
  fireEvent.keyDown(within(d).getByText("Página 2 de 3"), { key: "ArrowLeft" });
  expect(await within(d).findByAltText("contrato.pdf, página 1")).toBeInTheDocument();
  fireEvent.click(within(d).getByRole("button", { name: "Fechar" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(within(lista).getAllByRole("button", { name: "Abrir" })[1]);
  const p = await screen.findByRole("dialog");
  expect(await within(p).findByRole("columnheader", { name: "Dezembro" })).toHaveClass("num");
  fireEvent.click(within(p).getByRole("tab", { name: "Recibos" }));
  expect(within(p).getByText("Mercado, dia 3")).toBeInTheDocument();
  fireEvent.click(within(p).getByRole("button", { name: "Abrir para editar" }));
  expect(await within(p).findByText(/^Este computador não tem um programa de planilha\./)).toBeInTheDocument();
  expect(abrir).toHaveBeenCalledWith({ id: gastos.id });
});

it("salvar uma cópia diz onde ficou, e quando a pasta não deixa oferece outra", async () => {
  const lista = arquivo({ nome: "lista.pdf", autor: "alice" });
  const salvar = vi.fn<NonNullable<PonteApp["arquivoSalvar"]>>(async () => ({}));
  montar(
    "#/c/c-hoje",
    { arquivos: [lista], mensagens: daAlice({ arquivos: [lista] }) },
    { ponte: ponte({ arquivoSalvar: salvar }) },
  );
  fireEvent.click(await screen.findByRole("button", { name: "Salvar uma cópia" }));
  expect(await screen.findByText(/^Não consegui salvar nessa pasta\./)).toBeInTheDocument();
  salvar.mockResolvedValue({ salvo: "/d/lista.pdf", onde: "Downloads" });
  fireEvent.click(screen.getByRole("button", { name: "Escolher outra pasta" }));
  expect((await screen.findAllByText("Cópia salva em Downloads.")).length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Mostrar na pasta" })).toBeInTheDocument();
});

it("apagar pelo botão direito pergunta se esquece junto, e a conversa mostra que foi apagado", async () => {
  const boleto = arquivo({ nome: "boleto.pdf" });
  const mensagens: Mensagem[] = [{ id: 1, papel: "felipe", texto: "", em: ha(9), arquivos: [boleto] }];
  const s = montar("#/c/c-hoje", { arquivos: [boleto], mensagens });
  fireEvent.contextMenu(await screen.findByRole("button", { name: "Abrir boleto.pdf" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Apagar" }));
  const d = await screen.findByRole("dialog", { name: "Apagar boleto.pdf?" });
  expect(await within(d).findByText("1 lembrança: o valor da internet.")).toBeInTheDocument();
  const caixa = within(d).getByLabelText("Esquecer também o que aprendi com ele");
  expect(caixa).toBeChecked();
  fireEvent.click(caixa);
  fireEvent.click(within(d).getByRole("button", { name: "Apagar" }));
  expect(await screen.findByText(/Você apagou este arquivo em/)).toBeInTheDocument();
  expect(s.pedidos.find((p) => p.metodo === "DELETE")?.caminho).toBe("/api/arquivos/a-boleto.pdf?esquecer=false");
});

it("com mais de 3 fotos, a última diz quantas faltam e as setas passam de uma para outra", async () => {
  const fotos = [1, 2, 3, 4, 5].map((i) => arquivo({ nome: `foto-${i}.jpg` }));
  montar("#/c/c-hoje", {
    arquivos: fotos,
    mensagens: [{ id: 1, papel: "felipe", texto: "qual?", em: ha(9), arquivos: fotos }],
  });
  fireEvent.click(await screen.findByRole("button", { name: "Mais 2 fotos" }));
  const d = await screen.findByRole("dialog");
  expect(await within(d).findByText("Foto 3 de 5")).toBeInTheDocument();
  fireEvent.click(await within(d).findByRole("button", { name: "Próxima foto" }));
  expect(await within(d).findByText("Foto 4 de 5")).toBeInTheDocument();
});

describe("ler direto de uma pasta", () => {
  const perguntou = (m: object) => daAlice({ perguntas: [{ id: "q1", resolvida: null, ...m } as never] });

  it("ela pede, ele escolhe, a caixa pergunta e a pasta vai com a mensagem", async () => {
    const s = montar(
      "#/c/c-hoje",
      { mensagens: perguntou({ tipo: "pasta", nome: "contas" }) },
      {
        ponte: ponte({ escolherPasta: async () => "/docs/Contas de 2026" }),
        respostas: [
          [
            ["texto", { texto: "Somei." }],
            ["fim", {}],
          ],
        ],
      },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Escolher a pasta" }));
    expect(await screen.findByRole("group", { name: "Posso ler a pasta Contas de 2026?" })).toBeInTheDocument();
    expect(screen.getByText("Pasta, 38 arquivos")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Só nesta conversa/)).toBeChecked();
    expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Deixar ler" }));
    expect(await screen.findByText("Pasta, já posso ler")).toBeInTheDocument();
    expect(s.pedidos.find((p) => p.caminho === "/api/no-pc/pastas")?.corpo).toMatchObject({ alcance: "conversa" });
    expect(s.pedidos.some((p) => p.caminho === "/api/perguntas/q1")).toBe(true);
    enviar();
    expect(await screen.findByText("Pasta, 38 arquivos. Pode ler nesta conversa")).toBeInTheDocument();
    expect(s.pedidos.find((p) => p.caminho.endsWith("/mensagens"))?.corpo).toMatchObject({ pastas: ["p-nova"] });
  });

  it("agora não: nada é lido", async () => {
    const s = montar(
      "#/c/c-hoje",
      { mensagens: perguntou({ tipo: "pasta", nome: "x" }) },
      { ponte: ponte({ escolherPasta: async () => "/docs/Contas" }) },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Escolher a pasta" }));
    const grupo = await screen.findByRole("group", { name: "Posso ler a pasta Contas?" });
    fireEvent.click(within(grupo).getByRole("button", { name: "Agora não" }));
    expect(await screen.findByText(/^Tudo bem, não abri a pasta\./)).toBeInTheDocument();
    expect(s.pedidos.some((p) => p.caminho === "/api/no-pc/pastas")).toBe(false);
  });

  it("uma pasta ampla demais não entra", async () => {
    montar(
      "#/c/c-hoje",
      { mensagens: perguntou({ tipo: "pasta", nome: "x" }) },
      { ponte: ponte({ escolherPasta: async () => "/" }) },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Escolher a pasta" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Essa pasta tem quase tudo do seu computador.");
  });

  it("mostra o que ela leu e abre um deles; a escolha vai como mensagem", async () => {
    const lidos = [1, 2, 3, 4, 5].map((i) => `luz-${i}.pdf`);
    const s = montar("#/c/c-hoje", {
      mensagens: daAlice({
        leituras: [
          {
            id: "l1",
            pasta: { id: "p1", nome: "Contas", tirada_em: null },
            olhados: 9,
            lidos,
            fora: [],
            novos: 0,
            problema: null,
            em: ha(8),
          },
        ],
        perguntas: [{ id: "q1", tipo: "escolha", resolvida: null, opcoes: ["Só as 12 de agora", "Todas as 64"] }],
      }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Ver os 5 arquivos" }));
    fireEvent.click(screen.getByRole("button", { name: "Mostrar mais 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Abrir luz-5.pdf" }));
    expect(await screen.findByAltText("luz-5.pdf, página 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Todas as 64" }));
    await waitFor(() =>
      expect(s.pedidos.find((p) => p.caminho.endsWith("/mensagens"))?.corpo).toMatchObject({ texto: "Todas as 64" }),
    );
  });

  it("a pasta que mudou de lugar oferece achar ou tirar o acesso", async () => {
    montar(
      "#/c/c-hoje",
      {
        pastas: [pasta({ id: "p1", nome: "Contas" })],
        mensagens: daAlice({
          leituras: [
            {
              id: "l1",
              pasta: { id: "p1", nome: "Contas", tirada_em: null },
              olhados: 0,
              lidos: [],
              fora: [],
              novos: 0,
              problema: "sumiu",
              em: ha(8),
            },
          ],
        }),
      },
      { ponte: ponte({ escolherPasta: async () => "/novo/Contas" }) },
    );
    expect(await screen.findByText("Não achei mais a pasta Contas.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Achar a pasta" }));
    expect((await screen.findAllByText(/Já posso ler Contas de novo\./)).length).toBeGreaterThan(0);
  });
});

it("Ajustes conta os arquivos, apaga tudo com pergunta e tira o acesso a uma pasta com Desfazer", async () => {
  const p1 = pasta({ id: "p1", nome: "Contas" });
  const s = montar(
    "#/computador/ajustes",
    { arquivos: [arquivo({ nome: "a.pdf" }), arquivo({ nome: "b.pdf" })], pastas: [p1] },
    {
      ponte: ponte({
        ajustes: async () => ({ atalho: "Alt+A" }) as never,
        escolherPasta: async () => null,
      }),
    },
  );
  expect(await screen.findByText("2 arquivos, 3 MB")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Apagar tudo" }));
  fireEvent.click(screen.getByRole("button", { name: "Apagar os 2" }));
  expect((await screen.findAllByText("2 arquivos apagados. Liberei 3 MB.")).length).toBeGreaterThan(0);

  fireEvent.click(screen.getByRole("button", { name: "Tirar o acesso a Contas" }));
  const d = await screen.findByRole("dialog", { name: "Tirar o acesso a Contas?" });
  expect(within(d).getByLabelText("Esquecer também o que aprendi com ela")).not.toBeChecked();
  expect(within(d).getByText("3 lembranças, como o total de luz do ano.")).toBeInTheDocument();
  fireEvent.click(within(d).getByRole("button", { name: "Tirar o acesso" }));
  expect((await screen.findAllByText("Não leio mais Contas.")).length).toBeGreaterThan(0);
  expect(s.pedidos.some((p) => p.caminho === "/api/no-pc/pastas/p1/tirar?esquecer=false")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
  expect(await screen.findByRole("button", { name: "Tirar o acesso a Contas" })).toBeInTheDocument();
});

it("a nota de uma lembrança de arquivo mostra o trecho e abre na página certa", async () => {
  const contrato = arquivo({ nome: "contrato.pdf", paginas: 60 });
  montar("#/c/c-hoje", {
    arquivos: [contrato],
    mensagens: daAlice({
      texto: "A multa é de [[três aluguéis]].",
      lembrancas: [
        {
          episodio_id: "ep1",
          texto: "A multa do contrato é de três aluguéis.",
          ocorreu_em: ha(60),
          origem: { tipo: "arquivo", arquivo: contrato, pagina: 58, trecho: "multa equivalente a três aluguéis" },
        },
      ],
    }),
  });
  fireEvent.click(await screen.findByRole("button", { name: "Ver o PDF" }));
  expect(screen.getByText("“multa equivalente a três aluguéis” Página 58.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Abrir o arquivo" }));
  expect(await screen.findByText("Página 58 de 60")).toBeInTheDocument();
});

describe("Aprovações com arquivo", () => {
  const carta = { id: "a-carta.docx", nome: "carta.docx", tipo: "word" as const, selo: "DOCX", sha256: "novo" };
  function abrirFila(arq: object) {
    const s = servidorComFila({
      pedidos: () =>
        pedidosIniciais().map((p) =>
          p.id === "p-marina"
            ? { ...p, arquivo: { ...carta, detalhe: "Documento", mudou: false, existe: true, ...arq } }
            : p,
        ),
    });
    const f = arquivosFalso(s.buscar, { arquivos: [arquivo({ nome: "carta.docx" })] });
    document.body.innerHTML = HTML_CORPO;
    history.replaceState(null, "", "/#/aprovacoes");
    render(<AppPC api={new ApiAlice(transporteLocal("", f.buscar))} />, {
      container: document.getElementById("app") as HTMLElement,
    });
    return s;
  }

  it("diz o que vai junto e manda o hash do que ele viu", async () => {
    const s = abrirFila({});
    const natal = await screen.findByRole("region", { name: "Natal 2026" });
    expect(within(natal).getByText("Mensagem com arquivo")).toBeInTheDocument();
    expect(within(natal).getByText("carta.docx")).toBeInTheDocument();
    fireEvent.click(within(natal).getByRole("button", { name: "Aprovar e enviar" }));
    await waitFor(() =>
      expect(s.pedidosFeitos.find((p) => p.caminho.endsWith("/aprovar"))?.corpo).toEqual({ arquivo_visto: "novo" }),
    );
  });

  it("o arquivo que mudou depois do pedido pede para olhar a versão nova", async () => {
    abrirFila({ mudou: true, mudado_em: ha(1) });
    const natal = await screen.findByRole("region", { name: "Natal 2026" });
    expect(within(natal).getByText("Você mudou o documento depois deste pedido.")).toBeInTheDocument();
    expect(within(natal).getByRole("button", { name: "Aprovar com a versão nova" })).toBeInTheDocument();
    fireEvent.click(within(natal).getByRole("button", { name: "Ver o documento" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("sem o arquivo, a mensagem só pode ser recusada", async () => {
    abrirFila({ existe: false });
    const natal = await screen.findByRole("region", { name: "Natal 2026" });
    expect(within(natal).getByText(/^O arquivo não está mais na conversa/)).toBeInTheDocument();
    expect(within(natal).queryByRole("button", { name: /Aprovar/ })).toBeNull();
  });
});
