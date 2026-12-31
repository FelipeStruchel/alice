/** Arquivos na conversa do celular (quadros 16 a 25, 33 e 34, aprovados em 28/12): mandar, ver, compartilhar, apagar e
 * Aprovações. */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Alert, type AlertButton } from "react-native";
import { esquecerCopia, falso } from "../../src/celular/arquivos/aparelho.web";
import { ApiAlice, type Escolhido, type Mensagem, transporteLocal } from "../../src/nucleo";
import { arquivo, arquivosFalso, ha, MB } from "../arquivosFalso";
import { pedidosIniciais, servidorComFila } from "../servidorAprovacoes";
import { dadosIniciais, servidorFalso } from "../servidorFalso";

const conexao = {
  fase: "pareado" as const,
  api: null as unknown as ApiAlice,
  estado: { tipo: "pronto" as const, pcLigado: true },
  canal: { tentarAgora: vi.fn(), aoAvisar: () => () => {} },
  aparelho: { relay: "https://relay.exemplo.com" },
  desparear: vi.fn(),
};
vi.mock("../../src/celular/conexao", () => ({
  useConexao: () => conexao,
  useApi: () => conexao.api,
  ProvedorDeConexao: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("expo-font", () => ({ useFonts: () => [true] }));
vi.mock("react-native-svg", () => {
  const Nada = () => null;
  return { default: Nada, Svg: Nada, Path: Nada, Circle: Nada, Rect: Nada };
});
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
}));
vi.mock("expo-local-authentication", () => ({
  hasHardwareAsync: async () => true,
  isEnrolledAsync: async () => true,
  authenticateAsync: async () => ({ success: true }),
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: async () => true }));
vi.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false }, vi.fn()] }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

const { AppCelular } = await import("../../src/celular/App");

