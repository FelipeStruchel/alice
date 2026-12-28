/**
 * O Navegador como peça no PC (canvas "Alice: navegador no app", seção "Navegador em Conectores"): a linha em
 * cada estado da peça, ligar, ligando, ligado e testado, versão nova que espera você e "Esta peça" no painel.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { InstalarChrome, PecaNavegador, ResumoNavegador } from "../../src/nucleo";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { HTML_CORPO } from "../ambiente";
import { pecaFalsa } from "../pecaNavegadorFalsa";
import { servidorComFila } from "../servidorAprovacoes";
import { servidorComNavegador } from "../servidorNavegador";

type Buscar = (u: string, i?: RequestInit) => Promise<Response>;
const json = (d: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } }));

const RESUMO: ResumoNavegador = {
  instalado: true,
  online: true,
  parado: false,
  modo: "cdp",
  conexao: { estado: "conectado" },
  config: {
    modo: "cdp",
    sites: { "wikipedia.org": "livre" },
    sempreBloqueados: 22,
    extensao: { perfil: "Default", cor: "purple", comToken: false },
  },
};

/** A fila, o navegador e a peça (que muda com as ações, como o supervisor). */
function servidor(peca: PecaNavegador, resumo: ResumoNavegador = RESUMO) {
  const fila = servidorComFila({});
  const nav = servidorComNavegador({ resumo });
  const acoes: { acao: string; corpo: unknown }[] = [];
  const estado = { peca };
  const buscar: Buscar = (url, init) => {
    const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
    if (caminho === "/api/navegador/peca") return json(estado.peca);
    const m = /^\/api\/navegador\/peca\/([a-z_]+)$/.exec(caminho);
    if (m) {
      const corpo = init?.body ? JSON.parse(String(init.body)) : null;
      acoes.push({ acao: m[1], corpo });
      if (m[1] === "ligar")
        estado.peca = { ...estado.peca, trabalhando: "instalar", progresso: { baixado: 38e6, total: 60e6 } };
      if (m[1] === "atualizar_sozinha") estado.peca = { ...estado.peca, atualizar_sozinha: !!corpo?.sim };
      return json(estado.peca);
    }
    if (caminho === "/api/aprovacoes") return json({ itens: [], frentes: [], pendentes: 0, resolvidas_hoje: 0 });
    if (caminho.startsWith("/api/navegador")) return nav.buscar(url, init);
    return fila.buscar(url, init);
  };
  return { buscar, acoes, estado };
}

