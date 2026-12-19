/**
 * Paridade: o PC novo (React, dentro do Expo) tem que gerar o MESMO DOM que o frontend aprovado na
 * etapa 2, em cada tela e depois de cada ação. Com o mesmo CSS, mesmo DOM = mesma tela.
 * A comparação em pixels, no navegador de verdade, fica em medicao/ e roda no GitHub Actions.
 */
import { createRoot, type Root } from "react-dom/client";
import { ApiAlice, transporteLocal } from "../../src/nucleo";
import { AppPC } from "../../src/pc/App";
import { abrirAntigo, assentar, canonico, HTML_CORPO } from "../ambiente";
import { AGORA, servidorFalso } from "../servidorFalso";

type Doc = { document: Document; window: Window & typeof globalThis };
type Cenario = (d: Doc) => Promise<void> | void;

let raiz: Root | null = null;

async function abrirNovo(hash: string): Promise<Doc> {
  document.body.innerHTML = HTML_CORPO;
  history.replaceState(null, "", `/${hash}`);
  const api = new ApiAlice(transporteLocal("", servidorFalso()));
  raiz = createRoot(document.getElementById("app") as HTMLElement);
  raiz.render(<AppPC api={api} />);
  await assentar();
  return { document, window };
}

// Sem act(): o React agenda e desenha como no navegador; os testes esperam com assentar().
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AGORA) });
});
afterEach(() => {
  raiz?.unmount();
  raiz = null;
  vi.useRealTimers();
});

async function comparar(hash: string, cenario?: Cenario) {
  const antigo = abrirAntigo(hash);
  await assentar();
  if (cenario) {
    await cenario(antigo);
    await assentar();
  }
  const esperado = canonico(antigo.document.body) + foco(antigo.document);
  antigo.fechar();

  const novo = await abrirNovo(hash);
  if (cenario) {
    await cenario(novo);
    await assentar();
  }
  expect(canonico(novo.document.body) + foco(novo.document)).toBe(esperado);
}

/** Onde está o foco (o teclado do Felipe cai no mesmo lugar nas duas versões). */
function foco(d: Document): string {
  const el = d.activeElement;
  if (!el || el === d.body) return "\nfoco: body";
  return `\nfoco: ${el.tagName.toLowerCase()}#${el.id}.${el.className} "${el.textContent?.slice(0, 30)}"`;
}

// ---------- ações, só com DOM, iguais para os dois lados ----------
const $ = (d: Doc, sel: string) => {
  const el = d.document.querySelector(sel);
  if (!el) throw new Error(`não achei ${sel}`);
  return el as HTMLElement;
};
const botao = (d: Doc, texto: string) => {
  const b = Array.from(d.document.querySelectorAll("button")).find((x) => x.textContent === texto);
  if (!b) throw new Error(`não achei o botão ${texto}`);
  return b;
};
function escrever(d: Doc, texto: string) {
  const ta = $(d, "#msg") as HTMLTextAreaElement;
  ta.value = texto;
  ta.dispatchEvent(new d.window.Event("input", { bubbles: true }));
}
const enviar = async (d: Doc, texto: string) => {
  escrever(d, texto);
  ($(d, "form.compositor") as HTMLFormElement).requestSubmit();
  await assentar(12);
};
const navegar = async (d: Doc, hash: string) => {
  d.window.location.hash = hash;
  await assentar();
};

