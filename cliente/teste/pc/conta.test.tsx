/**
 * Ajustes > Sua conta e Pedidos de acesso (canvas "Alice: primeira instalação revisada"), com a ponte do app falsa:
 * entrar por e-mail com o código de 6 números, os avisos do código, a linha da conta em cada situação e os pedidos.
 */
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import type { ContaInfo, DadosConta, EstadoAlice, Pedidos, PonteApp } from "../../src/pc/appPc";
import { quando, textoDoErro } from "../../src/pc/conta";
import { HTML_CORPO } from "../ambiente";

// A suíte inteira roda em paralelo: a tela pode demorar mais que o 1 s padrão para mudar.
configure({ asyncUtilTimeout: 4000 });

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

const DESLIGADA: EstadoAlice = {
  alice: { estado: "desligada", desde: null, como: "", problema: false, versao: "0.9.2", api: "" },
  partes: [],
};

const agora = () => Math.floor(Date.now() / 1000);

function conta(extra: Partial<ContaInfo> = {}): ContaInfo {
  return {
    id: "conta_1",
    nome: "Felipe",
    email: "felipe@exemplo.com",
    metodo: "google",
    situacao: "aprovada",
    admin: false,
    pedido_em: agora() - 3600,
    resposta_em: agora() - 60,
    mensagem: null,
    ...extra,
  };
}

function dados(extra: Partial<DadosConta> = {}): DadosConta {
  return {
    relay: "https://alice.exemplo.com",
    servidor: "alice.exemplo.com",
    servidor_fora: false,
    entrar: { google: true, email: true },
    conta: null,
    entrada: null,
    aviso: null,
    maquina: "acerola",
    sistema: "Linux",
    no: { registrado: false, nome: "", ligado: false, erro: "" },
    ...extra,
  };
}

function ponte(inicial: DadosConta, pedidos?: Pedidos) {
  const chamadas: string[] = [];
  let atual = inicial;
  let lista = pedidos;
  const p = {
    info: async () => ({}),
    estado: async () => DESLIGADA,
    aoMudar: () => () => {},
    sobre: async () => ({ llm: { id: "claude-cli", nome: "Claude", detalhe: "" }, relay: null, no_ativo: false }),
    voce: async () => ({ nome: "Felipe" }),
    mudarVoce: async (n: string) => {
      chamadas.push(`nome ${n}`);
      return { nome: n };
    },
    conta: async () => atual,
    contaEmail: async (e: string) => {
      chamadas.push(`email ${e}`);
      atual = { ...atual, entrada: { metodo: "email", pedido: "p1", email: e, reenviar_em_s: 45 } };
      return atual;
    },
    contaCodigo: async (c: string) => {
      chamadas.push(`codigo ${c}`);
      if (c !== "482913") return { erro: "nao_confere", restam: 4 };
      atual = { ...atual, entrada: null, conta: conta({ situacao: "esperando", metodo: "email" }) };
      return atual;
    },
    contaCancelar: async () => {
      atual = { ...atual, entrada: null };
      return atual;
    },
    contaSair: async () => {
      chamadas.push("sair");
      atual = { ...atual, conta: null };
      return atual;
    },
    pedidos: async () => lista,
    responderPedido: async (id: string, acao: string, mensagem: string) => {
      chamadas.push(`${acao} ${id} ${mensagem}`.trim());
      if (lista && acao === "aprovar") {
        const x = lista.esperando.find((y) => y.id === id);
        if (x)
          lista = {
            ...lista,
            esperando: lista.esperando.filter((y) => y.id !== id),
            com_acesso: [...lista.com_acesso, { ...x, situacao: "aprovada" }],
          };
      }
      return lista;
    },
  };
  return { p: p as unknown as PonteApp, chamadas };
}

