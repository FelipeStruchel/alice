import { describe, expect, it } from "vitest";
import { arquivoDasTelas, repassarApi } from "../src/main/protocolo";

describe("alice://app", () => {
  it("só serve o que o manifesto lista", () => {
    const lista = new Set(["index.html", "_expo/static/js/a.js"]);
    expect(arquivoDasTelas("/t", lista, "/")).toMatch(/index\.html$/);
    expect(arquivoDasTelas("/t", lista, "/_expo/static/js/a.js")).toBeTruthy();
    expect(arquivoDasTelas("/t", lista, "/../segredo")).toBeNull();
    expect(arquivoDasTelas("/t", lista, "/%2e%2e/x")).toBeNull();
    expect(arquivoDasTelas("/t", lista, "/outro.js")).toBeNull();
  });

  it("repassa /api com a chave, e só /api", async () => {
    const vistos: { url: string; auth: string | null; metodo: string }[] = [];
    const buscar = (async (url: string, init?: RequestInit) => {
      vistos.push({ url, auth: new Headers(init?.headers).get("authorization"), metodo: init?.method ?? "GET" });
      return new Response('{"ok":true}', {
        status: 200,
        headers: { "content-type": "application/json", "set-cookie": "x=1" },
      });
    }) as typeof fetch;
    const r = await repassarApi(new Request("alice://app/api/saude?x=1"), "http://127.0.0.1:8766", "chave", buscar);
    expect(r.status).toBe(200);
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(vistos[0]).toEqual({ url: "http://127.0.0.1:8766/api/saude?x=1", auth: "Bearer chave", metodo: "GET" });
    expect((await repassarApi(new Request("alice://app/entrar"), "http://127.0.0.1:8766", "c", buscar)).status).toBe(
      404,
    );
  });
});

describe("telas que não conferem: a linha O que não bateu (quadro de 20/12)", () => {
  it("dá nome ao motivo", async () => {
    const { oQueNaoBateu } = await import("../src/paginas/frases");
    expect(oQueNaoBateu("um arquivo das telas não bate com o manifesto")).toBe("O arquivo mudou depois de assinado");
    expect(oQueNaoBateu("falta um arquivo das telas")).toBe("Falta um arquivo da lista assinada");
    expect(oQueNaoBateu("há um arquivo nas telas que o manifesto não lista")).toBe(
      "Veio um arquivo que não está na lista assinada",
    );
    expect(oQueNaoBateu("as telas vieram sem a assinatura da Alice")).toBe("Faltou a assinatura");
    expect(oQueNaoBateu("a versão nova não tem a assinatura da Alice")).toBe("A assinatura não é da Alice");
  });
});
