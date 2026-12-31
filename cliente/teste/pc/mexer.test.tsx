/** O Mexer no PC no computador: o painel, liberar, o PC inteiro com a digital, o plano e o que ela fez. */
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import type { PonteApp } from "../../src/pc/appPc";
import { HTML_CORPO } from "../ambiente";
import { inteiroLigado, type OpcoesMexer, servidorDoMexer } from "../mexerFalso";
import { servidorComFila } from "../servidorAprovacoes";

configure({ asyncUtilTimeout: 3000 });

function abrir(hash: string, o: OpcoesMexer = {}, ponte?: Partial<PonteApp>) {
  (globalThis as { aliceApp?: unknown }).aliceApp = ponte;
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const s = servidorDoMexer(servidorComFila().buscar, o);
  render(<AppPC api={new ApiAlice(transporteLocal("", s.buscar))} />, {
    container: document.getElementById("app") as HTMLElement,
  });
  return s;
}
const clicar = async (name: string | RegExp, papel = "button") =>
  fireEvent.click(await screen.findByRole(papel, { name }));
const mandou = (s: ReturnType<typeof abrir>, caminho: string) => s.mandados.filter((m) => m.caminho === caminho);

afterEach(() => {
  (globalThis as { aliceApp?: unknown }).aliceApp = undefined;
});

describe("o painel", () => {
  it("cria sem perguntar numa pasta, e tira o acesso com a pergunta", async () => {
    const s = abrir("#/conectores/mexer");
    await clicar("Criar arquivo novo sem perguntar em Downloads", "switch");
    await waitFor(() => expect(mandou(s, "/api/no-pc/mexer/pastas/downloads/criar")[0]?.corpo).toEqual({ sim: true }));
    await clicar("Mais ações: Downloads");
    await clicar("Tirar o acesso", "menuitem");
    const d = await screen.findByRole("dialog", { name: "Tirar o acesso a Downloads?" });
    fireEvent.click(within(d).getByRole("button", { name: "Tirar o acesso" }));
    await waitFor(() => expect(s.painel().pastas.some((p) => p.id === "downloads")).toBe(false));
  });

  it("o PC inteiro liga com o prazo escolhido, aparece na barra e desliga em um clique", async () => {
    const s = abrir("#/conectores/mexer");
    await clicar(/^Ligar/);
    const d = await screen.findByRole("dialog");
    fireEvent.click(within(d).getByLabelText(/^Só por 1 hora/));
    fireEvent.click(within(d).getByRole("button", { name: "Ligar" }));
    await waitFor(() => expect(mandou(s, "/api/no-pc/mexer/inteiro")[0]?.corpo).toMatchObject({ prazo: "hora" }));
    await clicar(/^Desligar/);
    await waitFor(() => expect(s.painel().inteiro.ligado).toBe(false));
  });

  it("computador sem digital: diz, e só liga se ele quiser assim mesmo", async () => {
    const s = abrir("#/conectores/mexer", { semDigital: true });
    await clicar(/^Ligar/);
    const d = await screen.findByRole("dialog");
    fireEvent.click(within(d).getByRole("button", { name: "Ligar" }));
    await clicar("Ligar assim mesmo");
    await waitFor(() => expect(s.painel().inteiro.ligado).toBe(true));
    expect(mandou(s, "/api/no-pc/mexer/inteiro").map((m) => (m.corpo as { mesmo_assim: boolean }).mesmo_assim)).toEqual(
      [false, true],
    );
  });
});

describe("na conversa", () => {
  it("o plano manda só o que ficou marcado, com o que a tela mostrou", async () => {
    const s = abrir("#/c/mexer", { conversa: ["plano"] });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Incluir nfe-3391.pdf" }));
    await clicar("Arrumar 36 arquivos");
    const corpo = (await waitFor(() => {
      const m = mandou(s, "/api/aprovacoes/plano/aprovar")[0];
      expect(m).toBeDefined();
      return m;
    })) as { corpo: { campos: { fora: string }; visto: string } };
    expect(corpo.corpo.campos.fora.split(",")).toHaveLength(2);
    expect(corpo.corpo.visto).toBe("m1");
  });

  it("desfaz e refaz o que ela fez", async () => {
    const s = abrir("#/c/mexer", { conversa: ["arrumou"] });
    await clicar("Desfazer tudo");
    await clicar("Refazer");
    await waitFor(() =>
      expect(s.mandados.filter((m) => /desfazer|refazer/.test(m.caminho)).map((m) => m.caminho)).toEqual([
        "/api/portao/acoes/arrumou/desfazer",
        "/api/mexer/acoes/arrumou/refazer",
      ]),
    );
  });

  it("o texto de um arquivo que dava ordem aparece como aviso, sem nada feito", async () => {
    abrir("#/c/mexer", { conversa: ["ordem"] });
    expect(
      await screen.findByText("Um arquivo pedia para apagar a pasta e enviar os documentos por e-mail."),
    ).toBeInTheDocument();
    expect(screen.getByText(/Isso veio do texto do arquivo, não de você\. Não fiz\./)).toBeInTheDocument();
  });
});

it("a barra mostra o PC inteiro ligado em qualquer tela", async () => {
  abrir("#/", { painel: inteiroLigado() });
  expect(await screen.findByText("PC inteiro ligado até meia-noite")).toBeInTheDocument();
});