function abrir(p: PonteApp, rota: string) {
  (globalThis as { aliceApp?: PonteApp }).aliceApp = p;
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/#${rota}`);
  const api = new ApiAlice(
    transporteLocal("", async (url: string) => {
      const c = new URL(url, "http://127.0.0.1:8766").pathname;
      if (c === "/api/conversas") return json([]);
      return json({ detail: "não existe" }, 404);
    }),
  );
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

describe("conta deste PC", () => {
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    };
  });
  afterEach(() => {
    cleanup();
    delete (globalThis as { aliceApp?: PonteApp }).aliceApp;
  });

  it("escreve quando foi, e os avisos do código como no desenho", () => {
    const base = new Date(2026, 11, 21, 15, 0);
    expect(quando(new Date(2026, 11, 21, 12, 31).getTime() / 1000, base)).toBe("hoje às 12:31");
    expect(quando(new Date(2026, 11, 20, 21, 10).getTime() / 1000, base)).toBe("ontem às 21:10");
    expect(quando(new Date(2026, 11, 18, 9, 5).getTime() / 1000, base)).toBe("em 18/12 às 09:05");
    expect(textoDoErro({ erro: "nao_confere" }, true)).toBe(
      "Esse código não confere. Use o do e-mail mais novo: cada pedido novo troca o código.",
    );
    expect(textoDoErro({ erro: "travado", travado_ate: agora() + 300 }, true)).toBe(
      "Foram 5 tentativas erradas. Espere 5 minutos para tentar de novo.",
    );
    expect(textoDoErro({ erro: "envio" }, false)).toBe("Não consegui mandar o e-mail agora. Tente de novo.");
  });

  it("sem conta: entra por e-mail, o código errado avisa e o certo vira o pedido de acesso", async () => {
    const { p, chamadas } = ponte(dados());
    abrir(p, "/computador/ajustes/conta");
    expect(
      await screen.findByText("A Alice funciona só neste PC. Entre para falar com ela pelo celular."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continuar com um e-mail" }));
    const campo = await screen.findByLabelText("E-mail");
    const mandar = screen.getByRole("button", { name: "Mandar código" }) as HTMLButtonElement;
    expect(mandar.disabled).toBe(true);
    fireEvent.change(campo, { target: { value: "felipe@exemplo.com" } });
    fireEvent.click(mandar);
    expect(await screen.findByText(/Mandei um código de 6 números para/)).toBeTruthy();
    expect(await screen.findByText(/Mandar de novo em 0:\d\d/)).toBeTruthy();
    // colar os 6 números de uma vez preenche as caixas e já entra
    fireEvent.change(screen.getByLabelText("Número 1 do código"), { target: { value: "111111" } });
    expect(await screen.findByText(/Esse código não confere/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Número 1 do código"), { target: { value: "482913" } });
    expect(await screen.findByText("Esperando aprovação")).toBeTruthy();
    expect(screen.getByText(/Pedido feito hoje às .*Eu te aviso quando sair\./)).toBeTruthy();
    expect(chamadas).toEqual(["email felipe@exemplo.com", "codigo 111111", "codigo 482913"]);
  });

  it("aprovada: mostra o PC e o servidor, e sair pede confirmação", async () => {
    const { p, chamadas } = ponte(
      dados({ conta: conta(), no: { registrado: true, nome: "acerola", ligado: true, erro: "" } }),
    );
    abrir(p, "/computador/ajustes/conta");
    expect(await screen.findByText("Este PC: acerola · servidor alice.exemplo.com")).toBeTruthy();
    expect(screen.getByText("felipe@exemplo.com · entrou com o Google")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /Pedidos de acesso/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sair da conta" }));
    expect(await screen.findByText("O celular para de achar este PC. Conversas e memória ficam aqui.")).toBeTruthy();
    const botoes = screen.getAllByRole("button", { name: "Sair da conta" });
    fireEvent.click(botoes[botoes.length - 1]);
    await waitFor(() => expect(chamadas).toContain("sair"));
  });

  it("não aprovada: mostra a resposta com a mensagem", async () => {
    const { p } = ponte(dados({ conta: conta({ situacao: "recusada", mensagem: "O teste está fechado." }) }));
    abrir(p, "/computador/ajustes/conta");
    expect(await screen.findByText("Não aprovada")).toBeTruthy();
    expect(screen.getByText(/: "O teste está fechado\."$/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar com outra conta" })).toBeTruthy();
  });

  it("quem cuida do servidor vê a aba dos pedidos e aprova com um toque", async () => {
    const pedido = {
      ...conta({ id: "conta_m", nome: "Maria Souza", email: "maria@exemplo.com", situacao: "esperando" }),
      maquina: "notebook-maria",
      sistema: "Windows",
      pcs: 0,
      celulares: 0,
      visto_em: null,
      voce: false,
    };
    const eu = {
      ...conta({ admin: true }),
      maquina: "acerola",
      sistema: "Linux",
      pcs: 2,
      celulares: 1,
      visto_em: agora(),
      voce: true,
    };
    const { p, chamadas } = ponte(dados({ conta: conta({ admin: true }) }), {
      servidor: "alice.exemplo.com",
      esperando: [pedido],
      com_acesso: [eu],
      nao_aprovados: [],
    });
    abrir(p, "/computador/ajustes/pedidos");
    expect(await screen.findByText("Maria Souza")).toBeTruthy();
    expect(screen.getByText(/PC notebook-maria, Windows · pediu hoje às/)).toBeTruthy();
    expect(screen.getByText("Felipe (você)")).toBeTruthy();
    expect(screen.getByText("2 PCs e 1 celular · usou agora")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Aprovar" }));
    expect(await screen.findByText("Nenhum pedido esperando")).toBeTruthy();
    expect(chamadas).toContain("aprovar conta_m");
  });

  it("modo avançado: importa o cliente OAuth próprio e avisa quando o arquivo não serve", async () => {
    const { p } = ponte(dados());
    let respostas: unknown[] = [{ erro: "arquivo" }, { proprio: true, desde: "2026-12-21T12:00:00Z" }];
    Object.assign(p, {
      config: async () => ({ texto: "", arquivo: "/home/ana/.alice/config.toml" }),
      conferirConfig: async () => ({ erros: [] }),
      clienteOauth: async () => ({ proprio: false, desde: null }),
      importarClienteOauth: async () => {
        const [r, ...resto] = respostas;
        respostas = resto;
        return r;
      },
      voltarClienteOauth: async () => ({ proprio: false, desde: null }),
    });
    abrir(p, "/computador/ajustes/avancado");
    fireEvent.click(await screen.findByRole("button", { name: "Importar arquivo" }));
    expect(await screen.findByText(/Esse arquivo não é o de um cliente OAuth do Google/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Importar arquivo" }));
    expect(await screen.findByText(/Usando o seu projeto do Google Cloud desde 21\/12/)).toBeTruthy();
    expect(screen.queryByText(/Esse arquivo não é/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Voltar para o da Alice" }));
    expect(await screen.findByRole("button", { name: "Importar arquivo" })).toBeTruthy();
  });

  it("modo avançado: reconstruir o grafo com a confirmação, o andamento e o limite do mês", async () => {
    const { p } = ponte(dados());
    const vazio = {
      pode: true,
      fase: null,
      motivo: null,
      feitas: null,
      total: null,
      gasto_usd: null,
      inicio: null,
      fim: null,
      mes: null,
      limite_mes: null,
      limite_dia: null,
    };
    let rec: Record<string, unknown> = vazio;
    const acoes: string[] = [];
    Object.assign(p, {
      config: async () => ({ texto: "", arquivo: "/home/ana/.alice/config.toml" }),
      conferirConfig: async () => ({ erros: [] }),
      reconstrucao: async () => rec,
      estimativaGrafo: async () => ({
        lembrancas: 3900,
        usd: 0.21,
        minutos: 20,
        provedor: "gemini",
        modelo: "x",
        gasto_mes_usd: 4.85,
        limite_mes_usd: 5,
        mes: 12,
      }),
      reconstruir: async (a: string) => {
        acoes.push(a);
        rec = { ...vazio, fase: "andando", feitas: 1240, total: 3900, gasto_usd: 0.07 };
        return rec;
      },
    });
    abrir(p, "/computador/ajustes/avancado");
    expect(await screen.findByText(/Custo estimado agora: US\$ 0,21/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reconstruir" }));
    expect(await screen.findByText("US$ 0,21, com o Gemini")).toBeTruthy();
    expect(screen.getByText("uns 20 minutos")).toBeTruthy();
    expect(screen.getByText(/Sobram US\$ 0,15 do limite de dezembro/)).toBeTruthy();
    expect(screen.getByText(/continua em 1º de janeiro/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Apagar e reconstruir" }));
    expect(
      await screen.findByText(/Reconstruindo: 1\.240 de 3\.900 lembranças\. Gasto até agora: US\$ 0,07\./),
    ).toBeTruthy();
    expect(acoes).toEqual(["comecar"]);
    cleanup();
    rec = { ...vazio, fase: "parou", motivo: "limite_mes", feitas: 1240, total: 3900, mes: 12, limite_mes: 5 };
    abrir(p, "/computador/ajustes/avancado");
    expect(
      await screen.findByText(
        "Parou em 1.240 de 3.900, no limite de US$ 5,00 de dezembro. Continua sozinha em 1º de janeiro, ou antes, se você subir o limite por mês em Memória.",
      ),
    ).toBeTruthy();
  });
});
