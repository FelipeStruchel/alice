/** O que a Alice sabe no celular: a linha em Mais, a página, as folhas e a conversa (quadros 12 a 23 do canvas de mesmo
 * nome, aprovados em 28/12/2026). */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { esquecerEmCurso } from "../../src/comum/useSabe";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AGORA_DO_DESIGN, dia, lembranca, servidorDoSabe } from "../sabeFalso";
import { dadosIniciais, servidorFalso } from "../servidorFalso";

const conexao = {
  fase: "pareado" as const,
  api: null as unknown as ApiAlice,
  estado: { tipo: "pronto" as const, pcLigado: true },
  canal: { tentarAgora: vi.fn(), aoAvisar: () => () => {} },
  aparelho: { relay: "https://relay.exemplo.com" },
  desparear: vi.fn(),
};
const cofre = new Map<string, string>();
const digital = vi.fn(async () => ({ success: true }));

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
  getItemAsync: async (k: string) => cofre.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void cofre.set(k, v),
  deleteItemAsync: async (k: string) => void cofre.delete(k),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
}));
vi.mock("expo-local-authentication", () => ({
  hasHardwareAsync: async () => true,
  isEnrolledAsync: async () => true,
  authenticateAsync: () => digital(),
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: async () => true }));
vi.mock("expo-camera", () => ({ CameraView: () => null, useCameraPermissions: () => [{ granted: false }, vi.fn()] }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

const { AppCelular } = await import("../../src/celular/App");

type Op = Parameters<typeof servidorDoSabe>[0];
function montar(op: Op = {}, pcLigado = true) {
  const s = servidorDoSabe(op);
  conexao.api = new ApiAlice(transporteLocal("", s.buscar));
  conexao.estado = { tipo: "pronto", pcLigado };
  return { ...s, ...render(<AppCelular />) };
}
const tocar = async (name: string | RegExp, papel = "button") =>
  fireEvent.click(await screen.findByRole(papel, { name }));
async function abrir(op: Op = {}, pcLigado = true) {
  const s = montar(op, pcLigado);
  await tocar(/^Mais/, "tab");
  await tocar(/^O que a Alice sabe/);
  return s;
}
/** O modal fica fora da tela: é nele que as perguntas aparecem. */
const RACAO = /^Abrir: A ração do Thor/;

beforeEach(() => {
  esquecerEmCurso();
  cofre.clear();
  digital.mockClear();
  digital.mockResolvedValue({ success: true });
  conexao.canal.tentarAgora.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: AGORA_DO_DESIGN });
});
afterEach(() => void vi.useRealTimers());

