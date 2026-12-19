/**
 * Navegador da Alice no PC: os cartões na fila (ação, ação que envia, login, desafio), o detalhe da ação, o login
 * digitado no app (sem guardar nada), o aviso de site trocado, as recusadas e o painel com modo, logins e níveis.
 */
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { servidorComNavegador } from "../servidorNavegador";

function abrir(hash: string, buscar: (u: string, i?: RequestInit) => Promise<Response>) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", buscar));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

afterEach(() => {
  for (const e of ["aprovacoes", "navegador"]) document.head.querySelector(`link[data-estilo="${e}"]`)?.remove();
});

describe("navegador no PC", () => {
  it("os pedidos do navegador entram na fila, com foto, prazo e o que ela vai digitar", async () => {
    const s = servidorComNavegador();
    const r = abrir("#/aprovacoes", s.buscar);
    const grupo = await screen.findByRole("region", { name: "Sem frente" });
    expect(document.head.querySelector('link[href="navegador.css"]')).not.toBeNull();
    // rodapé da barra lateral
    expect(await screen.findByText("Navegador: perfil da Alice")).toBeInTheDocument();

    expect(within(grupo).getByText("Digitar em “Title”")).toBeInTheDocument();
    expect(within(grupo).getByText("O que ela vai digitar")).toBeInTheDocument();
    expect(within(grupo).getByText("Ícone do app no celular")).toBeInTheDocument();
    expect(
      within(grupo).getByText("Pede o seu sim porque o github.com está como confirmar na sua lista de sites."),
    ).toBeInTheDocument();
    expect(within(grupo).getAllByText(/^Vence às/).length).toBe(2);
    expect((await within(grupo).findAllByAltText("Foto da aba New issue"))[0]).toHaveAttribute(
      "src",
      "data:image/jpeg;base64,aGVsbG8=",
    );
    // a que envia: aviso e "Aprovar e enviar"
    expect(within(grupo).getByText("Clicar em “Enviar”")).toBeInTheDocument();
    expect(within(grupo).getByText(/Isto pode enviar, publicar, comprar ou apagar/)).toBeInTheDocument();
    // desafio de imagem
    expect(within(grupo).getByText("Resolver o desafio “Não sou um robô”")).toBeInTheDocument();
    expect(within(grupo).getByRole("button", { name: "Já resolvi" })).toBeInTheDocument();

    fireEvent.click(within(grupo).getAllByRole("button", { name: "Aprovar" })[0]);
    await waitFor(() => expect(s.feitos.some((f) => f.caminho === "/api/aprovacoes/a-digitar/aprovar")).toBe(true));
    await waitFor(() => expect(screen.queryByText("Digitar em “Title”")).toBeNull());
    r.unmount();
  });

  it("login pelo app: domínio com cadeado, campos numerados, e o valor não fica na tela", async () => {
    const s = servidorComNavegador();
    s.preencherVai("proximo_passo");
    const r = abrir("#/aprovacoes", s.buscar);
    const titulo = await screen.findByText("Entrar na sua conta em www.amazon.com.br");
    const cartao = titulo.closest("article") as HTMLElement;
    expect(within(cartao).getByText(/Sua senha vai para/)).toBeInTheDocument();
    const senha = within(cartao).getByLabelText(/Senha$/) as HTMLInputElement;
    expect(senha.type).toBe("password");
    fireEvent.change(within(cartao).getByLabelText(/E-mail ou celular$/), { target: { value: "felipe@exemplo.com" } });
    fireEvent.change(senha, { target: { value: "segredo-123" } });
    expect(within(cartao).getByRole("checkbox", { name: /Depois, clicar em/ })).toBeChecked();
    fireEvent.click(within(cartao).getByRole("button", { name: "Preencher na página" }));
    await waitFor(() => expect(s.feitos.some((f) => f.caminho.endsWith("/navegador/preencher"))).toBe(true));
    const envio = s.feitos.find((f) => f.caminho.endsWith("/navegador/preencher"));
    expect(envio?.corpo).toEqual({ usuario: "felipe@exemplo.com", senha: "segredo-123", enviar: true });
    // o próximo passo (código) chega como cartão novo
    expect(await screen.findByText("Código de verificação")).toBeInTheDocument();
    expect(screen.getByText(/Seu código vai para/)).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("segredo-123");

    fireEvent.click(screen.getAllByRole("button", { name: "Prefiro digitar na janela" })[0]);
    await waitFor(() => expect(s.feitos.some((f) => f.caminho.endsWith("/navegador/janela"))).toBe(true));
    r.unmount();
  });

  it("a aba mudou de site na hora de preencher: não preenchi nada", async () => {
    const s = servidorComNavegador();
    s.preencherVai("dominio_mudou");
    const r = abrir("#/aprovacoes", s.buscar);
    const cartao = (await screen.findByText("Entrar na sua conta em www.amazon.com.br")).closest(
      "article",
    ) as HTMLElement;
    fireEvent.change(within(cartao).getByLabelText(/Senha$/), { target: { value: "x-segredo" } });
    fireEvent.click(within(cartao).getByRole("button", { name: "Preencher na página" }));
    expect(await screen.findByText("Não preenchi nada")).toBeInTheDocument();
    expect(screen.getByText(/amazon-conta-segura.net/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar no endereço oficial" }));
    await waitFor(() => expect(location.hash).toBe("#/navegador/entrar/a-entrar"));
    expect(await screen.findByRole("heading", { name: "Entrar em amazon.com.br" })).toBeInTheDocument();
    r.unmount();
  });

  it("detalhe da ação e as recusadas", async () => {
    const s = servidorComNavegador();
    const r = abrir("#/aprovacoes/n/a-digitar", s.buscar);
    expect(await screen.findByRole("heading", { name: "Digitar em “Title”" })).toBeInTheDocument();
    expect(screen.getByText("Caixa de texto “Title”")).toBeInTheDocument();
    expect(screen.getByText("New issue · github.com/FelipeStruchel/alice/issues/new")).toBeInTheDocument();
    expect(screen.getByText(/o pedido não é editável/)).toBeInTheDocument();
    r.unmount();

    const r2 = abrir("#/aprovacoes/recusadas", s.buscar);
    expect(await screen.findByText(/A aba saiu de www.amazon.com.br para amazon-conta-segura.net/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar no endereço oficial" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reabrir como rascunho" })).toBeNull();
    r2.unmount();
  });

  it("painel: estado, parar e retomar, modo, entrar num site e níveis", async () => {
    const s = servidorComNavegador();
    const r = abrir("#/navegador", s.buscar);
    expect(await screen.findByRole("heading", { name: "Navegador", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Conectado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Perfil da Alice/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("github.com", { selector: ".site" })).toBeInTheDocument();
    expect(screen.getByText(/22 sites, sempre bloqueados/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("github.com"), { target: { value: "livre" } });
    await waitFor(() =>
      expect(s.feitos.find((f) => f.caminho === "/api/navegador/config")?.corpo).toEqual({
        sites: { "github.com": "livre" },
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: /Parar o navegador/ }));
    expect(await screen.findByText("Parado")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Retomar/ }));
    expect(await screen.findByText("Conectado")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Entrar num site"), { target: { value: "amazon.com.br" } });
    fireEvent.click(screen.getByRole("button", { name: /Abrir na janela da Alice/ }));
    expect(await screen.findByRole("heading", { name: "Entrar em amazon.com.br" })).toBeInTheDocument();
    r.unmount();
  });

  it("navegador desligado e não instalado", async () => {
    const s = servidorComNavegador({
      resumo: { instalado: true, online: false, conexao: { estado: "desconhecido" } },
    });
    const r = abrir("#/navegador", s.buscar);
    expect(await screen.findByText("Desligado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
    expect(screen.queryByText("Onde a Alice navega")).toBeNull();
    r.unmount();
    const r2 = abrir("#/navegador", servidorComNavegador({ resumo: { instalado: false } }).buscar);
    expect(await screen.findByText("O navegador ainda não está neste PC")).toBeInTheDocument();
    r2.unmount();
  });
});
