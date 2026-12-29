/**
 * O que eu entendi (canvas "Alice: primeira instalação revisada", D2): o cartão na conversa do PC, com a alice-api
 * de mentira.
 */
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ApiAlice, type CartaoEntendi, textoAndamento, textoGuardadas, transporteLocal } from "../../src/nucleo";
import { OQueEuEntendi } from "../../src/pc/OQueEuEntendi";

configure({ asyncUtilTimeout: 4000 });

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });

const base: CartaoEntendi = {
  id: "l1",
  conversa_id: "c1",
  depois_de: 1,
  tipo: "ligados",
  fase: "pronta",
  andamento: null,
  itens: [
    {
      id: "a",
      texto: "Você mora com a Ana.",
      origem: "Da conversa com a Ana no WhatsApp",
      marcado: true,
      sensivel: false,
    },
    {
      id: "b",
      texto: "Você tem dentista na quinta, 24/12, às 15h.",
      origem: "Da sua Agenda",
      marcado: true,
      sensivel: false,
    },
    {
      id: "c",
      texto: "Você toma remédio para pressão.",
      origem: "Da conversa com a Ana no WhatsApp",
      marcado: false,
      sensivel: true,
    },
  ],
  guardadas: 0,
  corrigidas: 0,
  aviso: false,
};

function Casca(p: {
  api: ApiAlice;
  inicial: CartaoEntendi;
  aoMudar: (c: CartaoEntendi) => void;
  aoTrazer: () => void;
}) {
  const [c, setC] = useState(p.inicial);
  return (
    <OQueEuEntendi
      api={p.api}
      cartao={c}
      aoMudar={(novo) => {
        p.aoMudar(novo);
        setC(novo);
      }}
      aoTrazer={p.aoTrazer}
      anunciar={() => {}}
    />
  );
}

function abrir(cartao: CartaoEntendi) {
  const pedidos: { caminho: string; corpo: unknown }[] = [];
  let atual = cartao;
  const api = new ApiAlice(
    transporteLocal("", async (url: string, init: RequestInit = {}) => {
      const caminho = new URL(url, "http://127.0.0.1:8766").pathname;
      const corpo = init.body ? JSON.parse(String(init.body)) : null;
      pedidos.push({ caminho, corpo });
      if (caminho.endsWith("/guardar")) return json({ ...atual, fase: "guardada", guardadas: 2, corrigidas: 1 });
      if (caminho.endsWith("/arquivo")) return json({ ...atual, fase: "lendo", andamento: null, tipo: "arquivo" });
      if (caminho.endsWith("/adiar")) return json({ ...atual, fase: "adiada" });
      return json({ detail: "não existe" }, 404);
    }),
  );
  const trazidos: number[] = [];
  render(
    <Casca
      api={api}
      inicial={cartao}
      aoMudar={(c) => {
        atual = c;
      }}
      aoTrazer={() => trazidos.push(1)}
    />,
  );
  return { pedidos, trazidos };
}

