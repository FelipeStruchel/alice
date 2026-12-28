/**
 * Telas do app de PC (aprovadas em 19/12/2026): Este computador, Registros e Ajustes. Só existem dentro do app
 * (window.aliceApp); no navegador a barra lateral fica como antes.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import type { EstadoAlice, Parte, Peca, PonteApp } from "../../src/pc/appPc";
import { HTML_CORPO } from "../ambiente";

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

function parte(nome: string, situacao: Parte["situacao"], extra: Partial<Parte> = {}): Parte {
  return {
    nome,
    titulo: nome,
    peca: !["api", "no"].includes(nome),
    situacao,
    detalhe: "",
    desde: "2026-12-20T11:12:00+00:00",
    caiu_em: null,
    tentativa: 0,
    tentativas: 3,
    motivo: "",
    proxima_em_s: null,
    ...extra,
  };
}

function estado(e: EstadoAlice["alice"]["estado"], partes: Parte[]): EstadoAlice {
  return {
    alice: {
      estado: e,
      desde: "2026-12-20T11:12:00+00:00",
      como: "ao abrir",
      problema: false,
      versao: "0.9.2",
      api: "",
    },
    partes,
  };
}

const BUSCA: Peca = {
  id: "busca",
  titulo: "Busca por sentido",
  versao: "1.0.0",
  anterior: "0.9.0",
  ligada: true,
  servico_seu: false,
  variante: "placa",
  atualizacao: { para: "1.1.0", espera_voce: "troca o modelo" },
  trabalhando: null,
  erro: "",
};

function ponteFalsa(e: EstadoAlice, pecas: Peca[] = []) {
  const chamadas: string[] = [];
  let config = "[api]\nespera_segundos = 30\n";
  const p: PonteApp = {
    info: async () => ({
      versao: "0.9.2",
      sistema: "win32",
      nomeDoSistema: "Windows",
      telas: { versao: "0.9.2", conferidasEm: "2026-12-19T19:05:00+00:00" },
      atualizacao: null,
      atalho: ["Ctrl", "Alt", "Espaço"],
      pasta: "C:\\Users\\f\\.alice",
    }),
    estado: async () => e,
    ligar: async () => e,
    desligar: async () => {
      chamadas.push("desligar");
      return e;
    },
    reiniciar: async () => {
      chamadas.push("reiniciar");
      return e;
    },
    parte: async (n, a) => {
      chamadas.push(`parte ${n} ${a}`);
      return e;
    },
    registros: async (q) => {
      chamadas.push(
        `registros ${q.parte ?? "todas"} ${q.soProblemas ? "problemas" : "tudo"}${q.paraCopiar ? " copiar" : ""}`,
      );
      return {
        linhas: [{ hora: "13:40:11", data: "2026-12-20", nivel: "erro", parte: "whatsapp", texto: "Target closed" }],
        pasta: "",
      };
    },
    sobre: async () => ({
      llm: { id: "claude-cli", nome: "Claude", detalhe: "Com a sua assinatura." },
      relay: "https://alice.exemplo.com",
      no_ativo: true,
    }),
    pecas: async () => ({ pecas, catalogo_erro: "" }),
    peca: async (id, a) => {
      chamadas.push(`peca ${id} ${a}`);
      return { pecas, catalogo_erro: "" };
    },
    ajustes: async () => ({
      abrirComSistema: true,
      comecarNaBandeja: true,
      fecharDeixaLigada: true,
      atalho: "Control+Alt+Space",
      notificarLembretes: true,
      notificarAprovacoes: true,
      notificarRelatorios: true,
      notificarPecas: true,
      mostrarConteudo: true,
      atualizarSozinha: true,
    }),
    mudarAjustes: async (a) => {
      chamadas.push(`ajustes ${JSON.stringify(a)}`);
      return { ...(await p.ajustes()), ...a };
    },
    copiar: async () => {
      chamadas.push("copiar");
    },
    abrirPasta: async (q) => {
      chamadas.push(`pasta ${q}`);
    },
    config: async () => ({ texto: config, arquivo: "C:\\Users\\f\\.alice\\config.toml" }),
    conferirConfig: async (t) => ({
      erros: t.includes('"trinta"') ? [{ linha: 2, mensagem: "espera_segundos precisa ser um número, como 30." }] : [],
    }),
    salvarConfig: async (t) => {
      chamadas.push("salvar");
      config = t;
      return { salvo: true };
    },
    abrirTerminal: async () => {},
    procurarAtualizacao: async () => null,
    memoria: async () => {
      throw new Error("sem memória neste teste");
    },
    memoriaGrafo: async () => {
      throw new Error("sem memória neste teste");
    },
    memoriaBusca: async () => {
      throw new Error("sem memória neste teste");
    },
    memoriaChave: async () => ({ resultado: "rede" as const }),
    memoriaMedir: async () => {
      throw new Error("sem memória neste teste");
    },
    instalarPeca: async () => {
      throw new Error("sem memória neste teste");
    },
    aoMudar: () => () => {},
  };
  return { p, chamadas };
}

function servidor() {
  return async (url: string) => {
    const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
    if (caminho === "/api/conversas") return json([]);
    if (caminho === "/api/grafo/gasto")
      return json({ mes_usd: 0.18, dia_usd: 0.02, limite_mes_usd: 5, limite_dia_usd: 1, mes: 12 });
    return json({ detail: "não existe" }, 404);
  };
}

function abrir(hash: string, ponte?: PonteApp) {
  (globalThis as { aliceApp?: PonteApp }).aliceApp = ponte;
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", servidor()));
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

const linha = async (titulo: string) => (await screen.findByText(titulo)).closest("li") as HTMLElement;

describe("app de PC: Este computador, Registros e Ajustes", () => {
  afterEach(() => {
    cleanup();
    delete (globalThis as { aliceApp?: PonteApp }).aliceApp;
  });

  it("fora do app a barra lateral não muda; dentro, ganha Este computador e o estado da Alice", async () => {
    abrir("#/");
    await screen.findByText(/Claude, com o seu login/);
    expect(screen.queryByRole("link", { name: "Este computador" })).toBeNull();
    cleanup();
    const { p } = ponteFalsa(estado("ligada", [parte("api", "funcionando")]));
    abrir("#/", p);
    expect(await screen.findByRole("link", { name: "Este computador" })).toHaveAttribute("href", "#/computador");
    expect(await screen.findByText("Alice ligada neste PC")).toBeInTheDocument();
    expect(screen.queryByText(/Claude, com o seu login/)).toBeNull();
  });

  it("ligada: faixa verde, cada parte com o estado e o gasto do grafo", async () => {
    const { p, chamadas } = ponteFalsa(
      estado("ligada", [parte("api", "funcionando"), parte("grafo", "funcionando"), parte("no", "funcionando")]),
    );
    abrir("#/computador", p);
    expect(await screen.findByRole("heading", { name: "A Alice está ligada" })).toBeInTheDocument();
    expect(await screen.findByText("Tudo funcionando. Abre com o Windows.")).toBeInTheDocument();
    expect(await screen.findByText("Gasto em dezembro: US$ 0,18 de US$ 5,00.")).toBeInTheDocument();
    expect(await screen.findByText("Quem pensa: Claude")).toBeInTheDocument();
    expect(await screen.findByText("Ligado a alice.exemplo.com. 0 celulares pareados.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Desligar" }));
    await waitFor(() => expect(chamadas).toContain("desligar"));
  });

  it("com um problema: a parte parada pede Tentar de novo e o menu da parte desliga só ela", async () => {
    const { p, chamadas } = ponteFalsa(
      estado("ligada", [
        parte("api", "funcionando"),
        parte("whatsapp", "parado", { caiu_em: "2026-12-20T16:40:00+00:00" }),
        parte("busca", "tentando", { caiu_em: "2026-12-20T17:02:00+00:00", tentativa: 2, proxima_em_s: 24 }),
      ]),
    );
    abrir("#/computador", p);
    expect(await screen.findByRole("heading", { name: "Ligada, com um problema" })).toBeInTheDocument();
    expect(screen.getByText("O WhatsApp parou e não voltou sozinho. O resto funciona.")).toBeInTheDocument();
    const zap = await linha("WhatsApp");
    expect(within(zap).getByText(/não voltou depois de 3 tentativas\. Mensagens novas não chegam/)).toBeInTheDocument();
    fireEvent.click(within(zap).getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(chamadas).toContain("parte whatsapp tentar"));
    const busca = await linha("Busca por sentido");
    expect(within(busca).getByText(/Tentando de novo em 24 s \(tentativa 2 de 3\)/)).toBeInTheDocument();
    fireEvent.click(within(busca).getByRole("button", { name: "Mais ações: Busca por sentido" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Desligar esta peça" }));
    await waitFor(() => expect(chamadas).toContain("parte busca desligar"));
  });

  it("banco do grafo que já existia, no Docker: abrindo, não abriu e as ações da tela Docker 2", async () => {
    const ligando = ponteFalsa(
      estado("ligando", [
        parte("api", "funcionando"),
        parte("grafo", "ligando", { peca: false, motivo: "abrindo_docker" }),
      ]),
    );
    abrir("#/computador", ligando.p);
    expect(
      await screen.findByText("Você já pode conversar. Até o grafo subir, ela lembra pelo resto da memória."),
    ).toBeInTheDocument();
    const g1 = await linha("Memória em grafo");
    expect(
      within(g1).getByText("O Docker Desktop estava fechado. Abrindo ele para subir o grafo; leva até 1 minuto."),
    ).toBeInTheDocument();
    cleanup();
    const { p, chamadas } = ponteFalsa(
      estado("ligada", [
        parte("api", "funcionando"),
        parte("grafo", "parado", { peca: false, motivo: "docker_nao_abriu" }),
      ]),
    );
    (p as unknown as { abrirDocker: () => Promise<void> }).abrirDocker = async () => {
      chamadas.push("docker");
    };
    abrir("#/computador", p);
    expect(
      await screen.findByText("O Docker Desktop não abriu, e o grafo ficou parado. O resto funciona."),
    ).toBeInTheDocument();
    const g = await linha("Memória em grafo");
    expect(within(g).getByText(/não abriu em 2 minutos, então o grafo ficou parado/)).toBeInTheDocument();
    fireEvent.click(within(g).getByRole("button", { name: "Abrir o Docker Desktop" }));
    await waitFor(() => expect(chamadas).toContain("docker"));
    fireEvent.click(within(g).getByRole("button", { name: "Seguir sem o grafo" }));
    await waitFor(() => expect(chamadas).toContain("parte grafo desligar"));
  });

  it("peça com atualização que espera o sim: Atualizar, Ficar na versão, voltar e desinstalar no menu", async () => {
    const { p, chamadas } = ponteFalsa(estado("ligada", [parte("api", "funcionando"), parte("busca", "funcionando")]), [
      BUSCA,
    ]);
    abrir("#/computador", p);
    const busca = await linha("Busca por sentido");
    expect(
      await within(busca).findByText(
        /Peça da Alice 1\.0\.0, na placa de vídeo\..*A versão 1\.1\.0 troca o modelo, então espera o seu sim\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Tudo funcionando. Uma atualização espera você.")).toBeInTheDocument();
    fireEvent.click(within(busca).getByRole("button", { name: "Ficar na 1.0" }));
    await waitFor(() => expect(chamadas).toContain("peca busca ficar"));
    fireEvent.click(within(busca).getByRole("button", { name: "Atualizar" }));
    await waitFor(() => expect(chamadas).toContain("peca busca atualizar"));
    fireEvent.click(within(busca).getByRole("button", { name: "Mais ações: Busca por sentido" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Voltar para a versão 0.9.0" }));
    await waitFor(() => expect(chamadas).toContain("peca busca voltar"));
  });

  it("peça com um serviço seu: o menu volta para a peça da Alice, sem versão nem desinstalar", async () => {
    const { p, chamadas } = ponteFalsa(estado("ligada", [parte("api", "funcionando"), parte("busca", "funcionando")]), [
      { ...BUSCA, servico_seu: true, atualizacao: null },
    ]);
    abrir("#/computador", p);
    const busca = await linha("Busca por sentido");
    fireEvent.click(within(busca).getByRole("button", { name: "Mais ações: Busca por sentido" }));
    expect(screen.queryByRole("menuitem", { name: "Desinstalar" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Voltar para a peça da Alice" }));
    await waitFor(() => expect(chamadas).toContain("peca busca peca_da_alice"));
  });

  it("ligando: faixa azul com Cancelar e desligar e a barra da busca", async () => {
    const { p } = ponteFalsa(
      estado("ligando", [parte("api", "funcionando"), parte("busca", "ligando"), parte("grafo", "na_fila")]),
    );
    abrir("#/computador", p);
    expect(await screen.findByRole("heading", { name: "Ligando a Alice" })).toBeInTheDocument();
    expect(screen.getByText(/Você já pode conversar: até a busca por sentido terminar/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Busca por sentido ligando" })).toBeInTheDocument();
    expect(within(await linha("Memória em grafo")).getByText("Espera a busca por sentido.")).toBeInTheDocument();
  });

  it("Registros: filtro por peça, só problemas e copiar sem segredos", async () => {
    const { p, chamadas } = ponteFalsa(estado("ligada", [parte("api", "funcionando"), parte("whatsapp", "parado")]));
    abrir("#/computador/registros/whatsapp", p);
    expect(await screen.findByText("Target closed")).toBeInTheDocument();
    expect(chamadas).toContain("registros whatsapp problemas");
    expect(screen.getByRole("button", { name: "WhatsApp" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Todas" }));
    fireEvent.click(screen.getByLabelText("Só avisos e erros"));
    await waitFor(() => expect(chamadas).toContain("registros todas tudo"));
    fireEvent.click(screen.getByRole("button", { name: "Copiar" }));
    await waitFor(() => expect(chamadas).toContain("copiar"));
    expect(chamadas).toContain("registros todas tudo copiar");
  });

  it("Ajustes > Este app grava cada chave; Modo avançado confere antes de salvar", async () => {
    const { p, chamadas } = ponteFalsa(estado("ligada", [parte("api", "funcionando")]));
    abrir("#/computador/ajustes", p);
    const chave = await screen.findByRole("switch", { name: "Começar só na bandeja" });
    fireEvent.click(chave);
    await waitFor(() => expect(chamadas).toContain('ajustes {"comecarNaBandeja":false}'));
    expect(screen.getByRole("switch", { name: "Abrir a Alice com o Windows" })).toBeChecked();
    cleanup();
    abrir("#/computador/ajustes/avancado", p);
    const caixa = await screen.findByRole("textbox", { name: "config.toml" });
    fireEvent.change(caixa, { target: { value: '[api]\nespera_segundos = "trinta"\n' } });
    expect(await screen.findByText("Linha 2: espera_segundos precisa ser um número, como 30.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar e reiniciar" })).toBeDisabled();
    fireEvent.change(caixa, { target: { value: "[api]\nespera_segundos = 45\n" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Salvar e reiniciar" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Salvar e reiniciar" }));
    await waitFor(() => expect(chamadas).toContain("salvar"));
  });
});
