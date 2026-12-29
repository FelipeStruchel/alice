/** A fila de envio dos arquivos (PC e celular), as frases e trazer um arquivo em pedaços. */
import {
  ApiAlice,
  ErroDaApi,
  type Escolhido,
  FilaDeAnexos,
  fraseAprendi,
  fraseDeMais,
  iconeDaTrilha,
  type LeituraPasta,
  linhaDaLeitura,
  linhaDaPasta,
  linhaDoAnexo,
  RespostaAoVivo,
  tipoPeloNome,
  transporteLocal,
  trazerArquivo,
} from "../../src/nucleo";
import { arquivosFalso, ha, pasta } from "../arquivosFalso";
import { servidorFalso } from "../servidorFalso";

const escolher = (nome: string, tamanho = 10): Escolhido => ({
  nome,
  tamanho,
  ler: async (_de, quanto) => btoa("x".repeat(quanto)),
});
function montar(op: Parameters<typeof arquivosFalso>[1] = {}, op2: ConstructorParameters<typeof FilaDeAnexos>[2] = {}) {
  const s = arquivosFalso(servidorFalso(), op);
  const api = new ApiAlice(transporteLocal("", s.buscar));
  return { s, api, fila: new FilaDeAnexos(api, async () => "c-hoje", op2) };
}
const estados = (f: FilaDeAnexos) => f.quadro().itens.map((i) => i.estado);

describe("fila de arquivos", () => {
  it("envia em pedaços e guarda o que ficou de fora, com o nome", async () => {
    const { s, fila } = montar({ pedaco: 4 });
    await fila.adicionar([escolher("boleto.pdf", 10), escolher("festa.mp4")]);
    expect(estados(fila)).toEqual(["pronto"]);
    expect(s.pedidos.filter((p) => p.metodo === "PUT").map((p) => p.corpo?.de)).toEqual([0, 4, 8]);
    expect(fila.quadro().avisos).toEqual([{ nome: "festa.mp4", texto: expect.stringContaining("ficou de fora") }]);
    expect(fila.podeMandar).toBe(true);
    expect(fila.levar().arquivos.map((a) => a.nome)).toEqual(["boleto.pdf"]);
    expect(fila.vazia).toBe(true);
  });

  it("entram os 10 primeiros", async () => {
    const { fila } = montar();
    await fila.adicionar(Array.from({ length: 13 }, (_, i) => escolher(`recibo-${i}.pdf`)));
    expect(fila.quadro().itens).toHaveLength(10);
    expect(fila.quadro().avisos).toEqual([
      { texto: "São 10 por vez, então 3 ficaram de fora. Mande esses e depois os outros." },
    ]);
    expect(fraseDeMais(1)).toContain("1 ficou de fora");
  });

  it("a senha errada deixa tentar de novo, e a certa libera", async () => {
    const { fila } = montar();
    await fila.adicionar([escolher("fatura-senha.pdf")]);
    const { chave } = fila.quadro().itens[0];
    expect(fila.podeMandar).toBe(false);
    await fila.senha(chave, "9");
    expect(fila.quadro().itens[0].erroSenha).toBe("Essa senha não abriu o PDF. Tente de novo.");
    await fila.senha(chave, "1234");
    expect(estados(fila)).toEqual(["pronto"]);
  });

  it("tirar no meio avisa o núcleo e segue com o próximo", async () => {
    const { s, fila } = montar({ pedaco: 4 });
    let n = 0;
    s.antes.f = (m) => {
      if (m === "PUT" && ++n === 1) fila.tirar(fila.quadro().itens[0].chave);
    };
    await fila.adicionar([escolher("a.pdf"), escolher("b.pdf")]);
    expect(fila.quadro().itens.map((i) => i.nome)).toEqual(["b.pdf"]);
    expect(s.pedidos.some((p) => p.metodo === "DELETE")).toBe(true);
  });

  it("no celular, continua de onde parou quando a internet volta", async () => {
    const { s, fila } = montar({ pedaco: 4 }, { pcLigado: () => true, online: () => false, esperar: 1 });
    const vistos = new Set<string>();
    fila.ouvir(() => {
      for (const i of fila.quadro().itens) vistos.add(i.estado);
    });
    let n = 0;
    s.antes.f = (m) => {
      if (m === "PUT" && ++n === 2) throw new Error("sem rede");
    };
    await fila.adicionar([escolher("fotos.pdf", 12)]);
    expect(estados(fila)).toEqual(["pronto"]);
    expect([...vistos]).toContain("sem_internet");
    expect(s.pedidos.filter((p) => p.metodo === "PUT").map((p) => p.corpo?.de)).toEqual([0, 4, 4, 8]);
  });

  it("com o PC desligado, espera ele ligar; no próprio PC, oferece tentar de novo", async () => {
    let ligado = false;
    const c = montar({}, { pcLigado: () => ligado, esperar: 1 });
    c.s.antes.f = (m) => {
      if (m === "PUT" && !ligado) {
        ligado = true;
        throw new Error("fora");
      }
    };
    const vistos: string[] = [];
    c.fila.ouvir(() => vistos.push(...estados(c.fila)));
    await c.fila.adicionar([escolher("a.pdf")]);
    expect(estados(c.fila)).toEqual(["pronto"]);

    const pc = montar();
    let falha = true;
    pc.s.antes.f = (m) => {
      if (m === "PUT" && falha) throw new Error("fora");
    };
    await pc.fila.adicionar([escolher("a.pdf")]);
    expect(estados(pc.fila)).toEqual(["falhou"]);
    falha = false;
    pc.fila.tentar(pc.fila.quadro().itens[0].chave);
    await vi.waitFor(() => expect(estados(pc.fila)).toEqual(["pronto"]));
  });

  it("o andamento em MB só aparece no celular se demorar", () => {
    const i = {
      chave: 1,
      nome: "a.pdf",
      tamanho: 18 * 1024 * 1024,
      enviado: 6 * 1024 * 1024,
      estado: "enviando" as const,
      arquivo: null,
      desde: 0,
    };
    expect(linhaDoAnexo(i, true, 1000)).toBe("Enviando");
    expect(linhaDoAnexo(i, true, 3000)).toBe("Enviando, 6 de 18 MB");
    expect(linhaDoAnexo(i, false, 0)).toBe("Preparando, 33%");
  });
});

