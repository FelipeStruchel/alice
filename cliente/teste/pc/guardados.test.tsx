/**
 * Cofre, dados e notas no PC: guardar, mostrar com o computador confirmando, trocar, liberar, entrar num site com um
 * login do cofre e os cartões da conversa. O que mais importa aqui: um valor secreto não fica na tela depois de mandado.
 */
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { type OpcoesGuardados, pedidosDeLogin, pedidosDeSegredo, servidorDeGuardados } from "../guardadosFalso";
import { servidorFalso } from "../servidorFalso";

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

function abrir(hash: string, o: OpcoesGuardados = {}) {
  const s = servidorDeGuardados(servidorFalso(), o);
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", s.buscar));
  render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
  return s;
}
const clicar = (nome: string | RegExp, onde: HTMLElement = document.body) =>
  fireEvent.click(within(onde).getAllByRole("button", { name: nome })[0]);
const escrever = (rotulo: string, valor: string) =>
  fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
const mandado = (s: ReturnType<typeof abrir>, fim: string) => s.mandados.find((m) => m.caminho.endsWith(fim));

describe("cofre", () => {
  it("guarda um login: a senha vai uma vez e não fica na tela", async () => {
    const s = abrir("#/cofre");
    await screen.findByRole("heading", { name: "Precisam de você" });
    clicar("Guardar um segredo");
    const janela = await screen.findByRole("dialog", { name: "Guardar um segredo" });
    clicar("Guardar no cofre", janela);
    expect(await screen.findByText("Dê um nome, para você achar depois.")).toBeInTheDocument();
    escrever("Nome", "Conta de água");
    escrever("Site", "agua.exemplo.com.br");
    escrever("Usuário", "casa@exemplo.com");
    escrever("Senha", "segredo-123");
    clicar("Guardar no cofre", janela);
    expect(await screen.findByText("Conta de água está no cofre.")).toBeInTheDocument();
    expect(mandado(s, "/api/cofre")?.corpo).toMatchObject({
      tipo: "login",
      nome: "Conta de água",
      campos: [{ nome: "", valor: "segredo-123" }],
    });
    expect(document.body.innerHTML).not.toContain("segredo-123");
  });

  it("um nome que já existe diz isso no campo", async () => {
    abrir("#/cofre/novo/chave");
    await screen.findByRole("dialog");
    escrever("Nome", "Chave do clima");
    escrever("Chave", "abc");
    clicar("Guardar no cofre");
    expect(await screen.findByText(/Já existe Chave do clima/)).toBeInTheDocument();
  });

  it("sem digital para pedir, pergunta antes de mostrar", async () => {
    const s = abrir("#/cofre/plano", { semDigital: true });
    fireEvent.click(await screen.findByRole("button", { name: "Mostrar Carteirinha" }));
    expect(await screen.findByText("Mostrar mesmo assim?")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("0421 7788 1200");
    clicar("Mostrar", screen.getByRole("dialog"));
    expect(await screen.findByText("0421 7788 1200")).toBeInTheDocument();
    expect(s.mandados.at(-1)?.corpo).toMatchObject({ mesmo_assim: true });
    clicar("Esconder Carteirinha");
    expect(document.body.innerHTML).not.toContain("0421 7788 1200");
  });

  it("login não tem como mostrar a senha", async () => {
    abrir("#/cofre/luz");
    expect(await screen.findByRole("heading", { name: "Conta de luz" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Mostrar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Copiar Senha/ })).toBeNull();
  });

  it("trocar uma chave que não funciona oferece guardar mesmo assim", async () => {
    abrir("#/cofre/clima/trocar");
    const janela = await screen.findByRole("dialog", { name: "Trocar a chave do clima" });
    escrever("Chave nova", "errada");
    clicar("Trocar", janela);
    clicar(
      "Tentar de novo",
      await screen.findByRole("dialog").then(async (d) => {
        await within(d).findByRole("button", { name: "Guardar mesmo assim" });
        return d;
      }),
    );
    clicar(/Guardar mesmo assim/, await screen.findByRole("dialog"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.body.innerHTML).not.toContain("errada");
  });

  it("tirar o acesso pergunta e vale na hora", async () => {
    const s = abrir("#/cofre/luz");
    fireEvent.click(await screen.findByRole("button", { name: "Tirar" }));
    clicar("Tirar o acesso", await screen.findByRole("dialog"));
    expect(await screen.findByText(/Ninguém pode usar agora/)).toBeInTheDocument();
    expect(s.mandados.at(-1)?.metodo).toBe("DELETE");
  });

  it("sem chaveiro, diz que nada foi apagado", async () => {
    abrir("#/cofre", { falha: true });
    expect(await screen.findByText(/Nada foi apagado/)).toBeInTheDocument();
  });
});

describe("dados e notas", () => {
  it("guarda um dado novo e mostra na lista", async () => {
    const s = abrir("#/dados");
    await screen.findByText("ABC1D23");
    clicar("Novo dado");
    escrever("Sobre o quê?", "Casa");
    escrever("O que é, campo 1", "Porta");
    fireEvent.change(screen.getByLabelText("Valor de Porta"), { target: { value: "2,10 m" } });
    clicar("Guardar", screen.getByRole("dialog"));
    expect(await screen.findByText("Casa está em Dados e notas.")).toBeInTheDocument();
    expect(mandado(s, "/api/dados")?.corpo).toMatchObject({
      sobre: "Casa",
      quem: "alice",
      campos: [{ nome: "Porta", valor: "2,10 m" }],
    });
  });

  it("dispensar uma sugestão dá para desfazer", async () => {
    abrir("#/dados");
    await screen.findByRole("button", { name: "Receita do pavê" });
    clicar("Dispensar");
    expect(await screen.findByText("Dispensei Receita do pavê.")).toBeInTheDocument();
    clicar("Desfazer");
    expect(await screen.findByRole("button", { name: "Receita do pavê" })).toBeInTheDocument();
  });
});

describe("pedidos", () => {
  it("liberar um login pelo prazo escolhido", async () => {
    const s = abrir("#/aprovacoes", { pedidos: pedidosDeSegredo().slice(0, 1) });
    fireEvent.click(await screen.findByRole("radio", { name: "Por 7 dias" }));
    clicar("Liberar");
    await waitFor(() => expect(mandado(s, "/liberar")?.corpo).toEqual({ prazo: "dias" }));
  });

  it("entrar com o login do cofre não pede senha", async () => {
    const s = abrir("#/aprovacoes", { pedidos: pedidosDeLogin().slice(0, 1) });
    expect(await screen.findByRole("radio", { name: /Conta de luz/ })).toBeChecked();
    expect(screen.queryByLabelText("Senha")).toBeNull();
    clicar("Entrar");
    await waitFor(() =>
      expect(mandado(s, "/navegador/preencher")?.corpo).toEqual({ enviar: true, item: "luz", nao_perguntar: false }),
    );
  });

  it("um site que imita o do login não recebe nada", async () => {
    abrir("#/aprovacoes", { pedidos: pedidosDeLogin().slice(-1) });
    expect(await screen.findByText(/Pode ser golpe/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Entrar" })).toBeNull();
    expect(screen.queryByLabelText("Senha")).toBeNull();
  });
});

describe("na conversa", () => {
  it("o que parecia segredo aparece escondido, com o que fazer", async () => {
    abrir("#/c/guardados", { conversa: ["escondido"] });
    expect(await screen.findByText("escondido por segurança")).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("REDIGIDO");
    expect(screen.getByRole("button", { name: "Guardar no cofre" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apagar de vez" })).toBeInTheDocument();
  });

  it("numa resposta antiga ficam só as linhas do que foi guardado", async () => {
    abrir("#/c/guardados", { conversa: ["dado", "escondido", "cpf"] });
    expect(await screen.findByText("Carro, Placa: ABC1D23")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Guardar no cofre" })).toHaveLength(1);
  });

  it("a chave colada no cartão vai para o cofre e some da tela", async () => {
    const s = abrir("#/c/guardados", { conversa: ["pedir"] });
    fireEvent.change(await screen.findByLabelText("Chave"), { target: { value: "chave-secreta" } });
    clicar("Guardar no cofre");
    await waitFor(() => expect(s.mandados.at(-1)?.corpo).toMatchObject({ valor: "chave-secreta" }));
    await waitFor(() => expect(document.body.innerHTML).not.toContain("chave-secreta"));
  });

  it("sem o valor exato, dá para escrever ou ver onde ele falou disso", async () => {
    abrir("#/c/guardados", { conversa: ["escrever"] });
    expect(await screen.findByRole("button", { name: "Escrever modelo do filtro" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver a conversa" }).getAttribute("href")).toBe("#/c/c-casa/m/41");
  });
});
