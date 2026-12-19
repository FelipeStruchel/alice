import {
  ATRASO_MAX_MS,
  DEMORA_MS,
  LeitorSse,
  RespostaAoVivo,
  ROTULO_INICIAL,
  ROTULO_MIN_MS,
  rotuloLembrancas,
} from "../../src/nucleo";

const lembranca = { episodio_id: "e", texto: "t", ocorreu_em: "x" };

describe("RespostaAoVivo", () => {
  it("começa pensando e troca pelas etapas reais, cada frase pelo menos um instante", () => {
    const r = new RespostaAoVivo(0);
    expect(r.quadro(0).etapa).toBe(ROTULO_INICIAL);
    expect(r.evento({ tipo: "etapa", rotulo: "Procurando na memória" }, 10)).toBe("Procurando na memória");
    expect(r.quadro(10).etapa).toBe(ROTULO_INICIAL); // "Pensando" ainda não ficou o mínimo
    expect(r.quadro(ROTULO_MIN_MS).etapa).toBe("Procurando na memória");
    r.evento({ tipo: "lembrancas", itens: [lembranca, lembranca] }, ROTULO_MIN_MS + 1);
    r.evento({ tipo: "etapa", rotulo: "Pensando" }, ROTULO_MIN_MS + 2);
    // a mais nova vence quando chega a vez; a do meio não atrasa nada
    expect(r.quadro(2 * ROTULO_MIN_MS + 5).etapa).toBe("Pensando");
  });

  it("o texto tira a linha viva na hora e a trilha guarda só o que fica", () => {
    const r = new RespostaAoVivo(0);
    r.evento({ tipo: "etapa", rotulo: "Relendo o que você contou", depois: null }, 1);
    r.evento({ tipo: "etapa", rotulo: "Olhando sua agenda", depois: "Olhou sua agenda" }, 2);
    r.evento({ tipo: "texto", texto: "Tem, sim." }, 3);
    const q = r.quadro(3);
    expect(q.etapa).toBeNull();
    expect(q.trilha).toEqual(["Olhou sua agenda"]);
  });

  it("suaviza sem ficar mais que o atraso máximo atrás e mostra tudo no fim", () => {
    const r = new RespostaAoVivo(0);
    const longo = "a".repeat(300);
    r.evento({ tipo: "texto", texto: longo }, 0);
    const meio = r.quadro(ATRASO_MAX_MS / 3).texto.length;
    expect(meio).toBeGreaterThan(0);
    expect(meio).toBeLessThan(300);
    expect(r.quadro(ATRASO_MAX_MS / 3 + ATRASO_MAX_MS).texto).toBe(longo);
    r.evento({ tipo: "texto", texto: "fim" }, 200);
    r.evento({ tipo: "fim" }, 200);
    const q = r.quadro(201);
    expect(q.texto).toBe(`${longo}fim`);
    expect(q.terminado).toBe(true);
    expect(r.emMovimento).toBe(false);
  });

  it("sem suavizar (menos movimento), o texto aparece como chega", () => {
    const r = new RespostaAoVivo(0, false);
    r.evento({ tipo: "texto", texto: "pedaço inteiro" }, 0);
    expect(r.quadro(0).texto).toBe("pedaço inteiro");
  });

  it("não corta no meio de [[", () => {
    const r = new RespostaAoVivo(0);
    r.evento({ tipo: "texto", texto: "x[[y]]" }, 0);
    for (let t = 1; t < 200; t += 1) {
      const texto = r.quadro(t).texto;
      expect(/(^|[^[])\[$/.test(texto)).toBe(false); // um colchete sozinho no fim
    }
  });

  it("avisa a demora depois de 15 s sem novidade, só antes do texto", () => {
    const r = new RespostaAoVivo(0);
    r.evento({ tipo: "etapa", rotulo: "Olhando sua agenda" }, 1000);
    expect(r.quadro(1000 + DEMORA_MS - 1).demorando).toBe(false);
    expect(r.quadro(1000 + DEMORA_MS).demorando).toBe(true);
    r.evento({ tipo: "texto", texto: "oi" }, 1000 + DEMORA_MS + 1);
    expect(r.quadro(1000 + 2 * DEMORA_MS + 2).demorando).toBe(false);
  });

  it("parada termina e guarda o que chegou", () => {
    const r = new RespostaAoVivo(0);
    r.evento({ tipo: "texto", texto: "metade" }, 1);
    r.evento({ tipo: "parada" }, 2);
    expect(r.quadro(2)).toMatchObject({ texto: "metade", etapa: null, terminado: true });
  });

  it("uma lembrança no singular", () => {
    expect(rotuloLembrancas(1)).toBe("Achei 1 lembrança");
    expect(rotuloLembrancas(3)).toBe("Achei 3 lembranças");
  });
});

describe("LeitorSse: etapas e parada", () => {
  it("lê etapa com a frase que fica e parada", () => {
    const l = new LeitorSse();
    expect(
      l.alimentar(
        'event: etapa\ndata: {"rotulo":"Olhando sua agenda","depois":"Olhou sua agenda"}\n\nevent: parada\ndata: {}\n\n',
      ),
    ).toEqual([{ tipo: "etapa", rotulo: "Olhando sua agenda", depois: "Olhou sua agenda" }, { tipo: "parada" }]);
  });
});