describe("frases dos arquivos e das pastas", () => {
  const leitura = (m: Partial<LeituraPasta>): LeituraPasta => ({
    id: "l",
    pasta: { id: "p", nome: "Contas", tirada_em: null },
    olhados: 38,
    lidos: [],
    fora: [],
    novos: 0,
    problema: null,
    em: ha(1),
    ...m,
  });
  it("diz o que ela leu", () => {
    const doze = Array.from({ length: 12 }, (_, i) => `luz-${i}.pdf`);
    expect(linhaDaLeitura(leitura({ lidos: doze }))).toMatchObject({
      frase: "Procurou em Contas e leu 12 arquivos",
      ver: "Ver os 12 arquivos",
    });
    expect(linhaDaLeitura(leitura({ lidos: ["2026/luz.pdf"] }), true)?.frase).toBe("Leu luz.pdf, na pasta do PC");
    expect(linhaDaLeitura(leitura({ lidos: ["a.pdf"], novos: 1 }))?.frase).toBe("Leu 1 arquivo novo em Contas");
    expect(linhaDaLeitura(leitura({ olhados: 2340 }))?.frase).toBe("Olhou os nomes de 2.340 arquivos em Contas");
    expect(linhaDaLeitura(leitura({ lidos: doze, fora: [{ nome: "v.mp4", motivo: "Vídeo" }] }))).toMatchObject({
      frase: "Leu 12 de 13 arquivos em Contas",
      lista: "fora",
    });
    expect(linhaDaLeitura(leitura({ problema: "sumiu" }))).toBeNull();
  });
  it("diz de onde vale uma pasta em Ajustes, sem pontuação dobrada", () => {
    const so = pasta({ nome: "Receitas", alcance: "conversa", conversa: "o que cabe no almoço?" });
    expect(linhaDaPasta(so, new Date()).texto).toBe("Em Documentos. Vale só na conversa o que cabe no almoço.");
    expect(linhaDaPasta(pasta({ nome: "x", problema: "sumiu" }), new Date())).toMatchObject({ tom: "ruim" });
  });
  it("conta as lembranças", () => {
    expect(fraseAprendi({ lembrancas: 2, assuntos: ["o valor da internet", "o vencimento"] })).toBe(
      "2 lembranças: o valor da internet e o vencimento.",
    );
    expect(fraseAprendi({ lembrancas: 5, assuntos: ["o valor"] })).toBe("5 lembranças, como o valor.");
  });
  it("escolhe o ícone e o tipo", () => {
    expect(["Leu a.pdf", "Olhou as 4 fotos", "Olhou sua agenda", "Montou um PDF", "Criou"].map(iconeDaTrilha)).toEqual([
      "folha",
      "foto",
      "cal",
      "folha",
      "check",
    ]);
    expect(tipoPeloNome("Foto da Vó.JPG")).toEqual({ tipo: "foto", selo: "JPG" });
    expect(tipoPeloNome("sem-terminacao")).toEqual({ tipo: null, selo: "" });
  });
});

it("trazer um arquivo recomeça se ele mudar no meio", async () => {
  const partes = [
    { sha256: "1", dados: btoa("ab") },
    { sha256: "2", dados: btoa("cd") },
    { sha256: "2", dados: btoa("xy") },
    { sha256: "2", dados: btoa("zw") },
  ];
  let k = 0;
  const api = {
    pedacoDoArquivo: async (_id: string, de: number) => ({ de, tamanho: 4, nome: "a", mime: "m", ...partes[k++] }),
  };
  let tudo = "";
  for await (const p of trazerArquivo(api, "a")) tudo = (p.recomecou ? "" : tudo) + atob(p.dados);
  expect(tudo).toBe("xyzw");
});

it("os eventos de arquivo não terminam a resposta, e o código do erro chega na tela", async () => {
  const ao = new RespostaAoVivo(0);
  ao.evento({ tipo: "etapa", rotulo: "Lendo", depois: "Leu a página 1" }, 0);
  ao.evento({ tipo: "montando", nome: "lista.pdf", arquivo: "pdf" }, 1);
  ao.evento({ tipo: "arquivos", anexos: {}, trilha: ["Leu contrato.pdf"] }, 2);
  expect(ao.quadro(3)).toMatchObject({ terminado: false, trilha: ["Leu contrato.pdf"] });

  const { api } = montar();
  const e = await api.comecarEnvio("c", "a.mp4", 1).catch((x) => x);
  expect(e).toBeInstanceOf(ErroDaApi);
  expect(e.codigo).toBe("tipo");
});
