/**
 * Ajustes > Memória (canvas "Alice: peças instaláveis"): grafo, chave no cofre, limites, busca nos três jeitos e a
 * janela da Voyage. A ponte do app é falsa; a alice-api responde o gasto do grafo e a cobertura da busca.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import type { EstadoAlice, Memoria, PonteApp } from "../../src/pc/appPc";
import { lerDolares } from "../../src/pc/TelaMemoria";
import { HTML_CORPO } from "../ambiente";

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

const PECA = {
  id: "grafo",
  instalada: true,
  ligada: true,
  disco_bytes: 180e6,
  download_bytes: 0,
  trabalhando: null,
  progresso: null,
  erro: "",
};

function memoria(extra: { grafo?: Partial<Memoria["grafo"]>; busca?: Partial<Memoria["busca"]> } = {}): Memoria {
  return {
    grafo: {
      ligado: true,
      provedor: "gemini",
      limite_mes: 5,
      limite_dia: 1,
      chave: true,
      provedores: [
        { id: "gemini", nome: "Gemini", modelo: "gemini-3.8-flash" },
        { id: "deepseek", nome: "DeepSeek", modelo: "deepseek-flash" },
        { id: "openai", nome: "OpenAI", modelo: "gpt-6-luna" },
      ],
      peca: PECA,
      ...extra.grafo,
    },
    busca: {
      jeito: "pc",
      modelo: null,
      rerank: null,
      desde: null,
      voyage_chave: false,
      peca: { ...PECA, id: "busca" },
      medicao: {
        quando: "2026-12-19T12:00:00Z",
        teste: { busca_s: 0.4 },
        recomendacao: { pc: "recomendado", onde: "placa", marcado: "pc", motivo: "roda na placa de vídeo" },
        perfil: { aceleracao: "nvidia", placa: "RTX", memoria_placa_gb: 16 },
      },
      medindo: false,
      medir_erro: "",
      ...extra.busca,
    },
  };
}

const LIGADA: EstadoAlice = {
  alice: { estado: "desligada", desde: null, como: "", problema: false, versao: "0.9.2", api: "" },
  partes: [],
};

function ponte(m: Memoria, chaveResultado: "ok" | "recusou" = "ok") {
  const chamadas: string[] = [];
  let atual = m;
  const p = {
    info: async () => ({}),
    estado: async () => LIGADA,
    aoMudar: () => () => {},
    sobre: async () => ({ llm: { id: "claude-cli", nome: "Claude", detalhe: "" }, relay: null, no_ativo: false }),
    pecas: async () => ({ pecas: [], catalogo_erro: "" }),
    memoria: async () => atual,
    memoriaGrafo: async (x: Record<string, unknown>) => {
      chamadas.push(`grafo ${JSON.stringify(x)}`);
      atual = { ...atual, grafo: { ...atual.grafo, ...x } };
      return atual;
    },
    memoriaBusca: async (j: string, mod?: string, ac?: boolean) => {
      chamadas.push(`busca ${j} ${mod ?? ""} ${ac ? "aceito" : ""}`.trim());
      return atual;
    },
    memoriaChave: async (q: string, _v: string, g: boolean) => {
      chamadas.push(`chave ${q} ${g ? "guardar" : "testar"}`);
      return { resultado: chaveResultado, guardada: g && chaveResultado === "ok" };
    },
    memoriaMedir: async () => {
      chamadas.push("medir");
      return atual;
    },
    instalarPeca: async (id: string) => {
      chamadas.push(`instalar ${id}`);
      return atual;
    },
  };
  return { p: p as unknown as PonteApp, chamadas };
}

function abrir(p: PonteApp, gasto: Record<string, unknown> = {}) {
  (globalThis as { aliceApp?: PonteApp }).aliceApp = p;
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", "/#/computador/ajustes/memoria");
  const api = new ApiAlice(
    transporteLocal("", async (url: string) => {
      const c = new URL(url, "http://127.0.0.1:8766").pathname;
      if (c === "/api/conversas") return json([]);
      if (c === "/api/grafo/gasto")
        return json({ mes_usd: 0.18, dia_usd: 0.02, limite_mes_usd: 5, limite_dia_usd: 1, mes: 12, ...gasto });
      if (c === "/api/busca/cobertura") return json({ jeito: "pc", episodios: 10, com_vetor: 10, modelo: "m" });
      return json({ detail: "não existe" }, 404);
    }),
  );
  return render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
}

describe("Ajustes > Memória", () => {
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

  it("lê dólares como a tela escreve", () => {
    expect(lerDolares("5,00")).toBe(5);
    expect(lerDolares("US$ 2,5")).toBe(2.5);
    expect(lerDolares("abc")).toBeNull();
    expect(lerDolares("0")).toBeNull();
  });

  it("grafo ligado: peça, quem monta, chave guardada, limites e gasto do mês", async () => {
    const { p } = ponte(memoria());
    abrir(p);
    expect(await screen.findByText("Memória em grafo")).toBeInTheDocument();
    expect(screen.getByText(/ocupam 180 MB no disco/)).toBeInTheDocument();
    expect(screen.getByText(/Guardada no cofre/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Trocar" })).toBeInTheDocument();
    expect(await screen.findByText(/Gasto em dezembro/)).toBeInTheDocument();
    expect(screen.getByText(/Medido em 19\/12: uma busca leva meio segundo/)).toBeInTheDocument();
  });

  it("desligar o grafo grava e deixa só a chave", async () => {
    const { p, chamadas } = ponte(memoria());
    abrir(p);
    fireEvent.click(await screen.findByRole("switch", { name: "Ligada" }));
    await waitFor(() => expect(chamadas).toContain('grafo {"ligado":false}'));
    expect(await screen.findByText(/Desligado, nada vai para o grafo/)).toBeInTheDocument();
    expect(screen.queryByText("Banco do grafo")).not.toBeInTheDocument();
  });

  it("limite inválido não salva e diz por quê; válido salva", async () => {
    const { p, chamadas } = ponte(memoria());
    abrir(p);
    const dia = await screen.findByLabelText("Limite por dia (US$)");
    // o campo aparece um instante antes do limite guardado: mexer nesse meio perderia o que foi digitado
    await waitFor(() => expect(dia).not.toHaveValue(""));
    fireEvent.change(dia, { target: { value: "um real" } });
    fireEvent.blur(dia);
    expect(await screen.findByRole("alert")).toHaveTextContent(/precisa ser um valor em dólares, como 1,00/);
    fireEvent.change(dia, { target: { value: "2,50" } });
    fireEvent.blur(dia);
    await waitFor(() => expect(chamadas).toContain('grafo {"limite_dia":2.5}'));
  });

  it("sem chave e sem a peça: Instalar a peça e Colocar a chave, com a janela que testa", async () => {
    const { p, chamadas } = ponte(
      memoria({ grafo: { chave: false, peca: { ...PECA, instalada: false, download_bytes: 120e6 } } }),
      "recusou",
    );
    abrir(p);
    fireEvent.click(await screen.findByRole("button", { name: "Instalar a peça" }));
    await waitFor(() => expect(chamadas).toContain("instalar grafo"));
    expect(screen.getByText(/Baixa cerca de 120 MB/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Colocar a chave" }));
    fireEvent.change(screen.getByLabelText("Chave nova"), { target: { value: "AIza-ruim" } });
    fireEvent.click(screen.getByRole("button", { name: "Testar" }));
    expect(await screen.findByText(/O Google recusou essa chave/)).toBeInTheDocument();
    expect(chamadas).toContain("chave gemini testar");
  });

  it("limite do mês atingido: diz quando parou e quando volta", async () => {
    const { p } = ponte(memoria());
    abrir(p, { mes_usd: 5, parou_em: "2026-12-20T17:10:00Z", parou_por: "mes" });
    expect(await screen.findByText(/O grafo parou de receber conversas em 20\/12/)).toBeInTheDocument();
    expect(screen.getByText(/Volta sozinho em 1º de janeiro/)).toBeInTheDocument();
  });

  it("busca: Voyage pede aceite e chave; palavras grava na hora; não recomendado mostra o motivo", async () => {
    const { p, chamadas } = ponte(
      memoria({
        busca: {
          medicao: {
            quando: "2026-12-20T12:00:00Z",
            teste: { busca_s: 5.2 },
            recomendacao: { pc: "nao_recomendado", onde: "processador", marcado: "voyage", motivo: "x" },
            perfil: { aceleracao: "nenhuma", placa: "", memoria_placa_gb: 0 },
          },
        },
      }),
    );
    abrir(p);
    expect(await screen.findByText("Não recomendado para este computador")).toBeInTheDocument();
    expect(screen.getByText(/uma busca levou 5,2 s neste processador/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Na nuvem, com a Voyage"));
    const usar = await screen.findByRole("button", { name: "Usar a Voyage" });
    expect(usar).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Chave da Voyage"), { target: { value: "pa-boa" } });
    const aceite = screen.getByLabelText(/Entendo que o texto das lembranças/) as HTMLInputElement;
    fireEvent.click(aceite);
    expect(aceite.checked).toBe(true);
    expect(usar).not.toBeDisabled();
    fireEvent.click(usar);
    await waitFor(() => expect(chamadas).toContain("busca voyage lite aceito"));
    expect(chamadas).toContain("chave voyage guardar");
    fireEvent.click(screen.getByLabelText("Só por palavras, por enquanto"));
    await waitFor(() => expect(chamadas).toContain("busca palavras"));
  });

  it("busca: neste PC escolhida, mas a peça não chegou: mostra palavras e dá para escolher de novo", async () => {
    const semPeca = { ...PECA, id: "busca", instalada: false, ligada: false, download_bytes: 3500e6 };
    const { p, chamadas } = ponte(memoria({ busca: { jeito: "pc", peca: semPeca } }));
    abrir(p);
    expect(await screen.findByLabelText("Só por palavras, por enquanto")).toBeChecked();
    fireEvent.click(screen.getByLabelText("Neste PC"));
    await waitFor(() => expect(chamadas).toContain("instalar busca"));
  });

  it("busca: neste PC escolhida na instalação e ainda baixando", async () => {
    const chegando = {
      ...PECA,
      id: "busca",
      instalada: false,
      ligada: false,
      trabalhando: "instalar" as const,
      progresso: { baixado: 1000e6, total: 3500e6 },
    };
    abrir(ponte(memoria({ busca: { jeito: "pc", peca: chegando } })).p);
    expect(await screen.findByLabelText("Neste PC")).toBeChecked();
    expect(screen.getByText("Baixando a peça de busca: 1000 de 3500 MB.")).toBeInTheDocument();
  });

  it("banco do grafo que já existe: testar, usar e voltar para a peça", async () => {
    const { p } = ponte(memoria());
    const chamadas: string[] = [];
    let resposta: Record<string, unknown> = { resultado: "recusou" };
    let banco: Memoria["grafo"]["banco"] = null;
    Object.assign(p, {
      memoria: async () => memoria({ grafo: { banco } }),
      testarBanco: async (x: Record<string, unknown>) => {
        chamadas.push(`testar ${x.endereco} ${x.senha} ${x.docker}`);
        return resposta;
      },
      usarBanco: async (x: Record<string, unknown>) => {
        chamadas.push(`usar ${x.abrir_docker}`);
        banco = { endereco: String(x.endereco), usuario: "neo4j", docker: true, abrir_docker: true, desde: "" };
        return memoria({ grafo: { banco } });
      },
      estimativaGrafo: async () => ({
        lembrancas: 3900,
        usd: 0.21,
        minutos: 20,
        provedor: "gemini",
        modelo: "x",
        gasto_mes_usd: 0,
        limite_mes_usd: 5,
        mes: 12,
      }),
      voltarParaPecaDoGrafo: async () => {
        chamadas.push("voltar");
        banco = null;
        return memoria();
      },
      abrirDocker: async () => chamadas.push("docker"),
    });
    abrir(p);
    fireEvent.click(await screen.findByRole("button", { name: "Usar um que já existe" }));
    const usar = await screen.findByRole("button", { name: "Usar este banco" });
    expect((usar as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "s3" } });
    fireEvent.click(screen.getByRole("button", { name: "Testar a conexão" }));
    expect(await screen.findByText("Não conectou: o banco recusou o usuário ou a senha.")).toBeTruthy();
    resposta = { resultado: "versao", versao: "4.4" };
    fireEvent.click(screen.getByRole("button", { name: "Testar a conexão" }));
    expect(await screen.findByText(/está na versão 4\.4, e a Alice precisa da 5\.26/)).toBeTruthy();
    resposta = { resultado: "ok", nos: 12480, versao: "5.26" };
    fireEvent.click(screen.getByRole("button", { name: "Testar a conexão" }));
    expect(await screen.findByText("Conectou. O banco tem 12.480 nós e está na versão 5.26.")).toBeTruthy();
    expect((usar as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "outra" } });
    expect((usar as HTMLButtonElement).disabled).toBe(true); // mudou a senha: testar de novo
    fireEvent.click(screen.getByRole("button", { name: "Testar a conexão" }));
    await screen.findByText(/Conectou/);
    fireEvent.click(screen.getByRole("button", { name: "Usar este banco" }));
    expect(
      await screen.findByText(/Um banco que já existia neste PC, em bolt:\/\/127\.0\.0\.1:7687, no Docker Desktop\./),
    ).toBeTruthy();
    expect(chamadas).toContain("usar true");
    fireEvent.click(screen.getByRole("button", { name: "Voltar para a peça da Alice" }));
    expect(await screen.findByText("US$ 0,21, com o Gemini")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Voltar para a peça" }));
    expect(await screen.findByRole("button", { name: "Usar um que já existe" })).toBeTruthy();
    expect(chamadas.at(-1)).toBe("voltar");
  });
});
