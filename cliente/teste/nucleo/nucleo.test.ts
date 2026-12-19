import {
  classificarErro,
  detalheDoErro,
  grupo,
  LeitorSse,
  pedacos,
  resumir,
  saudacao,
  temMarca,
  transporteLocal,
} from "../../src/nucleo";

describe("LeitorSse", () => {
  it("junta eventos que chegam quebrados no meio", () => {
    const l = new LeitorSse();
    expect(l.alimentar('event: texto\ndata: {"texto":"O')).toEqual([]);
    expect(l.alimentar('i"}\n\nevent: fim\ndata: {}\n\n')).toEqual([{ tipo: "texto", texto: "Oi" }, { tipo: "fim" }]);
  });
  it("lembranças e erro", () => {
    const l = new LeitorSse();
    const ev = l.alimentar(
      'event: lembrancas\ndata: {"itens":[{"episodio_id":"e","texto":"t","ocorreu_em":"x"}]}\n\nevent: erro\ndata: {"mensagem":"caiu"}\n\n',
    );
    expect(ev).toEqual([
      { tipo: "lembrancas", itens: [{ episodio_id: "e", texto: "t", ocorreu_em: "x" }] },
      { tipo: "erro", mensagem: "caiu" },
    ]);
  });
  it("ignora evento desconhecido", () => {
    expect(new LeitorSse().alimentar("event: outro\ndata: {}\n\n")).toEqual([]);
  });
});

describe("marcação da memória", () => {
  it("separa trechos marcados", () => {
    expect(pedacos("A [[Thor]] e o [[Dr. Paulo]].")).toEqual([
      { texto: "A ", marcado: false },
      { texto: "Thor", marcado: true },
      { texto: " e o ", marcado: false },
      { texto: "Dr. Paulo", marcado: true },
      { texto: ".", marcado: false },
    ]);
  });
  it("marca aberta no meio do streaming vale até o fim", () => {
    expect(pedacos("O [[Dr. Pa")).toEqual([
      { texto: "O ", marcado: false },
      { texto: "Dr. Pa", marcado: true },
    ]);
    expect(temMarca("O [[x")).toBe(true);
    expect(temMarca("nada")).toBe(false);
  });
});

describe("formatos", () => {
  const agora = new Date("2026-12-19T14:30:00-03:00");
  it("grupos da lista", () => {
    expect(grupo("2026-12-19T01:00:00-03:00", agora)).toBe("Hoje");
    expect(grupo("2026-12-18T23:59:00-03:00", agora)).toBe("Ontem");
    expect(grupo("2026-12-13T10:00:00-03:00", agora)).toBe("Esta semana");
    expect(grupo("2026-12-12T10:00:00-03:00", agora)).toBe("Mais antigas");
  });
  it("saudação pela hora", () => {
    expect([3, 8, 13, 20].map(saudacao)).toEqual(["Boa noite", "Bom dia", "Boa tarde", "Boa noite"]);
  });
  it("resumir corta com reticências", () => {
    expect(resumir("a  b\nc")).toBe("a b c");
    expect(resumir("x".repeat(150))).toHaveLength(140);
  });
});

describe("erros", () => {
  it("classifica", () => {
    expect(classificarErro("spawn claude ENOENT").tipo).toBe("sem-claude");
    expect(classificarErro("usage limit reached").tipo).toBe("limite");
    expect(classificarErro("")).toEqual({ tipo: "outro", detalhe: null });
  });
  it("detalhe da API", () => {
    expect(detalheDoErro({ detail: "x" })).toBe("x");
    expect(detalheDoErro({ erro: "pedido inválido", detalhes: ["a", "b"] })).toBe("a; b");
    expect(detalheDoErro({ detail: [{ msg: "x" }] })).toBeNull();
  });
});

describe("transporteLocal", () => {
  it("usa a base, manda JSON e trata 204", async () => {
    const chamadas: [string, RequestInit | undefined][] = [];
    const t = transporteLocal("http://pc:8766", async (u, i) => {
      chamadas.push([u, i]);
      return new Response(null, { status: 204 });
    });
    expect(await t.pedir("DELETE", "/api/cofre/x", { a: 1 })).toBeNull();
    expect(chamadas[0][0]).toBe("http://pc:8766/api/cofre/x");
    expect(chamadas[0][1]?.body).toBe('{"a":1}');
  });
  it("erro da API vira Error com o detalhe", async () => {
    const t = transporteLocal("", async () => new Response('{"detail":"não existe"}', { status: 404 }));
    await expect(t.pedir("GET", "/x")).rejects.toThrow("não existe");
  });
  it("fluxo lê o SSE aos pedaços", async () => {
    const enc = new TextEncoder();
    const t = transporteLocal("", async () => {
      const corpo = new ReadableStream({
        start(c) {
          c.enqueue(enc.encode("event: texto\ndata: "));
          c.enqueue(enc.encode('{"texto":"oi"}\n\nevent: fim\ndata: {}\n\n'));
          c.close();
        },
      });
      return new Response(corpo);
    });
    const evs = [];
    for await (const e of t.fluxo("/x", {})) evs.push(e);
    expect(evs).toEqual([{ tipo: "texto", texto: "oi" }, { tipo: "fim" }]);
  });
});