function abrir(hash: string, buscar: Buscar) {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", buscar));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

async function linhaNav() {
  const ligados = await screen.findByRole("region", { name: "Ligados" });
  return (await within(ligados).findByText("Navegador")).closest("li") as HTMLElement;
}

afterEach(() => {
  for (const e of ["conectores", "peca-navegador", "navegador"])
    document.head.querySelector(`link[data-estilo="${e}"]`)?.remove();
});

describe("a linha do Navegador em cada estado da peça", () => {
  it("antes de ligar, fica em Disponíveis com o tamanho e Ligar abre a tela de antes de ligar", async () => {
    const s = servidor(pecaFalsa({ instalada: false, ligada: false, versao: null, anterior: null, parte: null }), {
      instalado: false,
    });
    abrir("#/conectores", s.buscar);
    const disp = await screen.findByRole("region", { name: "Disponíveis" });
    const card = (await within(disp).findByText("Navegador")).closest("article") as HTMLElement;
    expect(within(card).getByText("Usa o Chrome deste computador · baixa 60 MB")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Ligar" }));
    await waitFor(() => expect(location.hash).toBe("#/conectores/navegador"));
    expect(s.acoes).toEqual([]); // ligar de verdade só na tela de antes de ligar
  });

  it("já neste computador e desligado: liga na hora, sem tela", async () => {
    const s = servidor(pecaFalsa({ ligada: false }), { instalado: false });
    abrir("#/conectores", s.buscar);
    const disp = await screen.findByRole("region", { name: "Disponíveis" });
    expect(await within(disp).findByText("Já está neste computador · liga na hora")).toBeInTheDocument();
    fireEvent.click(within(disp).getByRole("button", { name: "Ligar" }));
    await waitFor(() => expect(s.acoes.map((a) => a.acao)).toEqual(["ligar"]));
  });

  it("baixando: andamento e Cancelar", async () => {
    const s = servidor(
      pecaFalsa({
        instalada: false,
        ligada: false,
        trabalhando: "instalar",
        progresso: { baixado: 38e6, total: 60e6 },
      }),
      { instalado: false },
    );
    abrir("#/conectores", s.buscar);
    const li = await linhaNav();
    expect(within(li).getByText("Navegador da Alice 1.2.0, do catálogo da Alice")).toBeInTheDocument();
    expect(within(li).getByText("38 de 60 MB")).toBeInTheDocument();
    expect(within(li).getByText("Baixando")).toBeInTheDocument();
    fireEvent.click(within(li).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(s.acoes.map((a) => a.acao)).toEqual(["cancelar"]));
  });

  it("religando e não religou", async () => {
    const caiu = "2026-12-28T15:41:00-0300";
    let s = servidor(
      pecaFalsa({
        parte: { situacao: "tentando", tentativa: 2, tentativas: 3, caiu_em: caiu, desde: caiu, motivo: "" },
      }),
    );
    const r = abrir("#/conectores", s.buscar);
    let li = await linhaNav();
    expect(within(li).getByText("Religando, 2 de 3")).toBeInTheDocument();
    expect(within(li).getByText(/^Parou às \d\d:\d\d\. A Alice religa sozinha\.$/)).toBeInTheDocument();
    r.unmount();
    s = servidor(
      pecaFalsa({ parte: { situacao: "parado", tentativa: 3, tentativas: 3, caiu_em: caiu, desde: caiu, motivo: "" } }),
    );
    abrir("#/conectores", s.buscar);
    li = await linhaNav();
    expect(within(li).getByText("Não religou")).toBeInTheDocument();
    expect(within(li).getByText(/^Tentei religar 3 vezes desde \d\d:\d\d\./)).toBeInTheDocument();
    expect(within(li).getByRole("link", { name: "Ver o que houve" })).toHaveAttribute("href", "#/navegador");
  });

  it("falta o Chrome e versão nova que espera você", async () => {
    let s = servidor(pecaFalsa({ chrome: { achado: false, nome: null, edge: true } }));
    const r = abrir("#/conectores", s.buscar);
    let li = await linhaNav();
    expect(within(li).getByText("Não achei o Chrome neste computador.")).toBeInTheDocument();
    expect(within(li).getByRole("link", { name: "Resolver" })).toHaveAttribute("href", "#/conectores/navegador/chrome");
    r.unmount();
    s = servidor(
      pecaFalsa({
        versao: "1.2.0",
        atualizacao: { para: "1.3.0", espera_voce: "pede permissão nova", novidades: [] },
      }),
    );
    abrir("#/conectores", s.buscar);
    li = await linhaNav();
    expect(within(li).getByText("A 1.3 espera você")).toBeInTheDocument();
    expect(within(li).getByText("Segue na 1.2.0, que funciona normalmente.")).toBeInTheDocument();
    expect(within(li).getByRole("link", { name: "Ver o que mudou" })).toHaveAttribute(
      "href",
      "#/conectores/navegador/atualizacao",
    );
  });

  it("sem o supervisor, a linha fica nos estados de sempre", async () => {
    const s = servidor(pecaFalsa());
    const semPeca: Buscar = (u, i) =>
      new URL(u, "http://x").pathname === "/api/navegador/peca"
        ? json({ detail: "sem supervisor" }, 409)
        : s.buscar(u, i);
    abrir("#/conectores", semPeca);
    const li = await linhaNav();
    expect(within(li).getByText("Pronto")).toBeInTheDocument();
  });
});

describe("ligar o navegador", () => {
  it("mostra o que ele pode fazer, o que vem e, ao ligar, os passos", async () => {
    const s = servidor(pecaFalsa({ instalada: false, ligada: false, versao: null, anterior: null, parte: null }), {
      instalado: false,
    });
    abrir("#/conectores/navegador", s.buscar);
    expect(await screen.findByRole("heading", { name: "Ligar o navegador", level: 1 })).toBeInTheDocument();
    for (const t of ["Pode ver", "Faz sozinho", "Sempre pergunta antes", "Nunca"])
      expect(screen.getByRole("heading", { name: t })).toBeInTheDocument();
    expect(screen.getByText("22 sites ficam sempre bloqueados")).toBeInTheDocument();
    expect(screen.getByText(/o Navegador da Alice, 60 MB, do catálogo dela\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Agora não" })).toHaveAttribute("href", "#/conectores");
    fireEvent.click(screen.getByRole("button", { name: "Ligar o navegador" }));
    expect(await screen.findByRole("heading", { name: "Ligando o navegador", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Baixando")).toBeInTheDocument();
    expect(screen.getByText("38 de 60 MB")).toBeInTheDocument();
    expect(screen.getByText("Testando: abrir e fechar uma página")).toBeInTheDocument();
    expect(s.acoes.map((a) => a.acao)).toEqual(["ligar"]);
  });

  it("ligado e testado: diz o que testou e marca como visto", async () => {
    const s = servidor(pecaFalsa({ ligando: { fase: "pronto", erro: "", desde: "x" } }));
    abrir("#/conectores/navegador", s.buscar);
    expect(await screen.findByRole("heading", { name: "O navegador está ligado", level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/Testei: abri e fechei uma página no Chrome da Alice\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir para o painel" })).toHaveAttribute("href", "#/navegador");
    await waitFor(() => expect(s.acoes.map((a) => a.acao)).toEqual(["visto"]));
  });

  it("o teste não achou o Chrome: vai para Falta o Chrome", async () => {
    const s = servidor(pecaFalsa({ ligando: { fase: "falta_chrome", erro: "", desde: "x" } }));
    abrir("#/conectores/navegador", s.buscar);
    await waitFor(() => expect(location.hash).toBe("#/conectores/navegador/chrome"));
  });
});

describe("versão nova que espera você", () => {
  it("lista o que muda e atualiza ou fica", async () => {
    const s = servidor(
      pecaFalsa({
        versao: "1.2.0",
        atualizacao: {
          para: "1.3.0",
          espera_voce: "pede permissão nova",
          novidades: [
            { tipo: "novo", titulo: "Baixar arquivos dos sites", texto: "Boleto, nota fiscal e comprovante." },
            { tipo: "correcao", titulo: "Abre o Chrome dela mais rápido", texto: "" },
          ],
        },
      }),
    );
    abrir("#/conectores/navegador/atualizacao", s.buscar);
    expect(
      await screen.findByRole("heading", { name: "Navegador 1.3 muda o que ela pode fazer", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Baixar arquivos dos sites")).toBeInTheDocument();
    expect(screen.getByText("Correção, sem nada novo.")).toBeInTheDocument();
    expect(screen.getByText(/Dá para voltar para a 1\.2\.0 depois, num toque\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ficar na 1.2.0" }));
    await waitFor(() => expect(s.acoes.map((a) => a.acao)).toEqual(["ficar"]));
  });
});

describe("o painel do navegador com a peça", () => {
  it("religando troca o Desligado, e Esta peça mostra a versão, a chave e desligar", async () => {
    const caiu = "2026-12-28T15:41:00-0300";
    const s = servidor(
      pecaFalsa({
        parte: { situacao: "tentando", tentativa: 2, tentativas: 3, caiu_em: caiu, desde: caiu, motivo: "" },
      }),
      { ...RESUMO, online: false },
    );
    abrir("#/navegador", s.buscar);
    expect(await screen.findByText("Religando o navegador")).toBeInTheDocument();
    expect(screen.queryByText("Desligado")).not.toBeInTheDocument();
    const peca = screen.getByRole("region", { name: "Esta peça" });
    expect(within(peca).getByText("Versão 1.2.0")).toBeInTheDocument();
    expect(within(peca).getByRole("button", { name: "Voltar para a 1.1.0" })).toBeInTheDocument();
    const chave = within(peca).getByRole("switch", { name: "Atualizar sozinho quando nada muda para você" });
    expect(chave).toHaveAttribute("aria-checked", "true");
    fireEvent.click(chave);
    await waitFor(() => expect(s.acoes).toEqual([{ acao: "atualizar_sozinha", corpo: { sim: false } }]));
    await waitFor(() => expect(chave).toHaveAttribute("aria-checked", "false"));
    fireEvent.click(within(peca).getByRole("button", { name: "Desligar" }));
    await waitFor(() => expect(s.acoes.at(-1)?.acao).toBe("desligar"));
  });

  it("não religou: Tentar de novo", async () => {
    const s = servidor(
      pecaFalsa({ parte: { situacao: "parado", tentativa: 3, tentativas: 3, caiu_em: null, desde: null, motivo: "" } }),
      { ...RESUMO, online: false },
    );
    abrir("#/navegador", s.buscar);
    expect(await screen.findByText("O navegador não religou")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(s.acoes.map((a) => a.acao)).toEqual(["tentar"]));
  });
});

describe("falta o Chrome", () => {
  const falta = { achado: false, nome: null, edge: true };
  const inst = (sistema: "windows" | "mac" | "linux", instalando: InstalarChrome["instalando"] = null) => ({
    sistema,
    pede_senha: sistema !== "windows",
    tamanho_bytes: 100e6,
    pagina: "https://www.google.com/chrome/",
    instalando,
  });

  it("no Windows: instalar sem senha, o Edge e instalar você mesmo", async () => {
    const s = servidor(pecaFalsa({ chrome: falta, instalar_chrome: inst("windows") }));
    abrir("#/conectores/navegador/chrome", s.buscar);
    expect(await screen.findByRole("heading", { name: "O navegador precisa de um Chrome" })).toBeInTheDocument();
    expect(screen.getByText("Mais simples")).toBeInTheDocument();
    expect(screen.getByText(/cerca de 100 MB/)).toBeInTheDocument();
    expect(screen.getByText(/No Windows não pede senha nem administrador/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir a página do Chrome" })).toHaveAttribute(
      "href",
      "https://www.google.com/chrome/",
    );
    fireEvent.click(screen.getByRole("button", { name: "Instalar o Chrome" }));
    fireEvent.click(screen.getByRole("button", { name: "Usar o Edge" }));
    await waitFor(() => expect(s.acoes.map((a) => a.acao)).toEqual(["instalar_chrome", "usar_edge"]));
  });

  it("no Mac avisa da senha; sem o Edge, a linha dele não aparece", async () => {
    const s = servidor(pecaFalsa({ chrome: { ...falta, edge: false }, instalar_chrome: inst("mac") }));
    abrir("#/conectores/navegador/chrome", s.buscar);
    expect(
      await screen.findByText("O Mac vai pedir a senha do computador, numa janela dele, para terminar."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Usar o Edge" })).not.toBeInTheDocument();
  });

  it("baixando: passos, andamento e Cancelar; a linha em Conectores mostra o mesmo", async () => {
    const s = servidor(
      pecaFalsa({
        chrome: falta,
        instalar_chrome: inst("windows", { fase: "baixando", baixado: 58e6, total: 100e6, erro: "", motivo: "" }),
      }),
    );
    const r = abrir("#/conectores/navegador/chrome", s.buscar);
    expect(await screen.findByRole("heading", { name: "Instalando o Chrome" })).toBeInTheDocument();
    expect(screen.getByText("Baixando o instalador do Google")).toBeInTheDocument();
    expect(screen.getByText("58 de 100 MB")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(s.acoes.map((a) => a.acao)).toEqual(["cancelar_chrome"]));
    r.unmount();
    abrir("#/conectores", s.buscar);
    const li = await linhaNav();
    expect(within(li).getByText("Instalando o Chrome, 58 de 100 MB")).toBeInTheDocument();
  });

  it("no Mac, a senha: mostrar a janela e a linha avisa", async () => {
    const s = servidor(
      pecaFalsa({
        chrome: falta,
        instalar_chrome: inst("mac", { fase: "senha", baixado: 100e6, total: 100e6, erro: "", motivo: "" }),
      }),
    );
    const r = abrir("#/conectores/navegador/chrome", s.buscar);
    expect(await screen.findByText("O Mac está pedindo a senha do computador")).toBeInTheDocument();
    expect(screen.getByText("Falta um passo seu.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar a janela da senha" }));
    await waitFor(() => expect(s.acoes.map((a) => a.acao)).toEqual(["mostrar_senha"]));
    r.unmount();
    abrir("#/conectores", s.buscar);
    const li = await linhaNav();
    expect(within(li).getByText("Falta a sua senha no PC")).toBeInTheDocument();
  });

  it("não deu: o motivo, Tentar de novo e as outras opções", async () => {
    const s = servidor(
      pecaFalsa({
        chrome: falta,
        instalar_chrome: inst("windows", {
          fase: "erro",
          baixado: 58e6,
          total: 100e6,
          erro: "A conexão caiu em 58 de 100 MB.",
          motivo: "rede",
        }),
      }),
    );
    const r = abrir("#/conectores/navegador/chrome", s.buscar);
    expect(await screen.findByRole("heading", { name: "Não consegui instalar o Chrome" })).toBeInTheDocument();
    expect(screen.getByText("A conexão caiu em 58 de 100 MB.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(s.acoes.map((a) => a.acao)).toEqual(["instalar_chrome"]));
    expect(screen.getByRole("button", { name: "Usar o Edge" })).toBeInTheDocument();
    r.unmount();
    abrir("#/conectores", s.buscar);
    const li = await linhaNav();
    expect(within(li).getByText("Não instalou o Chrome")).toBeInTheDocument();
    expect(within(li).getByRole("link", { name: "Resolver" })).toHaveAttribute("href", "#/conectores/navegador/chrome");
  });

  it("com o Chrome achado e nada instalando, volta ao navegador", async () => {
    const s = servidor(pecaFalsa({ instalar_chrome: null }));
    abrir("#/conectores/navegador/chrome", s.buscar);
    await waitFor(() => expect(location.hash).toBe("#/navegador"));
  });
});