describe("a página", () => {
  it("em Mais, com a conta; dentro, os dias e o WhatsApp numa linha por conversa", async () => {
    montar();
    await tocar(/^Mais/, "tab");
    expect(await screen.findByText("22")).toBeInTheDocument();
    await tocar(/^O que a Alice sabe/);
    expect(await screen.findByRole("heading", { name: "Hoje" })).toBeInTheDocument();
    expect(screen.getByText("Você, 9:12 · Thor")).toBeInTheDocument();
    expect(screen.getByText("14 mensagens, 8:02 às 9:30")).toBeInTheDocument();
    expect(screen.getByText(/Mensagens como "oi" e perguntas para mim ficam fora/)).toBeInTheDocument();
  });

  it("uma Alice de antes desta tela não ganha a linha", async () => {
    const s = servidorFalso();
    conexao.api = new ApiAlice(transporteLocal("", s));
    conexao.estado = { tipo: "pronto", pcLigado: true };
    render(<AppCelular />);
    await tocar(/^Mais/, "tab");
    await waitFor(() => expect(screen.queryByRole("button", { name: /^O que a Alice sabe/ })).toBeNull());
  });

  it("com o PC desligado diz onde fica o que ela sabe, e tenta de novo", async () => {
    await abrir({}, false);
    expect(await screen.findByText("O PC de casa está desligado")).toBeInTheDocument();
    expect(screen.getByText(/O que eu sei fica guardado nele, e não no celular/)).toBeInTheDocument();
    await tocar("Tentar de novo");
    expect(conexao.canal.tentarAgora).toHaveBeenCalled();
  });

  it("as que não contam nada: mostra se ele pedir, e só dá para esquecer", async () => {
    const s = await abrir();
    await tocar("Mostrar essas 2", "link");
    await tocar("Esquecer: que horas são?");
    expect(await screen.findByText("Esquecer isto?")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Corrigir" })).toBeNull();
    fireEvent.click((await screen.findAllByRole("button", { name: "Esquecer" })).at(-1) as HTMLElement);
    expect(await screen.findByText("Esqueci.")).toBeInTheDocument();
    expect(s.pedidos.at(-1)?.corpo).toEqual({ ids: ["pergunta"], na_conversa: false });
  });

  it("vazia: os dois caminhos", async () => {
    await abrir({ itens: [], vazias: [] });
    expect(await screen.findByText("Ainda não sei nada sobre você")).toBeInTheDocument();
    expect(screen.getByText(/^Para trazer o que outro assistente sabe/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Escolher conversas" })).toBeInTheDocument();
    await tocar("Nova conversa");
    expect(screen.queryByText("Ainda não sei nada sobre você")).toBeNull();
  });

  it("o filtro ligado vem primeiro, e Limpar volta para tudo", async () => {
    await abrir();
    await tocar("De onde veio");
    await tocar(/^Clínica Patas/, "radio");
    expect(await screen.findByRole("button", { name: "De onde veio: Clínica Patas" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Você, 9:12 · Thor")).toBeNull());
    await tocar("Limpar");
    expect(await screen.findByText("Você, 9:12 · Thor")).toBeInTheDocument();
  });

  it("escolhe as datas digitando", async () => {
    await abrir();
    await tocar("Quando");
    await tocar("Escolher as datas", "radio");
    fireEvent.change(screen.getByLabelText("De"), { target: { value: "ontem" } });
    expect(screen.getByText("Não entendi essa data. Escreva como 22/12.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("De"), { target: { value: "27/12" } });
    fireEvent.change(screen.getByLabelText("Até"), { target: { value: "27/12" } });
    await tocar("Usar estas datas");
    expect(await screen.findByRole("button", { name: "Quando: 27/12" })).toBeInTheDocument();
  });

  it("procura, avisa quando só acha as mesmas palavras e quando não acha", async () => {
    await abrir({ soPalavras: true });
    const campo = await screen.findByLabelText("Procurar no que eu sei");
    fireEvent.change(campo, { target: { value: "thor" } });
    expect(await screen.findByText("3 resultados")).toBeInTheDocument();
    expect(screen.getByText(/Dá para mudar nos Ajustes do computador/)).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: "seguro do carro" } });
    expect(await screen.findByText('Não achei nada sobre "seguro do carro"')).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Procurar em tudo" })).toBeNull();
  });

  it("a busca ou as mensagens de um grupo não abriram: diz e tenta de novo", async () => {
    const s = await abrir({ falhas: { busca: true, abrir: true } });
    await tocar("Abrir: Grupo Festa da Bia");
    expect(await screen.findByText("Não consegui abrir as mensagens.")).toBeInTheDocument();
    s.falhas.abrir = false;
    await tocar("Tentar de novo");
    expect(await screen.findByText("O salão está reservado das 17h às 22h")).toBeInTheDocument();
    await tocar(/^Voltar/);
    fireEvent.change(await screen.findByLabelText("Procurar no que eu sei"), { target: { value: "thor" } });
    expect(await screen.findByText("Não consegui procurar agora")).toBeInTheDocument();
    expect(screen.getByText("Nada se perdeu: tudo continua guardado no PC.")).toBeInTheDocument();
    s.falhas.busca = false;
    await tocar("Tentar de novo");
    expect(await screen.findByText("3 resultados")).toBeInTheDocument();
  });
});

describe("uma lembrança", () => {
  it("abre de onde veio e leva à conversa", async () => {
    await abrir();
    await tocar(RACAO);
    expect(await screen.findByText("Quer que eu coloque a ração na lista do mercado?")).toBeInTheDocument();
    expect(screen.getByText(/Usei isto em uma resposta hoje, em/)).toBeInTheDocument();
    await tocar("Abrir a conversa Consulta do Thor", "link");
    expect(await screen.findByText("Quando é a vacina do meu cachorro?")).toBeInTheDocument();
  });

  it("corrige, acende a linha e desfaz", async () => {
    const s = await abrir({ parecidas: { "dentista~*": ["encanador"] } });
    await tocar(/^Abrir: O dentista é na quinta/);
    await tocar("Corrigir");
    fireEvent.change(await screen.findByLabelText("O certo é"), {
      target: { value: "O dentista mudou para quinta, às 16h." },
    });
    expect(screen.getByText("Antes")).toBeInTheDocument();
    await tocar("Salvar a correção");
    expect(await screen.findByText("Corrigido.")).toBeInTheDocument();
    expect(await screen.findByText("Corrigida por você hoje")).toBeInTheDocument();
    expect(await screen.findByText("Esta também fala disso. Quer mudar?")).toBeInTheDocument();
    expect(s.pedidos.at(-1)?.rota).toBe("POST /api/sabe/lembrancas/dentista/corrigir");
    await tocar("Desfazer");
    await waitFor(() => expect(screen.queryByText("Corrigida por você hoje")).toBeNull());
  });

  it("de onde veio não abriu: a frase e Tentar de novo, e o resto da folha continua", async () => {
    const s = await abrir({ falhas: { abrir: true } });
    await tocar(RACAO);
    expect(await screen.findByText("Não consegui abrir de onde veio.")).toBeInTheDocument();
    s.falhas.abrir = false;
    await tocar("Tentar de novo");
    await waitFor(() => expect(screen.queryByText("Não consegui abrir de onde veio.")).toBeNull());
  });

  it("não salvou: a folha continua com o texto dele", async () => {
    await abrir({ falhas: { corrigir: true } });
    await tocar(RACAO);
    await tocar("Corrigir");
    fireEvent.change(await screen.findByLabelText("O certo é"), { target: { value: "É a de peixe." } });
    await tocar("Salvar a correção");
    expect(await screen.findByText("Não consegui salvar agora. O seu texto continua aqui.")).toBeInTheDocument();
    expect(screen.getByLabelText("O certo é")).toHaveValue("É a de peixe.");
  });

  it("esquecer pede a digital: sem ela nada sai, com ela sai junto a parecida", async () => {
    const s = await abrir({ parecidas: { racao: ["ana"] } });
    await tocar(RACAO);
    await tocar("Esquecer");
    expect(await screen.findByText("Esquecer isto?")).toBeInTheDocument();
    await tocar(/^O Thor fica com a Ana/, "checkbox");
    await tocar("Apagar também a mensagem na conversa Consulta do Thor", "checkbox");
    digital.mockResolvedValueOnce({ success: false });
    await tocar("Esquecer as 2");
    await waitFor(() => expect(digital).toHaveBeenCalledTimes(1));
    expect(s.pedidos).toEqual([]);
    await tocar("Esquecer as 2");
    expect(await screen.findByText("Esqueci as 2.")).toBeInTheDocument();
    expect(s.pedidos).toEqual([
      { rota: "POST /api/sabe/esquecer", corpo: { ids: ["racao", "ana"], na_conversa: true } },
    ]);
  });
});

describe("WhatsApp e várias", () => {
  it("as mensagens de um dia: as primeiras, as outras, e esquecer todas volta para a lista", async () => {
    await abrir();
    await tocar("Abrir: Grupo Festa da Bia");
    expect(await screen.findByText("14 mensagens do WhatsApp, hoje")).toBeInTheDocument();
    expect(await screen.findByText("O bolo fica por conta da minha mãe")).toBeInTheDocument();
    expect(screen.queryByText("Fechado, até sábado")).toBeNull();
    await tocar("Mostrar as outras 9");
    expect(screen.getByText("Fechado, até sábado")).toBeInTheDocument();
    await tocar("Esquecer as 14 de hoje");
    expect(await screen.findByText("Esquecer 14 de uma vez?")).toBeInTheDocument();
    await tocar("Esquecer as 14");
    expect(await screen.findByText("Esqueci as 14.")).toBeInTheDocument();
    expect(screen.queryByText("14 mensagens do WhatsApp, hoje")).toBeNull();
  });

  it("selecionar várias troca as abas pela barra, e a pergunta diz o que vai", async () => {
    await abrir();
    await tocar("Selecionar");
    expect(screen.queryByRole("tab", { name: /^Mais/ })).toBeNull();
    await tocar("Selecionar: Grupo Festa da Bia", "checkbox");
    await tocar(/^Selecionar: O encanador/, "checkbox");
    const barra = screen.getByLabelText("Selecionadas");
    expect(within(barra).getByText("15 selecionadas")).toBeInTheDocument();
    fireEvent.click(within(barra).getByRole("button", { name: "Esquecer" }));
    expect(
      await screen.findByText(
        /^14 mensagens do grupo Festa da Bia, de hoje, e 1 coisa que você me contou ontem\. Não uso mais/,
      ),
    ).toBeInTheDocument();
    await tocar("Manter");
    await tocar("Cancelar");
    expect(await screen.findByRole("tab", { name: /^Mais/ })).toBeInTheDocument();
  });

  it("muitas: segue sozinho, e a tela conta", async () => {
    const bia = { id: "bia", nome: "Grupo Festa da Bia" };
    const itens = Array.from({ length: 164 }, (_, i) =>
      lembranca({ id: `m${i}`, texto: `msg ${i}`, quem: "Rafa", de: "whatsapp", whatsapp: bia, em: dia(i % 20) }),
    );
    await abrir({ itens });
    await tocar("De onde veio");
    await tocar(/^Grupo Festa da Bia/, "radio");
    await tocar("Selecionar");
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    await tocar("Selecionar as 164 do grupo Festa da Bia");
    fireEvent.click(within(screen.getByLabelText("Selecionadas")).getByRole("button", { name: "Esquecer" }));
    await tocar("Esquecer as 164");
    expect(await screen.findByText("Esquecendo, 90 de 164", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText("Pode sair desta tela. O PC continua sozinho.")).toBeInTheDocument();
    expect(
      await screen.findByText("Esqueci as 164 mensagens do grupo Festa da Bia.", {}, { timeout: 3000 }),
    ).toBeInTheDocument();
  });
});

it("na conversa, a lembrança ganha Ver, Corrigir e Esquecer", async () => {
  const dados = dadosIniciais();
  const ep = dados.mensagens["c-hoje"][1].lembrancas?.[0].episodio_id as string;
  const conversa = { id: "c-hoje", titulo: "Vacina do Thor", mensagem_id: 1 };
  const s = montar({ itens: [lembranca({ id: ep, conversa })], outras: servidorFalso(dados) });
  await tocar(/vacina/i);
  await tocar(/lembranças? desta resposta/);
  fireEvent.click((await screen.findAllByRole("button", { name: "Corrigir" }))[0]);
  fireEvent.change(await screen.findByLabelText("O certo é"), { target: { value: "A ração é a de salmão." } });
  await tocar("Salvar a correção");
  expect(await screen.findByText("Corrigido.")).toBeInTheDocument();
  expect(screen.getByText("A ração é a de salmão.")).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: "Esquecer" })[0]);
  await tocar("Apagar também a mensagem na conversa Vacina do Thor", "checkbox");
  dados.mensagens["c-hoje"][0].apagada = true;
  fireEvent.click((await screen.findAllByRole("button", { name: "Esquecer" })).at(-1) as HTMLElement);
  expect(await screen.findByText("Você apagou esta mensagem")).toBeInTheDocument();
  expect(screen.queryByText("A ração é a de salmão.")).toBeNull();
  expect(s.pedidos.at(-1)?.corpo).toEqual({ ids: [`${ep}~`], na_conversa: true });
});
