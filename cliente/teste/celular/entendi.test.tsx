/** O que eu entendi no celular: os 3 primeiros itens, "Ver mais" e guardar o marcado. */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { OQueEuEntendiCelular } from "../../src/celular/componentes/OQueEuEntendi";
import { ApiAlice, type CartaoEntendi, transporteLocal } from "../../src/nucleo";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react-native-svg", () => {
  const Nada = () => null;
  return { default: Nada, Svg: Nada, Path: Nada, Circle: Nada, Rect: Nada };
});

const json = (d: unknown) => new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json" } });
const item = (id: string, texto: string, origem = "Da sua Agenda") => ({
  id,
  texto,
  origem,
  marcado: true,
  sensivel: false,
});
const cartao: CartaoEntendi = {
  id: "l1",
  conversa_id: "c1",
  depois_de: 1,
  tipo: "ligados",
  fase: "pronta",
  andamento: null,
  itens: [
    item("a", "Você mora com a Ana.", "Da conversa com a Ana no WhatsApp"),
    item("b", "O Thor é o seu cachorro."),
    item("c", "Você tem dentista na quinta, 24/12, às 15h."),
    item("d", "O almoço de Natal é na casa da sua mãe."),
    item("e", "Às segundas você joga futebol às 19h."),
  ],
  guardadas: 0,
  corrigidas: 0,
  aviso: false,
  lido: "Li as 3 conversas e a Agenda",
};

it("mostra 3, abre o resto e guarda os marcados", async () => {
  const pedidos: unknown[] = [];
  const api = new ApiAlice(
    transporteLocal("", async (_url: string, init: RequestInit = {}) => {
      pedidos.push(JSON.parse(String(init.body)));
      return json({ ...cartao, fase: "guardada", guardadas: 4, corrigidas: 0 });
    }),
  );
  let atual = cartao;
  const r = render(<OQueEuEntendiCelular api={api} cartao={atual} aoMudar={(c) => (atual = c)} irPara={() => {}} />);
  expect(screen.getByText("Li as 3 conversas e a Agenda. Confere antes de eu guardar?")).toBeTruthy();
  expect(screen.getByText("5 para conferir")).toBeTruthy();
  expect(screen.queryByText("O almoço de Natal é na casa da sua mãe.")).toBeNull();
  fireEvent.click(screen.getByText("Ver mais 2"));
  expect(screen.getByText("O almoço de Natal é na casa da sua mãe.")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Guardar: O Thor é o seu cachorro."));
  fireEvent.click(screen.getByText("Guardar os 4"));
  await waitFor(() => expect(atual.fase).toBe("guardada"));
  expect(pedidos[0]).toEqual({ itens: [{ id: "a" }, { id: "c" }, { id: "d" }, { id: "e" }] });
  r.rerender(<OQueEuEntendiCelular api={api} cartao={atual} aoMudar={() => {}} irPara={() => {}} />);
  expect(screen.getByText("Guardei 4 lembranças.")).toBeTruthy();
});

it("a escolha do arquivo de outro assistente fica no PC", () => {
  const api = new ApiAlice(transporteLocal("", async () => json({})));
  const { container } = render(
    <OQueEuEntendiCelular
      api={api}
      cartao={{ ...cartao, tipo: "arquivo", fase: "escolher", itens: [] }}
      aoMudar={() => {}}
      irPara={() => {}}
    />,
  );
  expect(container.textContent).toBe("");
});