describe("o que eu entendi", () => {
  afterEach(() => {
    cleanup();
    delete (globalThis as { aliceApp?: unknown }).aliceApp;
  });

  it("guarda só o marcado, com a correção, e vira a linha do que guardou", async () => {
    const { pedidos, trazidos } = abrir(base);
    expect(screen.getByText("3 para conferir")).toBeTruthy();
    // saúde vem desmarcada: o botão conta os marcados
    expect(screen.getByRole("button", { name: "Guardar os 2" })).toBeTruthy();
    expect((screen.getByLabelText("Guardar: Você toma remédio para pressão.") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getAllByRole("button", { name: "Corrigir" })[1]);
    const caixa = screen.getByLabelText("Correção") as HTMLTextAreaElement;
    expect(caixa.value).toBe("Você tem dentista na quinta, 24/12, às 15h.");
    expect(screen.getByText("Da sua Agenda")).toBeTruthy(); // a fonte continua embaixo
    fireEvent.change(caixa, { target: { value: "Você tem dentista na quinta, 24/12, às 16h." } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar a correção" }));
    expect(screen.getByText("Você tem dentista na quinta, 24/12, às 16h.")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Guardar: Você mora com a Ana."));
    expect(screen.getByRole("button", { name: "Guardar 1" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Guardar: Você mora com a Ana."));
    fireEvent.click(screen.getByRole("button", { name: "Trazer o que outro assistente sabe" }));
    expect(trazidos).toEqual([1]);
    fireEvent.click(screen.getByRole("button", { name: "Guardar os 2" }));
    expect(await screen.findByText("Guardei 2 lembranças, uma delas com a sua correção.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Ver/ }).getAttribute("href")).toBe("#/sabe?de=entendi");
    expect(pedidos.at(-1)).toEqual({
      caminho: "/api/entendi/l1/guardar",
      corpo: { itens: [{ id: "a" }, { id: "b", texto: "Você tem dentista na quinta, 24/12, às 16h." }] },
    });
  });

  it("Agora não deixa o cartão fechado para conferir depois", async () => {
    abrir(base);
    fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
    expect(await screen.findByRole("button", { name: "Conferir agora" })).toBeTruthy();
    expect(
      screen.getByText("Sem pressa. Separei 3 coisas que entendi sobre você e só guardo depois que você conferir."),
    ).toBeTruthy();
  });

  it("lendo, nada ligado e o arquivo de outro assistente", async () => {
    abrir({
      ...base,
      fase: "lendo",
      itens: [],
      andamento: { nome: "a conversa com a Ana", numero: 2, total: 3, unidade: "conversas", depois: "a Agenda" },
    });
    expect(screen.getByText("Lendo a conversa com a Ana: 2 de 3 conversas, depois a Agenda")).toBeTruthy();
    expect(screen.getByText("Leva uns minutos. Pode continuar conversando enquanto isso.")).toBeTruthy();
    cleanup();
    abrir({ ...base, fase: "nada", itens: [] });
    expect(screen.getByRole("link", { name: "Ligar o WhatsApp" }).getAttribute("href")).toBe("#/whatsapp");
    expect(screen.getByRole("link", { name: "Conectar a Agenda" }).getAttribute("href")).toBe(
      "#/conectores/google-agenda",
    );
    cleanup();
    (globalThis as { aliceApp?: unknown }).aliceApp = { escolherExportacao: async () => "/home/ana/chatgpt.zip" };
    const { pedidos } = abrir({ ...base, tipo: "arquivo", fase: "escolher", itens: [], depois_de: null });
    expect(screen.getByText(/O arquivo fica neste PC/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Escolher o arquivo" }));
    await waitFor(() => expect(pedidos.at(-1)?.corpo).toEqual({ caminho: "/home/ana/chatgpt.zip" }));
    expect(await screen.findByText("Arquivos grandes levam uns 10 minutos. Pode continuar conversando.")).toBeTruthy();
    cleanup();
    abrir({ ...base, tipo: "arquivo", fase: "nao_reconheci", itens: [] });
    expect(screen.getByText(/Não reconheci este arquivo/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Escolher outro arquivo" })).toBeTruthy();
  });

  it("nada novo e não consegui ler", async () => {
    abrir({ ...base, fase: "vazia", itens: [], lidas: "suas conversas do WhatsApp e a Agenda" });
    expect(
      screen.getByText("Li suas conversas do WhatsApp e a Agenda e não encontrei nada novo para guardar."),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Pode me contar as coisas aos poucos, enquanto a gente conversa. Eu guardo o que for importante.",
      ),
    ).toBeTruthy();
    cleanup();
    const { pedidos } = abrir({ ...base, fase: "erro", itens: [] });
    expect(screen.getByRole("heading", { name: "Não consegui terminar de ler" })).toBeTruthy();
    expect(screen.queryByText("O que eu entendi")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(pedidos.at(-1)?.caminho).toBe("/api/entendi/l1/tentar"));
  });

  it("os textos do andamento e da linha final", () => {
    expect(
      textoAndamento({ nome: "chatgpt-export.zip", numero: 180, total: 412, unidade: "conversas", depois: null }),
    ).toBe("Lendo chatgpt-export.zip: 180 de 412 conversas");
    expect(textoAndamento({ nome: "a Agenda", numero: 1, total: 1, unidade: "", depois: null })).toBe("Lendo a Agenda");
    expect(textoGuardadas(4, 1)).toBe("Guardei 4 lembranças, uma delas com a sua correção.");
    expect(textoGuardadas(1, 0)).toBe("Guardei 1 lembrança.");
    expect(textoGuardadas(3, 2)).toBe("Guardei 3 lembranças, 2 delas com a sua correção.");
  });
});

describe("o cartão na conversa", () => {
  afterEach(() => cleanup());

  it("aparece depois da resposta da Alice à mensagem que começou a leitura", async () => {
    const { HTML_CORPO } = await import("../ambiente");
    const { AppPC } = await import("../../src/pc/App");
    document.body.innerHTML = HTML_CORPO;
    history.replaceState(null, "", "/#/c/c1");
    const api = new ApiAlice(
      transporteLocal("", async (url: string) => {
        const u = new URL(url, "http://127.0.0.1:8766");
        if (u.pathname === "/api/conversas")
          return json([{ id: "c1", titulo: "Organizar a casa", criada_em: "", atualizada_em: "" }]);
        if (u.pathname === "/api/conversas/c1/mensagens")
          return json([
            { id: 1, papel: "felipe", texto: "Quero organizar a casa.", episodio_id: null, em: "", trilha: [] },
            { id: 2, papel: "alice", texto: "Combinado.", episodio_id: null, em: "", trilha: [] },
            { id: 3, papel: "felipe", texto: "E o Thor?", episodio_id: null, em: "", trilha: [] },
          ]);
        if (u.pathname === "/api/entendi" && u.searchParams.get("conversa") === "c1") return json([base]);
        if (u.pathname === "/api/primeiros-passos") return json({ nome: "Ana", fechada_em: "x", ja_fechou: true });
        return json({ detail: "não existe" }, 404);
      }),
    );
    render(<AppPC api={api} />, { container: document.getElementById("app") as HTMLElement });
    const cartao = await screen.findByRole("region", { name: "O que eu entendi" });
    const resposta = screen.getByText("Combinado.");
    const depois = screen.getByText("E o Thor?");
    expect(resposta.compareDocumentPosition(cartao) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cartao.compareDocumentPosition(depois) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
