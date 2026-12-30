/** Respostas visuais e arquivos de texto no PC (quadros 1 a 25, aprovados em 28/12/2026). */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiAlice, FRASE_COMANDO, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import type { PonteApp } from "../../src/pc/appPc";
import { HTML_CORPO } from "../ambiente";
import { arquivosFalso } from "../arquivosFalso";
import { dadosDeFrentes } from "../frentesFalso";
import { dadosIniciais, servidorFalso } from "../servidorFalso";
import { PELA_METADE, QUADROS, visualFalso } from "../visualFalso";

let copiados: string[];
function abrir(hash: string, ponte: Partial<PonteApp> = {}) {
  copiados = [];
  (globalThis as { aliceApp?: unknown }).aliceApp = {
    estado: () => new Promise(() => {}),
    info: async () => ({}),
    conta: async () => ({ erro: "x" }),
    aoMudar: () => () => {},
    copiar: async (t: string) => void copiados.push(t),
    ...ponte,
  };
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const s = arquivosFalso(servidorFalso(dadosIniciais(), { frentes: dadosDeFrentes() }), {});
  render(<AppPC api={new ApiAlice(transporteLocal("", visualFalso(s.buscar)))} />, {
    container: document.getElementById("app") as HTMLElement,
  });
}
const fio = () => document.querySelector(".fio") as HTMLElement;
afterEach(() => {
  delete (globalThis as { aliceApp?: unknown }).aliceApp;
});

it.each(Object.keys(QUADROS).filter((n) => QUADROS[n].mensagens.length))(
  "quadro %s: nenhum sinal de formatação solto na tela",
  async (n) => {
    abrir(`#/c/q-${n}`);
    await waitFor(() => expect(document.querySelector(".alice .vs, .alice .alice-texto, .dele")).toBeTruthy());
    const c = fio().cloneNode(true) as HTMLElement;
    for (const x of c.querySelectorAll("pre, code, .dele, svg")) x.remove();
    expect(c.textContent).not.toMatch(/\*\*|```|\|\s*---|\[\[|\]\]|^#{1,3} /m);
  },
);

it("tabela: números à direita, copiar com os dados e salvar como planilha em Documentos", async () => {
  const conteudoSalvar = vi.fn<NonNullable<PonteApp["conteudoSalvar"]>>(async () => ({
    salvo: "/d/Tabela.xlsx",
    onde: "Documentos",
    nome: "Tabela.xlsx",
  }));
  abrir("#/c/q-6", { conteudoSalvar });
  await screen.findAllByRole("table");
  const salvar = screen.getAllByRole("button", { name: "Salvar como planilha" })[0];
  await act(async () => fireEvent.click(salvar));
  await waitFor(() => expect(conteudoSalvar).toHaveBeenCalled());
  expect(conteudoSalvar.mock.calls[0][0]).toMatchObject({ nome: "Tabela.xlsx", pasta: "documentos" });
  await screen.findByText(/Documentos/);
});

it("gráfico: frase para quem ouve, números em tabela e cópia para planilha", async () => {
  abrir("#/c/q-13");
  const mais = await screen.findByRole("button", { name: "Mais ações: Gastos da casa em 2026, por mês" });
  expect(screen.getAllByRole("img", { name: /Dezembro/i }).length).toBeGreaterThan(0);
  fireEvent.click(mais);
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Ver em tabela" })));
  expect(screen.getByRole("button", { name: "Ver o gráfico" })).toBeTruthy();
  fireEvent.click(mais);
  await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: "Copiar os números" })));
  expect(copiados[0]).toMatch(/^Mês\t.*\nJaneiro\t/);
});

it("código: copia o que foi escrito, sem os números de linha", async () => {
  abrir("#/c/q-3");
  const caixa = (await screen.findAllByRole("figure", { name: /Código/ }))[0];
  await act(async () => fireEvent.click(within(caixa).getByRole("button", { name: "Copiar" })));
  expect(copiados[0]).toContain("from pathlib import Path");
  expect(copiados[0]).not.toMatch(/^\s*1\s/);
  expect(within(caixa).getByText("Copiado")).toBeTruthy();
});

describe("enquanto a resposta chega (quadro 7)", () => {
  const escrever = async (texto: string) => {
    abrir("#/c/q-7");
    const caixa = await screen.findByLabelText("Mensagem para a Alice");
    fireEvent.change(caixa, { target: { value: texto } });
    fireEvent.submit(caixa.closest("form") as HTMLFormElement);
  };
  it.each(Object.keys(PELA_METADE))("%s pela metade nunca mostra o sinal", async (n) => {
    await escrever(n);
    await waitFor(() => expect(document.querySelector(".alice .vs, .alice .alice-texto")).toBeTruthy());
    expect(document.querySelector(".alice")?.textContent).not.toMatch(/\*|`|\||\[\[|\{/);
  });
  it("só o começo de uma linha de tabela também não aparece", async () => {
    PELA_METADE["linha da tabela"] = "Os gastos:\n\n| Gast";
    await escrever("linha da tabela");
    await waitFor(() => expect(document.querySelector(".alice")?.textContent).toMatch(/^Os gastos:/));
    await act(() => new Promise((ok) => setTimeout(ok, 300)));
    expect(document.querySelector(".alice")?.textContent).not.toContain("|");
  });
  it("parou no meio: o que chegou fica, o cartão pela metade não, e dá para tentar de novo", async () => {
    await escrever("gráfico");
    await screen.findByText("Montando o gráfico");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Parar" })));
    await screen.findByText("Você parou antes de o gráfico ficar pronto.");
    expect(screen.queryByText("Montando o gráfico")).toBeNull();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
    expect(document.querySelector(".alice")?.textContent).toContain("o mês mais caro do ano");
  });
});

describe("arquivos de texto (quadros 21 a 25)", () => {
  it("um .bat mostra o texto, com o aviso, e nunca oferece abrir fora", async () => {
    abrir("#/c/q-24", { arquivoAbrir: async () => ({}) });
    await screen.findAllByText("copia-das-fotos.bat");
    expect(screen.getByText(FRASE_COMANDO)).toBeTruthy();
    const ver = screen.getByRole("button", { name: /Ver o texto/ });
    await act(async () => fireEvent.click(ver));
    const janela = await screen.findByRole("dialog");
    await within(janela).findByText(/mkdir/);
    expect(within(janela).queryByRole("button", { name: /^Abrir/ })).toBeNull();
  });
  it("a página HTML aparece como desenho isolado, e o de fora, só como código", async () => {
    abrir("#/c/q-24");
    await screen.findAllByText("convite.html");
    expect(document.querySelector("iframe, object, embed")).toBeNull();
  });
});

it("relatório de uma frente usa as mesmas formas (quadro 20)", async () => {
  abrir("#/frentes/relatorios/r-presente");
  const t = await screen.findByRole("table");
  expect(within(t).getByText("Loja do Bicho")).toBeTruthy();
  expect(screen.getByText("Achei três").tagName).toBe("STRONG");
});