describe("PC novo gera o mesmo DOM que o aprovado", () => {
  it("primeiro uso: conversa nova, com a lista carregada", () => comparar("#/"));
  it("conversa com lembranças marcadas e notas", () => comparar("#/c/c-hoje"));
  it("conversa de ontem", () => comparar("#/c/c-ontem"));
  it("conversa que não existe volta para o início", () => comparar("#/c/nao-existe"));
  it("cofre com segredos e usos", () => comparar("#/cofre"));

  it("abre a nota (Ver o que você disse)", () =>
    comparar("#/c/c-hoje", (d) => {
      botao(d, "Ver o que você disse").click();
    }));

  it("abre e fecha a nota", () =>
    comparar("#/c/c-hoje", async (d) => {
      botao(d, "Ver o que você disse").click();
      await assentar(1);
      botao(d, "Fechar").click();
    }));

  it("diálogo de esquecer aberto", () =>
    comparar("#/c/c-hoje", async (d) => {
      botao(d, "Ver o que você disse").click();
      await assentar(1);
      botao(d, "Esquecer isto").click();
    }));

  it("esquecer some com a nota em todas as mensagens", () =>
    comparar("#/c/c-hoje", async (d) => {
      botao(d, "Ver o que você disse").click();
      await assentar(1);
      botao(d, "Esquecer isto").click();
      await assentar(2);
      botao(d, "Esquecer").click();
    }));

  it("manter fecha o diálogo sem esquecer", () =>
    comparar("#/c/c-hoje", async (d) => {
      botao(d, "Ver o que você disse").click();
      await assentar(1);
      botao(d, "Esquecer isto").click();
      await assentar(2);
      botao(d, "Manter").click();
    }));

  it("sugestão vai para a caixa de escrever", () =>
    comparar("#/", (d) => {
      botao(d, "Minha irmã Marina faz aniversário em 14 de março.").click();
    }));

  it("primeira mensagem: cria a conversa, responde com marca e notas", () =>
    comparar("#/", (d) => enviar(d, "Quando é a vacina do Thor?")));

  it("mensagem numa conversa que já existe", () => comparar("#/c/c-ontem", (d) => enviar(d, "E a do Thor?")));

  it("erro sem texto: bloco de erro com Tentar de novo", () => comparar("#/", (d) => enviar(d, "isto FALHA")));

  it("erro de limite depois de começar a responder", () => comparar("#/", (d) => enviar(d, "bate o LIMITE")));

  it("tentar de novo depois do erro", () =>
    comparar("#/", async (d) => {
      await enviar(d, "isto FALHA");
      botao(d, "Tentar de novo").click();
      await assentar(12);
    }));

  it("Enter envia e Shift+Enter não", () =>
    comparar("#/", async (d) => {
      escrever(d, "linha um");
      $(d, "#msg").dispatchEvent(
        new d.window.KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true }),
      );
      await assentar();
      $(d, "#msg").dispatchEvent(new d.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await assentar(12);
    }));

  it("mensagem vazia não envia", () => comparar("#/", (d) => enviar(d, "   ")));

  it("navega de uma conversa para o cofre e volta", () =>
    comparar("#/c/c-hoje", async (d) => {
      await navegar(d, "#/cofre");
      await navegar(d, "#/c/c-ontem");
    }));

  it("cofre: guardar um segredo novo", () =>
    comparar("#/cofre", async (d) => {
      ($(d, "#nome") as HTMLInputElement).value = "anthropic";
      ($(d, "#desc") as HTMLInputElement).value = "Chave da API";
      ($(d, "#valor") as HTMLInputElement).value = "sk-123";
      ($(d, "form.form-segredo") as HTMLFormElement).requestSubmit();
      await assentar();
    }));

  it("cofre: nome repetido mostra o erro e limpa o valor", () =>
    comparar("#/cofre", async (d) => {
      ($(d, "#nome") as HTMLInputElement).value = "openai";
      ($(d, "#valor") as HTMLInputElement).value = "sk-123";
      ($(d, "form.form-segredo") as HTMLFormElement).requestSubmit();
      await assentar();
    }));

  it("cofre: diálogo de trocar valor", () =>
    comparar("#/cofre", (d) => {
      botao(d, "Trocar valor").click();
    }));

  it("cofre: trocar valor sem digitar não fecha", () =>
    comparar("#/cofre", async (d) => {
      botao(d, "Trocar valor").click();
      await assentar(2);
      const sim = Array.from(d.document.querySelectorAll("dialog button")).find(
        (b) => b.textContent === "Trocar valor",
      );
      (sim as HTMLButtonElement).click();
    }));

  it("cofre: trocar valor", () =>
    comparar("#/cofre", async (d) => {
      botao(d, "Trocar valor").click();
      await assentar(2);
      ($(d, "#dlg-campo") as HTMLInputElement).value = "novo";
      const sim = Array.from(d.document.querySelectorAll("dialog button")).find(
        (b) => b.textContent === "Trocar valor",
      );
      (sim as HTMLButtonElement).click();
    }));

  it("cofre: apagar um segredo", () =>
    comparar("#/cofre", async (d) => {
      botao(d, "Apagar").click();
      await assentar(2);
      const sim = Array.from(d.document.querySelectorAll("dialog button")).find((b) => b.textContent === "Apagar");
      (sim as HTMLButtonElement).click();
    }));
});