const enc = new TextEncoder();
type Evs = [string, unknown][];
function montar(
  op: Parameters<typeof arquivosFalso>[1] = {},
  respostas: Evs[] = [],
  base = servidorFalso(dadosIniciais()),
) {
  const s = arquivosFalso(base, op);
  const buscar = async (url: string, init: RequestInit = {}) => {
    const r = await s.buscar(url, init);
    if (init.method !== "POST" || !/\/mensagens$/.test(url)) return r;
    const evs = respostas.shift() ?? [
      ["texto", { texto: "Certo." }],
      ["fim", {}],
    ];
    const corpo = new ReadableStream<Uint8Array>({
      start(c) {
        for (const [ev, d] of evs) c.enqueue(enc.encode(`event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`));
        c.close();
      },
    });
    return new Response(corpo, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
  conexao.api = new ApiAlice(transporteLocal("", buscar));
  return { ...s, ...render(<AppCelular />) };
}
const tocar = async (name: string | RegExp, papel = "button") =>
  fireEvent.click(await screen.findByRole(papel, { name }));
/** Abre a conversa de exemplo, que mostra `mensagens`. */
async function naConversa(op: Parameters<typeof montar>[0], respostas?: Evs[]) {
  const s = montar(op, respostas);
  await tocar(/^Continuar: /);
  return s;
}
const escolher = (nome: string, tamanho = 10, miniatura?: string): Escolhido => ({
  nome,
  tamanho,
  miniatura,
  ler: async (_de, quanto) => btoa("x".repeat(quanto)),
});
/** O clipe, a folha e um dos três jeitos. */
async function mandar(como: RegExp, ...xs: Escolhido[]) {
  falso.escolhas = xs;
  await tocar("Mandar um arquivo");
  await tocar(como);
}
const DOCUMENTO = /^Escolher um arquivo/;
const daAlice = (m: Partial<Mensagem>): Mensagem[] => [
  { id: 1, papel: "felipe", texto: "faz aí", em: ha(9) },
  { id: 2, papel: "alice", texto: "Pronto.", em: ha(8), ...m },
];
const mensagem = (s: ReturnType<typeof montar>) => s.pedidos.find((p) => p.caminho.endsWith("/mensagens"));

let avisos: { titulo: string; texto?: string; botoes: AlertButton[] }[];
beforeEach(() => {
  avisos = [];
  vi.spyOn(Alert, "alert").mockImplementation((titulo, texto, botoes) => {
    avisos.push({ titulo: titulo ?? "", texto: texto ?? "", botoes: botoes ?? [] });
  });
  conexao.estado = { tipo: "pronto", pcLigado: true };
  Object.assign(falso, { escolhas: [], saiu: [], onde: "Documentos", cabe: true });
  esquecerCopia();
});
afterEach(() => vi.restoreAllMocks());

describe("mandar", () => {
  it("uma Alice sem arquivos não mostra o clipe", async () => {
    conexao.api = new ApiAlice(transporteLocal("", servidorFalso(dadosIniciais())));
    render(<AppCelular />);
    await screen.findByRole("button", { name: /^Continuar: / });
    expect(screen.queryByRole("button", { name: "Mandar um arquivo" })).toBeNull();
  });

  it("com o PC desligado, o clipe fica desligado junto com o Enviar", async () => {
    conexao.estado = { tipo: "pronto", pcLigado: false };
    montar();
    expect(await screen.findByRole("button", { name: "Mandar um arquivo" })).toBeDisabled();
  });

  it("numa conversa nova: escolhe, vê o que pôs e manda sem escrever nada", async () => {
    const s = montar({ primeiro: true }, [
      [
        ["texto", { texto: "É o boleto da internet." }],
        ["fim", {}],
      ],
    ]);
    await tocar("Mandar um arquivo");
    expect(screen.getByRole("heading", { name: "Mandar para a Alice" })).toBeInTheDocument();
    expect(screen.getByText(/^Vai direto para o seu PC, protegido\./)).toBeInTheDocument();
    falso.escolhas = [escolher("boleto.pdf"), escolher("festa.mp4")];
    await tocar(DOCUMENTO);
    expect(await screen.findByText("PDF, 1 página")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("festa.mp4 ficou de fora");
    expect(screen.getByText(/^O arquivo fica no seu PC\./)).toBeInTheDocument();
    await tocar("Enviar");
    expect(await screen.findByText("É o boleto da internet.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "boleto" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir boleto.pdf" })).toBeInTheDocument();
    expect(mensagem(s)?.corpo).toMatchObject({ texto: "", arquivos: ["e1"] });
    // uma conversa só, a mesma em que o arquivo subiu
    expect(s.pedidos.find((p) => p.caminho === "/api/arquivos/envios")?.corpo?.conversa).toBe(
      mensagem(s)?.caminho.split("/")[3],
    );
  });

  it("sem permissão para a câmera, diz como liberar", async () => {
    montar();
    await tocar("Mandar um arquivo");
    falso.escolhas = null;
    await tocar(/^Tirar uma foto/);
    expect(await screen.findByText(/A Alice não pode usar a câmera\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir os ajustes" })).toBeInTheDocument();
  });

  it("o PDF com senha segura o Enviar até abrir", async () => {
    montar();
    await mandar(DOCUMENTO, escolher("fatura-senha.pdf"));
    const campo = await screen.findByLabelText("Senha do PDF");
    expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled();
    fireEvent.change(campo, { target: { value: "9" } });
    await tocar("Abrir");
    expect(await screen.findByText("Essa senha não abriu o PDF. Tente de novo.")).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: "1234" } });
    await tocar("Abrir");
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar" })).toBeEnabled());
  });

  it("Enviar antes de terminar: a mensagem espera a internet voltar e depois vai", async () => {
    const s = await naConversa({ pedaco: 4, mensagens: daAlice({}) });
    let caida = true;
    s.antes.f = (m) => {
      if (m === "PUT" && caida) throw new Error("sem rede");
    };
    await mandar(DOCUMENTO, escolher("exame.pdf", 8));
    expect(await screen.findByText("Esperando a internet voltar")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Mensagem para a Alice"), { target: { value: "o que diz?" } });
    await tocar("Enviar");
    expect(await screen.findByRole("button", { name: "Parar a resposta" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Envio" })).toBeInTheDocument();
    expect(mensagem(s)).toBeUndefined();
    caida = false;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(await screen.findByText("Certo.", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(mensagem(s)?.corpo).toMatchObject({ texto: "o que diz?", arquivos: ["e1"] });
  });

  it("Parar no meio do envio traz o texto e o arquivo de volta para a caixa", async () => {
    const s = await naConversa({ pedaco: 4, mensagens: daAlice({}) });
    s.antes.f = (m) => {
      if (m === "PUT") throw new Error("sem rede");
    };
    await mandar(DOCUMENTO, escolher("exame.pdf", 8));
    await screen.findByText("Esperando a internet voltar");
    fireEvent.change(screen.getByLabelText("Mensagem para a Alice"), { target: { value: "o que diz?" } });
    await tocar("Enviar");
    await tocar("Parar a resposta");
    expect(await screen.findByRole("button", { name: "Tirar exame.pdf" })).toBeInTheDocument();
    // o texto entra na caixa um instante depois do arquivo
    await waitFor(() => expect(screen.getByLabelText("Mensagem para a Alice")).toHaveValue("o que diz?"));
    expect(mensagem(s)).toBeUndefined();
  });
});

describe("o que ela fez", () => {
  const lista = arquivo({ nome: "lista.pdf", autor: "alice" });

  it("abre dentro do app e continua abrindo com o PC desligado", async () => {
    const s = await naConversa({ arquivos: [lista], mensagens: daAlice({ arquivos: [lista] }) });
    const abrir = async () => {
      await tocar("Abrir");
      expect(await screen.findByLabelText("lista.pdf, página 1")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Salvar no celular" })).toBeInTheDocument();
      await tocar("Fechar");
    };
    await abrir();
    conexao.estado = { tipo: "pronto", pcLigado: false };
    s.antes.f = () => {
      throw new Error("PC desligado");
    };
    s.rerender(<AppCelular />);
    await abrir();
  });

  it("um que ele nunca abriu espera o PC ligar", async () => {
    const s = await naConversa({ arquivos: [lista], mensagens: daAlice({ arquivos: [lista] }) });
    await screen.findByLabelText("Arquivo da Alice: lista.pdf");
    conexao.estado = { tipo: "pronto", pcLigado: false };
    s.rerender(<AppCelular />);
    await tocar("Compartilhar");
    expect(await screen.findByText("Abre quando o PC ligar")).toBeInTheDocument();
  });

  it("compartilha a cópia que veio do PC e salva dizendo onde ficou", async () => {
    await naConversa({ arquivos: [lista], mensagens: daAlice({ arquivos: [lista] }) });
    await tocar("Compartilhar");
    await waitFor(() => expect(falso.saiu).toEqual(["compartilhar lista.pdf"]));
    await tocar("Mais ações: lista.pdf");
    await tocar("Salvar no celular", "menuitem");
    expect(await screen.findByText("Salvo em Documentos.")).toBeInTheDocument();
    falso.cabe = false;
    esquecerCopia();
    await tocar("Mais ações: lista.pdf");
    await tocar("Salvar no celular", "menuitem");
    expect(await screen.findByText("Não há espaço neste celular para salvar.")).toBeInTheDocument();
  });

  it("não veio do PC: tentar de novo", async () => {
    const s = await naConversa({ arquivos: [lista], mensagens: daAlice({ arquivos: [lista] }) });
    await screen.findByRole("button", { name: "Compartilhar" });
    s.antes.f = (_m, c) => {
      if (c.endsWith("/pedaco")) throw new Error("caiu");
    };
    await tocar("Compartilhar");
    expect(await screen.findByText("Não consegui trazer do PC")).toBeInTheDocument();
    s.antes.f = () => {};
    await tocar("Tentar de novo");
    await waitFor(() => expect(falso.saiu).toEqual(["compartilhar lista.pdf"]));
  });

  it("grande demais: pede um mais leve", async () => {
    const album = arquivo({ nome: "album.pdf", autor: "alice", tamanho: 64 * MB });
    const s = await naConversa({ arquivos: [album], mensagens: daAlice({ arquivos: [album] }) });
    expect(await screen.findByText("Tem 64 MB. Pelo celular, abro até 25 MB.")).toBeInTheDocument();
    await tocar("Fazer um mais leve");
    await waitFor(() => expect(mensagem(s)?.corpo?.texto).toContain("versão mais leve de album.pdf"));
  });

  it("mostra a planilha com as abas e os números à direita", async () => {
    const gastos = arquivo({ nome: "gastos.xlsx", autor: "alice" });
    await naConversa({ arquivos: [gastos], mensagens: daAlice({ arquivos: [gastos] }) });
    await tocar("Abrir");
    await tocar("Recibos", "tab");
    expect(await screen.findByText("Mercado, dia 3")).toBeInTheDocument();
  });

  it("parar antes de o arquivo ficar pronto diz qual era; não conseguir ler diz o nome", async () => {
    await naConversa({ mensagens: daAlice({}) }, [
      [
        ["montando", { nome: "a.pdf", tipo: "pdf" }],
        ["parada", {}],
      ],
      [["erro", { mensagem: "x", arquivo: "gastos.xlsx" }]],
    ]);
    await screen.findByText("Pronto.");
    const dizer = async (t: string) => {
      fireEvent.change(await screen.findByLabelText("Mensagem para a Alice"), { target: { value: t } });
      await tocar("Enviar");
    };
    await dizer("faz um PDF");
    expect(await screen.findByText("Você parou antes de o PDF ficar pronto.")).toBeInTheDocument();
    await dizer("soma");
    expect(await screen.findByRole("alert")).toHaveTextContent("Não consegui ler gastos.xlsx agora.");
  });
});

describe("apagar", () => {
  it("um que ele mandou: o aviso do celular pergunta se esquece junto", async () => {
    const boleto = arquivo({ nome: "boleto.pdf" });
    const s = await naConversa({
      arquivos: [boleto],
      mensagens: [{ id: 1, papel: "felipe", texto: "", em: ha(9), arquivos: [boleto] }],
    });
    const cartao = await screen.findByRole("button", { name: "Abrir boleto.pdf" });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.mouseDown(cartao);
    act(() => void vi.advanceTimersByTime(700));
    vi.useRealTimers();
    fireEvent.mouseUp(cartao);
    expect(await screen.findByText(/^Você mandou hoje/)).toBeInTheDocument();
    await tocar("Apagar", "menuitem");
    await waitFor(() => expect(avisos).toHaveLength(1));
    expect(avisos[0].titulo).toBe("Apagar boleto.pdf?");
    expect(avisos[0].texto).toBe(
      "Ele sai da conversa, deste celular e do PC. Também aprendi com ele o valor da internet.",
    );
    expect(avisos[0].botoes.map((b) => b.text)).toEqual(["Manter", "Apagar só o arquivo", "Apagar e esquecer"]);
    await act(async () => avisos[0].botoes[1].onPress?.());
    expect(await screen.findByText(/^Você apagou este arquivo em/)).toBeInTheDocument();
    expect(s.pedidos.find((p) => p.metodo === "DELETE")?.caminho).toBe("/api/arquivos/a-boleto.pdf?esquecer=false");
  });
});

describe("as pastas do PC, vistas do celular", () => {
  const leitura = {
    id: "l1",
    pasta: { id: "p1", nome: "Contas", tirada_em: null },
    olhados: 9,
    lidos: ["2026/luz.pdf"],
    fora: [],
    novos: 0,
    problema: null,
    em: ha(8),
  };
  it("diz o que leu no PC, e escolher uma pasta não aparece aqui", async () => {
    await naConversa({
      mensagens: daAlice({ leituras: [leitura], perguntas: [{ id: "q1", tipo: "pasta", nome: "x", resolvida: null }] }),
    });
    expect(await screen.findByText("Leu luz.pdf, na pasta do PC")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Escolher a pasta/ })).toBeNull();
  });
  it("a pasta que sumiu e a escolha de quantos ler", async () => {
    const s = await naConversa({
      mensagens: daAlice({
        leituras: [{ ...leitura, lidos: [], problema: "sumiu" }],
        perguntas: [{ id: "q1", tipo: "escolha", resolvida: null, opcoes: ["Só as 12", "Todas as 64"] }],
      }),
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("No PC, dá para me mostrar onde ela está agora.");
    await tocar("Todas as 64");
    await waitFor(() => expect(mensagem(s)?.corpo?.texto).toBe("Todas as 64"));
  });
});

it("a lembrança que veio de um arquivo abre na página de onde saiu", async () => {
  const contrato = arquivo({ nome: "contrato.pdf", paginas: 60 });
  await naConversa({
    arquivos: [contrato],
    mensagens: daAlice({
      texto: "São [[três aluguéis]].",
      lembrancas: [
        {
          episodio_id: "ep1",
          texto: "A multa é de três aluguéis.",
          ocorreu_em: ha(60),
          origem: { tipo: "arquivo", arquivo: contrato, pagina: 58, trecho: "x" },
        },
      ],
    }),
  });
  await tocar("1 lembrança desta resposta");
  expect(screen.getByText(/^Você mandou em/)).toBeInTheDocument();
  await tocar("Abrir o arquivo");
  expect(await screen.findByLabelText("contrato.pdf, página 58")).toBeInTheDocument();
});

describe("Aprovações com arquivo", () => {
  const carta = { id: "a-carta.docx", nome: "carta.docx", tipo: "word" as const, selo: "DOCX", detalhe: "Documento" };
  async function fila(m: { mudou?: boolean; mudado_em?: string; existe?: boolean }) {
    const s = servidorComFila({
      pedidos: () =>
        pedidosIniciais()
          .filter((p) => p.id === "p-marina")
          .map((p) => ({ ...p, arquivo: { ...carta, sha256: "novo", mudou: false, existe: true, ...m } })),
    });
    montar({ arquivos: [arquivo({ nome: "carta.docx" })] }, [], s.buscar);
    await tocar(/^Aprovações/, "tab");
    return s;
  }
  it("mostra o que vai junto, abre e manda o hash do que ele viu", async () => {
    const s = await fila({ mudou: true, mudado_em: ha(0) });
    expect(await screen.findByText("Mensagem com arquivo")).toBeInTheDocument();
    expect(screen.getByText(/^WhatsApp para Marina/)).toBeInTheDocument();
    expect(screen.getByText(/^Mudou (ontem )?às? \d/)).toBeInTheDocument();
    await tocar("Ver", "link");
    expect(await screen.findByText("Carta")).toBeInTheDocument();
    await tocar("Fechar");
    await tocar("Aprovar com a versão nova");
    await waitFor(() =>
      expect(s.pedidosFeitos.find((p) => p.caminho.endsWith("/aprovar"))?.corpo).toMatchObject({
        arquivo_visto: "novo",
        confirmado_com: "digital",
      }),
    );
  });
  it("sem o arquivo, só dá para recusar", async () => {
    await fila({ existe: false });
    expect(await screen.findByText(/^O arquivo não está mais na conversa/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Aprovar/ })).toBeNull();
    expect(within(document.body).getAllByRole("button", { name: "Recusar" })).toHaveLength(1);
  });
});
